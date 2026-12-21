/**
 * 7D.13-R: one payment reminder at a time per request. Two reminders asked for at the same moment (the
 * owner's button pressed twice, an agent and the owner together) make one, never two waiting reminders
 * that would both go out once approved.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const P = await import("../modules/payments");

const reminders = (ws: string) => db().prepare("SELECT o.id, o.status FROM biz_pay_reminders m JOIN outbox o ON o.id = m.outbox_id WHERE m.workspace_id = ?").all(ws) as { id: number; status: string }[];

beforeEach(() => freshDb());

describe.each([
  ["he1", "+972521239999"],
  ["it1", "+393331239999"],
])("payment reminder asked twice at once (%s)", (ws, phone) => {
  it("two at the same moment: one reminder, the other blocked", async () => {
    const id = P.createRequest(ws, { customer_name: "Demo", customer_contact: phone, amount: 300 }).request.id;
    const [a, b] = await Promise.all([P.prepareReminder(ws, id), P.prepareReminder(ws, id)]);
    expect(reminders(ws)).toHaveLength(1);
    expect([a.state, b.state].filter((s) => s === "blocked")).toHaveLength(1);
  });

  it("three at once, after a partial payment: still one, with the current balance", async () => {
    const id = P.createRequest(ws, { customer_name: "Demo", customer_contact: phone, amount: 300 }).request.id;
    P.recordOwnerPayment(ws, id, { amount: 100 });
    const all = await Promise.all([P.prepareReminder(ws, id), P.prepareReminder(ws, id), P.prepareReminder(ws, id)]);
    expect(reminders(ws)).toHaveLength(1);
    expect(all.filter((r) => r.state !== "blocked")).toHaveLength(1);
    expect(all.find((r) => r.state !== "blocked")!.balance).toBe(20000);
  });
});
