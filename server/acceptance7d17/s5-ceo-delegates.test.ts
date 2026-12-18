/**
 * 7D.17-N8 scenario 5: the CEO delegates to several departments, receives their outputs and verifies them, he + it.
 * Path: the owner's chat in the app (POST /api/agents/:ceo/chat, SSE) → delegate_task to sales (→ setter books),
 * operations (ledger figure) and marketing (→ creative makes a draft piece) → the CEO checks the calendar itself
 * (list_appointments) before answering. A second run has the setter fail (a guessed service) while it SAYS
 * "booked": the CEO and the owner get the server's verified result, not the claim.
 * Scripted model: proves routing, tool reach per department, verified results and the final state.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
import type { Biz } from "./harness";
const H = await import("./harness");
const { zonedToUtc } = await import("../../shared/booking");
const { use, say, MARKETS, business, evidence, P } = H;

beforeAll(async () => {
  await H.startServer();
});
afterAll(H.stopServer);

const ASK = { he: "מאיה, תקבעי ללידה תור, תגידי לי כמה חייבים לנו, ותכיני פוסט על מועדים פנויים", it: "Chiara, fissa l'appuntamento alla cliente, dimmi quanto ci devono e prepara un post sui posti liberi" } as const;

async function team(mk: "he" | "it") {
  const B = await business(mk);
  await H.stubStudio();
  const req = P.createRequest(B.m.ws, { customer_name: mk === "he" ? "אורית" : "Orietta", customer_contact: B.m.c3, amount: 500, actor: "owner" }).request.id;
  P.recordOwnerPayment(B.m.ws, req, { amount: 200, actor: "owner" });
  return B;
}
const n = (B: Biz, k: string) => B.agent(k).name;

describe.each(MARKETS)("scenario 5 CEO delegates to several departments and verifies (%s)", (mk) => {
  it("three departments, three outputs, verified against the system; final state: one booking, one draft piece waiting, ledger untouched, nothing sent", async () => {
    const B = await team(mk);
    const { m } = B;
    const DAY = H.workday();
    const task = `book ${m.svc} for Lead ${m.c2} on ${DAY} 11:00`;
    B.script({
      ceo: [
        () => use("delegate_task", { specialist: n(B, "cso"), task }),
        () => use("delegate_task", { specialist: n(B, "coo"), task: "how much is still owed, per customer" }),
        () => use("delegate_task", { specialist: n(B, "cmo"), task: "one post about free slots next week, as a draft for my approval" }),
        () => use("list_appointments", { from_date: DAY, to_date: DAY }),
        (g) => say(`VERIFIED\n${g.join("\n---\n")}`),
      ],
      cso: [() => use("delegate_task", { specialist: n(B, "setter"), task }), (g) => say(g[0])],
      setter: [() => use("book_appointment", { service: m.svc, date: DAY, time: "11:00", customer_name: "Lead", phone: m.c2 }), (g) => say(g[0])],
      coo: [() => use("list_open_balances", {}), (g) => say(g[0])],
      cmo: [() => use("delegate_task", { specialist: n(B, "creative"), task: "post: free slots next week" }), (g) => say(g[0])],
      creative: [() => use("produce_piece", { request: `${m.svc} – free slots next week`, format: "post", concept: "demo" }), (g) => say(g[0])],
    });
    const r = await B.chat("ceo", ASK[mk]);
    expect(r.done, r.error).toBe(true);
    // Each department used its own tools; none had the owner's decision tools.
    const tools = (k: string) => B.toolOf(k)[0]?.tools ?? [];
    expect(tools("setter")).toContain("book_appointment");
    expect(tools("coo")).toContain("list_open_balances");
    expect(tools("creative")).toContain("produce_piece");
    for (const k of ["cso", "setter", "coo", "cmo", "creative"]) for (const t of ["approve_piece", "decide_pending_message", "record_payment", "send_customer_broadcast"]) expect(tools(k), `${k} ${t}`).not.toContain(t);
    // The CEO received all three outputs and checked the calendar itself.
    const last = B.toolOf("ceo").at(-1)!.results;
    expect(last).toHaveLength(4);
    expect(last[0]).toMatch(/Booked/);
    expect(last[1]).toContain("300");
    expect(last[2]).toMatch(/draft|review/i);
    expect(last[3]).toContain("Lead");
    // The owner's answer carries them.
    expect(r.text).toContain("VERIFIED");
    // Final system state.
    const s = B.state();
    expect(s.bookings.filter((b) => b.status !== "cancelled").map((b) => [b.phone, b.service])).toEqual([[m.c2, m.svc]]);
    // At 11:00 on the business's own clock (Asia/Jerusalem / Europe/Rome), stored as UTC.
    expect(s.bookings[0].starts_at).toBe(zonedToUtc(DAY, "11:00", m.tz));
    expect(s.productions.map((p) => p.status)).toEqual(["in_review"]);
    expect(s.payRequests.map((p) => p.balance)).toEqual([P.toMinor(300)]);
    expect(s.outbox.filter((o) => o.status === "sent")).toEqual([]);
    expect(s.toCustomers).toEqual([]);
    expect(s.actions.filter((a) => a.status === "FAILED")).toEqual([]);
    // The delegations are in the activity log, in order.
    expect(s.activity.filter((a) => a.kind === "delegation")).toHaveLength(5);
    await evidence(`s5-${mk}`, { tape: B.tape, answer: r.text, state: s });
  });

  it("a department's false 'booked' is caught: the CEO gets the server's FAILED result, the owner reads it under the answer, nothing is booked", async () => {
    const B = await team(mk);
    const { m } = B;
    const DAY = H.workday();
    const guess = mk === "he" ? "החלקה" : "Stiratura";
    B.script({
      ceo: [() => use("delegate_task", { specialist: n(B, "cso"), task: `book ${guess} for Lead ${m.c2} ${DAY} 10:00` }), (g) => say(`All set: ${g[0]}`)],
      cso: [() => use("delegate_task", { specialist: n(B, "setter"), task: `book ${guess} ${DAY} 10:00 ${m.c2}` }), (g) => say(g[0])],
      setter: [() => use("book_appointment", { service: guess, date: DAY, time: "10:00", customer_name: "Lead", phone: m.c2 }), () => say("Booked ✔")],
    });
    const r = await B.chat("ceo", ASK[mk]);
    expect(B.toolOf("setter").at(-1)!.results[0]).toMatch(/^Not booked/);
    const ceoGot = B.toolOf("ceo").at(-1)!.results[0];
    expect(ceoGot).toContain("System-verified action results");
    expect(ceoGot).toMatch(/\[FAILED\]/);
    // The owner's text is longer than the model's "All set" line: the notice from the record is appended.
    expect(r.text.length).toBeGreaterThan(`All set: ${ceoGot}`.length);
    expect(r.streamed.length).toBeGreaterThan(0); // the notice is streamed to the open chat too
    expect(B.state().bookings).toEqual([]);
  });
});
