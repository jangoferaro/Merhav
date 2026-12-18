/**
 * 7D.13-R2: an action on another business's payment request id changes nothing and writes nothing: no
 * stray history row under the caller's business, nothing in the owner's.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const P = await import("../modules/payments");

const logRows = () => db().prepare("SELECT workspace_id, request_id, action FROM biz_pay_log ORDER BY id").all() as { workspace_id: string; request_id: string; action: string }[];

beforeEach(() => freshDb());

describe.each([
  ["he1", "it1"],
  ["it1", "he1"],
] as const)("payment request of %s, touched by %s", (owner, other) => {
  const actions: [string, (ws: string, id: string) => unknown][] = [
    ["setDispute open", (ws, id) => P.setDispute(ws, id, true)],
    ["setDispute close", (ws, id) => P.setDispute(ws, id, false)],
    ["noteClaim", (ws, id) => P.noteClaim(ws, id, "paid")],
    ["dismissClaim", (ws, id) => P.dismissClaim(ws, id)],
    ["cancelRequest", (ws, id) => P.cancelRequest(ws, id)],
    ["recordOwnerPayment", (ws, id) => P.recordOwnerPayment(ws, id, { amount: 10 })],
    ["credit", (ws, id) => P.credit(ws, id, { amount: 10 })],
  ];
  it.each(actions)("%s: refused, no log row anywhere, the request unchanged", (_n, act) => {
    const id = P.createRequest(owner, { customer_name: "Demo", amount: 100 }).request.id;
    const before = logRows();
    const row = JSON.stringify(P.getRequest(owner, id));
    expect(() => act(other, id)).toThrow();
    expect(logRows()).toEqual(before);
    expect(JSON.stringify(P.getRequest(owner, id))).toBe(row);
  });
});
