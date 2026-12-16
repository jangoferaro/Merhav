/**
 * 7D.13-B: the professional booking engine. Staff with their own weekly hours and breaks, services with a
 * duration, a buffer and who/what can perform them, rooms and other resources, time off, group sessions
 * with seats, and combined services (one visit, one staff member, the durations added up).
 *
 * "Pro mode" starts when the business defines at least one staff member, service or room. Until then the
 * business keeps its one shared calendar (booking.ts, unchanged). In pro mode a business without staff
 * still has one implicit calendar (staff id ''), so adding a service with seats does not need staff.
 *
 * Every check that decides a booking runs inside the caller's IMMEDIATE transaction (booking.ts), so two
 * requests for the same staff member and time can never both pass, from one process or several.
 */
import { z } from "zod";
import { db, newId, now } from "../db";
import { UserError } from "../errors";
import { workspaceLocale } from "../locale";
import { localeInfo } from "../../shared/locale";
import { parseProfile } from "../../shared/profile";
import { freeSlots, parseDuration, zonedToUtc, addDays, type BookingSettings, type Busy, type Slot, type WeeklyHours } from "../../shared/booking";
import { googleBusyBetween } from "./google";

const HHMM = z.string().regex(/^\d{2}:\d{2}$/);
const Weekly = z.array(z.array(z.object({ start: HHMM, end: HHMM })).max(4)).length(7);
const Break = z.object({ day: z.number().int().min(0).max(6), start: HHMM, end: HHMM });

export const StaffInput = z.object({
  name: z.string().trim().min(1).max(60),
  weekly: Weekly.nullable().optional(),
  breaks: z.array(Break).max(20).optional(),
  owner_calendar: z.boolean().optional(),
  active: z.boolean().optional(),
  sort: z.number().int().min(0).max(999).optional(),
});
export const ServiceInput = z.object({
  name: z.string().trim().min(1).max(80),
  minutes: z.number().int().min(5).max(24 * 60),
  buffer_minutes: z.number().int().min(0).max(240).optional(),
  price: z.string().max(40).optional(),
  staff_ids: z.array(z.string()).max(50).optional(),
  room_ids: z.array(z.string()).max(50).optional(),
  capacity: z.number().int().min(1).max(500).optional(),
  waitlist: z.boolean().optional(),
  active: z.boolean().optional(),
  /** Fixed session times of a class (e.g. Tue 18:00); empty = any start within the hours. */
  session_times: z.array(z.object({ day: z.number().int().min(0).max(6), time: HHMM })).max(50).optional(),
});
export const RoomInput = z.object({ name: z.string().trim().min(1).max(60), active: z.boolean().optional() });
export const TimeOffInput = z.object({
  staff_id: z.string().max(60).optional(),
  room_id: z.string().max(60).optional(),
  from_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  from_time: HHMM.optional(),
  to_time: HHMM.optional(),
  reason: z.string().max(120).optional(),
});

export type Staff = { id: string; name: string; weekly: WeeklyHours | null; breaks: z.infer<typeof Break>[]; owner_calendar: boolean; active: boolean; sort: number };
export type Service = { id: string; name: string; minutes: number; buffer_minutes: number; price: string; staff_ids: string[]; room_ids: string[]; capacity: number; waitlist: boolean; active: boolean; session_times: { day: number; time: string }[] };
export type Room = { id: string; name: string; active: boolean };
export type TimeOff = { id: string; staff_id: string; room_id: string; starts_at: number; ends_at: number; reason: string };

const tz = (ws: string) => localeInfo(workspaceLocale(ws)).timeZone;
const json = <T>(s: string, d: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : d;
  } catch {
    return d;
  }
};

// ---- Catalogue -----------------------------------------------------------------------------------

type StaffRow = { id: string; name: string; weekly: string; breaks: string; owner_calendar: number; active: number; sort: number };
const toStaff = (r: StaffRow): Staff => ({ id: r.id, name: r.name, weekly: json<WeeklyHours | null>(r.weekly, null), breaks: json(r.breaks, []), owner_calendar: !!r.owner_calendar, active: !!r.active, sort: r.sort });
type ServiceRow = { id: string; name: string; minutes: number; buffer_minutes: number; price: string; staff_ids: string; room_ids: string; capacity: number; waitlist: number; active: number; session_times: string };
const toService = (r: ServiceRow): Service => ({ ...r, staff_ids: json(r.staff_ids, []), room_ids: json(r.room_ids, []), waitlist: !!r.waitlist, active: !!r.active, session_times: json(r.session_times, []) });

export function listStaff(ws: string, all = false): Staff[] {
  return (db().prepare(`SELECT * FROM booking_staff WHERE workspace_id = ? ${all ? "" : "AND active = 1"} ORDER BY sort, created_at`).all(ws) as StaffRow[]).map(toStaff);
}
export function listServices(ws: string, all = false): Service[] {
  return (db().prepare(`SELECT * FROM booking_services WHERE workspace_id = ? ${all ? "" : "AND active = 1"} ORDER BY created_at`).all(ws) as ServiceRow[]).map(toService);
}
export function listRooms(ws: string, all = false): Room[] {
  return (db().prepare(`SELECT id, name, active FROM booking_rooms WHERE workspace_id = ? ${all ? "" : "AND active = 1"} ORDER BY created_at`).all(ws) as { id: string; name: string; active: number }[]).map((r) => ({ ...r, active: !!r.active }));
}
export function listTimeOff(ws: string, from = 0): TimeOff[] {
  return db().prepare("SELECT id, staff_id, room_id, starts_at, ends_at, reason FROM booking_timeoff WHERE workspace_id = ? AND ends_at > ? ORDER BY starts_at").all(ws, from) as TimeOff[];
}

/** The business uses the professional engine: it defined staff, services or rooms. */
export function proMode(ws: string): boolean {
  return !!db()
    .prepare("SELECT 1 FROM booking_staff WHERE workspace_id = ? AND active = 1 UNION ALL SELECT 1 FROM booking_services WHERE workspace_id = ? AND active = 1 UNION ALL SELECT 1 FROM booking_rooms WHERE workspace_id = ? AND active = 1 LIMIT 1")
    .get(ws, ws, ws);
}

const ownIds = (table: string, ws: string, ids: string[] | undefined) => {
  for (const id of ids ?? []) if (!db().prepare(`SELECT 1 FROM ${table} WHERE id = ? AND workspace_id = ?`).get(id, ws)) throw new UserError("err.invalidInput", undefined, 400);
  return ids ?? [];
};

export function saveStaff(ws: string, input: z.infer<typeof StaffInput>, id?: string): Staff {
  const i = StaffInput.parse(input);
  const prev = id ? listStaff(ws, true).find((s) => s.id === id) : undefined;
  if (id && !prev) throw new UserError("err.notFound", undefined, 404);
  const row = {
    name: i.name,
    weekly: i.weekly === undefined ? (prev?.weekly ? JSON.stringify(prev.weekly) : "") : i.weekly ? JSON.stringify(i.weekly) : "",
    breaks: JSON.stringify(i.breaks ?? prev?.breaks ?? []),
    owner_calendar: (i.owner_calendar ?? prev?.owner_calendar ?? true) ? 1 : 0,
    active: (i.active ?? prev?.active ?? true) ? 1 : 0,
    sort: i.sort ?? prev?.sort ?? listStaff(ws, true).length,
  };
  if (prev) db().prepare("UPDATE booking_staff SET name=?, weekly=?, breaks=?, owner_calendar=?, active=?, sort=? WHERE id=? AND workspace_id=?").run(row.name, row.weekly, row.breaks, row.owner_calendar, row.active, row.sort, id!, ws);
  else {
    id = newId();
    db().prepare("INSERT INTO booking_staff (id, workspace_id, name, weekly, breaks, owner_calendar, active, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(id, ws, row.name, row.weekly, row.breaks, row.owner_calendar, row.active, row.sort, now());
  }
  return listStaff(ws, true).find((s) => s.id === id)!;
}

export function saveService(ws: string, input: z.infer<typeof ServiceInput>, id?: string): Service {
  const i = ServiceInput.parse(input);
  const prev = id ? listServices(ws, true).find((s) => s.id === id) : undefined;
  if (id && !prev) throw new UserError("err.notFound", undefined, 404);
  const staff = ownIds("booking_staff", ws, i.staff_ids ?? prev?.staff_ids);
  const rooms = ownIds("booking_rooms", ws, i.room_ids ?? prev?.room_ids);
  const v = [i.name, i.minutes, i.buffer_minutes ?? prev?.buffer_minutes ?? 0, i.price ?? prev?.price ?? "", JSON.stringify(staff), JSON.stringify(rooms), i.capacity ?? prev?.capacity ?? 1, (i.waitlist ?? prev?.waitlist ?? true) ? 1 : 0, (i.active ?? prev?.active ?? true) ? 1 : 0, JSON.stringify(i.session_times ?? prev?.session_times ?? [])] as const;
  if (prev) db().prepare("UPDATE booking_services SET name=?, minutes=?, buffer_minutes=?, price=?, staff_ids=?, room_ids=?, capacity=?, waitlist=?, active=?, session_times=? WHERE id=? AND workspace_id=?").run(...v, id!, ws);
  else {
    id = newId();
    db().prepare("INSERT INTO booking_services (name, minutes, buffer_minutes, price, staff_ids, room_ids, capacity, waitlist, active, session_times, id, workspace_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run(...v, id, ws, now());
  }
  return listServices(ws, true).find((s) => s.id === id)!;
}

export function saveRoom(ws: string, input: z.infer<typeof RoomInput>, id?: string): Room {
  const i = RoomInput.parse(input);
  if (id) {
    const r = db().prepare("UPDATE booking_rooms SET name = ?, active = ? WHERE id = ? AND workspace_id = ?").run(i.name, i.active === false ? 0 : 1, id, ws);
    if (!r.changes) throw new UserError("err.notFound", undefined, 404);
  } else {
    id = newId();
    db().prepare("INSERT INTO booking_rooms (id, workspace_id, name, active, created_at) VALUES (?,?,?,?,?)").run(id, ws, i.name, i.active === false ? 0 : 1, now());
  }
  return listRooms(ws, true).find((r) => r.id === id)!;
}

/** Retired, never deleted: past bookings keep pointing at them, and nothing new is booked on them. */
export function retire(ws: string, kind: "staff" | "service" | "room", id: string) {
  // Upcoming bookings would lose who serves them: moved or cancelled first.
  const col = { staff: "staff_id", service: "service_id", room: "room_id" }[kind];
  const n = (db().prepare(`SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND ${col} = ? AND status IN ('confirmed','pending') AND ends_at > ?`).get(ws, id, now()) as { n: number }).n;
  if (n) throw new UserError("err.hasUpcomingBookings", { n }, 409);
  const table = { staff: "booking_staff", service: "booking_services", room: "booking_rooms" }[kind];
  if (!db().prepare(`UPDATE ${table} SET active = 0 WHERE id = ? AND workspace_id = ?`).run(id, ws).changes) throw new UserError("err.notFound", undefined, 404);
}

/** Time off in the business's local dates and times (a whole day when no times are given). */
export function addTimeOff(ws: string, input: z.infer<typeof TimeOffInput>): TimeOff {
  const i = TimeOffInput.parse(input);
  const zone = tz(ws);
  if (i.staff_id) ownIds("booking_staff", ws, [i.staff_id]);
  if (i.room_id) ownIds("booking_rooms", ws, [i.room_id]);
  const toDate = i.to_date ?? i.from_date;
  const start = zonedToUtc(i.from_date, i.from_time ?? "00:00", zone);
  const end = i.to_time ? zonedToUtc(toDate, i.to_time, zone) : zonedToUtc(addDays(toDate, 1), "00:00", zone);
  if (!(end > start)) throw new UserError("err.invalidInput", undefined, 400);
  const id = newId();
  db().prepare("INSERT INTO booking_timeoff (id, workspace_id, staff_id, room_id, starts_at, ends_at, reason, created_at) VALUES (?,?,?,?,?,?,?,?)").run(id, ws, i.staff_id ?? "", i.room_id ?? "", start, end, i.reason ?? "", now());
  return { id, staff_id: i.staff_id ?? "", room_id: i.room_id ?? "", starts_at: start, ends_at: end, reason: i.reason ?? "" };
}
export function removeTimeOff(ws: string, id: string) {
  db().prepare("DELETE FROM booking_timeoff WHERE id = ? AND workspace_id = ?").run(id, ws);
}

// ---- Services as the customer names them ---------------------------------------------------------

/** One service: from the catalogue (by id or name), else from the profile's price list (as before 7D.13). */
export function findService(ws: string, nameOrId: string, slotMinutes: number): Service {
  const key = nameOrId.trim().toLowerCase();
  const cat = listServices(ws).find((s) => s.id === nameOrId || s.name.trim().toLowerCase() === key);
  if (cat) return cat;
  const w = db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string } | undefined;
  const p = w ? parseProfile(w.profile).services.find((s) => s.name.trim().toLowerCase() === key) : undefined;
  return { id: "", name: p?.name ?? nameOrId, minutes: parseDuration(p?.duration, slotMinutes), buffer_minutes: 0, price: p?.price ?? "", staff_ids: [], room_ids: [], capacity: 1, waitlist: true, active: true, session_times: [] };
}

export type Plan = { services: Service[]; minutes: number; buffer: number; staffIds: string[] | null; roomIds: string[] | null; capacity: number; serviceId: string; label: string };

const intersect = (lists: string[][]): string[] | null => {
  const set = lists.filter((l) => l.length);
  if (!set.length) return null; // no restriction
  return set.reduce((a, b) => a.filter((x) => b.includes(x)));
};

/**
 * What a visit needs: one service, or several in a row (cut + colour) done by the same staff member, the
 * durations added up. A group session cannot be combined with another service.
 */
export function planFor(ws: string, names: string[], settings: BookingSettings): Plan {
  const services = names.filter((n) => n.trim()).map((n) => findService(ws, n, settings.slotMinutes));
  if (!services.length) services.push(findService(ws, "", settings.slotMinutes));
  const capacity = services.length === 1 ? services[0].capacity : 1;
  if (services.length > 1 && services.some((s) => s.capacity > 1)) throw new UserError("err.invalidInput", undefined, 400);
  return {
    services,
    minutes: services.reduce((a, s) => a + s.minutes, 0),
    buffer: Math.max(settings.bufferMinutes, ...services.map((s) => s.buffer_minutes)),
    staffIds: intersect(services.map((s) => s.staff_ids)),
    roomIds: intersect(services.map((s) => s.room_ids)),
    capacity,
    serviceId: services.length === 1 ? services[0].id : "",
    label: services.map((s) => s.name).join(" + "),
  };
}

// ---- Availability -------------------------------------------------------------------------------

type ActiveBooking = { id: string; starts_at: number; ends_at: number; staff_id: string; room_id: string; service_id: string; seats: number; resource: string };

/** A staff member's week with the breaks taken out. */
export function hoursWithBreaks(weekly: WeeklyHours, breaks: Staff["breaks"]): WeeklyHours {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const toT = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return weekly.map((ranges, day) => {
    let out = ranges.map((r) => [toMin(r.start), toMin(r.end)] as [number, number]);
    for (const b of breaks.filter((x) => x.day === day)) {
      const [bs, be] = [toMin(b.start), toMin(b.end)];
      out = out.flatMap(([s, e]) => (be <= s || bs >= e ? [[s, e]] : ([[s, bs], [be, e]] as [number, number][]).filter(([a, z]) => z > a)) as [number, number][]);
    }
    return out.map(([s, e]) => ({ start: toT(s), end: toT(e) }));
  });
}

type Ctx = {
  ws: string;
  settings: BookingSettings;
  zone: string;
  bookings: ActiveBooking[];
  timeoff: TimeOff[];
  google: Busy[];
  staff: Staff[]; // with the implicit calendar (id '') when the business has no staff
  rooms: Room[];
};

function context(ws: string, settings: BookingSettings, from: number, to: number, excludeId = ""): Ctx {
  const bookings = db()
    .prepare("SELECT id, starts_at, ends_at, staff_id, room_id, service_id, seats, resource FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') AND ends_at > ? AND starts_at < ? AND id != ?")
    .all(ws, from - 864e5, to + 864e5, excludeId) as ActiveBooking[];
  const timeoff = (db().prepare("SELECT id, staff_id, room_id, starts_at, ends_at, reason FROM booking_timeoff WHERE workspace_id = ? AND ends_at > ? AND starts_at < ?").all(ws, from - 864e5, to + 864e5) as TimeOff[]);
  const staff = listStaff(ws);
  return {
    ws,
    settings,
    zone: tz(ws),
    bookings,
    timeoff,
    google: ownerPrivateBusy(googleBusyBetween(ws, from, to), db().prepare("SELECT starts_at, ends_at FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') AND google_event_id IS NOT NULL AND google_event_id != 'pending' AND ends_at > ? AND starts_at < ?").all(ws, from - 864e5, to + 864e5) as { starts_at: number; ends_at: number }[]),
    staff: staff.length ? staff : [{ id: "", name: "", weekly: null, breaks: [], owner_calendar: true, active: true, sort: 0 }],
    rooms: listRooms(ws),
  };
}

/**
 * The owner's Google Calendar also holds the events we created for our own bookings (any staff member's).
 * Those times are not the owner's private plans: they are cut out, so one staff member's booking never
 * blocks another through the owner's calendar. What is left is the owner's own time.
 */
export function ownerPrivateBusy(google: Busy[], ours: { starts_at: number; ends_at: number }[]): Busy[] {
  let out = google.map((g) => ({ ...g }));
  for (const b of ours) {
    out = out.flatMap((g) => (b.ends_at <= g.start || b.starts_at >= g.end ? [g] : [{ start: g.start, end: b.starts_at }, { start: b.ends_at, end: g.end }].filter((x) => x.end > x.start)));
  }
  return out;
}

const overlaps = (s: number, e: number, b: { starts_at: number; ends_at: number }, buffer: number) => s < b.ends_at + buffer && b.starts_at < e + buffer;
const sameSession = (b: ActiveBooking, plan: Plan, start: number) => plan.capacity > 1 && plan.serviceId && b.service_id === plan.serviceId && b.starts_at === start;

/** Is this staff member free from start to end (their bookings, time off, the owner's calendar)? */
function staffFree(c: Ctx, s: Staff, start: number, end: number, plan: Plan) {
  const buf = plan.buffer * 60000;
  // A booking made before staff existed (staff_id '') holds the business's one calendar: it blocks everyone.
  if (c.bookings.some((b) => (b.staff_id === s.id || b.staff_id === "") && !sameSession(b, plan, start) && overlaps(start, end, b, buf))) return false;
  if (c.timeoff.some((t) => (t.staff_id === s.id || (t.staff_id === "" && t.room_id === "")) && start < t.ends_at && t.starts_at < end)) return false;
  if (s.owner_calendar && c.google.some((g) => start < g.end && g.start < end)) return false;
  return true;
}
function roomFree(c: Ctx, r: Room, start: number, end: number, plan: Plan) {
  const buf = plan.buffer * 60000;
  if (c.bookings.some((b) => b.room_id === r.id && !sameSession(b, plan, start) && overlaps(start, end, b, buf))) return false;
  return !c.timeoff.some((t) => t.room_id === r.id && start < t.ends_at && t.starts_at < end);
}

export type ProSlot = Slot & { staff: { id: string; name: string }[]; seatsLeft?: number };
export type Assignment = { staffId: string; roomId: string; seatsLeft?: number };

function eligibleStaff(c: Ctx, plan: Plan, staffId?: string) {
  return c.staff.filter((s) => (!plan.staffIds || plan.staffIds.includes(s.id) || s.id === "") && (!staffId || s.id === staffId));
}
function eligibleRooms(c: Ctx, plan: Plan) {
  return plan.roomIds ? c.rooms.filter((r) => plan.roomIds!.includes(r.id)) : [];
}

/** The group session already running at this start (seats taken, its staff and room), if any. */
function session(c: Ctx, plan: Plan, start: number) {
  if (plan.capacity <= 1 || !plan.serviceId) return null;
  const seats = c.bookings.filter((b) => b.service_id === plan.serviceId && b.starts_at === start);
  if (!seats.length) return null;
  return { taken: seats.reduce((a, b) => a + (b.seats || 1), 0), staffId: seats[0].staff_id, roomId: seats[0].room_id };
}

/**
 * Who (and which room) can take this visit at exactly this start, or null. `seats`: places wanted in a
 * group session. Used by the booking itself, inside its transaction.
 */
export function assign(c: Ctx, plan: Plan, start: number, opts: { staffId?: string; seats?: number } = {}): Assignment | null {
  const end = start + plan.minutes * 60000;
  const seats = opts.seats ?? 1;
  const ses = session(c, plan, start);
  if (ses) {
    if (opts.staffId && ses.staffId !== opts.staffId) return null;
    const left = plan.capacity - ses.taken;
    return left >= seats ? { staffId: ses.staffId, roomId: ses.roomId, seatsLeft: left - seats } : null;
  }
  if (seats > plan.capacity) return null;
  if (plan.staffIds && !plan.staffIds.length) return null; // no one can do all of it
  if (plan.roomIds && !plan.roomIds.length) return null;
  const rooms = eligibleRooms(c, plan);
  for (const s of eligibleStaff(c, plan, opts.staffId)) {
    if (!staffFree(c, s, start, end, plan)) continue;
    if (!plan.roomIds) return { staffId: s.id, roomId: "", seatsLeft: plan.capacity - seats };
    const r = rooms.find((x) => roomFree(c, x, start, end, plan));
    if (r) return { staffId: s.id, roomId: r.id, seatsLeft: plan.capacity - seats };
  }
  return null;
}

/** Free starts for the plan between two local dates, each with the staff members who can take it. */
export function proSlots(ws: string, settings: BookingSettings, opts: { fromDate: string; toDate: string; plan: Plan; staffId?: string; at: number; limit?: number; excludeId?: string; seats?: number }) {
  const zone = tz(ws);
  const from = zonedToUtc(opts.fromDate, "00:00", zone);
  const to = zonedToUtc(addDays(opts.toDate, 1), "00:00", zone);
  const c = context(ws, settings, from, to, opts.excludeId);
  const { plan } = opts;
  const byStart = new Map<number, ProSlot>();
  const full: Slot[] = [];
  const seats = opts.seats ?? 1;
  for (const s of eligibleStaff(c, plan, opts.staffId)) {
    const weekly = hoursWithBreaks(s.weekly ?? settings.weekly, s.breaks);
    // Candidate starts inside this person's hours, notice and horizon (conflicts are checked below).
    const fixed = plan.services.length === 1 ? plan.services[0].session_times : [];
    const candidates = freeSlots({ settings: { ...settings, weekly }, timeZone: zone, fromDate: opts.fromDate, toDate: opts.toDate, minutes: plan.minutes, busy: [], now: opts.at }).filter(
      // A class with fixed session times starts only at those times.
      (c) => !fixed.length || fixed.some((f) => f.time === c.time && f.day === new Date(`${c.date}T12:00:00Z`).getUTCDay())
    );
    for (const slot of candidates) {
      const ses = session(c, plan, slot.start);
      if (ses && ses.staffId !== s.id) continue;
      const a = assign(c, plan, slot.start, { staffId: s.id, seats });
      if (!a) {
        if (ses) full.push(slot);
        continue;
      }
      const cur = byStart.get(slot.start) ?? { ...slot, staff: [], ...(plan.capacity > 1 ? { seatsLeft: 0 } : {}) };
      if (s.id) cur.staff.push({ id: s.id, name: s.name });
      if (plan.capacity > 1) cur.seatsLeft = Math.max(cur.seatsLeft ?? 0, (a.seatsLeft ?? 0) + seats);
      byStart.set(slot.start, cur);
    }
  }
  const slots = [...byStart.values()].sort((a, b) => a.start - b.start);
  return { slots: opts.limit ? slots.slice(0, opts.limit) : slots, full, zone };
}

/** The context for a booking's own check (inside its transaction). */
export function bookingContext(ws: string, settings: BookingSettings, start: number, end: number, excludeId = "") {
  return context(ws, settings, start, end, excludeId);
}

/** A staff member by id or name (what a customer or the model says). */
export function findStaff(ws: string, nameOrId: string | undefined): Staff | null | undefined {
  if (!nameOrId?.trim()) return undefined;
  const key = nameOrId.trim().toLowerCase();
  return listStaff(ws).find((s) => s.id === nameOrId || s.name.trim().toLowerCase() === key) ?? null;
}
