/**
 * 7D.13-R2: a payment reminder the owner marks "sent by hand" passes the same balance check as a real
 * send: nothing is recorded as sent for a request already paid or cancelled, and a stale amount is
 * rewritten and held. A good one marked sent is recorded on the request (sent, in its history).
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const P = await import("../modules/payments");
const { decideOutboxItem } = await import("../approvals");

const owner = { kind: "owner" as const };
const status = (id: number) => (db().prepare("SELECT status FROM outbox WHERE id = ?").get(id) as { status: string }).status;

beforeEach(() => freshDb());

describe.each([
  ["he1", "+972521239999"],
  ["it1", "+393331239999"],
] as const)("payment reminder marked sent by hand (%s)", (ws, phone) => {
  const withReminder = async () => {
    const id = P.createRequest(ws, { customer_name: "Demo", customer_contact: phone, amount: 300 }).request.id;
    const r = await P.prepareReminder(ws, id);
    expect(r.outbox_id).toBeTruthy();
    return { id, ob: r.outbox_id! };
  };

  it("paid in full, then the withdrawn reminder reopened and marked sent: refused, not sent", async () => {
    const { id, ob } = await withReminder();
    P.recordOwnerPayment(ws, id, { amount: 300 });
    expect(status(ob)).toBe("discarded");
    decideOutboxItem(ws, ob, owner, "pending");
    expect(() => decideOutboxItem(ws, ob, owner, "sent")).toThrow();
    expect(status(ob)).not.toBe("sent");
    expect(P.history(ws, id).filter((h) => h.action === "reminder" && h.state === "sent")).toHaveLength(0);
  });

  it("cancelled request, reminder reopened and marked sent: refused", async () => {
    const { id, ob } = await withReminder();
    P.cancelRequest(ws, id);
    decideOutboxItem(ws, ob, owner, "pending");
    expect(() => decideOutboxItem(ws, ob, owner, "sent")).toThrow();
    expect(status(ob)).not.toBe("sent");
  });

  it("a reminder whose amount is stale (reopened after a partial payment) is rewritten and held, not marked sent", async () => {
    const { id, ob } = await withReminder();
    decideOutboxItem(ws, ob, owner, "discarded");
    P.recordOwnerPayment(ws, id, { amount: 100 });
    decideOutboxItem(ws, ob, owner, "pending");
    expect(() => decideOutboxItem(ws, ob, owner, "sent")).toThrow();
    expect(status(ob)).toBe("pending");
    expect((db().prepare("SELECT body FROM outbox WHERE id = ?").get(ob) as { body: string }).body).toContain("200");
  });

  it("a good reminder marked sent: recorded on the request", async () => {
    const { id, ob } = await withReminder();
    decideOutboxItem(ws, ob, owner, "sent");
    expect(status(ob)).toBe("sent");
    expect(P.getRequest(ws, id)!.sent_at).toBeGreaterThan(0);
    expect(P.history(ws, id).some((h) => h.action === "reminder" && h.state === "sent")).toBe(true);
  });
});
