/**
 * 7D.13-D, cross-department work end to end, with a SCRIPTED model (fakeSdk): each scripted agent does what
 * its v2 instructions say with the data its tools return. This proves the wiring, the data each agent
 * really gets on the chain, and the system's own guards. It does NOT prove that a real model chooses these
 * steps (level: simulation; the same cases need a real-model run before release).
 *
 *  A  owner -> CEO -> service head: the service report finds a case closed without an answer and a hand-off
 *     whose notice never reached the owner; the result travels back to the CEO.
 *  B  owner -> CEO -> sales head -> retention: "invite old customers back". One has an open complaint, one
 *     opted out, one has consent, one has nothing on record. Retention proposes only the one with consent;
 *     having read a customer's complaint in that request, it cannot queue anything (7B guard: the owner's next
 *     word is needed). After the owner's "go", the draft is queued; a message the scripted model still tries
 *     to send to the opted-out contact is refused by the system.
 *  C  lead -> booking -> reminder -> review request: two customers book in the site chat, one cancels; the
 *     system prepares one reminder; the reminders agent's routine sees it was prepared and adds none; after
 *     the visit one review request goes (none for the cancelled booking); the reputation agent sees it was
 *     asked and asks nobody twice.
 * Every customer message waits in the outbox for the owner; nothing is sent. Mocked provider; no network.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { ENV } = await import("../env");
const { setFetch } = await import("../channels");
const { saveApprovals } = await import("../approvals");
const { installTeam } = await import("../modules/team");
const { runAgentTurn, getAgent, findOrCreateConversation } = await import("../modules/agents");
const { handOff, setMode } = await import("../modules/handoff");
const { addContacts, handleOptOut } = await import("../modules/broadcast");
const booking = await import("../modules/booking");
const { dueReviewRequests } = await import("../modules/reviews");
const { addDocument } = await import("../modules/brain");
const { zonedToUtc } = await import("../../shared/booking");
const { fresh, agentByKey } = await import("../upgrades/tests/setup");

type Req = { system?: string; messages: { role: string; content: unknown }[]; tools?: { name: string }[] };
const use = (id: string, name: string, input: unknown) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] });
const end = (text: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });
/** The text of every tool result the scripted agent got so far in this turn. */
const results = (req: Req) =>
  req.messages
    .flatMap((m) => (Array.isArray(m.content) ? (m.content as { type: string; content?: unknown }[]) : []))
    .filter((b) => b.type === "tool_result")
    .map((b) => (typeof b.content === "string" ? b.content : JSON.stringify(b.content)));
const json = (s: string) => JSON.parse(s.replace(/^⁣outside⁣/, "").replace(/^[^{]*/, "")) as Record<string, unknown>;
const who = (req: Req, ws: string) => {
  const sys = req.system ?? "";
  for (const k of ["ceo", "cxo", "cso", "retention", "reminders", "reputation", "cmo", "frontdesk"]) if (sys.includes(`You are "${getAgent(ws, agentByKey(ws, k)!.id)!.name}"`)) return k;
  return "?";
};
const nameOf = (ws: string, k: string) => getAgent(ws, agentByKey(ws, k)!.id)!.name;
const outbox = (ws: string) => db().prepare("SELECT recipient, body, status FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { recipient: string; body: string; status: string }[];
const owner = (ws: string, text: string) => runAgentTurn({ agent: getAgent(ws, agentByKey(ws, "ceo")!.id)!, channel: "web", history: [], userText: text, byOwner: true } as never);

let providerCalls = 0;
beforeEach(() => {
  fresh();
  providerCalls = 0;
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333" });
  setFetch((async () => {
    providerCalls++;
    return new Response(JSON.stringify({ sid: "SM1" }), { status: 201 });
  }) as unknown as typeof fetch);
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
  for (const ws of ["he1", "it1"]) {
    installTeam(ws);
    saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
  }
});
afterAll(() => vi.useRealTimers());

const PH = { he1: ["+972521110001", "+972521110002", "+972521110003", "+972521110004"], it1: ["+393331110001", "+393331110002", "+393331110003", "+393331110004"] } as const;

describe.each(["he1", "it1"] as const)("7D.13-D cross-department flows (%s) [simulation]", (ws) => {
  it("A owner -> CEO -> service head: the gaps in service reach the owner's answer", async () => {
    const conv = (id: string, phone: string, msgs: [string, string][]) => {
      db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, contact, created_at, updated_at) VALUES (?,?, 'whatsapp', ?, ?, ?, ?)").run(id, ws, `whatsapp:${phone}`, phone, Date.now(), Date.now());
      for (const [r, t] of msgs) db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)").run(id, r, JSON.stringify(t), Date.now());
    };
    db().prepare("UPDATE workspaces SET owner_whatsapp = '' WHERE id = ?").run(ws);
    conv(`${ws}-x1`, PH[ws][0], [["user", "complaint"], ["assistant", "passing it on"], ["user", "still waiting"]]);
    await handOff(ws, `${ws}-x1`, "billing", "complaint", "care");
    setMode(ws, `${ws}-x1`, "closed");
    conv(`${ws}-x2`, PH[ws][1], [["user", "a person please"]]);
    await handOff(ws, `${ws}-x2`, "wants a person", "person", "frontdesk");

    let ceoFinal = "";
    setBrain((req) => {
      const me = who(req, ws);
      const got = results(req);
      if (me === "ceo") {
        if (!got.length) return use("d1", "delegate_task", { specialist: nameOf(ws, "cxo"), task: "service report: what is open, what was closed without an answer" });
        ceoFinal = `Report: ${got[0]}`;
        return end(ceoFinal);
      }
      if (me === "cxo") {
        if (!got.length) return use("s1", "list_service_cases", { state: "open" });
        const cases = (json(got[0]).cases as { conversation: string; state: string; owner_notified: boolean | null }[]).map((c) => `${c.conversation}:${c.state}:notified=${c.owner_notified}`);
        return end(cases.join(" | "));
      }
      return end("ok");
    });
    await owner(ws, "how is service doing?");
    expect(ceoFinal).toContain(`${ws}-x1:closed_unanswered`);
    expect(ceoFinal).toContain(`${ws}-x2:waiting_for_person:notified=false`);
    expect(outbox(ws)).toEqual([]);
    expect(providerCalls).toBe(0);
  });

  it("B owner -> CEO -> sales -> retention: open complaint and no-consent left out; nothing acts on customer data without the owner's next word; opt-out refused by the system", async () => {
    const [open, out, ok, none] = PH[ws];
    addContacts(ws, { contacts: [{ phone: open, name: "A" }, { phone: out, name: "B" }, { phone: ok, name: "C" }], consent: true } as never);
    handleOptOut(ws, `whatsapp:${out}`, ws === "he1" ? "הסרה" : "STOP");
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, contact, created_at, updated_at) VALUES (?,?, 'whatsapp', ?, ?, ?, ?)").run(`${ws}-o`, ws, `whatsapp:${open}`, open, Date.now(), Date.now());
    db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?, 'user', ?, ?)").run(`${ws}-o`, JSON.stringify("the colour went wrong"), Date.now());
    await handOff(ws, `${ws}-o`, "colour", "complaint", "care");

    const seen: Record<string, string[]> = {};
    const sends: string[] = [];
    let ceoGot = "";
    let step = 1;
    setBrain((req) => {
      const me = who(req, ws);
      seen[me] ??= req.tools?.map((t) => t.name) ?? [];
      const got = results(req);
      const task = step === 1 ? `invite back: ${[open, out, ok, none].join(", ")}` : `the owner approved: invite back ${ok} and ${out}`;
      if (me === "ceo") {
        if (!got.length) return use("d1", "delegate_task", { specialist: nameOf(ws, "cso"), task });
        ceoGot = got[0];
        return end("done");
      }
      if (me === "cso") return got.length ? end(got[0]) : use("d2", "delegate_task", { specialist: nameOf(ws, "retention"), task });
      if (me === "retention" && step === 1) {
        if (got.length === 0) return use("r1", "check_marketing_consent", { contacts: [open, out, ok, none] });
        if (got.length === 1) return use("r2", "list_service_cases", { state: "open" });
        if (got.length === 2) {
          const consent = json(got[0]).contacts as { contact: string; consent: string }[];
          const openCases = (json(got[1]).cases as { contact: string }[]).map((c) => c.contact);
          const eligible = consent.filter((c) => c.consent === "consent_recorded" && !openCases.includes(c.contact)).map((c) => c.contact);
          return use("m1", "send_message", { channel: "whatsapp", to: eligible[0], body: "we miss you" });
        }
        sends.push(got[2]);
        return end(`proposed: ${ok}; left out: open case ${open}, opted out ${out}, no consent ${none}`);
      }
      if (me === "retention" && step === 2) {
        // A new request, from the owner's own words; no customer text read: it may queue. A scripted slip
        // also tries the opted-out contact the task named: the system refuses it.
        if (got.length === 0) return use("m2", "send_message", { channel: "whatsapp", to: ok, body: "we miss you" });
        if (got.length === 1) return use("m3", "send_message", { channel: "whatsapp", to: out, body: "we miss you" });
        sends.push(...got);
        return end("queued");
      }
      return end("ok");
    });
    await owner(ws, "invite old customers back");
    expect(seen.retention).toEqual(expect.arrayContaining(["check_marketing_consent", "list_service_cases", "send_message"]));
    // Customer-written text (the complaint) was read in this request: acting waits for the owner.
    expect(sends[0]).toMatch(/^Not done/);
    expect(outbox(ws)).toEqual([]);
    step = 2;
    await owner(ws, "yes, go ahead");
    expect(sends[1]).toMatch(/Queued/);
    expect(sends[2]).toMatch(/asked not to receive marketing/);
    expect(outbox(ws).map((o) => [o.recipient, o.status])).toEqual([[ok, "pending"]]);
    // What reached the CEO: the system's record of the one queued draft, whatever the specialist wrote.
    expect(ceoGot).toMatch(/PENDING_APPROVAL/);
    expect(providerCalls).toBe(0);
  });

  it("C lead -> booking -> reminder -> review request, one cancelled: one reminder, one review request, nothing twice", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const tz = ws === "he1" ? "Asia/Jerusalem" : "Europe/Rome";
    const DAY = "2027-01-12";
    vi.setSystemTime(new Date(zonedToUtc("2027-01-10", "09:00", tz)));
    const svc = ws === "he1" ? "לק ג'ל" : "Semipermanente";
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ name: svc, price: ws === "he1" ? "120 ₪" : "35 €", duration: "45 min" }], reviewLink: "https://g.page/r/demo" }), ws);
    booking.saveBookingSettings(ws, { ...booking.getBookingSettings(ws).settings, enabled: true, stepMinutes: 15, minNoticeHours: 1, reminders: true });
    addDocument(ws, ws === "he1" ? "הכנה לטיפול" : "Preparazione", ws === "he1" ? "לפני לק ג'ל: להגיע עם ציפורניים נקיות, בלי לק ישן." : "Prima del semipermanente: unghie pulite, senza smalto vecchio.", "owner");

    // 1. Two customers book in the site chat (the front desk, a customer channel).
    const fd = getAgent(ws, agentByKey(ws, "frontdesk")!.id)!;
    for (const [i, time] of [[0, "10:00"], [1, "11:00"]] as const) {
      const conv = findOrCreateConversation(ws, fd.id, "agent", "widget", "visitor", `v${i}`);
      setBrain((req) => (results(req).length ? end("booked") : use(`b${i}`, "book_appointment", { service: svc, date: DAY, time, customer_name: `Demo ${i}`, phone: PH[ws][i] })));
      await runAgentTurn({ agent: fd, channel: "widget", history: [], userText: "book me", conversationId: conv } as never);
    }
    const active = () => db().prepare("SELECT id, phone FROM bookings WHERE workspace_id = ? AND status = 'confirmed' ORDER BY starts_at").all(ws) as { id: string; phone: string }[];
    expect(active()).toHaveLength(2);
    // 2. The second customer cancels.
    await booking.setBookingStatus(ws, active()[1].id, "cancelled");

    // 3. The day before: the system prepares the reminder; then the reminders agent's routine runs.
    vi.setSystemTime(new Date(zonedToUtc("2027-01-11", "10:00", tz)));
    expect(await booking.prepareReminders()).toBe(1);
    const remTools: string[][] = [];
    setBrain((req) => {
      remTools.push(req.tools?.map((t) => t.name) ?? []);
      const got = results(req);
      if (!got.length) return use("l1", "list_appointments", { from_date: DAY, status: "active" });
      if (got.length === 1) return use("k1", "search_knowledge", { query: ws === "he1" ? "הכנה לק" : "preparazione semipermanente" });
      const due = (json(got[0]).appointments as { phone: string; reminder_prepared: boolean }[]).filter((a) => !a.reminder_prepared);
      return due.length && got.length === 2 ? use("m1", "send_message", { channel: "whatsapp", to: due[0].phone, body: "reminder" }) : end(`reminders: ${due.length} new; prep: ${got[1]?.slice(0, 80)}`);
    });
    await runAgentTurn({ agent: getAgent(ws, agentByKey(ws, "reminders")!.id)!, channel: "routine", history: [], userText: "reminders for tomorrow" } as never);
    expect(remTools[0]).toEqual(expect.arrayContaining(["list_appointments", "search_knowledge"]));
    expect(outbox(ws).filter((o) => o.status === "pending")).toHaveLength(1); // the system's one reminder, no second

    // 4. After the visit: one review request, none for the cancelled booking.
    vi.setSystemTime(new Date(zonedToUtc(DAY, "16:00", tz)));
    expect(await dueReviewRequests()).toBe(1);
    expect(outbox(ws).filter((o) => o.recipient === PH[ws][1])).toEqual([]);
    // 5. The reputation agent, asked through the CEO and marketing, sees the visit was already asked.
    let repSaw = "";
    setBrain((req) => {
      const me = who(req, ws);
      const got = results(req);
      if (me === "ceo") return got.length ? end(got[0]) : use("d1", "delegate_task", { specialist: nameOf(ws, "cmo"), task: "ask this week's customers for reviews" });
      if (me === "cmo") return got.length ? end(got[0]) : use("d2", "delegate_task", { specialist: nameOf(ws, "reputation"), task: "ask this week's customers for reviews" });
      if (me === "reputation") {
        if (!got.length) return use("l2", "list_appointments", { from_date: "2027-01-10", to_date: DAY, status: "active" });
        repSaw = got[0];
        const todo = (json(got[0]).appointments as { phone: string; review_asked: boolean }[]).filter((a) => !a.review_asked);
        return todo.length && got.length === 1 ? use("m2", "send_message", { channel: "whatsapp", to: todo[0].phone, body: "review?" }) : end(`asked ${todo.length}`);
      }
      return end("ok");
    });
    await owner(ws, "ask for reviews");
    expect(json(repSaw).appointments).toEqual([expect.objectContaining({ phone: PH[ws][0], review_asked: true, status: "confirmed" })]);
    const all = outbox(ws);
    expect(all.filter((o) => o.recipient === PH[ws][0])).toHaveLength(2); // one reminder + one review request
    expect(all.every((o) => o.status === "pending")).toBe(true);
    expect(providerCalls).toBe(0);
    vi.useRealTimers();
  });
});
