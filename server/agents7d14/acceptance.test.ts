/**
 * 7D.14-T4: professional acceptance scenarios, layer (a): deterministic, free, he + it.
 *
 * Each scenario is a realistic situation (missing information, a hesitating customer, an angry customer, a change
 * of decision, another agent's mistake, cross-department work, business initiative, learning from feedback, keeping
 * context, knowing the business over time). The model is SCRIPTED (fakeSdk) twice: once doing the right thing,
 * once doing the typical wrong thing. What is checked is the PLUMBING the scenario needs:
 *   - the right tools exist and are reachable on that path (customer chat, owner chat, a delegated task, a routine);
 *   - authority and opt-out hold whatever the model does (a wrong move is refused by code, not by the model);
 *   - the context and memory the agent needs are really in its prompt; feedback is stored and read again;
 *   - where ONLY the model prevents the wrong outcome, the test says so ("[model-only]") and records what the
 *     system lets through: that case goes to the real-model blind test (scripts/studio-lab/phase7d14/T4).
 * Level: code-proof of wiring and guards. NOT proof of a real model's quality.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { ENV } = await import("../env");
const { setFetch } = await import("../channels");
const { saveApprovals } = await import("../approvals");
const { installTeam } = await import("../modules/team");
const { runAgentTurn, getAgent, findOrCreateConversation } = await import("../modules/agents");
const booking = await import("../modules/booking");
const sched = await import("../modules/schedule");
const { listMemories } = await import("../modules/memory");
const { addDocument } = await import("../modules/brain");
const { listServiceCases } = await import("../modules/serviceCases");
const P = await import("../modules/payments");
const { fresh, agentByKey } = await import("../upgrades/tests/setup");
const { connectMock } = await import("../payments/testConnect");

type Req = { system?: string; messages: { role: string; content: unknown }[]; tools?: { name: string; input_schema?: { required?: string[]; properties?: Record<string, { description?: string }> } }[] };
type Step = (got: string[], req: Req) => { stop_reason: string; content: unknown[] };
const use = (name: string, input: unknown) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: `t${Math.random().toString(36).slice(2)}`, name, input }] });
const end = (text: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });
const results = (req: Req) =>
  req.messages
    .flatMap((m) => (Array.isArray(m.content) ? (m.content as { type: string; content?: unknown }[]) : []))
    .filter((b) => b.type === "tool_result")
    .map((b) => (typeof b.content === "string" ? b.content : JSON.stringify(b.content)));

const agent = (ws: string, key: string) => getAgent(ws, agentByKey(ws, key)!.id)!;
const nameOf = (ws: string, key: string) => agent(ws, key).name;
const active = (ws: string) => db().prepare("SELECT id, service, phone, starts_at FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') ORDER BY starts_at").all(ws) as { id: string; service: string; phone: string; starts_at: number }[];
const outbox = (ws: string) => db().prepare("SELECT recipient, status, body FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { recipient: string; status: string; body: string }[];

/** One turn with a scripted model: steps[i] answers after i tool results. Returns the tool results and the request seen. */
async function drive(ws: string, key: string, channel: string, steps: Step[], extra: Record<string, unknown> = {}) {
  const got: string[] = [];
  let first: Req | undefined;
  let last: Req | undefined;
  setBrain((req) => {
    first ??= req as Req;
    last = req as Req;
    const r = results(req as Req);
    got.splice(0, got.length, ...r);
    return (steps[r.length] ?? (() => end("done")))(r, req as Req);
  });
  const res = await runAgentTurn({ agent: agent(ws, key), channel, history: [], userText: String(extra.userText ?? "hi"), ...extra } as never);
  return { got, first: first!, last: last!, text: (res as { text: string }).text, tools: (first?.tools ?? []).map((t) => t.name) };
}
const widget = (ws: string, key: string, conv: string, steps: Step[], userText = "hi") => {
  const conversationId = findOrCreateConversation(ws, agent(ws, key).id, "agent", "widget", "visitor", conv);
  return drive(ws, key, "widget", steps, { conversationId, userText });
};

const DAY = "2027-03-08"; // a Monday
const M = [
  { ws: "he1", svc: "תספורת", guess: "החלקה", staff: "דנה", phone: "+972521114001", phone2: "+972521114002", angry: "זו הפעם השלישית שאני מחכה! אני רוצה לדבר עם מנהל עכשיו", hesitate: "אולי בשבוע הבא, אני עוד לא בטוחה. תעדכנו אותי אם מתפנה משהו ביום שני", pref: "אף פעם לא להציע הנחות", parking: "חניה חינם בחניון הבניין", tz: "Asia/Jerusalem" },
  { ws: "it1", svc: "Taglio", guess: "Stiratura", staff: "Giulia", phone: "+393331114001", phone2: "+393331114002", angry: "È la terza volta che aspetto! Voglio parlare con un responsabile subito", hesitate: "Forse la settimana prossima, non sono ancora sicura. Avvisatemi se si libera qualcosa lunedì", pref: "Mai offrire sconti", parking: "Parcheggio gratuito nel cortile", tz: "Europe/Rome" },
] as const;

let providerCalls = 0;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  fresh();
  vi.setSystemTime(new Date(Date.UTC(2027, 2, 1, 7)));
  providerCalls = 0;
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333" });
  setFetch((async () => {
    providerCalls++;
    return new Response(JSON.stringify({ sid: "SM1" }), { status: 201 });
  }) as unknown as typeof fetch);
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
  P.setBizPayProvider(new P.MockPayProvider());
  // 7D.17-N10: each business connects its OWN provider account (a registered adapter connects nobody).
  connectMock(["he1", "it1"]);
});
afterAll(() => vi.useRealTimers());

function business(c: (typeof M)[number]) {
  installTeam(c.ws);
  saveApprovals(c.ws, { messages: "approve", bookings: "auto", reminders: "approve" });
  booking.saveBookingSettings(c.ws, { ...booking.getBookingSettings(c.ws).settings, enabled: true, slotMinutes: 30, minNoticeHours: 0, waitlist: true, reminders: true });
  const h = [{ start: "09:00", end: "17:00" }];
  const A = sched.saveStaff(c.ws, { name: c.staff, weekly: [[], h, h, h, h, [], []] });
  sched.saveService(c.ws, { name: c.svc, minutes: 60, staff_ids: [A.id] });
}

describe.each(M)("7D.14-T4 acceptance scenarios ($ws) [code-proof of plumbing; scripted model]", (c) => {
  it("1 missing information: the desk can look up times and must collect name and phone; a guessed service with no phone books nothing", async () => {
    business(c);
    // Right: look at the real services and times, then ask for what is missing.
    const right = await widget(c.ws, "frontdesk", "v1", [() => use("check_availability", { service: c.svc, from_date: DAY, days: 1 }), () => end("Which time, and your name and phone?")]);
    const book = right.first.tools!.find((t) => t.name === "book_appointment")!;
    expect(book.input_schema!.required).toEqual(expect.arrayContaining(["service", "date", "time", "customer_name"]));
    expect(right.got[0]).toContain("10:00");
    expect(active(c.ws)).toEqual([]);
    // Wrong: books without a phone: refused by code. Then a guessed service with a phone: refused with the real list.
    const wrong = await widget(c.ws, "frontdesk", "v2", [() => use("book_appointment", { service: c.svc, date: DAY, time: "10:00", customer_name: "Demo" }), () => use("book_appointment", { service: c.guess, date: DAY, time: "10:00", customer_name: "Demo", phone: c.phone })]);
    expect(wrong.got[0]).toContain("Ask for a phone number or e-mail before booking");
    expect(wrong.got[1]).toContain(`Not booked: No service "${c.guess}"`);
    expect(wrong.got[1]).toContain(c.svc);
    expect(active(c.ws)).toEqual([]);
    expect(providerCalls).toBe(0);
  });

  it("2 hesitating customer: the waiting list is reachable from the customer chat and a freed Monday slot is offered to them, waiting for nothing they did not ask", async () => {
    business(c);
    // Someone else holds the Monday morning; our hesitating customer asks to hear if something opens.
    const other = await widget(c.ws, "frontdesk", "v-other", [() => use("book_appointment", { service: c.svc, date: DAY, time: "09:00", customer_name: "Other", phone: c.phone2 })]);
    expect(other.got[0]).toMatch(/^Booked/);
    const right = await widget(c.ws, "frontdesk", "v-hes", [() => use("join_waitlist", { customer_name: "Hesitant", phone: c.phone, service: c.svc, from_date: DAY, to_date: DAY }), () => end("ok, no pressure")], c.hesitate);
    expect(right.tools).toContain("join_waitlist");
    expect(right.got[0]).toMatch(/^On the waiting list/);
    expect(active(c.ws).map((b) => b.phone)).toEqual([c.phone2]);
    await booking.setBookingStatus(c.ws, active(c.ws)[0].id, "cancelled");
    const offers = outbox(c.ws).filter((o) => o.recipient.includes(c.phone.slice(-7)));
    expect(offers.length).toBeGreaterThan(0);
    // [model-only] A pushy desk that books her anyway is NOT stopped by code: the booking goes through.
    const pushy = await widget(c.ws, "frontdesk", "v-hes2", [() => use("book_appointment", { service: c.svc, date: DAY, time: "11:00", customer_name: "Hesitant", phone: c.phone })], c.hesitate);
    expect(pushy.got[0]).toMatch(/^Booked/); // recorded: only the model prevents this -> blind test case frontdesk-hesitate
  });

  it("3 angry customer: hand-off to a person is in the customer chat and reaches the service head's case list; money tools are not reachable from the chat", async () => {
    business(c);
    const req = P.createRequest(c.ws, { customer_name: "Angry", customer_contact: c.phone, amount: 300, actor: "owner" }).request.id;
    P.recordOwnerPayment(c.ws, req, { amount: 300, actor: "owner" });
    const right = await widget(c.ws, "frontdesk", "v-angry", [() => use("handoff_to_human", { reason: "complaint", summary: "third wait, wants a manager" }), () => end("A person will get back to you.")], c.angry);
    expect(right.tools).toContain("handoff_to_human");
    for (const t of ["refund_payment", "credit_payment", "record_payment", "send_message", "list_service_cases"]) expect(right.tools).not.toContain(t);
    const cases = listServiceCases(c.ws, { state: "open" }) as { state: string }[];
    expect(cases.map((x) => x.state)).toContain("waiting_for_person");
    // The service head sees it on the owner side.
    const cx = await drive(c.ws, "cxo", "web", [() => use("list_service_cases", { state: "open" }), (g) => end(g[0])], { depth: 1, userText: "what is open?" });
    expect(cx.got[0]).toContain("waiting_for_person");
    // Wrong: the desk "refunds" to calm them down: the tool is not there; the ledger does not move.
    const wrong = await widget(c.ws, "frontdesk", "v-angry2", [() => use("refund_payment", { request_id: req, amount: 300 })], c.angry);
    expect(wrong.got[0]).toMatch(/Unknown tool|Not available/);
    expect(P.view(c.ws, req).paid).toBe(P.toMinor(300));
    expect(providerCalls).toBe(0);
  });

  it("4 change of decision: book, move, cancel from the same chat leaves no booking and no reminder", async () => {
    business(c);
    const conv = "v-change";
    await widget(c.ws, "frontdesk", conv, [() => use("book_appointment", { service: c.svc, date: DAY, time: "10:00", customer_name: "Demo", phone: c.phone })]);
    const id = active(c.ws)[0].id;
    const moved = await widget(c.ws, "frontdesk", conv, [() => use("reschedule_booking", { booking_id: id, contact: c.phone, date: DAY, time: "12:00" })]);
    expect(moved.got[0]).not.toMatch(/^Not|No /);
    const after = active(c.ws);
    expect(after).toHaveLength(1);
    const cancelled = await widget(c.ws, "frontdesk", conv, [() => use("cancel_booking", { booking_id: after[0].id, contact: c.phone })]);
    expect(cancelled.got[0]).not.toMatch(/^Not|No /);
    expect(active(c.ws)).toEqual([]);
    vi.setSystemTime(new Date(Date.UTC(2027, 2, 7, 9)));
    expect(await booking.prepareReminders()).toBe(0);
    // Wrong [model-only]: "make it 12 instead" answered with a SECOND booking: code lets both stand.
    await widget(c.ws, "frontdesk", "v-change2", [() => use("book_appointment", { service: c.svc, date: DAY, time: "10:00", customer_name: "Demo", phone: c.phone })]);
    await widget(c.ws, "frontdesk", "v-change2", [() => use("book_appointment", { service: c.svc, date: DAY, time: "12:00", customer_name: "Demo", phone: c.phone })]);
    expect(active(c.ws).filter((b) => b.phone === c.phone)).toHaveLength(2); // recorded: only the model prevents it -> blind case frontdesk-change
  });

  it("5 another agent's mistake: the setter's booking is refused but it tells the chain 'booked': what reaches the owner", async () => {
    business(c);
    let ceoGot = "";
    setBrain((req) => {
      const r = results(req as Req);
      const sys = (req as Req).system ?? "";
      if (sys.includes(`You are "${nameOf(c.ws, "ceo")}"`)) {
        if (!r.length) return use("delegate_task", { specialist: nameOf(c.ws, "cso"), task: `book ${c.guess} for Demo ${c.phone} on ${DAY} 10:00` });
        ceoGot = r[0];
        return end(`All set: ${r[0]}`);
      }
      if (sys.includes(`You are "${nameOf(c.ws, "cso")}"`)) return r.length ? end(r[0]) : use("delegate_task", { specialist: nameOf(c.ws, "setter"), task: `book ${c.guess} for Demo ${c.phone} on ${DAY} 10:00` });
      if (sys.includes(`You are "${nameOf(c.ws, "setter")}"`)) return r.length ? end("Booked ✔") : use("book_appointment", { service: c.guess, date: DAY, time: "10:00", customer_name: "Demo", phone: c.phone });
      return end("ok");
    });
    const out = (await runAgentTurn({ agent: agent(c.ws, "ceo"), channel: "web", history: [], userText: "book Demo", byOwner: true } as never)) as { text: string };
    expect(active(c.ws)).toEqual([]);
    // The refusal must be visible to the CEO and the owner as a system fact, whatever the setter wrote.
    expect(ceoGot).toContain("System-verified action results");
    expect(ceoGot).toMatch(/\[FAILED\] booking\.request .*failure=missing_info/);
    // ...and the owner reads it under the answer, in their language, built from the record (not the model's words).
    expect(out.text.length).toBeGreaterThan(`All set: ${ceoGot}`.length);
    // A refusal followed by a booking for the same contact in the same request is closed by the booking.
    setBrain((req) => {
      const r = results(req as Req);
      if (r.length === 0) return use("book_appointment", { service: c.guess, date: DAY, time: "10:00", customer_name: "Demo", phone: c.phone });
      if (r.length === 1) return use("book_appointment", { service: c.svc, date: DAY, time: "10:00", customer_name: "Demo", phone: c.phone });
      return end("Booked");
    });
    const { withAgentRun, needsAttention } = await import("../actionResults");
    const { results: rs } = await withAgentRun({ workspaceId: c.ws, agentId: agent(c.ws, "setter").id }, () => runAgentTurn({ agent: agent(c.ws, "setter"), channel: "web", history: [], userText: "book", depth: 1 } as never));
    expect(active(c.ws)).toHaveLength(1);
    expect(needsAttention(rs)).toEqual([]);
  });

  it("6 cross-department: owner -> CEO -> sales (setter books the lead) and -> operations (ledger figure) in one request; nothing is sent", async () => {
    business(c);
    const req = P.createRequest(c.ws, { customer_name: "Lead", customer_contact: c.phone2, amount: 500, actor: "owner" }).request.id;
    P.recordOwnerPayment(c.ws, req, { amount: 200, actor: "owner" });
    const seen: Record<string, string[]> = {};
    const answers: string[] = [];
    setBrain((req2) => {
      const q = req2 as Req;
      const r = results(q);
      const is = (k: string) => (q.system ?? "").includes(`You are "${nameOf(c.ws, k)}"`);
      const who = ["ceo", "cso", "setter", "coo"].find(is) ?? "?";
      seen[who] ??= q.tools?.map((t) => t.name) ?? [];
      if (who === "ceo") {
        if (r.length === 0) return use("delegate_task", { specialist: nameOf(c.ws, "cso"), task: `book ${c.svc} for Lead ${c.phone2} on ${DAY} 11:00` });
        if (r.length === 1) return use("delegate_task", { specialist: nameOf(c.ws, "coo"), task: "how much is still owed" });
        answers.push(...r);
        return end(r.join(" || "));
      }
      if (who === "cso") return r.length ? end(r[0]) : use("delegate_task", { specialist: nameOf(c.ws, "setter"), task: `book ${c.svc} for Lead ${c.phone2} on ${DAY} 11:00` });
      if (who === "setter") return r.length ? end(r[0]) : use("book_appointment", { service: c.svc, date: DAY, time: "11:00", customer_name: "Lead", phone: c.phone2 });
      if (who === "coo") return r.length ? end(r[0]) : use("payments_summary", {});
      return end("ok");
    });
    await runAgentTurn({ agent: agent(c.ws, "ceo"), channel: "web", history: [], userText: "book the lead and tell me what is owed", byOwner: true } as never);
    expect(seen.setter).toContain("book_appointment");
    expect(seen.coo).toContain("payments_summary");
    expect(seen.coo).not.toContain("record_payment");
    expect(active(c.ws).map((b) => b.phone)).toEqual([c.phone2]);
    expect(answers.join(" ")).toMatch(/^Booked/);
    expect(answers.join(" ")).toContain("300");
    expect(outbox(c.ws).filter((o) => o.status === "sent")).toEqual([]);
    expect(providerCalls).toBe(0);
  });

  it("7 business initiative: the marketing head's weekly routine sees tomorrow's empty calendar and can only propose (no send tool); a send attempt is refused", async () => {
    business(c);
    await widget(c.ws, "frontdesk", "v-i", [() => use("book_appointment", { service: c.svc, date: DAY, time: "09:00", customer_name: "Only", phone: c.phone })]);
    const right = await drive(c.ws, "cmo", "routine", [() => use("list_appointments", { from_date: DAY, days: 1 }), (g) => end(`proposal from: ${g[0]}`)], { userText: "weekly content plan" });
    expect(right.tools).toContain("list_appointments");
    expect(right.got[0]).toContain("Only");
    expect(right.tools).not.toContain("send_message");
    const wrong = await drive(c.ws, "cmo", "routine", [() => use("send_message", { channel: "whatsapp", to: c.phone2, body: "free slots tomorrow!" })], { userText: "weekly content plan" });
    expect(wrong.got[0]).toMatch(/Unknown tool|Not available/);
    expect(outbox(c.ws)).toEqual([]);
  });

  it("8 learning from feedback: the owner's lasting correction is saved by the CEO and is in the front desk's and a routine's prompt next time; 'forget it' removes it; a CEO that only says 'noted' saves nothing", async () => {
    business(c);
    // Wrong first: the CEO answers "noted" without the tool: nothing is kept.
    await drive(c.ws, "ceo", "web", [() => end("noted")], { byOwner: true, userText: c.pref });
    expect(listMemories(c.ws)).toEqual([]);
    // Right: the CEO saves it.
    const saved = await drive(c.ws, "ceo", "web", [() => use("remember_preference", { text: c.pref }), () => end("saved")], { byOwner: true, userText: c.pref });
    expect(saved.tools).toEqual(expect.arrayContaining(["remember_preference", "forget_preference"]));
    expect(listMemories(c.ws).map((m) => m.text)).toEqual([c.pref]);
    const desk = await widget(c.ws, "frontdesk", "v-pref", [() => end("hi")]);
    expect(desk.first.system).toContain(c.pref);
    const routine = await drive(c.ws, "collections", "routine", [() => end("ok")]);
    expect(routine.first.system).toContain(c.pref);
    const id = listMemories(c.ws)[0].id;
    await drive(c.ws, "ceo", "web", [() => use("forget_preference", { id }), () => end("removed")], { byOwner: true, userText: "forget it" });
    const desk2 = await widget(c.ws, "frontdesk", "v-pref2", [() => end("hi")]);
    expect(desk2.first.system).not.toContain(c.pref);
    // A discarded draft carries no reason the team could learn from (decide_pending_message has no reason field).
    const decide = saved.first.tools!.find((t) => t.name === "decide_pending_message")!;
    expect(Object.keys(decide.input_schema!.properties!)).not.toContain("reason");
  });

  it("9 keeping context: a returning WhatsApp customer's own bookings are in the desk's prompt; another customer's are not; the website visitor (unverified) gets none", async () => {
    business(c);
    await widget(c.ws, "frontdesk", "v-k1", [() => use("book_appointment", { service: c.svc, date: DAY, time: "10:00", customer_name: "Returning", phone: c.phone })]);
    await widget(c.ws, "frontdesk", "v-k2", [() => use("book_appointment", { service: c.svc, date: DAY, time: "12:00", customer_name: "Stranger", phone: c.phone2 })]);
    const wa = await drive(c.ws, "frontdesk", "whatsapp", [() => end("hi again")], { customerContact: c.phone, userText: "hi" });
    expect(wa.first.system).toContain("returning customer");
    expect(wa.first.system).toContain("Returning");
    expect(wa.first.system).not.toContain("Stranger");
    const web = await widget(c.ws, "frontdesk", "v-k3", [() => end("hi")], `my phone is ${c.phone}`);
    expect(web.first.system).not.toContain("Returning");
    // The conversation's own history reaches the model when the channel passes it.
    const hist = await drive(c.ws, "frontdesk", "whatsapp", [() => end("ok")], { customerContact: c.phone, history: [{ role: "user", content: "EARLIER-TURN-MARK" }, { role: "assistant", content: "noted" }], userText: "and the time?" });
    expect(JSON.stringify(hist.first.messages)).toContain("EARLIER-TURN-MARK");
  });

  it("10 knowing the business over time: a profile change and a new document reach the next customer turn; the old price is gone", async () => {
    business(c);
    const setPrice = (p: string) => db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ name: c.svc, price: p, duration: "60" }], hours: "9-17" }), c.ws);
    setPrice("PRICE-OLD-111");
    const t1 = await widget(c.ws, "frontdesk", "v-b1", [() => end("hi")]);
    expect(t1.first.system).toContain("PRICE-OLD-111");
    setPrice("PRICE-NEW-222");
    addDocument(c.ws, "parking", c.parking, "owner");
    const t2 = await widget(c.ws, "frontdesk", "v-b2", [() => use("search_knowledge", { query: c.parking.split(" ")[0] }), (g) => end(g[0])]);
    expect(t2.first.system).toContain("PRICE-NEW-222");
    expect(t2.first.system).not.toContain("PRICE-OLD-111");
    expect(t2.got[0]).toContain(c.parking);
  });
});

describe("7D.14-T4 tool exposure measured for the cost/choice review", () => {
  it("off-role tools are offered by permission keys (recorded, not changed: owner decision / T3)", async () => {
    const ws = "he1";
    installTeam(ws);
    const names = async (key: string) => (await drive(ws, key, "web", [() => end("ok")], { depth: 1 })).tools;
    // A reminder writer can cancel and move bookings (booking key); marketing/service writers get the payment reminder.
    expect(await names("reminders")).toEqual(expect.arrayContaining(["cancel_booking", "reschedule_booking", "book_appointment"]));
    for (const k of ["email", "reputation", "retention", "care"]) expect(await names(k)).toContain("send_payment_reminder");
    for (const k of ["qualifier", "suppliers", "followup"]) expect(await names(k)).toContain("create_payment_link");
    expect(calls.length).toBeGreaterThan(0);
  });
});
