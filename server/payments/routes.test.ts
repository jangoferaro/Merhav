/**
 * 7D.13-C: the owner's payments screen API (owner only: staff and API keys refused) and the mock
 * provider's webhook (signature required; the same event twice changes nothing; another business's
 * request refused). Then the right to erasure: identity gone, accounting kept.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "../db";
import { createUserWithMembership } from "../auth";
import { createApp } from "../index";
import * as P from "../modules/payments";
import { forgetCustomer } from "../modules/forget";
import { evidence } from "./evidence";
const { connectMock } = await import("./testConnect");

setDb(openDb(":memory:"));

describe("payments API and webhook", () => {
  let server: Server;
  let base: string;
  let wsId = "";
  const jar: Record<string, string> = {};
  const call = async (who: string, p: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(jar[who] ? { cookie: jar[who] } : {}), ...headers }, body: body ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) jar[who] = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const hook = (ev: unknown, secret = "test-secret") => {
    const raw = JSON.stringify(ev);
    return call("anon", "/api/pay-hooks/mock", raw, { "x-mock-signature": P.signMock(raw, secret) });
  };
  beforeAll(async () => {
    process.env.BIZ_PAY_MOCK_SECRET = "test-secret";
    P.setBizPayProvider(new P.MockPayProvider());
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await call("owner", "/api/auth/register", { name: "o", email: "owner@pay.test", password: "tramonto-verde-42", workspaceName: "x", locale: "he" });
    wsId = (db().prepare("SELECT id FROM workspaces LIMIT 1").get() as { id: string }).id;
    // 7D.17-N10: the business connects its OWN mock account; the mock hook applies only to such a business.
    connectMock([wsId]);
    createUserWithMembership("staff@pay.test", "s", "tramonto-verde-43", wsId, "member");
    await call("staff", "/api/auth/login", { email: "staff@pay.test", password: "tramonto-verde-43" });
  });
  afterAll(() => {
    server.close();
    delete process.env.BIZ_PAY_MOCK_SECRET;
  });

  it("the owner creates a request, records a payment, sees each state; staff are refused", async () => {
    const created = await call("owner", "/api/payments", { customer_name: "דנה", customer_contact: "+972521239999", amount: 500, description: "ייעוץ" });
    expect(created.status).toBe(201);
    const id = created.json.request.id as string;
    expect(created.json.request).toMatchObject({ currency: "ILS", amount_minor: 50000, balance: 50000, status: "requested" });
    expect((await call("owner", "/api/payments", { customer_name: "דנה", customer_contact: "+972521239999", amount: 500, description: "ייעוץ" })).status).toBe(200);
    const paid = await call("owner", `/api/payments/${id}/payment`, { amount: 200, method: "cash" });
    expect(paid.json.request).toMatchObject({ balance: 30000, status: "partially_paid" });
    expect((await call("owner", `/api/payments/${id}/payment`, { amount: 100, currency: "EUR" })).status).toBe(409);
    for (const p of ["/api/payments", `/api/payments/${id}`]) expect((await call("staff", p)).status).toBe(403);
    expect((await call("staff", `/api/payments/${id}/payment`, { amount: 300 })).status).toBe(403);
    expect((await call("anon", "/api/payments")).status).toBe(401);
    const list = await call("owner", "/api/payments");
    expect(list.json.summary.by_currency.ILS).toMatchObject({ collected: 20000, outstanding: 30000 });
    evidence("route-owner-view", { request: paid.json.request, history: paid.json.history });
  });

  it("7D.13-C2: /api/me tells the screen who sees the Payments menu: the owner yes, staff no (the API still refuses staff)", async () => {
    expect((await call("owner", "/api/me")).json.features).toMatchObject({ payments: true });
    expect((await call("staff", "/api/me")).json.features).toMatchObject({ payments: false });
    expect((await call("staff", "/api/payments")).status).toBe(403);
  });

  it("7D.13-C2: importing the app's payments rows is the owner's (staff 403, anonymous 401); nothing to import is a no-op", async () => {
    expect((await call("staff", "/api/payments/import-apps", {})).status).toBe(403);
    expect((await call("anon", "/api/payments/import-apps", {})).status).toBe(401);
    const r = await call("owner", "/api/payments/import-apps", {});
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ imported: 0, existing: 0 });
    expect((await call("owner", "/api/payments")).json.app_payments).toBe(0);
  });

  it("webhook: bad signature 401; a valid event applies once; the replay changes nothing; another business is refused", async () => {
    const id = P.createRequest(wsId, { customer_name: "x", amount: 500 }).request.id;
    const ev = { id: "evt_r1", type: "payment.succeeded", account: wsId, created: Date.now(), data: { request_id: id, payment_id: "p_r1", amount_minor: 20000, currency: "ILS" } };
    expect((await hook(ev, "wrong")).status).toBe(401);
    expect(P.view(wsId, id).paid).toBe(0);
    const first = await hook(ev);
    const again = await hook(ev);
    expect([first.status, first.json.state, again.status, again.json.state]).toEqual([200, "applied", 200, "duplicate"]);
    expect(P.view(wsId, id)).toMatchObject({ paid: 20000, balance: 30000 });
    const other = await hook({ ...ev, id: "evt_r2", account: "someone-else", data: { ...ev.data, payment_id: "p_r2" } });
    expect(other.status).toBe(422);
    expect(P.view(wsId, id).paid).toBe(20000);
    evidence("route-webhook", { first: first.json, again: again.json, other: other.json });
  });

  it("without the mock secret configured, the hook does not exist", async () => {
    delete process.env.BIZ_PAY_MOCK_SECRET;
    expect((await hook({ id: "x" }, "")).status).toBe(404);
    process.env.BIZ_PAY_MOCK_SECRET = "test-secret";
  });

  it("right to erasure: the customer's identity goes, amounts and dates stay, the waiting reminder and link are withdrawn", async () => {
    const id = P.createRequest(wsId, { customer_name: "רונית לוי", customer_contact: "052-1238888", amount: 400, description: "טיפול לרונית" }).request.id;
    const other = P.createRequest(wsId, { customer_name: "אחר", customer_contact: "+972521237777", amount: 100 }).request.id;
    await P.ensurePaymentLink(wsId, id);
    P.recordOwnerPayment(wsId, id, { amount: 100, note: "רונית שילמה במזומן" });
    P.noteClaim(wsId, id, "רונית אומרת ששילמה");
    P.dismissClaim(wsId, id);
    await P.prepareReminder(wsId, id);
    await forgetCustomer(wsId, { contact: "+972521238888" });
    const v = P.view(wsId, id);
    evidence("forget-payments", { request: v, entries: db().prepare("SELECT kind, amount_minor, currency, note, occurred_at FROM biz_pay_entries WHERE request_id = ?").all(id), history: P.history(wsId, id) });
    expect(v).toMatchObject({ customer_name: "-", customer_contact: "", description: "", checkout_url: "", checkout_state: "withdrawn", amount_minor: 40000, paid: 10000, balance: 30000 });
    expect(JSON.stringify([v, P.history(wsId, id), db().prepare("SELECT * FROM biz_pay_entries WHERE request_id = ?").all(id)])).not.toMatch(/רונית|1238888/);
    expect(db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = ? AND status = 'pending' AND recipient LIKE '%1238888%'").get(wsId)).toEqual({ n: 0 });
    expect((await P.prepareReminder(wsId, id)).state).toBe("blocked");
    // Someone else's request is untouched.
    expect(P.view(wsId, other)).toMatchObject({ customer_name: "אחר", customer_contact: "+972521237777" });
  });
});
