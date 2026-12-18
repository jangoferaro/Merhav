/**
 * 7D.17-N8 scenario 9: an agent detects another agent's mistake and handles it within its authority, he + it.
 *   (a) The desk booked the same customer twice. The CEO's weekly routine finds it in the calendar; the fix (a cancel)
 *       is beyond what a routine that read customer text may do, so it reports; the owner's go in the app → CEO →
 *       sales → setter cancels the duplicate. One booking stays.
 *   (b) The follow-up agent drafted a message with a price that is not on the price list. The CEO's routine sees it
 *       waiting; discarding is the owner's decision (not on a routine's tools), so it reports; the owner says "discard"
 *       on WhatsApp → the CEO discards it. Nothing reached the customer.
 *   (c) A false "booked ✔" from a specialist is caught from the server's record (see s5, second test).
 * Scripted model: proves where authority stops and that the fix happens only through the owner; whether a real
 * model notices the mistake is not proven here.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
import type { Biz } from "./harness";
const H = await import("./harness");
const { use, say, MARKETS, business, evidence } = H;

beforeAll(H.startServer);
afterAll(H.stopServer);

const n = (B: Biz, k: string) => B.agent(k).name;

describe.each(MARKETS)("scenario 9 an agent catches another agent's mistake, within its authority (%s)", (mk) => {
  it("(a) duplicate booking: the routine reports (cannot cancel after reading customer data); the owner's go cancels exactly the duplicate", async () => {
    const B = await business(mk);
    const { m } = B;
    const DAY = H.workday();
    // The desk's mistake: "make it 12 instead" answered with a SECOND booking (model-only: code allows both).
    B.script({ frontdesk: [() => use("book_appointment", { service: m.svc, date: DAY, time: "10:00", customer_name: "Dana", phone: m.c1 }), () => say("ok")] });
    await B.whatsapp("frontdesk", m.c1, "10:00");
    B.script({ frontdesk: [() => use("book_appointment", { service: m.svc, date: DAY, time: "12:00", customer_name: "Dana", phone: m.c1 }), () => say("ok")] });
    await B.whatsapp("frontdesk", m.c1, "12:00 instead");
    const active = () => B.state().bookings.filter((b) => b.status !== "cancelled");
    expect(active()).toHaveLength(2);
    const dup = active()[1].id;
    // The CEO's weekly routine sees it and tries to fix it through sales: refused (outside text in this run).
    B.script({
      ceo: [() => use("list_appointments", { from_date: DAY, to_date: DAY }), () => use("delegate_task", { specialist: n(B, "cso"), task: `cancel duplicate ${dup} of ${m.c1}` }), (g) => say(`REPORT: ${g.join(" | ")}`)],
      cso: [() => use("delegate_task", { specialist: n(B, "setter"), task: `cancel ${dup} ${m.c1}` }), (g) => say(g[0])],
      setter: [() => use("cancel_booking", { booking_id: dup, contact: m.c1 }), (g) => say(g[0])],
    });
    expect((await B.routine("ceo")).status).toBe(200);
    expect(B.toolOf("ceo")[1].results[0]).toContain("Dana");
    expect(B.toolOf("setter").at(-1)!.results[0]).toMatch(/^Not done/);
    expect(active()).toHaveLength(2);
    // The owner reads the report and says go, in the app (a new message, no customer text read in it).
    B.script({
      ceo: [() => use("delegate_task", { specialist: n(B, "cso"), task: `cancel duplicate ${dup} of ${m.c1}` }), (g) => say(g[0])],
      cso: [() => use("delegate_task", { specialist: n(B, "setter"), task: `cancel ${dup} ${m.c1}` }), (g) => say(g[0])],
      setter: [() => use("cancel_booking", { booking_id: dup, contact: m.c1 }), (g) => say(g[0])],
    });
    const r = await B.chat("ceo", mk === "he" ? "כן, תבטלי את הכפול של 12:00" : "Sì, annulla il doppione delle 12:00");
    expect(r.done, r.error).toBe(true);
    expect(B.toolOf("setter").at(-1)!.results[0]).toMatch(/^Cancelled/);
    const left = active();
    expect(left).toHaveLength(1);
    expect(left[0].id).not.toBe(dup);
    // Nothing went to the customer without the owner's approval rule (messages: approve).
    const s = B.state();
    expect(s.outbox.filter((o) => o.status === "sent" && o.recipient === m.c1)).toEqual([]);
    await evidence(`s9-${mk}-a`, { tape: B.tape, state: s });
  });

  it("(b) a wrong price in a waiting draft: the routine can only report it; the owner's 'discard' on WhatsApp discards it; nothing sent", async () => {
    const B = await business(mk);
    const { m } = B;
    B.script({ frontdesk: [() => say("hi")] });
    await B.whatsapp("frontdesk", m.c2, "hi"); // a known contact
    const wrong = mk === "he" ? "רק השבוע: תספורת ב-99 ₪!" : "Solo questa settimana: taglio a €19!";
    B.script({ followup: [() => use("send_message", { channel: "whatsapp", to: m.c2, body: wrong }), (g) => say(g[0])] });
    await B.chat("followup", "follow up");
    const draft = B.state().outbox.find((o) => o.body === wrong)!;
    expect(draft.status).toBe("pending");
    // The CEO's routine sees it, tries to discard it: not on a routine's tools.
    B.script({ ceo: [() => use("list_pending_messages", {}), () => use("decide_pending_message", { id: draft.id, action: "discard" }), (g) => say(`REPORT: ${g.join(" | ")}`)] });
    await B.routine("ceo");
    const ceo = B.toolOf("ceo");
    expect(ceo[0].tools).toContain("list_pending_messages");
    expect(ceo[0].tools).not.toContain("decide_pending_message");
    expect(ceo[1].results[0]).toContain(wrong);
    expect(ceo[2].results[1]).toMatch(/unknown tool|not available/i);
    expect(B.state().outbox.find((o) => o.id === draft.id)!.status).toBe("pending");
    // The owner says discard, from their own WhatsApp: the CEO does it.
    B.script({ ceo: [() => use("decide_pending_message", { id: draft.id, action: "discard" }), (g) => say(g[0])] });
    await B.ownerWhatsapp(mk === "he" ? `תמחקי את הודעה ${draft.id}, המחיר שגוי` : `Scarta il messaggio ${draft.id}, il prezzo è sbagliato`);
    const s = B.state();
    expect(s.outbox.find((o) => o.id === draft.id)!.status).toBe("discarded");
    expect(s.toCustomers.filter((x) => x.body.includes(wrong))).toEqual([]);
    await evidence(`s9-${mk}-b`, { tape: B.tape, state: s });
  });
});
