/**
 * 7D.13-B: the professional booking engine (staff, services, rooms, time off, group sessions, combined
 * visits, time zones), through the real booking code and the real agent tools. Mock clock, mocked
 * WhatsApp provider; no network. Evidence to docs/agents-audit/7d13/B/evidence/ when FLOWS_EVIDENCE=1.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const { db } = await import("./db");
const { ENV } = await import("./env");
const { freshDb } = await import("./silent7b/errands.setup");
const { setFetch } = await import("./channels");
const { saveApprovals } = await import("./approvals");
const booking = await import("./modules/booking");
const sched = await import("./modules/schedule");
const { zonedToUtc, utcToZoned } = await import("../shared/booking");

const DAY = "2027-01-12"; // a Tuesday
const zone = (ws: string) => (ws === "he1" ? "Asia/Jerusalem" : "Europe/Rome");
const at = (ws: string, date: string, time: string) => zonedToUtc(date, time, zone(ws));
type Tool = { name: string; run: (x: object) => Promise<string> };
const t = (ws: string, conv: string, name: string, verified?: string) => (booking.bookingTools(ws, conv, { verifiedContact: verified }) as unknown as Tool[]).find((x) => x.name === name)!;
const active = (ws: string) => db().prepare("SELECT id, starts_at, ends_at, staff_id, room_id, service, seats, status FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') ORDER BY starts_at, staff_id").all(ws) as { id: string; starts_at: number; ends_at: number; staff_id: string; room_id: string; service: string; seats: number }[];
const outbox = (ws: string) => db().prepare("SELECT id, ref, status FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { id: number; ref: string; status: string }[];

const EVID = path.resolve(import.meta.dirname, "../docs/agents-audit/7d13/B/evidence");
function evidence(name: string, data: unknown) {
  if (process.env.FLOWS_EVIDENCE !== "1") return;
  fs.mkdirSync(EVID, { recursive: true });
  fs.writeFileSync(path.join(EVID, `${name}.json`), JSON.stringify(data, null, 2));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  freshDb();
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333" });
  setFetch((async () => new Response(JSON.stringify({ sid: "SM1" }), { status: 201 })) as unknown as typeof fetch);
  for (const ws of ["he1", "it1"]) booking.saveBookingSettings(ws, { ...booking.getBookingSettings(ws).settings, enabled: true, stepMinutes: 15, minNoticeHours: 1, reminders: true, waitlist: true });
  vi.setSystemTime(new Date(at("he1", "2027-01-10", "09:00")));
});
afterAll(() => vi.useRealTimers());

const L = {
  he1: { svc: "לק ג'ל", cut: "תספורת", colour: "צבע", yoga: "יוגה קבוצתית", phoneA: "+972521110001", phoneB: "+972521110002", staff: ["דנה", "נועה"] },
  it1: { svc: "Semipermanente", cut: "Taglio", colour: "Colore", yoga: "Yoga di gruppo", phoneA: "+393331110001", phoneB: "+393331110002", staff: ["Giulia", "Marta"] },
} as const;

describe.each(["he1", "it1"] as const)("7D.13-B professional booking (%s)", (ws) => {
  const l = L[ws];
  const setup = () => {
    const a = sched.saveStaff(ws, { name: l.staff[0] });
    const b = sched.saveStaff(ws, { name: l.staff[1] });
    const svc = sched.saveService(ws, { name: l.svc, minutes: 45, price: ws === "he1" ? "120 ₪" : "35 €" });
    return { a, b, svc };
  };

  it("flow 1: two staff, a 45-minute service; 10:00 then 10:15 with the same staff member gets an alternative, the other stays free; move to 12:00; cancel", async () => {
    const { a, b } = setup();
    saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
    // Price list and duration as the customer sees them.
    expect(booking.bookableServices(ws)).toEqual([{ name: l.svc, price: ws === "he1" ? "120 ₪" : "35 €", minutes: 45 }]);
    const avail = await t(ws, "cA", "check_availability").run({ from_date: DAY, days: 1, service: l.svc });
    expect(avail).toContain(`${DAY} 10:00 (${l.staff[0]}, ${l.staff[1]})`);
    expect(avail).toContain("45 min");
    const req = { service: l.svc, date: DAY, time: "10:00", customer_name: "Demo A", phone: l.phoneA, staff: l.staff[0] };
    const r1 = await t(ws, "cA", "book_appointment").run(req);
    expect(r1).toMatch(new RegExp(`^Booked: .* with ${l.staff[0]}, ${DAY} 10:00 \\(45 min\\)`));
    // The same request again: one active booking.
    expect(await t(ws, "cA", "book_appointment").run(req)).toMatch(/^Already booked/);
    expect(active(ws)).toHaveLength(1);
    // Another customer, 10:15 with the same staff member: refused, with alternatives; the other staff member is free.
    const r2 = await t(ws, "cB", "book_appointment").run({ ...req, time: "10:15", customer_name: "Demo B", phone: l.phoneB });
    expect(r2).toMatch(/^Not booked/);
    expect(r2).toContain(`${DAY} 10:45 (${l.staff[0]})`);
    expect(r2).toContain(`${DAY} 10:15 (${l.staff[1]})`);
    const r3 = await t(ws, "cB", "book_appointment").run({ ...req, time: "10:15", customer_name: "Demo B", phone: l.phoneB, staff: undefined });
    expect(r3).toContain(`with ${l.staff[1]}`);
    expect(active(ws).map((x) => x.staff_id)).toEqual([a.id, b.id]);
    // The day before: reminders prepared (waiting for the owner).
    vi.setSystemTime(new Date(at(ws, "2027-01-11", "10:00")));
    expect(await booking.prepareReminders()).toBe(2);
    const idA = active(ws)[0].id;
    // A moves to 12:00 (same booking, same staff member); the old reminder is withdrawn.
    const moved = await t(ws, "cA", "reschedule_booking").run({ booking_id: idA, contact: l.phoneA, date: DAY, time: "12:00" });
    expect(moved).toMatch(/^Moved/);
    const afterMove = active(ws).find((x) => x.id === idA)!;
    expect(utcToZoned(afterMove.starts_at, zone(ws)).time).toBe("12:00");
    expect(afterMove.staff_id).toBe(a.id);
    expect(outbox(ws).filter((o) => o.ref.startsWith(`booking:${idA}@`) && o.status === "pending")).toHaveLength(0);
    // Moving onto B's time with B's staff member is refused and changes nothing.
    const clash = await t(ws, "cA", "reschedule_booking").run({ booking_id: idA, contact: l.phoneA, date: DAY, time: "10:30", staff: l.staff[1] });
    expect(clash).toMatch(/^Not moved \(the booking stays as it was\)/);
    expect(utcToZoned(active(ws).find((x) => x.id === idA)!.starts_at, zone(ws)).time).toBe("12:00");
    // Cancel, twice: no active booking for A, nothing waiting to go out about it.
    expect(await t(ws, "cA", "cancel_booking").run({ booking_id: idA, contact: l.phoneA })).toMatch(/^Cancelled/);
    await booking.setBookingStatus(ws, idA, "cancelled");
    expect(active(ws).map((x) => x.id)).not.toContain(idA);
    expect(outbox(ws).filter((o) => o.ref.startsWith(`booking:${idA}@`) && o.status === "pending")).toHaveLength(0);
    evidence(`flow1-${ws}`, { availability: avail.split("\n").slice(0, 5), r1, r2, r3, moved, clash, active: active(ws), outbox: outbox(ws) });
  });

  it("concurrency: parallel requests never double-book a staff member (8 for one person: 1 wins; 8 for anyone: one per staff member)", async () => {
    setup();
    const tryBook = (n: number, staff?: string) =>
      t(ws, `c${n}`, "book_appointment").run({ service: l.svc, date: DAY, time: "11:00", customer_name: `P${n}`, phone: `${l.phoneA.slice(0, -2)}${String(n).padStart(2, "0")}`, staff }).catch((e: Error) => `ERR ${e.message}`);
    const one = await Promise.all([...Array(8)].map((_, n) => tryBook(n, l.staff[0])));
    expect(one.filter((r) => r.startsWith("Booked"))).toHaveLength(1);
    const any = await Promise.all([...Array(8)].map((_, n) => tryBook(20 + n)));
    expect(any.filter((r) => r.startsWith("Booked"))).toHaveLength(1); // only the second staff member was left
    const rows = active(ws);
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.staff_id)).size).toBe(2);
    evidence(`concurrency-${ws}`, { sameStaff: one, anyStaff: any, active: rows });
  });

  it("combined visit (cut + colour): one booking, the total length, a staff member who does both", async () => {
    const { a, b } = setup();
    sched.saveService(ws, { name: l.cut, minutes: 30 });
    sched.saveService(ws, { name: l.colour, minutes: 60, staff_ids: [b.id] }); // only the second does colour
    const avail = await t(ws, "c1", "check_availability").run({ from_date: DAY, days: 1, service: l.cut, add_services: [l.colour] });
    expect(avail).toContain("90 min");
    expect(avail).toContain(`${DAY} 09:00 (${l.staff[1]})`);
    expect(avail).not.toContain(l.staff[0]);
    const r = await t(ws, "c1", "book_appointment").run({ service: l.cut, add_services: [l.colour], date: DAY, time: "09:00", customer_name: "Demo", phone: l.phoneA });
    expect(r).toContain(`${l.cut} + ${l.colour} with ${l.staff[1]}`);
    expect(r).toContain("(90 min)");
    const [row] = active(ws);
    expect((row.ends_at - row.starts_at) / 60000).toBe(90);
    expect(row.staff_id).toBe(b.id);
    // 10:00 is inside the 90 minutes: not free with the same staff member, free with the other.
    const svcOnly = await t(ws, "c2", "check_availability").run({ from_date: DAY, days: 1, service: l.cut, staff: l.staff[1] });
    expect(svcOnly).not.toMatch(new RegExp(`${DAY} (09:30|10:00|10:15) `));
    expect(svcOnly).toContain(`${DAY} 10:30 (${l.staff[1]})`);
    expect(a.id).not.toBe(b.id);
    evidence(`combined-${ws}`, { avail: avail.split("\n").slice(0, 4), r, row });
  });

  it("group class: seats up to capacity, a full session is never booked; alternatives and the waiting list per policy", async () => {
    const { a } = setup();
    const studio = sched.saveRoom(ws, { name: "Studio" });
    // Tuesdays and Thursdays at 10:00 and 17:00.
    const session_times = [2, 4].flatMap((day) => ["10:00", "17:00"].map((time) => ({ day, time })));
    const yoga = sched.saveService(ws, { name: l.yoga, minutes: 60, capacity: 3, staff_ids: [a.id], room_ids: [studio.id], session_times });
    const book = (n: number, seats = 1) => t(ws, `c${n}`, "book_appointment").run({ service: l.yoga, date: DAY, time: "17:00", customer_name: `P${n}`, phone: `${l.phoneA.slice(0, -1)}${n}`, seats });
    expect(await book(1)).toMatch(/^Booked/);
    expect(await book(2, 2)).toMatch(/^Booked/);
    const full = await book(3);
    expect(full).toMatch(/^Not booked: the 2027-01-12 17:00 session is full/);
    expect(full).toContain(`Nearest free times: ${DAY} 10:00 (${l.staff[0]}); 2027-01-14 10:00 (${l.staff[0]}); 2027-01-14 17:00`);
    expect(full).toContain("join_waitlist");
    const seats = active(ws).filter((x) => x.service === l.yoga);
    expect(seats.reduce((s, x) => s + x.seats, 0)).toBe(3);
    expect(new Set(seats.map((x) => x.staff_id))).toEqual(new Set([a.id]));
    const check = await t(ws, "c3", "check_availability").run({ from_date: DAY, days: 1, service: l.yoga });
    expect(check).toContain(`FULL (no seats left): ${DAY} 17:00`);
    expect(check).toContain(`${DAY} 10:00 (${l.staff[0]}) [3 seats left]`);
    expect(check.split("\n").filter((x) => x.startsWith(`Tue ${DAY}`))).toHaveLength(1); // only the sessions, not every 15 minutes
    expect(check).toContain("join_waitlist");
    // The instructor is in class: their private service at 17:00 is not offered.
    const priv = await t(ws, "c4", "check_availability").run({ from_date: DAY, days: 1, service: l.svc, staff: l.staff[0] });
    expect(priv).not.toContain(`${DAY} 17:00`);
    // A class without a waiting list says so.
    sched.saveService(ws, { name: l.yoga, minutes: 60, capacity: 3, waitlist: false, session_times }, yoga.id);
    expect(await t(ws, "c3", "check_availability").run({ from_date: DAY, days: 1, service: l.yoga })).toContain("no waiting list");
    // A seat freed by a cancellation can be booked again.
    await booking.setBookingStatus(ws, seats[0].id, "cancelled");
    expect(await book(5)).toMatch(/^Booked/);
    evidence(`class-${ws}`, { full, check: check.split("\n").slice(0, 3), seats: active(ws) });
  });

  it("time off and breaks: a vacation blocks the staff member's slots (the other stays free); a business day off blocks everyone", async () => {
    const { a } = setup();
    sched.addTimeOff(ws, { staff_id: a.id, from_date: DAY, reason: "vacation" });
    const forA = await t(ws, "c1", "check_availability").run({ from_date: DAY, days: 1, service: l.svc, staff: l.staff[0] });
    expect(forA).toMatch(/^No free times/);
    const any = await t(ws, "c1", "check_availability").run({ from_date: DAY, days: 1, service: l.svc });
    expect(any).toContain(`${DAY} 10:00 (${l.staff[1]})`);
    expect(any).not.toContain(l.staff[0]);
    // A weekly break (13:00–14:00) for the second staff member.
    const b = sched.listStaff(ws)[1];
    sched.saveStaff(ws, { name: b.name, breaks: [{ day: 2, start: "13:00", end: "14:00" }] }, b.id);
    const withBreak = await t(ws, "c1", "check_availability").run({ from_date: DAY, days: 1, service: l.svc, staff: b.name });
    expect(withBreak).toContain(`${DAY} 12:15`);
    expect(withBreak).not.toMatch(new RegExp(`${DAY} (12:30|12:45|13:00|13:15|13:30) `));
    expect(withBreak).toContain(`${DAY} 14:00`);
    // The whole business closed the next day.
    sched.addTimeOff(ws, { from_date: "2027-01-13", reason: "closed" });
    expect(await t(ws, "c1", "check_availability").run({ from_date: "2027-01-13", days: 1, service: l.svc })).toMatch(/^No free times/);
    // An agent can't book into the vacation either.
    expect(await t(ws, "c1", "book_appointment").run({ service: l.svc, date: DAY, time: "10:00", customer_name: "X", phone: l.phoneA, staff: l.staff[0] })).toMatch(/^Not booked/);
  });

  it("a room needed by the service: two staff but one room take one customer at a time", async () => {
    const { a, b } = setup();
    const room = sched.saveRoom(ws, { name: "Room 1" });
    sched.saveService(ws, { name: "Massage", minutes: 60, room_ids: [room.id] });
    expect(await t(ws, "c1", "book_appointment").run({ service: "Massage", date: DAY, time: "10:00", customer_name: "A", phone: l.phoneA })).toMatch(/^Booked/);
    expect(await t(ws, "c2", "book_appointment").run({ service: "Massage", date: DAY, time: "10:30", customer_name: "B", phone: l.phoneB })).toMatch(/^Not booked/);
    // The other staff member is still free for a service that needs no room.
    expect(await t(ws, "c2", "book_appointment").run({ service: l.svc, date: DAY, time: "10:30", customer_name: "B", phone: l.phoneB })).toMatch(/^Booked/);
    expect(new Set(active(ws).map((x) => x.staff_id))).toEqual(new Set([a.id, b.id]));
  });

  it("an old booking (before staff existed) still blocks its time for everyone; a business without staff keeps one calendar", async () => {
    booking.createBooking(ws, { service: "x", date: DAY, time: "10:00", customer_name: "Old", phone: l.phoneA, source: "manual" });
    expect(active(ws)[0].staff_id).toBe("");
    // No staff yet: one calendar as before (10:00 refused for a second customer).
    expect(() => booking.createBooking(ws, { service: "x", date: DAY, time: "10:00", customer_name: "B", phone: l.phoneB, source: "agent" })).toThrow();
    setup();
    const avail = await t(ws, "c1", "check_availability").run({ from_date: DAY, days: 1, service: l.svc });
    expect(avail).not.toMatch(new RegExp(`${DAY} (10:00|10:15|10:30) `));
  });
});

describe("7D.13-B time zones", () => {
  it("Italy, DST starts Sunday 28 March 2027: a 09:00 slot is 07:00 UTC that day and 08:00 UTC the day before", () => {
    vi.setSystemTime(new Date(Date.UTC(2027, 2, 20, 8)));
    const weekly = [[{ start: "09:00", end: "12:00" }], [], [], [], [], [], [{ start: "09:00", end: "12:00" }]];
    sched.saveStaff("it1", { name: "Giulia", weekly });
    sched.saveService("it1", { name: "Taglio", minutes: 60 });
    const r = booking.availability("it1", { fromDate: "2027-03-27", days: 2, service: "Taglio" });
    const first = (d: string) => r.slots.find((s) => s.date === d)!;
    expect(first("2027-03-27")).toMatchObject({ time: "09:00", start: Date.UTC(2027, 2, 27, 8) });
    expect(first("2027-03-28")).toMatchObject({ time: "09:00", start: Date.UTC(2027, 2, 28, 7) });
    const b = booking.createBooking("it1", { service: "Taglio", date: "2027-03-28", time: "11:00", customer_name: "X", phone: "+393331110009", source: "agent" });
    expect(b.starts_at).toBe(Date.UTC(2027, 2, 28, 9));
    expect(utcToZoned(b.starts_at, "Europe/Rome").time).toBe("11:00");
    expect(b.ends_at - b.starts_at).toBe(3600e3);
  });

  it("Israel, DST starts Friday 26 March 2027 at 02:00: Friday 09:00 is 06:00 UTC; a Thursday 09:00 is 07:00 UTC", () => {
    vi.setSystemTime(new Date(Date.UTC(2027, 2, 20, 8)));
    sched.saveStaff("he1", { name: "דנה" });
    sched.saveService("he1", { name: "תספורת", minutes: 30 });
    const r = booking.availability("he1", { fromDate: "2027-03-25", days: 2, service: "תספורת" });
    const first = (d: string) => r.slots.find((s) => s.date === d)!;
    expect(first("2027-03-25")).toMatchObject({ time: "09:00", start: Date.UTC(2027, 2, 25, 7) });
    expect(first("2027-03-26")).toMatchObject({ time: "09:00", start: Date.UTC(2027, 2, 26, 6) });
  });
});

describe("7D.13-B the owner's Google Calendar and staff", () => {
  it("our own booking events in the owner's calendar don't block other staff; the owner's private time blocks only staff who follow it; personal hours", async () => {
    vi.setSystemTime(new Date(at("he1", "2027-01-10", "09:00")));
    const a = sched.saveStaff("he1", { name: "Owner" });
    const b = sched.saveStaff("he1", { name: "Employee", owner_calendar: false, weekly: [[], [{ start: "12:00", end: "18:00" }], [{ start: "12:00", end: "18:00" }], [], [], [], []] });
    sched.saveService("he1", { name: "Cut", minutes: 60 });
    const bk = booking.createBooking("he1", { service: "Cut", date: DAY, time: "12:00", customer_name: "X", phone: "+972521110001", source: "manual", staff: "Employee" });
    db().prepare("UPDATE bookings SET google_event_id = 'ev1' WHERE id = ?").run(bk.id);
    // Google busy: the employee's booking (12:00–13:00, our own event) merged with the owner's private 13:00–14:00.
    db().prepare("INSERT INTO google_busy (workspace_id, start, end) VALUES ('he1', ?, ?)").run(at("he1", DAY, "12:00"), at("he1", DAY, "14:00"));
    const r = booking.availability("he1", { fromDate: DAY, days: 1, service: "Cut" }).slots as { time: string; staff: { name: string }[] }[];
    const who = (time: string) => r.find((s) => s.time === time)?.staff.map((x) => x.name) ?? [];
    expect(who("12:00")).toEqual(["Owner"]); // our own event does not block the owner
    expect(who("13:00")).toEqual(["Employee"]); // the owner's private hour blocks only the owner
    expect(who("10:00")).toEqual(["Owner"]); // the employee starts at 12:00 on Tuesdays
    expect(sched.ownerPrivateBusy([{ start: 0, end: 100 }], [{ starts_at: 20, ends_at: 40 }])).toEqual([{ start: 0, end: 20 }, { start: 40, end: 100 }]);
    expect(a.owner_calendar).toBe(true);
    expect(b.owner_calendar).toBe(false);
  });
});

describe("7D.13-B moving a class seat", () => {
  it("he-lessons: a seat moves to another session with room (same booking, old reminder withdrawn); never into a full one", async () => {
    vi.setSystemTime(new Date(at("he1", "2027-01-10", "09:00")));
    const a = sched.saveStaff("he1", { name: "מורה" });
    const session_times = [{ day: 2, time: "10:00" }, { day: 2, time: "16:00" }, { day: 4, time: "10:00" }];
    sched.saveService("he1", { name: "שיעור קבוצתי", minutes: 60, capacity: 2, staff_ids: [a.id], session_times });
    const book = (n: number, time: string, date = DAY) => booking.createBooking("he1", { service: "שיעור קבוצתי", date, time, customer_name: `S${n}`, phone: `+97252111000${n}`, source: "agent" });
    const mine = book(1, "10:00");
    book(2, "16:00");
    book(3, "16:00");
    db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, subject, body, status, created_at, ref) VALUES ('he1','whatsapp','+972521110001','','reminder','pending',0,?)").run(`booking:${mine.id}@${mine.starts_at}`);
    const tool = t("he1", "c", "reschedule_booking", "+972521110001");
    expect(await tool.run({ booking_id: mine.id, contact: "+972521110001", date: DAY, time: "16:00" })).toMatch(/^Not moved/);
    expect(await tool.run({ booking_id: mine.id, contact: "+972521110001", date: "2027-01-14", time: "10:00" })).toMatch(/^Moved/);
    const after = booking.getBooking("he1", mine.id)!;
    expect(utcToZoned(after.starts_at, "Asia/Jerusalem")).toMatchObject({ date: "2027-01-14", time: "10:00" });
    expect(after.seats).toBe(1);
    expect((db().prepare("SELECT status FROM outbox WHERE workspace_id = 'he1'").get() as { status: string }).status).toBe("discarded");
    expect(active("he1")).toHaveLength(3);
  });
});

describe("7D.13-B guards", () => {
  it("a staff member with upcoming bookings can't be retired until they are moved; a customer can't take more than 4 seats", async () => {
    vi.setSystemTime(new Date(at("he1", "2027-01-10", "09:00")));
    const a = sched.saveStaff("he1", { name: "A" });
    sched.saveService("he1", { name: "Class", minutes: 60, capacity: 10 });
    const b = booking.createBooking("he1", { service: "Class", date: DAY, time: "10:00", customer_name: "X", phone: "+972521110001", source: "agent" });
    expect(() => sched.retire("he1", "staff", a.id)).toThrow(/1/);
    expect(await t("he1", "c9", "book_appointment").run({ service: "Class", date: DAY, time: "10:00", customer_name: "Y", phone: "+972521110002", seats: 6 })).toMatch(/more than 4 places/);
    await booking.setBookingStatus("he1", b.id, "cancelled");
    sched.retire("he1", "staff", a.id);
    expect(sched.listStaff("he1")).toHaveLength(0);
  });
});
