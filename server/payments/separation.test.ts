/**
 * 7D.13-C: the businesses' money and OUR subscription billing never touch each other: different tables,
 * different id shapes, different webhooks and secrets; a full payment lifecycle leaves the subscription
 * untouched, and a subscription webhook leaves the ledger untouched.
 */
import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const P = await import("../modules/payments");
const { growWebhook } = await import("../modules/grow");
const { connectMock } = await import("./testConnect");

const OURS = ["subscriptions", "billing_checkouts", "addon_subscriptions", "stripe_events", "trial_ledger"];
const BIZ = ["biz_pay_requests", "biz_pay_entries", "biz_pay_events", "biz_pay_log", "biz_pay_reminders"];
// The code only: comments may name the other side to explain the separation.
const src = (f: string) =>
  fs
    .readFileSync(path.resolve(import.meta.dirname, "..", f), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
const snap = (tables: string[]) => Object.fromEntries(tables.map((t) => [t, db().prepare(`SELECT * FROM ${t} ORDER BY rowid`).all()]));

beforeEach(() => {
  freshDb();
  P.setBizPayProvider(new P.MockPayProvider());
  // 7D.17-N10: each business connects its OWN provider account (a registered adapter connects nobody).
  connectMock(["he1", "it1"]);
  P.pdb();
  db().prepare("INSERT INTO subscriptions (workspace_id, plan, token, card_month, card_year, last4, amount, status, period_end, created_at, provider, ext_id) VALUES ('he1','business','tok',1,2030,'4242',299,'active',?,0,'grow','12345')").run(Date.now() + 25 * 864e5);
  db().prepare("INSERT INTO billing_checkouts (lp_id, workspace_id, plan, amount, status, created_at) VALUES ('lp1','he1','business',299,'done',0)").run();
});

describe("our subscription vs the businesses' money", () => {
  it("the code: payments never names our billing tables; our billing never names the payments tables", () => {
    for (const f of ["modules/payments.ts", "modules/paymentTools.ts", "routes/payments.ts"]) for (const t of OURS) expect(src(f), `${f} mentions ${t}`).not.toMatch(new RegExp(`\\b${t}\\b`));
    for (const f of ["modules/grow.ts", "modules/cardcom.ts", "routes/billing.ts", "plans.ts", "modules/addons.ts"]) expect(src(f), `${f} mentions biz_pay`).not.toMatch(/biz_pay_/);
  });

  it("no shared columns or keys: no payments table refers to a billing table, ids have their own shape", () => {
    for (const t of BIZ) {
      const fks = db().prepare(`PRAGMA foreign_key_list(${t})`).all() as { table: string }[];
      for (const fk of fks) expect(OURS).not.toContain(fk.table);
    }
    const id = P.createRequest("he1", { customer_name: "x", amount: 299 }).request.id;
    expect(id).toMatch(/^bpr_/);
    expect(db().prepare("SELECT count(*) AS n FROM subscriptions WHERE ext_id = ? OR token = ?").get(id, id)).toEqual({ n: 0 });
  });

  it("a whole payment lifecycle (request, link, event, refund, credit) leaves our subscription and plan untouched", async () => {
    const before = { ...snap(OURS), plan: db().prepare("SELECT plan FROM workspaces WHERE id = 'he1'").get() };
    const id = P.createRequest("he1", { customer_name: "x", customer_contact: "+972521239999", amount: 299 }).request.id;
    await P.ensurePaymentLink("he1", id);
    P.ingestEvent("mock", { id: "12345", type: "payment.succeeded", account: "he1", created: Date.now(), data: { request_id: id, payment_id: "12345", amount_minor: 29900, currency: "ILS" } });
    P.refund("he1", id, { amount: 100 });
    await P.prepareReminder("he1", id);
    expect({ ...snap(OURS), plan: db().prepare("SELECT plan FROM workspaces WHERE id = 'he1'").get() }).toEqual(before);
  });

  it("our subscription's webhook (with an id the ledger also uses) changes nothing in the ledger", async () => {
    const id = P.createRequest("he1", { customer_name: "x", amount: 299 }).request.id;
    P.ingestEvent("mock", { id: "evt-1", type: "payment.succeeded", account: "he1", created: Date.now(), data: { request_id: id, payment_id: "12345", amount_minor: 10000, currency: "ILS" } });
    const before = snap(BIZ);
    process.env.GROW_WEBHOOK_KEY = "k";
    await growWebhook({ webhookKey: "k", directDebitId: "12345", paymentSum: 299 });
    delete process.env.GROW_WEBHOOK_KEY;
    expect(snap(BIZ)).toEqual(before);
    // And the ledger's event intake does not take a subscription-shaped body.
    expect(P.ingestEvent("mock", { webhookKey: "k", directDebitId: "12345" } as never)).toMatchObject({ state: "rejected" });
  });
});
