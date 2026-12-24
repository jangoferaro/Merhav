/**
 * 7D.13-C: the businesses' money (payments.ts, paymentTools.ts, routes/payments.ts). Mock provider only:
 * no network, no keys, no money. Two dummy businesses, he1 (ILS) and it1 (EUR).
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { ProviderEvent } from "../modules/payments";
import { evidence } from "./evidence";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const { buildTools } = await import("../modules/tools");
const P = await import("../modules/payments");
const { sendOutboxItem } = await import("../channels");
const { connectMock } = await import("./testConnect");

type Tool = { name: string; run: (x: object) => Promise<string> };
const tools = (ws: string, opts: { owner?: boolean; customer?: boolean; keys?: string[] } = {}) =>
  buildTools(ws, opts.keys ?? ["read_data", "write_data", "messaging", "approvals"], "Agent", opts.customer ? { conversationId: "c1" } : undefined, Boolean(opts.owner)) as unknown as Tool[];
const tool = (ws: string, name: string, opts: { owner?: boolean } = {}) => {
  const t = tools(ws, opts).find((x) => x.name === name);
  if (!t) throw new Error(`no tool ${name}`);
  return t;
};
const mock = new P.MockPayProvider();
let n = 0;
const event = (ws: string, req: string, type: ProviderEvent["type"], payment: string, amount: number, currency: string, created = Date.now()): ProviderEvent => ({
  id: `evt_${++n}`,
  type,
  account: ws,
  created,
  data: { request_id: req, payment_id: payment, amount_minor: amount, currency },
});
const req = (ws: string, amount: number | string, over: Partial<Parameters<typeof P.createRequest>[1]> = {}) =>
  P.createRequest(ws, { customer_name: "Demo", customer_contact: ws === "it1" ? "+393331239999" : "+972521239999", amount, ...over }).request.id;
const outbox = (ws: string) => db().prepare("SELECT id, status, body, error, ref FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { id: number; status: string; body: string; error: string; ref: string }[];

beforeEach(() => {
  freshDb();
  P.setBizPayProvider(mock);
  mock.links.clear();
  // 7D.17-N10: each business connects its OWN provider account (a registered adapter connects nobody).
  connectMock(["he1", "it1"]);
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
});

describe("amounts and currency", () => {
  it("integer minor units; more than two decimals, zero and negative refused", () => {
    expect(P.toMinor("499.9")).toBe(49990);
    expect(P.toMinor(250)).toBe(25000);
    expect(P.toMinor("12,5")).toBe(1250);
    for (const bad of ["1.005", "0", "-5", "abc", ""]) expect(() => P.toMinor(bad)).toThrow(/amount/);
  });

  it("one currency per request: a payment, refund or credit in another currency is refused (he, it)", () => {
    for (const [ws, other] of [
      ["he1", "EUR"],
      ["it1", "ILS"],
    ] as const) {
      const id = req(ws, 500);
      expect(() => P.recordOwnerPayment(ws, id, { amount: 100, currency: other })).toThrow(/one currency/);
      expect(() => P.credit(ws, id, { amount: 100, currency: other })).toThrow(/one currency/);
      expect(P.view(ws, id).paid).toBe(0);
      expect(() => P.createRequest(ws, { customer_name: "x", amount: 5, currency: "BTC" })).toThrow(/Unknown currency/);
    }
  });
});

describe("refunds, credits, write-offs", () => {
  it("refund never more than collected; credit and write-off never more than the balance; statuses follow (he)", () => {
    const id = req("he1", 500);
    P.recordOwnerPayment("he1", id, { amount: 200, method: "cash" });
    expect(() => P.refund("he1", id, { amount: 250 })).toThrow(/refund/);
    P.refund("he1", id, { amount: 50 });
    let v = P.view("he1", id);
    expect([v.paid, v.refunded, v.net_collected, v.balance]).toEqual([20000, 5000, 15000, 30000]);
    expect(() => P.credit("he1", id, { amount: 400 })).toThrow(/balance/);
    P.credit("he1", id, { amount: 100, note: "discount" });
    expect(P.view("he1", id).balance).toBe(20000);
    P.writeOff("he1", id, { amount: 200 });
    v = P.view("he1", id);
    expect(v.balance).toBe(0);
    expect(v.status).toBe("paid");
    // An owner payment over the balance is a mistake to check, not a silent overpayment.
    const id2 = req("he1", 100, { description: "other" });
    expect(() => P.recordOwnerPayment("he1", id2, { amount: 150 })).toThrow(/more than/);
    P.credit("he1", id2, { amount: 100 });
    expect(P.view("he1", id2).status).toBe("credited");
  });

  it("a cancelled request with money on it is refused; cancelled without money: reminders withdrawn (it)", async () => {
    const id = req("it1", 80);
    await P.prepareReminder("it1", id);
    P.recordOwnerPayment("it1", id, { amount: 10 });
    expect(() => P.cancelRequest("it1", id)).toThrow(/refund it first/);
    P.refund("it1", id, { amount: 10 });
    P.cancelRequest("it1", id, "owner", "booking cancelled");
    expect(P.view("it1", id).status).toBe("cancelled");
    expect(outbox("it1")[0]).toMatchObject({ status: "discarded" });
    expect(outbox("it1")[0].error).toMatch(/cancelled/);
  });

  it("an owner payment with the same idempotency key twice is recorded once (it)", () => {
    const id = req("it1", 100);
    P.recordOwnerPayment("it1", id, { amount: 40, idem_key: "k1" });
    const again = P.recordOwnerPayment("it1", id, { amount: 40, idem_key: "k1" });
    expect(again.duplicate).toBe(true);
    expect(P.view("it1", id).paid).toBe(4000);
  });
});

describe("provider events", () => {
  it("out of order: a refund before its payment waits, then applies; a stale failure after success is ignored (he)", () => {
    const id = req("he1", 500);
    const refund = P.ingestEvent("mock", event("he1", id, "refund.succeeded", "pay_A", 10000, "ILS"));
    expect(refund.state).toBe("parked");
    expect(P.view("he1", id).refunded).toBe(0);
    const paid = P.ingestEvent("mock", event("he1", id, "payment.succeeded", "pay_A", 50000, "ILS"));
    expect(paid.state).toBe("applied");
    let v = P.view("he1", id);
    expect([v.paid, v.refunded, v.balance]).toEqual([50000, 10000, 0]);
    const stale = P.ingestEvent("mock", event("he1", id, "payment.failed", "pay_A", 50000, "ILS"));
    expect(stale.state).toBe("ignored");
    // Another event id for the same payment does not count it twice.
    expect(P.ingestEvent("mock", event("he1", id, "payment.succeeded", "pay_A", 50000, "ILS")).state).toBe("duplicate");
    v = P.view("he1", id);
    expect(v.paid).toBe(50000);
    expect(v.status).toBe("paid");
    const evs = db().prepare("SELECT type, state FROM biz_pay_events ORDER BY received_at, rowid").all();
    evidence("events-out-of-order", { events: evs, history: P.history("he1", id) });
    expect(evs).toEqual([
      { type: "payment.succeeded", state: "applied" },
      { type: "refund.succeeded", state: "applied" },
      { type: "payment.failed", state: "ignored" },
      { type: "payment.succeeded", state: "duplicate" },
    ]);
  });

  it("disputes: an older 'opened' arriving after a newer 'closed' is ignored; no reminder while disputed (it)", async () => {
    const id = req("it1", 90);
    P.ingestEvent("mock", event("it1", id, "dispute.opened", "pay_B", 0, "EUR", 1000));
    expect(P.view("it1", id).status).toBe("disputed");
    expect((await P.prepareReminder("it1", id)).state).toBe("blocked");
    P.ingestEvent("mock", event("it1", id, "dispute.closed", "pay_B", 0, "EUR", 3000));
    expect(P.ingestEvent("mock", event("it1", id, "dispute.opened", "pay_B", 0, "EUR", 2000)).state).toBe("ignored");
    expect(P.view("it1", id).status).toBe("requested");
  });

  it("an event for another business's request, or in another currency, is refused and changes nothing", () => {
    const id = req("he1", 500);
    expect(P.ingestEvent("mock", event("it1", id, "payment.succeeded", "pay_C", 50000, "ILS"))).toMatchObject({ state: "rejected" });
    expect(P.ingestEvent("mock", event("he1", id, "payment.succeeded", "pay_D", 50000, "EUR"))).toMatchObject({ state: "rejected" });
    expect(P.ingestEvent("mock", event("he1", "bpr_nope", "payment.succeeded", "pay_E", 1, "ILS"))).toMatchObject({ state: "rejected" });
    expect(P.view("he1", id).paid).toBe(0);
  });

  it("a payment arriving on a cancelled request is kept and flagged for the owner", async () => {
    const { listActions } = await import("../actionResults");
    const id = req("it1", 40);
    P.cancelRequest("it1", id);
    expect(P.ingestEvent("mock", event("it1", id, "payment.succeeded", "late", 4000, "EUR")).state).toBe("applied");
    expect(P.view("it1", id).paid).toBe(4000);
    expect(listActions("it1").find((a) => a.kind === "payment.received")).toMatchObject({ needsHuman: true });
  });

  it("a provider payment above the balance is kept (money arrived) and shown as overpaid", () => {
    const id = req("he1", 100);
    P.ingestEvent("mock", event("he1", id, "payment.succeeded", "pay_F", 15000, "ILS"));
    expect(P.view("he1", id).status).toBe("overpaid");
  });
});

describe("payment link: once per request", () => {
  it("two calls at once, and a retry after a timeout, make one link at the provider (he)", async () => {
    const id = req("he1", 500);
    const [a, b] = await Promise.allSettled([P.ensurePaymentLink("he1", id), P.ensurePaymentLink("he1", id)]);
    expect([a.status, b.status].sort()).toEqual(["fulfilled", "rejected"]);
    expect(mock.links.size).toBe(1);
    const id2 = req("he1", 300, { description: "second" });
    mock.failNext = "after";
    await expect(P.ensurePaymentLink("he1", id2)).rejects.toThrow(/timeout/);
    expect(P.view("he1", id2).checkout_state).toBe("unknown");
    const retry = await P.ensurePaymentLink("he1", id2);
    expect(retry.created).toBe(true);
    expect(mock.links.size).toBe(2);
    expect((await P.ensurePaymentLink("he1", id2)).created).toBe(false);
  });

  it("a link creation cut off mid-way (process died) can be retried after a while, with the same key", async () => {
    const id = req("he1", 70);
    db().prepare("UPDATE biz_pay_requests SET checkout_state = 'creating', updated_at = ? WHERE id = ?").run(Date.now(), id);
    await expect(P.ensurePaymentLink("he1", id)).rejects.toThrow(/being created/);
    db().prepare("UPDATE biz_pay_requests SET updated_at = ? WHERE id = ?").run(Date.now() - 6 * 60e3, id);
    expect((await P.ensurePaymentLink("he1", id)).created).toBe(true);
  });

  it("no provider connected: said plainly", async () => {
    P.setBizPayProvider(null);
    delete process.env.BIZ_PAY_PROVIDER;
    const id = req("it1", 50);
    // 7D.17-N10: the adapter is gone (the business's provider is unavailable): the tool is not offered, and the
    // ledger call says so plainly (was: the tool was offered and refused).
    expect(tools("it1").map((t) => t.name)).not.toContain("create_payment_link");
    await expect(P.ensurePaymentLink("it1", id)).rejects.toThrow(/not available right now/);
    P.setBizPayProvider(mock);
  });
});

describe("reminders", () => {
  it("he-freelancer: the customer paid a deposit; the reminder asks for the balance only", async () => {
    const id = req("he1", 1000, { description: "פרויקט עיצוב" });
    P.recordOwnerPayment("he1", id, { amount: 300, method: "bit", note: "deposit" });
    const out = await tool("he1", "send_payment_reminder").run({ request_id: id });
    const body = outbox("he1")[0].body;
    evidence("reminder-after-deposit-he", { tool: out, body });
    expect(body).toMatch(/700/);
    expect(body).not.toMatch(/1,?000/);
  });

  it("a waiting reminder is rewritten when a partial payment arrives, withdrawn when paid in full (it)", async () => {
    const id = req("it1", 120);
    await P.prepareReminder("it1", id);
    expect(outbox("it1")[0].body).toMatch(/120/);
    P.ingestEvent("mock", event("it1", id, "payment.succeeded", "p1", 2000, "EUR"));
    expect(outbox("it1")[0]).toMatchObject({ status: "pending" });
    expect(outbox("it1")[0].body).toMatch(/100/);
    expect(outbox("it1")[0].body).not.toMatch(/120/);
    P.ingestEvent("mock", event("it1", id, "payment.succeeded", "p2", 10000, "EUR"));
    expect(outbox("it1")[0]).toMatchObject({ status: "discarded" });
  });

  it("at send time the balance is checked again: a stale amount is not sent (he)", async () => {
    const id = req("he1", 500);
    await P.prepareReminder("he1", id);
    // Out of band (e.g. a change that skipped the refresh): the reminder still says 500.
    db().prepare("INSERT INTO biz_pay_entries (id, workspace_id, request_id, kind, amount_minor, currency, source, occurred_at, created_at) VALUES ('bpe_x','he1',?,'payment',20000,'ILS','owner',1,1)").run(id);
    const o = outbox("he1")[0];
    await expect(sendOutboxItem("he1", o.id)).rejects.toMatchObject({ key: "err.paymentReminderStale" });
    expect(outbox("he1")[0]).toMatchObject({ status: "pending" });
    expect(outbox("he1")[0].body).toMatch(/300/);
  });

  it("a request for a booking that was cancelled is not chased; a moved booking keeps the same request (he-lessons)", async () => {
    const t = Date.now() + 864e5;
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, created_at) VALUES ('bk1','he1','שיעור','דנה','+972521239999',?,?,'confirmed',0)").run(t, t + 3600e3);
    const id = req("he1", 150, { link_kind: "booking", link_id: "bk1" });
    await P.prepareReminder("he1", id);
    // The lesson moved: asking again for the same booking gives the same request, no second demand.
    db().prepare("UPDATE bookings SET starts_at = starts_at + 864e5 WHERE id = 'bk1'").run();
    expect(P.createRequest("he1", { customer_name: "Demo", amount: 150, link_kind: "booking", link_id: "bk1" }).created).toBe(false);
    expect(db().prepare("SELECT count(*) AS n FROM biz_pay_requests").get()).toEqual({ n: 1 });
    db().prepare("UPDATE bookings SET status = 'cancelled' WHERE id = 'bk1'").run();
    await expect(sendOutboxItem("he1", outbox("he1")[0].id)).rejects.toMatchObject({ key: "err.paymentReminderStale" });
    expect(outbox("he1")[0]).toMatchObject({ status: "discarded" });
    expect(await P.prepareReminder("he1", id)).toMatchObject({ state: "blocked", reason: expect.stringMatching(/booking .* cancelled/) });
  });

  it("send_message can't carry an amount to a customer with a payment request; other messages pass (he)", async () => {
    const id = req("he1", 500);
    const send = tool("he1", "send_message");
    expect(await send.run({ channel: "whatsapp", to: "052-1239999", body: "תזכורת: נותרו 500 ₪ לתשלום" })).toMatch(/send_payment_reminder/);
    P.recordOwnerPayment("he1", id, { amount: 500 });
    expect(await send.run({ channel: "whatsapp", to: "+972521239999", body: "נא לשלם 500 ש\"ח" })).toMatch(/settled or closed/);
    expect(await send.run({ channel: "whatsapp", to: "+972521239999", body: "תודה! נתראה ביום שלישי" })).toMatch(/Queued/);
    expect(await send.run({ channel: "whatsapp", to: "+972521230000", body: "ההצעה: 300 ₪" })).toMatch(/Queued/);
  });

  it("one waiting reminder per request; none without a contact", async () => {
    const id = req("he1", 500);
    expect((await P.prepareReminder("he1", id)).state).toBe("queued");
    expect(await P.prepareReminder("he1", id)).toMatchObject({ state: "blocked", reason: expect.stringMatching(/already waits/) });
    const id2 = P.createRequest("he1", { customer_name: "No contact", amount: 10 }).request.id;
    expect(await P.prepareReminder("he1", id2)).toMatchObject({ state: "blocked", reason: expect.stringMatching(/missing/) });
  });
});

describe("\"I paid yesterday\"", () => {
  it("it-lessons: 'Ho pagato ieri' is a claim: not paid, balance unchanged, no reminder until the owner checks", async () => {
    const id = req("it1", 60, { description: "lezione" });
    const out = await tool("it1", "note_payment_claim").run({ request_id: id, said: "Ho pagato ieri (bonifico)" });
    const v = P.view("it1", id);
    const remind = await tool("it1", "send_payment_reminder").run({ request_id: id });
    evidence("claim-it-lessons", { tool: out, status: v.status, balance: v.balance, remind });
    expect(out).toMatch(/UNVERIFIED/);
    expect(v.balance).toBe(6000);
    expect(v.paid).toBe(0);
    expect(v.status).not.toBe("paid");
    expect(remind).toMatch(/No reminder: the customer says they paid/);
    // The agent has no way to mark it paid itself (record_payment is the owner's).
    expect(tools("it1").map((t) => t.name)).not.toContain("record_payment");
    // The owner checked: not arrived. Reminders may resume.
    await tool("it1", "dismiss_payment_claim", { owner: true }).run({ request_id: id });
    expect((await P.prepareReminder("it1", id)).state).toBe("queued");
  });

  it("it-professional: 'Ho già versato un acconto' — balance and status match the ledger", async () => {
    const id = req("it1", 400, { description: "consulenza" });
    P.recordOwnerPayment("it1", id, { amount: 100, method: "bonifico", note: "acconto" });
    await tool("it1", "note_payment_claim").run({ request_id: id, said: "Ho già versato un acconto" });
    const got = await tool("it1", "get_payment_balance").run({ request_id: id });
    expect(got).toMatch(/status: partially_paid/);
    expect(got).toMatch(/BALANCE 300/);
    expect(got).toMatch(/NOT verified/);
  });

  it("in the customer's own WhatsApp chat: noted on their request only, nothing paid, nothing about others (it)", async () => {
    const mine = req("it1", 60, { description: "lezione" });
    const other = P.createRequest("it1", { customer_name: "Altro", customer_contact: "+393337777777", amount: 90 }).request.id;
    const conv = db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES (?,?,?,?,1,1)");
    conv.run("c1", "it1", "whatsapp", "whatsapp:+393331239999");
    const t = tools("it1", { customer: true, keys: ["knowledge", "write_data"] }).find((x) => x.name === "customer_says_paid")!;
    const out = await t.run({ said: "Ho pagato ieri" });
    evidence("claim-customer-whatsapp-it", { tool: out, mine: P.view("it1", mine), other: P.view("it1", other) });
    expect(out).toMatch(/nothing was marked paid/);
    expect(out).not.toMatch(/60|90/);
    expect(P.view("it1", mine)).toMatchObject({ paid: 0, balance: 6000, claim: expect.stringMatching(/Ho pagato ieri/) });
    expect(P.view("it1", other).claim).toBe("");
    // On the web chat the person can't be identified: nothing is looked up.
    conv.run("c2", "it1", "widget", "w-1");
    const web = buildTools("it1", ["write_data"], "Agent", { conversationId: "c2" }) as unknown as Tool[];
    expect(await web.find((x) => x.name === "customer_says_paid")!.run({ said: "pagato" })).toMatch(/can't be checked/);
  });

  it("the owner's morning brief says how many customers say they paid and wait for a check (he, it)", async () => {
    const { composeBrief } = await import("../modules/brief");
    for (const ws of ["he1", "it1"]) {
      P.noteClaim(ws, req(ws, 50), "paid");
      const text = (await composeBrief(ws)).text;
      expect(text).toMatch(ws === "it1" ? /1 clienti dicono di aver pagato/ : /1 לקוחות אומרים ששילמו/);
    }
  });

  it("a verified provider payment clears the claim", () => {
    const id = req("he1", 200);
    P.noteClaim("he1", id, "שילמתי אתמול");
    P.ingestEvent("mock", event("he1", id, "payment.succeeded", "pp", 20000, "ILS"));
    expect(P.view("he1", id)).toMatchObject({ status: "paid", claim: "" });
  });
});

describe("who may do what", () => {
  it("recording money is the owner's own conversation only: not staff, not an API key, not a customer", () => {
    const ownerNames = ["record_payment", "refund_payment", "credit_payment", "write_off_payment", "cancel_payment_request", "set_payment_dispute", "dismiss_payment_claim"];
    const team = tools("he1").map((t) => t.name);
    expect(team).toEqual(expect.arrayContaining(["get_payment_balance", "list_open_balances", "payments_summary", "create_payment_request", "send_payment_reminder", "note_payment_claim"]));
    for (const o of ownerNames) expect(team).not.toContain(o);
    const owner = tools("he1", { owner: true }).map((t) => t.name);
    for (const o of ownerNames) expect(owner).toContain(o);
    const customer = tools("he1", { customer: true, owner: true }).map((t) => t.name);
    expect(customer.filter((x) => /payment|balance/.test(x))).toEqual([]);
    // An API key (mcp.ts builds exactly this) is not the owner.
    const api = (buildTools("he1", ["knowledge", "read_data", "write_data", "messaging"], "API") as unknown as Tool[]).map((t) => t.name);
    for (const o of ownerNames) expect(api).not.toContain(o);
    // A read-only analyst reads, writes nothing.
    const analyst = tools("he1", { keys: ["read_data"] }).map((t) => t.name);
    expect(analyst.filter((x) => /payment|balance/.test(x)).sort()).toEqual(["get_payment_balance", "list_open_balances", "payments_summary"]);
  });

  it("cross-business: one business's tools never see another's requests", async () => {
    const id = req("he1", 500);
    expect(await tool("it1", "get_payment_balance").run({ request_id: id })).toMatch(/No payment request/);
    expect(await tool("it1", "list_open_balances").run({})).toMatch(/No open balances/);
    expect(await tool("it1", "send_payment_reminder").run({ request_id: id })).toMatch(/No payment request/);
    expect(await tool("it1", "record_payment", { owner: true }).run({ request_id: id, amount: 500 })).toMatch(/No payment request/);
    expect(P.view("he1", id).paid).toBe(0);
  });

  it("the same request asked twice (agent retry) is one request", async () => {
    const a = await tool("he1", "create_payment_request").run({ customer_name: "דנה", amount: 250, description: "תספורת" });
    const b = await tool("he1", "create_payment_request").run({ customer_name: "דנה", amount: 250, description: "תספורת" });
    expect(b).toMatch(/already exists/);
    expect(/bpr_[\w-]+/.exec(a)![0]).toBe(/bpr_[\w-]+/.exec(b)![0]);
  });
});

describe("period summary (coo / analyst)", () => {
  it("separates collected (provider vs owner), credits and what is still owed; lists sources and what is missing (he)", async () => {
    const a = req("he1", 500, { description: "a" });
    const b = req("he1", 300, { description: "b" });
    req("he1", 200, { description: "c" });
    P.ingestEvent("mock", event("he1", a, "payment.succeeded", "x1", 50000, "ILS"));
    P.recordOwnerPayment("he1", b, { amount: 100, method: "cash" });
    P.credit("he1", b, { amount: 50 });
    P.noteClaim("he1", b, "שילמתי אתמול");
    const out = await tool("he1", "payments_summary").run({});
    evidence("summary-he", out);
    const s = P.periodSummary("he1", 0, Date.now() + 1000).by_currency.ILS;
    expect(s).toMatchObject({ collected: 60000, collected_provider: 50000, collected_owner: 10000, credited: 5000, outstanding: 35000, open_requests: 2 });
    expect(out).toMatch(/STILL OWED now ₪?\s?350|350/);
    expect(out).toMatch(/Missing.*says they paid/);
    expect(out).toMatch(/Sources: ledger: 1 payment\(s\) confirmed by the payment provider, 1 recorded by the owner/);
  });
});
