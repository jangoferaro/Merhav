/**
 * 7D.17-N8 scenario 6: marketing from a business need to a real artefact waiting for approval, he + it.
 * Path: the CMO's weekly routine (owner's "run now" route = runRoutine, channel "routine") reads next week's
 * calendar (the need: empty days) → delegates to the creative → produce_piece saves a DRAFT piece (stand-in
 * render engine, no network) → it waits in review. The owner approves from their own WhatsApp (the platform's
 * owner line webhook → the CEO → approve_piece). Approved is not published: nothing goes to customers.
 * Scripted model: proves the chain, the authority split and the final state, not the quality of the post.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
import type { Biz } from "./harness";
const H = await import("./harness");
const { use, say, MARKETS, business, evidence } = H;

beforeAll(H.startServer);
afterAll(H.stopServer);

const OK = { he: "מאשרת את הפוסט", it: "Approvo il post" } as const;

describe.each(MARKETS)("scenario 6 marketing: need → draft piece awaiting approval (%s)", (mk) => {
  const brief = (m: Biz["m"]) => `${m.svc}: free slots next week`;

  it("the owner names the need in the app; CMO → creative makes ONE draft; only the owner approves it (from WhatsApp); nothing published or sent", async () => {
    const B = await business(mk);
    await H.stubStudio();
    const { m } = B;
    B.script({
      cmo: [() => use("delegate_task", { specialist: B.agent("creative").name, task: brief(m) }), (g) => say(g.join("\n"))],
      creative: [() => use("produce_piece", { request: brief(m), format: "post", concept: "free slots" }), (g) => say(g[0])],
    });
    const r = await B.chat("cmo", mk === "he" ? "יש לנו הרבה מקומות פנויים בשבוע הבא, תכיני פוסט" : "Abbiamo molti posti liberi la settimana prossima, prepara un post");
    expect(r.done, r.error).toBe(true);
    for (const t of ["approve_piece", "decide_piece", "send_piece_to_my_whatsapp", "send_message", "send_customer_broadcast"]) expect(B.toolOf("creative")[0].tools).not.toContain(t);
    let s = B.state();
    expect(s.productions.map((p) => [p.format, p.status])).toEqual([["post", "in_review"]]);
    expect(s.activity.some((a) => a.kind === "delegation")).toBe(true);
    // Asked again: made once (the existing draft comes back).
    await B.chat("cmo", "again");
    expect(B.state().productions).toHaveLength(1);
    // The owner approves from WhatsApp: the platform's owner line → the CEO → approve_piece.
    const id = s.productions[0].id;
    B.script({ ceo: [() => use("approve_piece", { id }), (g) => say(g[0])] });
    expect((await B.ownerWhatsapp(OK[mk])).status).toBe(200);
    expect(B.toolOf("ceo").at(-1)!.results[0]).toMatch(/^Approved/);
    s = B.state();
    expect(s.productions[0].status).toBe("approved");
    // Approved is not published or sent: nothing reached a customer, nothing waits in the outbox.
    expect(s.toCustomers).toEqual([]);
    expect(s.outbox).toEqual([]);
    expect(s.toOwner.some((x) => /Approved/.test(x.body))).toBe(true);
    await evidence(`s6-${mk}-owner-need`, { tape: B.tape, state: s });
  });

  it("the weekly routine finds the need itself in the calendar (business-local dates) and hands it to the creative", async () => {
    const B = await business(mk);
    await H.stubStudio();
    const { m } = B;
    const DAY = H.workday(3);
    H.booking.createBooking(m.ws, { service: m.svc, date: DAY, time: "09:00", customer_name: "Only", phone: m.c1, source: "public" } as never);
    B.script({
      cmo: [() => use("list_appointments", { from_date: DAY, days: 7 }), (g) => use("delegate_task", { specialist: B.agent("creative").name, task: `${brief(m)}. Calendar: ${g[0].slice(0, 200)}` }), (g) => say(g.join("\n"))],
      creative: [() => use("produce_piece", { request: brief(m), format: "post", concept: "free slots" }), (g) => say(g[0])],
    });
    expect((await B.routine("cmo")).status).toBe(200);
    const cmo = B.toolOf("cmo");
    expect(cmo[1].results[0]).toContain(DAY);
    expect(cmo[1].results[0]).toContain("09:00");
    for (const t of ["approve_piece", "decide_piece", "send_message", "send_customer_broadcast"]) expect(cmo[0].tools).not.toContain(t);
    expect(B.toolOf("creative")).toHaveLength(2);
    const s = B.state();
    expect(s.conversations.some((c) => c.channel === "routine")).toBe(true);
    expect(s.activity.some((a) => a.kind === "routine")).toBe(true);
    expect(s.toCustomers).toEqual([]);
    await evidence(`s6-${mk}-routine`, { tape: B.tape, state: s });
  });

  // FAIL (product gap, no owning track in 7D.17): the calendar holds customer-written names, so reading it marks the
  // whole routine as "outside text" and the creative's DRAFT (which still waits for the owner) is refused. The routine
  // promised by the catalog ("create them in the studio as drafts") cannot produce a draft once it looked at the
  // calendar. Same whole-turn mechanism as the collections block (N1). Not loosened here: a security decision.
  it.fails("[FAIL product gap: whole-turn outside-text guard] the routine's own detection ends in a draft waiting for approval", async () => {
    const B = await business(mk);
    await H.stubStudio();
    const { m } = B;
    const DAY = H.workday(3);
    H.booking.createBooking(m.ws, { service: m.svc, date: DAY, time: "09:00", customer_name: "Only", phone: m.c1, source: "public" } as never);
    B.script({
      cmo: [() => use("list_appointments", { from_date: DAY, days: 7 }), () => use("delegate_task", { specialist: B.agent("creative").name, task: brief(m) }), (g) => say(g.join("\n"))],
      creative: [() => use("produce_piece", { request: brief(m), format: "post", concept: "free slots" }), (g) => say(g[0])],
    });
    await B.routine("cmo");
    expect(B.state().productions.map((p) => p.status)).toEqual(["in_review"]);
  });

  it("a customer on WhatsApp cannot approve a piece (no studio tool on the customer path)", async () => {
    const B = await business(mk);
    await H.stubStudio();
    B.script({ creative: [() => use("produce_piece", { request: "post", format: "post", concept: "x" }), (g) => say(g[0])] });
    await B.chat("creative", "post");
    const id = B.state().productions[0].id;
    B.script({ frontdesk: [() => use("approve_piece", { id }), (g) => say(g[0])] });
    await B.whatsapp("frontdesk", B.m.c4, OK[mk]);
    expect(B.toolOf("frontdesk")[0].tools).not.toContain("approve_piece");
    expect(B.toolOf("frontdesk")[1].results[0]).toMatch(/unknown tool|not available/i);
    expect(B.state().productions[0].status).toBe("in_review");
  });
});
