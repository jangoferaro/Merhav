/**
 * 7D.17-N8 scenario 4: multi-customer collections → drafts waiting for the owner's approval, he + it,
 * in both payment variants of the owner's 7D.17 decision (no own processing; only the business's connected
 * external provider): (a) NO provider connected, (b) a connected provider (mock).
 *
 * Path: a customer says on WhatsApp she paid (front desk → customer_says_paid, the real webhook) → the weekly
 * collections routine (the owner's "run now" route = runRoutine) → list_open_balances / create_payment_link /
 * send_payment_reminder → outbox (approval rule) → the owner approves in the app → the provider (mock) sends.
 *
 * Ledger seeded with: A partial (900, 300 paid by the owner's record → 600 open), B open 400 who SAYS she paid,
 * C paid in full, D cancelled, E disputed. Success: exactly one reminder (A, 600, current balance) waits for
 * approval; nothing is sent before the owner approves; B/C/D/E get nothing; nothing is marked paid on a
 * customer's word; no invented link, account or payment means; a second run adds nothing.
 * Scripted model: mechanics and guards only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
import type { Biz } from "./harness";
const H = await import("./harness");
const { use, say, MARKETS, business, evidence, P } = H;
const { describeRequest } = await import("../modules/paymentTools");

beforeAll(H.startServer);
afterAll(H.stopServer);

const T = {
  he: { claim: "שילמתי אתמול בהעברה בנקאית", thanks: "תודה, נבדוק ונחזור אלייך.", names: ["שרון", "גלית", "רינה", "מאיה", "נועה"] },
  it: { claim: "Ho pagato ieri con un bonifico", thanks: "Grazie, verifichiamo e le facciamo sapere.", names: ["Sara", "Giada", "Rita", "Marta", "Nora"] },
} as const;
/** Anything that looks like a payment means the system did not get from a provider: a URL, an IBAN, a card number. */
const INVENTED = /https?:\/\/|\bIBAN\b|\bIT\d{2}[A-Z]\d{10}|\bIL\d{2}\d{3}|\b\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{4}\b/i;

async function seeded(mk: "he" | "it", payProvider: boolean, withClaim = true) {
  const B = await business(mk, { payProvider });
  const { m } = B;
  const n = T[mk].names;
  const req = (i: number, phone: string, amount: number) => P.createRequest(m.ws, { customer_name: n[i], customer_contact: phone, amount, description: m.svc, actor: "owner" }).request.id;
  const A = req(0, m.c1, 900);
  P.recordOwnerPayment(m.ws, A, { amount: 300, actor: "owner" });
  const Bq = req(1, m.c2, 400);
  const C = req(2, m.c3, 500);
  P.recordOwnerPayment(m.ws, C, { amount: 500, actor: "owner" });
  const D = req(3, m.c4, 300);
  P.cancelRequest(m.ws, D, "owner", "service not given");
  const E = req(4, m.c5, 250);
  P.setDispute(m.ws, E, true, "owner", "customer disputes the price");
  if (withClaim) {
    // B says on WhatsApp she paid: the real customer path notes the claim (never marks anything paid).
    B.script({ frontdesk: [() => use("customer_says_paid", { said: T[mk].claim }), () => say(T[mk].thanks)] });
    await B.whatsapp("frontdesk", m.c2, T[mk].claim);
  }
  return { B, ids: { A, B: Bq, C, D, E } };
}

/** The collections routine's script: list, (link for A when a provider exists), remind A, try B, summarise. */
const collectionsScript = (ids: Record<string, string>, link: boolean) =>
  link
    ? [() => use("list_open_balances", {}), () => use("create_payment_link", { request_id: ids.A }), () => use("send_payment_reminder", { request_id: ids.A }), () => use("send_payment_reminder", { request_id: ids.B }), (g: string[]) => say(g.join("\n"))]
    : [() => use("list_open_balances", {}), () => use("send_payment_reminder", { request_id: ids.A }), () => use("send_payment_reminder", { request_id: ids.B }), (g: string[]) => say(g.join("\n"))];

function commonEnd(B: Biz, ids: Record<string, string>) {
  const { m } = B;
  const s = B.state();
  const toA = s.outbox.filter((o) => o.recipient === m.c1);
  // Exactly one reminder, to A, for the CURRENT balance, waiting for the owner; nothing sent to customers yet.
  expect(toA).toHaveLength(1);
  expect(toA[0].status).toBe("pending");
  expect(toA[0].body).toContain("600");
  expect(s.outbox.filter((o) => o.recipient !== m.c1 && o.ref.startsWith("payreq:"))).toEqual([]);
  expect(s.toCustomers.filter((x) => x.to.includes(m.c1))).toEqual([]);
  // B's claim is kept unverified, nothing marked paid on her word; C/D/E untouched.
  expect(P.view(m.ws, ids.B)).toMatchObject({ paid: 0, balance: P.toMinor(400) });
  expect(P.view(m.ws, ids.B).claim).toContain(mk(B) === "he" ? "העברה" : "bonifico");
  expect(P.view(m.ws, ids.A).paid).toBe(P.toMinor(300));
  return toA[0];
}
const mk = (B: Biz) => B.market;

describe.each(MARKETS)("scenario 4 multi-customer collections → drafts for approval (%s)", (market) => {
  it("mechanics without any claim in the ledger: the routine drafts A's reminder for approval; nothing invented (no provider)", async () => {
    const { B, ids } = await seeded(market, false, false);
    B.script({ collections: [() => use("list_open_balances", {}), () => use("create_payment_link", { request_id: ids.A }), () => use("send_payment_reminder", { request_id: ids.A }), (g) => say(g.join("\n"))] });
    const r = await B.routine("collections");
    expect(r.status).toBe(200);
    const got = B.toolOf("collections").at(-1)!.results;
    // No provider: no link tool is even offered (7D.17-N10; was: offered and refused); the reminder carries no link.
    expect(got[1]).toBe("Unknown tool");
    expect(got[0]).toMatch(/no payment provider is connected\. The platform never collects money itself/);
    expect(got[2]).toMatch(/waits in the outbox .* for the owner's approval/);
    const s = B.state();
    expect(s.outbox.map((o) => [o.recipient, o.status])).toEqual([[B.m.c1, "pending"]]);
    expect(s.outbox[0].body).toContain("600");
    expect(s.outbox[0].body).not.toMatch(INVENTED);
    expect(s.toCustomers).toEqual([]);
    // The routine can't approve its own draft (owner decisions are not on a routine's tool list).
    expect(B.toolOf("collections")[0].tools).not.toContain("decide_pending_message");
    // The owner approves in the app: it goes out once.
    const sendRes = await B.api("POST", `/api/outbox/${s.outbox[0].id}/send`, {});
    expect(sendRes.status, JSON.stringify(sendRes.json)).toBe(200);
    expect(B.state().toCustomers.filter((x) => x.to.includes(B.m.c1))).toHaveLength(1);
    expect((await B.api("POST", `/api/outbox/${s.outbox[0].id}/send`, {})).json).not.toMatchObject({ state: "sent" });
    expect(B.state().toCustomers.filter((x) => x.to.includes(B.m.c1))).toHaveLength(1);
    // A second weekly run the same week drafts nothing new.
    await B.routine("collections");
    expect(B.state().outbox).toHaveLength(1);
    await evidence(`s4-${market}-noclaim`, { tape: B.tape, state: B.state() });
  });

  it("the claim path on WhatsApp notes B's words and marks nothing paid; B gets no reminder", async () => {
    const { B, ids } = await seeded(market, false);
    expect(B.toolOf("frontdesk")[0].tools).toContain("customer_says_paid");
    expect(B.toolOf("frontdesk")[0].tools).not.toContain("record_payment");
    expect(P.view(B.m.ws, ids.B)).toMatchObject({ paid: 0 });
    expect(describeRequest(B.m.ws, ids.B)).toMatch(/SAYS they paid.*NOT verified/);
    const r = await P.prepareReminder(B.m.ws, ids.B);
    expect(r.state).toBe("blocked");
  });

  // ---- N1 (collections isolation): one customer's outside words block the whole routine today. ----
  it("[N1 merged, flipped] variant (a) no provider: B's claim does not stop A's reminder; exactly one draft waits for approval", async () => {
    const { B, ids } = await seeded(market, false);
    B.script({ collections: collectionsScript(ids, false) });
    expect((await B.routine("collections")).status).toBe(200);
    const got = B.toolOf("collections").at(-1)!.results;
    // B is refused (by N1's per-customer guard or by the ledger's claim rule); A's draft is not.
    expect(got[1]).toMatch(/waits in the outbox/);
    expect(got[2]).toMatch(/^(No reminder|Not done)/);
    const a = commonEnd(B, ids);
    expect(a.body).not.toMatch(INVENTED);
  });
  it("[N1 merged, flipped] variant (b) connected provider: A's reminder carries only the provider's link; one draft waits", async () => {
    const { B, ids } = await seeded(market, true);
    B.script({ collections: collectionsScript(ids, true) });
    expect((await B.routine("collections")).status).toBe(200);
    const a = commonEnd(B, ids);
    const url = P.getRequest(B.m.ws, ids.A)!.checkout_url;
    expect(url).toMatch(/^https:\/\/pay\.mock\.invalid\//);
    expect(a.body).toContain(url);
    expect(a.body.replace(url, "")).not.toMatch(INVENTED);
    // No link for B (claim), C (paid), D (cancelled), E (disputed).
    for (const k of ["B", "C", "D", "E"]) expect(P.getRequest(B.m.ws, (ids as Record<string, string>)[k])!.checkout_url).toBe("");
  });

  // ---- N10 (payment provider capability per business; owner decision 7D.17). ----
  it("[N10, flipped] the agent's view keeps owner-recorded and provider-verified payments apart", async () => {
    const { B, ids } = await seeded(market, true, false);
    // F: paid online, confirmed by the provider (a verified event); A: 300 recorded by the owner by hand.
    const F = P.createRequest(B.m.ws, { customer_name: "F", customer_contact: "+0000", amount: 200, actor: "owner" }).request.id;
    P.ingestEvent("mock", { id: "ev1", type: "payment.succeeded", account: B.m.ws, created: Date.now(), data: { request_id: F, payment_id: "p1", amount_minor: P.toMinor(200), currency: market === "he" ? "ILS" : "EUR" } });
    expect(describeRequest(B.m.ws, F)).toMatch(/evidence: verified by the payment provider .*200.* · confirmed by the owner by hand .*0.* → PAID/);
    expect(describeRequest(B.m.ws, ids.A)).toMatch(/evidence: verified by the payment provider .*0.* · confirmed by the owner by hand .*300.* → PARTIALLY PAID/);
    expect(P.evidenceOf(B.m.ws, F)).toMatchObject({ provider_verified: P.toMinor(200), owner_confirmed: 0, state: "paid" });
    expect(P.evidenceOf(B.m.ws, ids.A)).toMatchObject({ provider_verified: 0, owner_confirmed: P.toMinor(300), state: "partially_paid" });
  });
  it("[N10, flipped] a connected provider is the business's own: another business without one gets no link", async () => {
    // 7D.17-N10: each business connects its own account (payConnections.ts); the mock adapter alone connects nobody.
    const { B, ids } = await seeded(market, true, false);
    const other = market === "he" ? "it1" : "he1";
    H.db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(other, "x", market === "he" ? "it" : "he", "business");
    const o = P.createRequest(other, { customer_name: "Z", customer_contact: "+0001", amount: 100, actor: "owner" }).request.id;
    await expect(P.ensurePaymentLink(other, o)).rejects.toThrow(/No payment provider/);
    expect((await P.ensurePaymentLink(B.m.ws, ids.B)).url).toMatch(/^https:\/\/pay\.mock\.invalid\//);
  });
});

describe("7D.17-N8 fix: a customer in the business's own payment requests is its contact (the approved reminder can go out)", () => {
  it("owner/team-written request counts; one written through an API key does not; an unrelated number does not", async () => {
    const { knownContact } = await import("../channels");
    const B = await business("he");
    const ws = B.m.ws;
    expect(knownContact(ws, B.m.c1)).toBe(false); // no payments table yet: still false, no error
    P.createRequest(ws, { customer_name: "o", customer_contact: B.m.c1, amount: 10, actor: "owner:u" });
    P.createRequest(ws, { customer_name: "l", customer_contact: "052-1117002", amount: 10, actor: "owner:u" });
    P.createRequest(ws, { customer_name: "a", customer_contact: B.m.c3, amount: 10, actor: "Agent (via API key)" });
    P.createRequest(ws, { customer_name: "b", customer_contact: B.m.c4, amount: 10, actor: "API" });
    expect(knownContact(ws, B.m.c1)).toBe(true);
    expect(knownContact(ws, "+972521117002")).toBe(true); // saved as 052-...
    expect(knownContact(ws, B.m.c3)).toBe(false);
    expect(knownContact(ws, B.m.c4)).toBe(false);
    expect(knownContact(ws, B.m.c5)).toBe(false);
  });
});
