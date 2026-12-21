/**
 * F26: billing e-mails. "Your payment failed" and "your plan ended" e-mails whose send failed were
 * ignored (.catch(() => {})): the owner could lose service with no warning. Now a failed e-mail falls
 * back to the owner's WhatsApp, and it is recorded (FAILED when neither reached them).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const wa = vi.hoisted(() => ({ ok: false, sent: [] as string[] }));
vi.mock("../modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: async (_w: string, t: string) => (wa.sent.push(t), wa.ok) }));

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const { dueGrow, setGrowFetch } = await import("../modules/grow");
const { listActions } = await import("../actionResults");

setGrowFetch((async () => new Response(JSON.stringify({ status: 1, err: "", data: "" }))) as typeof fetch);

beforeEach(() => {
  freshDb();
  wa.sent.length = 0;
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('u','o@x.co','o','h',0)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
  for (const ws of ["he1", "it1"])
    db().prepare("INSERT INTO subscriptions (workspace_id, plan, token, card_month, card_year, last4, amount, status, period_end, created_at, provider, ext_id, tx_id, tx_token, asmachta) VALUES (?, 'pro','',0,0,'1',399,'past_due',?,0,'grow','9001','777','tt','123')").run(ws, Date.now() - 10 * 864e5);
});

describe("F26 the plan ended and the e-mail did not go (mail is not configured here)", () => {
  it("falls back to WhatsApp and records it (he)", async () => {
    wa.ok = true;
    await dueGrow();
    expect(wa.sent.length).toBe(2);
    expect(listActions("he1").find((r) => r.kind === "billing.notice")).toMatchObject({ status: "PARTIAL_SUCCESS" });
  });
  it("neither reached the owner: FAILED, needs a person (it)", async () => {
    wa.ok = false;
    await dueGrow();
    expect(listActions("it1").find((r) => r.kind === "billing.notice")).toMatchObject({ status: "FAILED", needsHuman: true });
  });
});
