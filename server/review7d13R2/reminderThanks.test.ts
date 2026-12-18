/**
 * 7D.13-R2: a payment reminder thanks the customer for a payment only when money was really received
 * (and not all refunded). A balance lowered only by a credit note or a write-off is not a payment.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { freshDb } = await import("../silent7b/errands.setup");
const P = await import("../modules/payments");

beforeEach(() => freshDb());

const thanks = { he1: "תודה על התשלום", it1: "grazie per il pagamento" } as const;

describe.each([
  ["he1", "+972521239999"],
  ["it1", "+393331239999"],
] as const)("reminder thanks only for a real payment (%s)", (ws, phone) => {
  const open = () => P.createRequest(ws, { customer_name: "Demo", customer_contact: phone, amount: 300 }).request.id;

  it("only a credit note lowered the balance: no thanks, the balance is asked", async () => {
    const id = open();
    P.credit(ws, id, { amount: 100 });
    const r = await P.prepareReminder(ws, id);
    expect(r.body).toBeTruthy();
    expect(r.body).not.toContain(thanks[ws]);
    expect(r.body).toContain("200");
  });

  it("a payment fully refunded, then a write-off: no thanks", async () => {
    const id = open();
    P.recordOwnerPayment(ws, id, { amount: 50 });
    P.refund(ws, id, { amount: 50 });
    P.writeOff(ws, id, { amount: 20 });
    const r = await P.prepareReminder(ws, id);
    expect(r.body).not.toContain(thanks[ws]);
  });

  it("a real partial payment: thanks (and a waiting reminder rewritten after a credit keeps it)", async () => {
    const id = open();
    P.recordOwnerPayment(ws, id, { amount: 100 });
    const r = await P.prepareReminder(ws, id);
    expect(r.body).toContain(thanks[ws]);
    P.credit(ws, id, { amount: 50 });
    const body = (P.view(ws, id).reminders.at(-1)!).body;
    expect(body).toContain(thanks[ws]);
    expect(body).toContain("150");
  });
});
