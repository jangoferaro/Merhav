/**
 * 7D.17-N10 acceptance: the owner's payments decision (docs/agents-audit/7d17/N10/RESULTS.md).
 * We never process a business's customers' money; a business collects online only through ITS OWN connected
 * provider; without one: ledger, manual records, reminders, balances, reports, owner-set methods only.
 *
 * Five business situations, in he1 (ILS) and it1 (EUR): a connected provider, no provider, the provider
 * unavailable, a disconnected connection, a provider with partial capabilities; plus our own billing account
 * can never be used, the per-connection webhook (isolation, duplicates, signature), invented payment details
 * refused in messages, and "never mark paid on a customer's word".
 * Real product paths (buildTools, the guard, payments.ts, the HTTP routes); in-process mock provider only: no
 * network, no keys, no money, no model (tools are called directly, as a model's tool calls would be).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ProviderEvent } from "../modules/payments";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const { buildTools } = await import("../modules/tools");
const { guardAfterOutsideText } = await import("../modules/agents");
const { createApp } = await import("../index");
const P = await import("../modules/payments");
const C = await import("../modules/payConnections");
const { connectMock } = await import("./testConnect");

type Tool = { name: string; run: (x: object) => Promise<string> };
const KEYS = ["read_data", "write_data", "messaging", "approvals"];
const tools = (ws: string, opts: { owner?: boolean; keys?: string[] } = {}) => buildTools(ws, opts.keys ?? KEYS, "Agent", undefined, Boolean(opts.owner)) as unknown as Tool[];
const names = (ws: string, opts: { owner?: boolean } = {}) => tools(ws, opts).map((t) => t.name);
const run = async (ws: string, name: string, input: object, opts: { owner?: boolean } = {}) => {
  const t = tools(ws, opts).find((x) => x.name === name);
  return t ? t.run(input) : "Unknown tool";
};
const M = {
  he1: { phone: "+972521239999", cur: "ILS", otherPhone: "+972521238888" },
  it1: { phone: "+393331239999", cur: "EUR", otherPhone: "+393331238888" },
} as const;
const req = (ws: "he1" | "it1", amount: number, over: Partial<Parameters<typeof P.createRequest>[1]> = {}) =>
  P.createRequest(ws, { customer_name: "Demo", customer_contact: M[ws].phone, amount, ...over }).request.id;
const outbox = (ws: string) => db().prepare("SELECT id, status, body FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { id: number; status: string; body: string }[];
let n = 0;
const ev = (account: string, request: string, type: ProviderEvent["type"], payment: string, amount: number, currency: string, id = `evt_${++n}`): ProviderEvent => ({
  id,
  type,
  account,
  created: Date.now() + n,
  data: { request_id: request, payment_id: payment, amount_minor: amount, currency },
});

let mock: InstanceType<typeof P.MockPayProvider>;
beforeEach(() => {
  freshDb();
  delete process.env.BIZ_PAY_PROVIDER;
  mock = new P.MockPayProvider();
  P.setBizPayProvider(mock);
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
});
afterAll(() => P.setBizPayProvider(null));

describe.each(["he1", "it1"] as const)("1 a business WITH its own connected provider (%s)", (ws) => {
  it("the link tool is offered and named after the business's own account; the link asks the provider for the CURRENT balance on the business's account", async () => {
    connectMock([ws]);
    expect(names(ws)).toContain("create_payment_link");
    const desc = (tools(ws).find((t) => t.name === "create_payment_link") as unknown as { description: string }).description;
    expect(desc).toMatch(/business's own Mock provider account/);
    expect(desc).toMatch(/deposit for an appointment: open a separate payment request/);
    const id = req(ws, 1000);
    P.recordOwnerPayment(ws, id, { amount: 300, method: "cash" }); // a deposit, recorded by the owner
    const out = await run(ws, "create_payment_link", { request_id: id });
    expect(out).toMatch(/^Payment link created: https:\/\/pay\.mock\.invalid\//);
    const link = [...mock.links.values()][0];
    expect(link.account).toBe(`acct_${ws}`); // the business's own account, never a platform account
    expect(link.amountMinor).toBe(70000); // the balance after the deposit (was: the full 1000)
    // The agent reads exactly what it can do, and the evidence kept apart.
    const bal = await run(ws, "get_payment_balance", { request_id: id });
    expect(bal).toMatch(/\[Collection: the business's own Mock provider account is connected; money goes straight to the business/);
    expect(bal).toMatch(/verified by the payment provider .*0.* · confirmed by the owner by hand .*300.* → PARTIALLY PAID/);
  });

  it("a verified update through the business's own connection: provider-verified, partial detected, duplicate ignored, other secrets and accounts refused", async () => {
    const both = connectMock(["he1", "it1"]);
    const other = ws === "he1" ? "it1" : "he1";
    const id = req(ws, 500);
    const server: Server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const post = async (conn: string, e: unknown, secret: string) => {
      const raw = JSON.stringify(e);
      const res = await fetch(`${base}/api/pay-hooks/c/${conn}`, { method: "POST", body: raw, headers: { "content-type": "application/json", "x-pay-signature": C.signHook(raw, secret) } });
      return { status: res.status, json: (await res.json()) as { state: string; reason?: string } };
    };
    try {
      const e1 = ev(`acct_${ws}`, id, "payment.succeeded", "pay_1", 20000, M[ws].cur, "evt_same");
      expect((await post(both[ws].id, e1, "wrong-secret")).status).toBe(401);
      expect((await post(both[ws].id, e1, both[other].webhook_secret)).status).toBe(401); // another business's secret
      expect((await post(both[ws].id, { ...e1, account: `acct_${other}` }, both[ws].webhook_secret)).status).toBe(422); // another account
      expect((await post(both[ws].id, e1, both[ws].webhook_secret)).json.state).toBe("applied");
      expect((await post(both[ws].id, e1, both[ws].webhook_secret)).json.state).toBe("duplicate");
      // The SAME provider event id at another business is that business's own event, not a duplicate.
      const id2 = req(other, 100);
      const e2 = ev(`acct_${other}`, id2, "payment.succeeded", "pay_1", 10000, M[other].cur, "evt_same");
      expect((await post(both[other].id, e2, both[other].webhook_secret)).json.state).toBe("applied");
      // An event for one business's request sent through the other's connection is refused.
      const cross = ev(`acct_${other}`, id, "payment.succeeded", "pay_x", 100, M[ws].cur);
      expect((await post(both[other].id, cross, both[other].webhook_secret)).json.state).toBe("rejected");
      expect(P.evidenceOf(ws, id)).toMatchObject({ provider_verified: 20000, owner_confirmed: 0, state: "partially_paid" });
      expect(P.view(ws, id).balance).toBe(30000);
    } finally {
      server.close();
    }
  });
});

describe.each(["he1", "it1"] as const)("2 a business WITHOUT a provider (%s)", (ws) => {
  it("no link tool, no link anywhere; the agents are told plainly what exists; manual work stays", async () => {
    expect(C.capabilitiesOf(ws)).toMatchObject({ state: "none", caps: [] });
    expect(names(ws)).not.toContain("create_payment_link");
    for (const t of ["get_payment_balance", "list_open_balances", "payments_summary", "create_payment_request", "note_payment_claim", "send_payment_reminder"]) expect(names(ws)).toContain(t);
    const id = req(ws, 400);
    await expect(P.ensurePaymentLink(ws, id)).rejects.toThrow(/No payment provider is connected for this business: we never collect money ourselves/);
    const open = await run(ws, "list_open_balances", {});
    expect(open).toMatch(/no payment provider is connected\. The platform never collects money itself\./);
    expect(open).toMatch(/Never invent a payment link, account\/IBAN details or an online payment option/);
    // Manual: the owner records cash; the reminder asks for the rest, with no link.
    expect(await run(ws, "record_payment", { request_id: id, amount: 100, method: "cash" }, { owner: true })).toMatch(/^Recorded/);
    expect(P.evidenceOf(ws, id)).toMatchObject({ owner_confirmed: 10000, provider_verified: 0, state: "partially_paid" });
    const r = await run(ws, "send_payment_reminder", { request_id: id });
    expect(r).toMatch(/waits in the outbox/);
    expect(outbox(ws).at(-1)!.body).not.toMatch(/https?:\/\//);
    // The report keeps provider and owner-recorded money apart and says what this business can do.
    expect(await run(ws, "payments_summary", {})).toMatch(/^\[Collection: no payment provider is connected/);
  });

  it("an invented payment link or IBAN in a message is refused (every role that writes); the owner's own method passes", async () => {
    const send = (body: string) => run(ws, "send_message", { channel: "whatsapp", to: M[ws].otherPhone, body, purpose: "service" });
    expect(await send("Per la caparra: https://paypal.me/someone-invented")).toMatch(/^Not queued: it names payment details the business never set/);
    expect(await send(ws === "it1" ? "Bonifico su IT60 X054 2811 1010 0000 0123 456" : "העברה ל-IL62 0108 0000 0009 9999 999")).toMatch(/^Not queued: it names payment details/);
    // The owner wrote a payment link in the business profile: that one may be shared.
    const profile = JSON.parse((db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string }).profile || "{}");
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ ...profile, paymentLink: "https://pay.owner-set.example/demo" }), ws);
    expect(await send("You can pay here: https://pay.owner-set.example/demo")).not.toMatch(/^Not queued: it names payment details/);
  });
});

describe.each(["he1", "it1"] as const)("3 the business's provider is UNAVAILABLE (%s)", (ws) => {
  it("no link tool, the existing link is not offered, and the agents are told it is unavailable", async () => {
    connectMock([ws]);
    const id = req(ws, 300);
    await P.ensurePaymentLink(ws, id);
    mock.down = true;
    expect(C.capabilitiesOf(ws)).toMatchObject({ state: "unavailable", caps: [] });
    expect(names(ws)).not.toContain("create_payment_link");
    await expect(P.ensurePaymentLink(ws, id)).rejects.toThrow(/not available right now/);
    expect(await run(ws, "get_payment_balance", { request_id: id })).toMatch(/provider \(Mock provider\) is unavailable now[\s\S]*no longer valid: the business's provider is not connected; never send it/);
    await run(ws, "send_payment_reminder", { request_id: id });
    expect(outbox(ws).at(-1)!.body).not.toContain("pay.mock.invalid");
    mock.down = false;
    expect(names(ws)).toContain("create_payment_link");
  });
});

describe.each(["he1", "it1"] as const)("4 a DISCONNECTED connection (%s)", (ws) => {
  it("history stays; no link tool; waiting reminders lose the link; updates to the old connection are refused", async () => {
    const conn = connectMock([ws])[ws];
    const id = req(ws, 600);
    await P.ensurePaymentLink(ws, id);
    P.ingestEvent("mock", ev(ws, id, "payment.succeeded", "pay_a", 10000, M[ws].cur));
    await run(ws, "send_payment_reminder", { request_id: id });
    expect(outbox(ws).at(-1)!.body).toContain("pay.mock.invalid");
    C.disconnectPayProvider(ws, "owner:u");
    P.refreshAllReminders(ws);
    expect(outbox(ws).at(-1)!.body).not.toContain("pay.mock.invalid"); // rewritten, still waits for the owner
    expect(outbox(ws).at(-1)!.status).toBe("pending");
    expect(C.capabilitiesOf(ws)).toMatchObject({ state: "disconnected", caps: [] });
    expect(names(ws)).not.toContain("create_payment_link");
    expect(P.evidenceOf(ws, id)).toMatchObject({ provider_verified: 10000, state: "partially_paid" }); // history kept
    const raw = JSON.stringify(ev(`acct_${ws}`, id, "payment.succeeded", "pay_b", 100, M[ws].cur));
    expect(C.verifyConnectionHook(conn.id, raw, C.signHook(raw, conn.webhook_secret), `acct_${ws}`)).toMatchObject({ ok: false, status: 410 });
    expect(await run(ws, "list_open_balances", {})).toMatch(/the business disconnected its provider \(Mock provider\)/);
    // Reconnecting later is the owner's choice and works (a new connection, a new secret).
    const again = connectMock([ws])[ws];
    expect(again.id).not.toBe(conn.id);
    expect(C.capabilitiesOf(ws).state).toBe("active");
  });
});

describe.each(["he1", "it1"] as const)("5 a provider with PARTIAL capabilities (%s)", (ws) => {
  it("updates only (no links): no link tool, the agents read what is NOT available; a partial payment from the provider is detected", () => {
    P.setBizPayProvider(new P.MockPayProvider(["updates", "partial", "balances"]));
    connectMock([ws]);
    expect([...C.capabilitiesOf(ws).caps].sort()).toEqual(["balances", "partial", "updates"]);
    expect(names(ws)).not.toContain("create_payment_link");
    expect(C.capabilityLine(ws)).toMatch(/NOT available: create payment links, send payment requests through the provider, reconcile payments with the provider, show documents issued at the provider, take deposits for appointments/);
    const id = req(ws, 800);
    expect(P.ingestEvent("mock", ev(ws, id, "payment.succeeded", "pay_p", 20000, M[ws].cur)).state).toBe("applied");
    expect(P.evidenceOf(ws, id)).toMatchObject({ provider_verified: 20000, state: "partially_paid" });
    return expect(P.ensurePaymentLink(ws, id)).rejects.toThrow(/creating payment links is not supported by it/);
  });

  it("the owner allowed less than the provider can: links not allowed -> no link tool; deposits not allowed -> said in the link tool", () => {
    connectMock([ws], ["updates"]);
    expect(names(ws)).not.toContain("create_payment_link");
    expect(C.linkBlock(ws)).toMatch(/not allowed by the owner/);
    C.setGrantedCaps(ws, ["links", "updates"]);
    const t = tools(ws).find((x) => x.name === "create_payment_link") as unknown as { description: string };
    expect(t.description).toMatch(/Deposits through the provider are not enabled: a deposit is recorded by the owner/);
  });
});

describe("6 our own billing account is never a business's collection account", () => {
  beforeAll(() => {
    process.env.GROW_USER_ID = "platform-grow-user";
  });
  afterAll(() => {
    delete process.env.GROW_USER_ID;
  });
  it("our billing providers, our merchant ids, card data, and one account in two businesses are refused", () => {
    for (const p of ["grow", "cardcom", "stripe", "meshulam"]) expect(() => C.connectPayProvider("he1", { provider: p, account_ref: "x" })).toThrow(/platform's own subscription billing/);
    expect(() => C.registerPayAdapter({ name: "stripe", label: "S", caps: ["links"] })).toThrow(/our own subscription billing/);
    expect(() => C.connectPayProvider("he1", { provider: "mock", account_ref: "platform-grow-user" })).toThrow(/platform's own billing/);
    expect(() => C.connectPayProvider("he1", { provider: "mock", account_ref: "4580 1234 5678 9012" })).toThrow(/never card details/);
    expect(() => C.connectPayProvider("he1", { provider: "payplus", account_ref: "acct" })).toThrow(/not a supported payment provider here/); // no new integration
    C.connectPayProvider("he1", { provider: "mock", account_ref: "shared" });
    expect(() => C.connectPayProvider("it1", { provider: "mock", account_ref: "shared" })).toThrow(/already connected to another business/);
    // Nothing card-like is kept: the connection row holds an account reference and a sealed secret only.
    const cols = (db().prepare("PRAGMA table_info(biz_pay_connections)").all() as { name: string }[]).map((c) => c.name);
    expect(cols.some((c) => /card|pan|cvv|expir/i.test(c))).toBe(false);
  });
});

describe.each(["he1", "it1"] as const)("7 never marked paid on a customer's word (%s)", (ws) => {
  it("the customer says she paid: a claim, the balance unchanged, no reminder; staff and routines cannot record money; acting on her request after reading her claim is refused, another customer's goes on", async () => {
    connectMock([ws]);
    const id = req(ws, 500);
    const other = P.createRequest(ws, { customer_name: "Other", customer_contact: M[ws].otherPhone, amount: 200 }).request.id;
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES ('c1', ?, 'whatsapp', ?, 1, 1)").run(ws, `whatsapp:${M[ws].phone}`);
    const cust = buildTools(ws, ["knowledge", "write_data"], "Desk", { conversationId: "c1" }, false) as unknown as Tool[];
    expect(cust.map((t) => t.name)).not.toContain("record_payment");
    expect(await cust.find((t) => t.name === "customer_says_paid")!.run({ said: ws === "it1" ? "ho pagato ieri" : "שילמתי אתמול" })).toMatch(/nothing was marked paid/);
    expect(P.evidenceOf(ws, id)).toMatchObject({ provider_verified: 0, owner_confirmed: 0, state: "open_debt" });
    expect(P.view(ws, id).balance).toBe(50000);
    expect(await run(ws, "get_payment_balance", { request_id: id })).toMatch(/customer's claim: UNVERIFIED \(never counts as paid\) → OPEN DEBT/);
    expect(names(ws)).not.toContain("record_payment"); // not the owner's own conversation
    // The guard, per customer: after reading her claim, a link for HER request is refused; the other customer's is made.
    const ts = tools(ws);
    guardAfterOutsideText(ts as never);
    const get = (n: string) => ts.find((t) => t.name === n)!;
    await get("get_payment_balance").run({ request_id: id });
    expect(await get("create_payment_link").run({ request_id: id })).toMatch(/^Not done/);
    expect(await get("create_payment_link").run({ request_id: other })).toMatch(/^Payment link created/);
    // Only the provider's verified event or the owner clears it.
    P.ingestEvent("mock", ev(ws, id, "payment.succeeded", "pay_v", 50000, M[ws].cur));
    expect(P.evidenceOf(ws, id)).toMatchObject({ provider_verified: 50000, customer_claim: "", state: "paid" });
  });
});
