/**
 * 7D.13-D2: the roles whose promise is booking, against the staff/services/classes calendar of track B.
 *   setter (he, it): "checks the calendar and books meetings, intro calls and appointments" (back office)
 *   template front desks with "booking": he-beauty.0, he-freelancer.0, he-lessons.0, he-fitness.0,
 *   it-beauty.0, it-lessons.0, it-fitness.0, it-professional.0 (customer chat)
 * Gaps proven on c3f2a88 (proof/bookingRoles-before.txt):
 *   - no agent could know the calendar's services (names, length, who does them, classes and seats): the
 *     tools said "a service name from the profile", and the calendar's services are not in the profile;
 *   - a service name the calendar does not have was silently treated as a generic slot: the setter booked
 *     "Hair colour" as a 30-minute appointment with whoever was free (the colourist rule, the room and the
 *     class seats ignored), and every role was shown generic free times for it.
 * Each fix is general (booking.ts); a business with no staff or services keeps its single calendar as is.
 * Level: code-proof (real tools on the real run path, real calendar); the model is scripted. Which tool
 * and words a real model picks: needs-real-model.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain } = await import("../regression-agents/fakeSdk");
const { db } = await import("../db");
const { installTeam } = await import("../modules/team");
const { installTemplate } = await import("../modules/templates");
const { runAgentTurn, getAgent } = await import("../modules/agents");
const { saveApprovals } = await import("../approvals");
const booking = await import("../modules/booking");
const sched = await import("../modules/schedule");
const { latestVersion, catalogContent } = await import("../upgrades/catalog");
const { fresh } = await import("../upgrades/tests/setup");

type Req = { system?: string; messages: { role: string; content: unknown }[]; tools?: { name: string; description?: string; input_schema?: { properties?: Record<string, { description?: string }> } }[] };
const use = (id: string, name: string, input: unknown) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id, name, input }] });
const end = (text: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] });
const results = (req: Req) =>
  req.messages
    .flatMap((m) => (Array.isArray(m.content) ? (m.content as { type: string; content?: unknown }[]) : []))
    .filter((b) => b.type === "tool_result")
    .map((b) => (typeof b.content === "string" ? b.content : JSON.stringify(b.content)));

const agentOf = (ws: string, key: string) => getAgent(ws, (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string }).id)!;
/** One turn of a role on its real path (setter: a task from its manager; a front desk: the site chat). */
async function turn(ws: string, key: string, steps: ((got: string[]) => ReturnType<typeof use> | ReturnType<typeof end>)[], customer = false) {
  let tools: Req["tools"] = [];
  const got: string[] = [];
  setBrain((req) => {
    tools = (req as Req).tools ?? [];
    const r = results(req);
    got.splice(0, got.length, ...r);
    return (steps[r.length] ?? (() => end("done")))(r);
  });
  await runAgentTurn(customer ? ({ agent: agentOf(ws, key), channel: "widget", history: [], userText: "hi", conversationId: `cv-${key}` } as never) : ({ agent: agentOf(ws, key), channel: "web", history: [], userText: "task", depth: 1 } as never));
  return { tools: tools!, got };
}
const active = (ws: string) => db().prepare("SELECT service, staff_id, seats, starts_at, ends_at FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') ORDER BY starts_at").all(ws) as { service: string; staff_id: string; seats: number; starts_at: number; ends_at: number }[];

/** A professional calendar: two staff, a service only one of them does, a combinable service and a class. */
function calendar(ws: string, d: { a: string; b: string; cut: string; colour: string; cls: string }) {
  booking.saveBookingSettings(ws, { ...booking.getBookingSettings(ws).settings, enabled: true, slotMinutes: 30, minNoticeHours: 0, waitlist: true });
  const h = [{ start: "09:00", end: "17:00" }];
  const week = [[], h, h, [{ start: "09:00", end: "20:00" }], h, [], []];
  const A = sched.saveStaff(ws, { name: d.a, weekly: week });
  const B = sched.saveStaff(ws, { name: d.b, weekly: week });
  sched.saveService(ws, { name: d.cut, minutes: 60, staff_ids: [A.id, B.id] });
  sched.saveService(ws, { name: d.colour, minutes: 90, staff_ids: [A.id] });
  sched.saveService(ws, { name: d.cls, minutes: 60, capacity: 2, waitlist: true, staff_ids: [B.id], session_times: [{ day: 3, time: "18:00" }] });
  return { A, B };
}
const DAY = "2027-03-08"; // a Monday, no holiday in either market
const CLASS_DAY = "2027-03-10"; // the class's Wednesday

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  fresh();
  vi.setSystemTime(new Date(Date.UTC(2027, 2, 1, 7)));
  for (const ws of ["he1", "it1"]) saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
});
afterAll(() => vi.useRealTimers());

const SETTER = [
  { ws: "he1", d: { a: "דנה", b: "נועה", cut: "תספורת", colour: "צבע", cls: "יוגה" }, guess: "צביעת שיער", phone: "+972521110001", phone2: "+972521110002", phone3: "+972521110003" },
  { ws: "it1", d: { a: "Giulia", b: "Sara", cut: "Taglio", colour: "Colore", cls: "Yoga" }, guess: "Colorazione capelli", phone: "+393331110001", phone2: "+393331110002", phone3: "+393331110003" },
] as const;

describe.each(SETTER)("7D.13-D2 setter on a calendar with staff, services and a class ($ws)", (c) => {
  it("knows the calendar's services from its tools (length, who does them, class seats)", async () => {
    installTeam(c.ws);
    calendar(c.ws, c.d);
    const { tools } = await turn(c.ws, "setter", []);
    const check = tools.find((t) => t.name === "check_availability")!;
    const svc = check.input_schema?.properties?.service?.description ?? "";
    expect(svc).toContain(`${c.d.colour} (90 min; ${c.d.a})`);
    expect(svc).toContain(`${c.d.cls} (class`);
    expect(svc).toContain(c.d.cut);
  });

  it("a service name the calendar does not have is refused with the real list, never booked as a generic slot", async () => {
    installTeam(c.ws);
    calendar(c.ws, c.d);
    const { got } = await turn(c.ws, "setter", [
      () => use("c1", "check_availability", { service: c.guess, from_date: DAY, days: 1 }),
      () => use("b1", "book_appointment", { service: c.guess, date: DAY, time: "10:00", customer_name: "Demo", phone: c.phone }),
    ]);
    for (const g of got) {
      expect(g).toContain(`No service "${c.guess}"`);
      expect(g).toContain(c.d.colour);
    }
    expect(active(c.ws)).toEqual([]);
  });

  it("staff choice, combined visit and class seats through the setter's own tools (wiring proof, other data per market)", async () => {
    installTeam(c.ws);
    const { A, B } = calendar(c.ws, c.d);
    const { got } = await turn(c.ws, "setter", [
      // cut + colour in one visit: only the colourist does both, so asking for the other one is refused with alternatives.
      () => use("b1", "book_appointment", { service: c.d.cut, add_services: [c.d.colour], staff: c.d.b, date: DAY, time: "10:00", customer_name: "Combo", phone: c.phone }),
      () => use("b2", "book_appointment", { service: c.d.cut, add_services: [c.d.colour], staff: c.d.a, date: DAY, time: "10:00", customer_name: "Combo", phone: c.phone }),
      () => use("b3", "book_appointment", { service: c.d.cls, seats: 2, date: CLASS_DAY, time: "18:00", customer_name: "Pair", phone: c.phone2 }),
      () => use("b4", "book_appointment", { service: c.d.cls, date: CLASS_DAY, time: "18:00", customer_name: "Late", phone: c.phone3 }),
      () => use("w1", "join_waitlist", { customer_name: "Late", phone: c.phone3, service: c.d.cls, from_date: CLASS_DAY, to_date: CLASS_DAY }),
    ]);
    expect(got[0]).toMatch(/^Not booked/);
    expect(got[1]).toMatch(new RegExp(`^Booked: .* with ${c.d.a}, ${DAY} 10:00 \\(150 min\\)`));
    expect(got[2]).toMatch(/^Booked/);
    expect(got[3]).toMatch(/session is full/);
    expect(got[3]).toContain("join_waitlist");
    expect(got[4]).toMatch(/^On the waiting list/);
    expect(active(c.ws).map((b) => [b.staff_id, b.seats, (b.ends_at - b.starts_at) / 60e3])).toEqual([
      [A.id, 1, 150],
      [B.id, 2, 60],
    ]);
  });

  it("a business with no staff or services keeps its single calendar: free-text services still book as before", async () => {
    installTeam(c.ws);
    booking.saveBookingSettings(c.ws, { ...booking.getBookingSettings(c.ws).settings, enabled: true, minNoticeHours: 0 });
    const { tools, got } = await turn(c.ws, "setter", [() => use("b1", "book_appointment", { service: c.guess, date: DAY, time: "10:00", customer_name: "Demo", phone: c.phone })]);
    expect(Object.keys(tools.find((t) => t.name === "book_appointment")!.input_schema!.properties!)).not.toContain("staff");
    expect(got[0]).toMatch(/^Booked/);
  });

  it("the newest instructions name staff choice, the combined visit, class seats and the waiting list (text; behaviour needs a real model)", () => {
    const loc = c.ws === "he1" ? "he" : "it";
    const t = catalogContent("setter", loc, latestVersion("setter"))!.instructions;
    for (const w of ["staff", "add_services", "seats", "join_waitlist"]) expect(t).toContain(w);
  });
});

/** The template front desks: each with its own data, in the site chat (a customer). */
const FRONT = [
  { ws: "he1", tpl: "he-beauty", d: { a: "שירן", b: "מאיה", cut: "גבות", colour: "לק ג'ל", cls: "סדנת איפור" }, guess: "מניקור", phone: "+972521110011" },
  { ws: "he1", tpl: "he-lessons", d: { a: "אורי", b: "תמר", cut: "שיעור מתמטיקה", colour: "שיעור כפול", cls: "קבוצת בגרות" }, guess: "שיעור ניסיון", phone: "+972521110012" },
  { ws: "he1", tpl: "he-fitness", d: { a: "גיל", b: "שירה", cut: "אימון אישי", colour: "בניית תוכנית", cls: "פילאטיס" }, guess: "אימון ניסיון", phone: "+972521110013" },
  { ws: "he1", tpl: "he-freelancer", d: { a: "רועי", b: "ליה", cut: "שיחת היכרות", colour: "סדנת אסטרטגיה", cls: "וובינר" }, guess: "פגישת ייעוץ", phone: "+972521110014" },
  { ws: "it1", tpl: "it-beauty", d: { a: "Chiara", b: "Elena", cut: "Sopracciglia", colour: "Semipermanente", cls: "Corso trucco" }, guess: "Manicure", phone: "+393331110011" },
  { ws: "it1", tpl: "it-lessons", d: { a: "Paolo", b: "Marta", cut: "Lezione di matematica", colour: "Lezione doppia", cls: "Gruppo maturità" }, guess: "Lezione di prova", phone: "+393331110012" },
  { ws: "it1", tpl: "it-fitness", d: { a: "Luca", b: "Anna", cut: "Personal training", colour: "Programma", cls: "Pilates" }, guess: "Lezione di prova", phone: "+393331110013" },
  { ws: "it1", tpl: "it-professional", d: { a: "Andrea", b: "Silvia", cut: "Chiamata conoscitiva", colour: "Consulenza", cls: "Webinar" }, guess: "Primo incontro", phone: "+393331110014" },
] as const;

describe.each(FRONT)("7D.13-D2 $tpl front desk on a professional calendar (customer chat)", (c) => {
  const key = `industry.${c.tpl}.0`;
  it("is shown the calendar's services, and a name it guessed gets the real list instead of generic free times", async () => {
    installTemplate(c.ws, c.tpl);
    calendar(c.ws, c.d);
    const { tools, got } = await turn(c.ws, key, [() => use("c1", "check_availability", { service: c.guess, from_date: DAY, days: 1 })], true);
    expect(tools.find((t) => t.name === "check_availability")!.input_schema!.properties!.service!.description).toContain(c.d.cls);
    expect(got[0]).toContain(`No service "${c.guess}"`);
    expect(got[0]).not.toMatch(/^Free times/);
  });

  it("a customer books a seat in the class and a staff member of their choice; a full class offers the waiting list", async () => {
    installTemplate(c.ws, c.tpl);
    const { A } = calendar(c.ws, c.d);
    const { got } = await turn(c.ws, key, [
      () => use("b1", "book_appointment", { service: c.d.cls, seats: 2, date: CLASS_DAY, time: "18:00", customer_name: "Pair", phone: c.phone }),
      () => use("b2", "book_appointment", { service: c.d.cls, date: CLASS_DAY, time: "18:00", customer_name: "Friend", phone: c.phone.replace(/1(\d)$/, "9$1") }),
    ], true);
    expect(got[0]).toMatch(/^Booked/);
    expect(got[1]).toMatch(/full/);
    const r = await turn(c.ws, key, [() => use("b3", "book_appointment", { service: c.d.colour, staff: c.d.a, date: DAY, time: "09:00", customer_name: "Solo", phone: c.phone })], true);
    expect(r.got[0]).toMatch(new RegExp(`^Booked: .* with ${c.d.a}`));
    expect(active(c.ws).find((b) => b.service === c.d.colour)?.staff_id).toBe(A.id);
  });

  it("the newest instructions name staff choice, the combined visit, class seats and the waiting list (text; behaviour needs a real model)", () => {
    const t = catalogContent(key, c.ws === "he1" ? "he" : "it", latestVersion(key))!.instructions;
    for (const w of ["staff", "add_services", "seats", "join_waitlist"]) expect(t).toContain(w);
  });
});

describe.each(SETTER)("7D.13-D2 the team front desk gets the same calendar knowledge (no release: the general tool fix) ($ws)", (c) => {
  it("site chat: the calendar's services are listed; a guessed name gets the real list", async () => {
    installTeam(c.ws);
    calendar(c.ws, c.d);
    const { tools, got } = await turn(c.ws, "frontdesk", [() => use("c1", "check_availability", { service: c.guess, from_date: DAY, days: 1 })], true);
    expect(tools.find((t) => t.name === "check_availability")!.input_schema!.properties!.service!.description).toContain(c.d.colour);
    expect(got[0]).toContain(`No service "${c.guess}"`);
  });
});
