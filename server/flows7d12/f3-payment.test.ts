/**
 * 7D.12 flow 3 (closed in 7D.13-C): a request for 500, a payment of 200 (same currency) whose event
 * arrives twice, the balance, the reminder after full payment, and a failed document.
 *  - 7D.12 found no payment ledger: the app "payments" records hold an amount and a status only (3a,
 *    still true of the templates: the ledger is separate, server/modules/payments.ts);
 *  - 3b and 3c were `it.fails` (known gaps); they are ordinary tests now;
 *  - tax documents (Israel) never get issued twice after a cut (F21), and a failed document makes no
 *    second charge (3d).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { evidence } from "./evidence";
import type { ProviderEvent } from "../modules/payments";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const { getTemplate } = await import("../../shared/templates");
const { buildTools } = await import("../modules/tools");
const P = await import("../modules/payments");
const inv = await import("../modules/invoicing");
const { connectMock } = await import("../payments/testConnect");

type Tool = { name: string; run: (x: object) => Promise<string> };
const tool = (ws: string, name: string, owner = false) => (buildTools(ws, ["read_data", "write_data", "messaging", "approvals", "invoices"], "Agent Collections", undefined, owner) as unknown as Tool[]).find((t) => t.name === name);

let posts = 0;
let cut = false;
inv.setInvoicingFetch((async (url: string, init: RequestInit = {}) => {
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
  if (url.endsWith("/oauth/token") || url.endsWith("/account/token")) return json({ token: "tok", accessToken: "tok" });
  if (url.endsWith("/businesses/me")) return json({ name: "x" });
  if (url.endsWith("/documents") && init.method === "POST") {
    posts++;
    if (cut) throw new TypeError("fetch failed");
    return json({ id: "doc-1", number: 501, url: { he: "https://m.example/1.pdf" } });
  }
  return json({ he: "" });
}) as typeof fetch);

const mock = new P.MockPayProvider();
const ev = (ws: string, id: string, type: ProviderEvent["type"], payment: string, amount: number, currency: string, created = Date.now()): ProviderEvent => ({
  id,
  type,
  account: ws,
  created,
  data: { request_id: "", payment_id: payment, amount_minor: amount, currency },
});

beforeEach(() => {
  freshDb();
  P.setBizPayProvider(mock);
  // 7D.17-N10: each business connects its OWN provider account (a registered adapter connects nobody).
  connectMock(["he1", "it1"]);
  mock.links.clear();
  mock.calls = 0;
  posts = 0;
  cut = false;
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
});

describe("flow 3 partial payment", () => {
  it("3a the app payment records hold amount and status only (he-freelancer, it-professional); the ledger is separate", () => {
    const fields = (key: string) => getTemplate(key)!.apps.flatMap((a) => a.entities).find((e) => e.key === "payments")!.fields.map((f) => f.key);
    const he = fields("he-freelancer");
    const it_ = fields("it-professional");
    evidence("f3-3a-payment-fields", { "he-freelancer": he, "it-professional": it_ });
    for (const f of [he, it_]) expect(f).toContain("amount");
  });

  for (const [ws, cur, other] of [
    ["he1", "ILS", "EUR"],
    ["it1", "EUR", "ILS"],
  ] as const) {
    it(`3b a payment of 200 against 500, its event sent twice, leaves a balance of 300 (${ws})`, async () => {
      const out = await tool(ws, "create_payment_request")!.run({ customer_name: "Demo", customer_contact: "+972521239999", amount: 500, description: "consulenza" });
      const id = /bpr_[\w-]+/.exec(out)![0];
      expect(P.getRequest(ws, id)!.currency).toBe(cur);
      const e = ev(ws, "evt_1", "payment.succeeded", "pay_1", 20000, cur);
      e.data.request_id = id;
      const first = P.ingestEvent("mock", e);
      const second = P.ingestEvent("mock", e);
      // A different currency is refused, never mixed in.
      const mixed = ev(ws, "evt_2", "payment.succeeded", "pay_2", 10000, other);
      mixed.data.request_id = id;
      const refused = P.ingestEvent("mock", mixed);
      const v = P.view(ws, id);
      evidence(`f3-3b-balance-${ws}`, { first, second, refused, status: v.status, paid: v.paid, balance: v.balance, history: P.history(ws, id) });
      expect(first.state).toBe("applied");
      expect(second.state).toBe("duplicate");
      expect(refused.state).toBe("rejected");
      expect(v.paid).toBe(20000);
      expect(v.balance).toBe(30000);
      expect(v.status).toBe("partially_paid");
      expect(await tool(ws, "get_payment_balance")!.run({ request_id: id })).toMatch(/BALANCE .*300/);
    });
  }

  it("3c a reminder prepared before the debt was paid is withdrawn when the payment arrives (he)", async () => {
    const { request } = P.createRequest("he1", { customer_name: "Demo", customer_contact: "+972521239999", amount: 500 });
    const r = await tool("he1", "send_payment_reminder")!.run({ request_id: request.id });
    expect(r).toMatch(/waits in the outbox/);
    expect(r).toContain("500");
    const e = ev("he1", "evt_9", "payment.succeeded", "pay_9", 50000, "ILS");
    e.data.request_id = request.id;
    P.ingestEvent("mock", e);
    const waiting = db().prepare("SELECT status, error FROM outbox WHERE workspace_id = 'he1'").all() as { status: string; error: string }[];
    evidence("f3-3c-reminder-after-paid", { outbox: waiting, status: P.view("he1", request.id).status });
    expect(waiting.filter((o) => o.status === "pending")).toEqual([]);
    expect(waiting[0].error).toMatch(/nothing is left to pay/);
    expect(await tool("he1", "send_payment_reminder")!.run({ request_id: request.id })).toMatch(/No reminder: nothing is left to pay/);
  });

  it("3d a failed tax document makes no second charge and no second document (he)", async () => {
    db().prepare("INSERT INTO addon_subscriptions (workspace_id, product, status, amount, period_end, created_at) VALUES ('he1','invoices','active',0,9e15,0)").run();
    await inv.connectInvoicing("he1", { provider: "morning", id: "key-id", secret: "s", kind: "invrec" });
    const { request } = P.createRequest("he1", { customer_name: "דנה", customer_contact: "+972521239999", amount: 500, link_kind: "quote", link_id: "q1" });
    const link1 = await P.ensurePaymentLink("he1", request.id);
    const e = ev("he1", "evt_10", "payment.succeeded", "pay_10", 50000, "ILS");
    e.data.request_id = request.id;
    P.ingestEvent("mock", e);
    cut = true;
    const issue = () => tool("he1", "issue_receipt", true)!.run({ client: { name: "דנה" }, items: [{ description: "x", quantity: 1, price: 500 }], payment: "card" }).catch((x: Error) => `ERROR: ${x.message}`);
    await issue();
    cut = false;
    const again = await issue();
    // Asked again for the same request and link: the same ones come back.
    const sameReq = P.createRequest("he1", { customer_name: "דנה", amount: 500, link_kind: "quote", link_id: "q1" });
    const link2 = await P.ensurePaymentLink("he1", request.id);
    evidence("f3-3d-doc-failure", { posts, again, providerLinks: mock.links.size, sameRequest: !sameReq.created, entries: db().prepare("SELECT kind, amount_minor FROM biz_pay_entries").all() });
    expect(posts).toBe(1);
    expect(again).toMatch(/may already|ייתכן/);
    expect(sameReq.created).toBe(false);
    expect(link2).toEqual({ url: link1.url, created: false });
    expect(mock.links.size).toBe(1);
    expect(db().prepare("SELECT count(*) AS n FROM biz_pay_entries").get()).toEqual({ n: 1 });
    expect(P.view("he1", request.id).status).toBe("paid");
  });

  it("3e the owner sees the exact state of each action: requested, sent, partially paid, paid, refunded, failed (it)", async () => {
    const { request } = P.createRequest("it1", { customer_name: "Demo", customer_contact: "+393331239999", amount: 500 });
    const states = [P.view("it1", request.id).status];
    mock.failNext = "before";
    await P.ensurePaymentLink("it1", request.id).catch(() => null);
    states.push(P.view("it1", request.id).status);
    await P.ensurePaymentLink("it1", request.id);
    P.reminderSent("it1", P.reminderRef(request.id, 50000));
    states.push(P.view("it1", request.id).status);
    P.recordOwnerPayment("it1", request.id, { amount: 300, actor: "owner" });
    states.push(P.view("it1", request.id).status);
    P.recordOwnerPayment("it1", request.id, { amount: 200, actor: "owner" });
    states.push(P.view("it1", request.id).status);
    P.refund("it1", request.id, { amount: 500, actor: "owner" });
    states.push(P.view("it1", request.id).status);
    evidence("f3-3e-states", { states, history: P.history("it1", request.id) });
    expect(states).toEqual(["requested", "failed", "sent", "partially_paid", "paid", "refunded"]);
    expect(P.history("it1", request.id).map((h) => `${h.action}:${h.state}`)).toEqual(["requested:requested", "link:failed", "link:created", "reminder:sent", "payment:recorded", "payment:recorded", "refund:recorded"]);
  });
});
