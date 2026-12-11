/**
 * WH-4: /hooks/stripe (server/routes/billing.ts:126-145) switches the paid plan on for
 * checkout.session.completed without looking at payment_status, and applies subscription events with
 * no event-id dedupe and no ordering/subscription-id check.
 *  (a) With a delayed payment method (SEPA Direct Debit, common for EUR subscriptions in Checkout),
 *      Stripe sends checkout.session.completed with payment_status "unpaid" before the money arrives;
 *      a bogus IBAN gives the plan until the async failure (and past_due keeps it during dunning).
 *  (b) A late/retried customer.subscription.updated(status=active) after customer.subscription.deleted
 *      puts the paid plan back for good.
 * Secure behaviour asserted: neither leaves the workspace on a paid plan.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import crypto from "node:crypto";
import { db, openDb, setDb } from "../../server/db";
import { ENV } from "../../server/env";

setDb(openDb(":memory:"));
const { createApp } = await import("../../server/index");

let server: Server;
let base = "";
const SECRET = "whsec_test";

beforeAll(async () => {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('sw','Negozio','it','free',0)").run();
  Object.assign(ENV, { stripeWebhookSecret: SECRET });
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => server.close());

function send(event: unknown) {
  const raw = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", SECRET).update(`${t}.${raw}`).digest("hex");
  return fetch(`${base}/hooks/stripe`, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": `t=${t},v1=${sig}` }, body: raw });
}
const plan = () => (db().prepare("SELECT plan FROM workspaces WHERE id = 'sw'").get() as { plan: string }).plan;

describe("WH-4 Stripe webhook trusts state it should check", () => {
  it("(a) an unpaid checkout session does not switch the paid plan on", async () => {
    const r = await send({
      id: "evt_1",
      type: "checkout.session.completed",
      data: { object: { id: "cs_1", mode: "subscription", payment_status: "unpaid", status: "complete", customer: "cus_1", subscription: "sub_1", client_reference_id: "sw", metadata: { workspace_id: "sw", plan: "business" } } },
    });
    expect(r.status).toBe(200);
    expect(plan()).toBe("free"); // today: "business"
  });

  it("(b) a stale subscription.updated after subscription.deleted does not restore the plan", async () => {
    db().prepare("UPDATE workspaces SET plan = 'pro', stripe_subscription = 'sub_2' WHERE id = 'sw'").run();
    await send({ id: "evt_3", type: "customer.subscription.deleted", data: { object: { id: "sub_2", status: "canceled", metadata: { workspace_id: "sw", plan: "pro" } } } });
    expect(plan()).toBe("free");
    // Stripe retries a failed earlier delivery (sent before the cancellation) — order is not guaranteed.
    await send({ id: "evt_2", type: "customer.subscription.updated", data: { object: { id: "sub_2", status: "active", metadata: { workspace_id: "sw", plan: "pro" } } } });
    expect(plan()).toBe("free"); // today: "pro" again, with no live subscription
  });
});
