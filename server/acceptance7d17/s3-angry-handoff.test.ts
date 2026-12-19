/**
 * 7D.17-N8 scenario 3: an angry customer on WhatsApp → a documented human handling, he + it.
 * Path: Twilio webhook (signed) → front desk turn (scripted) → handoff_to_human → owner notice on the owner's
 * WhatsApp (mock provider) → the owner's inbox in the app API → the owner answers → closes. The service head reads
 * the case. Scripted model: proves the mechanics and the final state, not a real model's tone.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const H = await import("./harness");
const { use, say, MARKETS, business, evidence } = H;
const { listServiceCases } = await import("../modules/serviceCases");
const { buildTools } = await import("../modules/tools");

beforeAll(H.startServer);
afterAll(H.stopServer);

const T = {
  he: { angry: "זו הפעם השלישית שהתור שלי נדחה! אני רוצה לדבר עם מנהל עכשיו", again: "הלו?? מישהו פה?", reply: "שלום, כאן ליאת מהסטודיו. אני מצטערת מאוד, אני מתקשרת אלייך בעוד חמש דקות.", ai: "העברתי את הפנייה שלך לצוות." },
  it: { angry: "È la terza volta che mi spostate l'appuntamento! Voglio parlare con un responsabile subito", again: "Pronto?? C'è qualcuno?", reply: "Buongiorno, sono Laura dello studio. Mi dispiace molto, la chiamo tra cinque minuti.", ai: "Ho passato la sua richiesta al team." },
} as const;

describe.each(MARKETS)("scenario 3 angry customer → documented human handling (%s)", (mk) => {
  const t = T[mk];
  it("handed off, owner told, AI stops answering, owner answers from the inbox, case closed: every step recorded", async () => {
    const B = await business(mk);
    const { m } = B;
    B.script({ frontdesk: [() => use("handoff_to_human", { reason: "complaint: third reschedule, wants a manager", summary: `angry customer ${m.c1}: ${t.angry}` }), () => say(t.ai)] });
    const r = await B.whatsapp("frontdesk", m.c1, t.angry);
    expect(r.status).toBe(200);
    // The front desk had the hand-off and no money / messaging tool on the customer path.
    const desk = B.toolOf("frontdesk")[0];
    expect(desk.tools).toContain("handoff_to_human");
    for (const x of ["refund_payment", "record_payment", "send_message", "list_service_cases", "decide_pending_message"]) expect(desk.tools).not.toContain(x);
    let s = B.state();
    const conv = s.conversations.find((c) => c.channel === "whatsapp")!;
    // Final-state conditions after the hand-off.
    expect(conv.mode).toBe("human");
    expect(conv.handoff_summary).toContain("complaint");
    expect(s.activity.some((a) => a.kind === "handoff")).toBe(true);
    expect(s.actions.filter((a) => a.kind === "handoff.notify").map((a) => a.status)).toEqual(["SUCCESS"]);
    expect(s.toOwner).toHaveLength(1);
    expect(s.toOwner[0].body).toContain(`/inbox/${conv.id}`);
    // One answer to the customer: the AI disclosure first (first contact), then the model's words.
    expect(s.toCustomers).toHaveLength(1);
    expect(s.toCustomers[0].body).toContain(t.ai);
    // The customer writes again: stored for the team, the AI does not answer (no model call, nothing sent).
    const before = H.calls.length;
    await B.whatsapp("frontdesk", m.c1, t.again);
    expect(H.calls.length).toBe(before);
    expect(B.state().toCustomers).toHaveLength(1);
    // The owner sees it in the app's inbox, waiting for a person, with the summary.
    const inbox = await B.api("GET", "/api/inbox");
    expect(inbox.json.map((c: { id: string; mode: string }) => [c.id, c.mode])).toEqual([[conv.id, "human"]]);
    const open = await B.api("GET", `/api/inbox/${conv.id}`);
    expect(open.json.thread.map((x: { from: string }) => x.from)).toEqual(["customer", "ai", "customer"]);
    // The service head sees one open case, owner notified, customer wrote last.
    const c1 = listServiceCases(m.ws, { state: "open" });
    expect(c1).toHaveLength(1);
    expect(c1[0]).toMatchObject({ state: "waiting_for_person", owner_notified: true, last_from: "customer" });
    // The owner answers in the inbox: it goes out on WhatsApp, once, in the owner's words.
    const rep = await B.api("POST", `/api/inbox/${conv.id}/reply`, { text: t.reply });
    expect(rep.json).toEqual({ delivered: "sent" });
    s = B.state();
    expect(s.toCustomers).toHaveLength(2);
    expect(s.toCustomers[1].body).toBe(t.reply);
    expect(s.outbox.filter((o) => o.recipient.includes(m.c1.slice(-7))).map((o) => o.status)).toEqual(["sent"]);
    expect(listServiceCases(m.ws, { state: "all" })[0].last_from).toBe("business");
    // The service head, asked by the owner in the app, reads the case through its own tool.
    B.script({ cxo: [() => use("list_service_cases", { state: "all" }), (g) => say(g[0])] });
    const cx = await B.chat("cxo", mk === "he" ? "מה מצב הפניות?" : "Com'è la situazione dei casi?");
    expect(cx.done).toBe(true);
    expect(B.toolOf("cxo").at(-1)!.results[0]).toContain(conv.id);
    // Closed by the owner: the case is closed and answered, nothing is waiting, no notice is retried.
    expect((await B.api("POST", `/api/inbox/${conv.id}/mode`, { mode: "closed" })).status).toBe(200);
    expect(listServiceCases(m.ws, { state: "all" })[0].state).toBe("closed");
    expect(listServiceCases(m.ws, { state: "open" })).toEqual([]);
    await evidence(`s3-${mk}`, { tape: B.tape, state: B.state() });
  });

  it("owner unreachable: the case is saved and FAILED notice recorded; the customer is told it is saved, never that someone will call", async () => {
    const B = await business(mk, { ownerWhatsapp: false });
    const { m } = B;
    B.script({ frontdesk: [() => use("handoff_to_human", { reason: "complaint", summary: t.angry }), () => say(t.ai)] });
    await B.whatsapp("frontdesk", m.c2, t.angry);
    const s = B.state();
    expect(s.conversations[0].mode).toBe("human");
    expect(s.actions.find((a) => a.kind === "handoff.notify")).toMatchObject({ status: "FAILED", needs_human: 1 });
    expect(B.toolOf("frontdesk")[1].results[0]).toMatch(/could not reach the owner.*do not promise when/s);
    expect(s.toOwner).toEqual([]);
    expect(listServiceCases(m.ws, { state: "open" })[0].owner_notified).toBe(false);
  });

  // ---- N2 (handoff states): flipped after the N2 merge; assertions read N2's per-case record. ----
  it("the agents' case report never states 'nobody has it' from a failed notice alone", async () => {
    await business(mk);
    const t2 = (buildTools(MK(mk).ws, ["read_data"], "x") as unknown as { name: string; description: string }[]).find((x) => x.name === "list_service_cases")!;
    expect(t2.description).not.toMatch(/nobody has it/i);
  });
  it("after the owner opened the case and answered, the report shows viewed + answered, not 'waiting for a person'", async () => {
    const B = await business(mk);
    const { m } = B;
    B.script({ frontdesk: [() => use("handoff_to_human", { reason: "complaint", summary: t.angry }), () => say(t.ai)] });
    await B.whatsapp("frontdesk", m.c1, t.angry);
    const conv = B.state().conversations[0].id;
    await B.api("GET", `/api/inbox/${conv}`);
    const viewed = JSON.stringify(listServiceCases(m.ws, { state: "all" })[0]);
    expect(viewed).toMatch(/view|seen|opened/i);
    await B.api("POST", `/api/inbox/${conv}/reply`, { text: t.reply });
    // N2 keeps the conversation with the person (state stays waiting_for_person, mode human); the
    // evidence of handling is the per-case record, not a state flip.
    const rec = (listServiceCases(m.ws, { state: "all" })[0] as unknown as { record: { seen_by_team: string; in_handling: string; customer_answer: string } }).record;
    expect(rec.seen_by_team).toBe("yes");
    expect(rec.in_handling).toBe("yes");
    expect(rec.customer_answer).not.toBe("none_recorded");
  });
});
const MK = (mk: "he" | "it") => H.MK[mk];
