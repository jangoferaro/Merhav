import { calendarState, freshBusy, googleBusyBetween, syncBookingSoon } from "./google";
import { noLinks } from "../../shared/noLinks";
import crypto from "node:crypto";
import { z } from "zod";
import { db, newId, now, logActivity, tx } from "../db";
import { workspaceLocale, wsText } from "../locale";
import { UserError } from "../errors";
import { localeInfo } from "../../shared/locale";
import { parseProfile } from "../../shared/profile";
import { normalizePhone } from "../../shared/phone";
import { defaultSettings, freeSlots, parseDuration, utcToZoned, zonedToUtc, addDays, type BookingSettings } from "../../shared/booking";
import type { ToolImpl } from "../llm";
import { bookingRef, getApprovals, outreachRef, queueMessageDetailed, reminderKey, withdrawMessages } from "../approvals";
import { addToWaitlist, bookedFromWaitlist, offerFreedTime } from "./waitlist";
import { assign, bookingContext, findStaff, listServices, listStaff, planFor, proMode, proSlots, type ProSlot } from "./schedule";

export const SettingsSchema = z.object({
  enabled: z.boolean(),
  slotMinutes: z.number().int().min(5).max(600),
  stepMinutes: z.number().int().min(5).max(240),
  bufferMinutes: z.number().int().min(0).max(240),
  minNoticeHours: z.number().min(0).max(24 * 14),
  maxDaysAhead: z.number().int().min(1).max(365),
  weekly: z.array(z.array(z.object({ start: z.string().regex(/^\d{2}:\d{2}$/), end: z.string().regex(/^\d{2}:\d{2}$/) })).max(4)).length(7),
  reminders: z.boolean(),
  waitlist: z.boolean().default(true),
  recall: z.boolean().default(false),
  recallWeeks: z.number().int().min(1).max(52).default(6),
});

const tz = (workspaceId: string) => localeInfo(workspaceLocale(workspaceId)).timeZone;

export function getBookingSettings(workspaceId: string): { settings: BookingSettings; publicToken: string } {
  const row = db().prepare("SELECT settings, public_token FROM booking_settings WHERE workspace_id = ?").get(workspaceId) as
    | { settings: string; public_token: string }
    | undefined;
  if (row) return { settings: { ...defaultSettings(workspaceLocale(workspaceId)), ...JSON.parse(row.settings) }, publicToken: row.public_token };
  const settings = defaultSettings(workspaceLocale(workspaceId));
  const publicToken = crypto.randomBytes(9).toString("base64url");
  db().prepare("INSERT INTO booking_settings (workspace_id, settings, public_token) VALUES (?,?,?)").run(workspaceId, JSON.stringify(settings), publicToken);
  return { settings, publicToken };
}

export function saveBookingSettings(workspaceId: string, settings: BookingSettings) {
  getBookingSettings(workspaceId);
  db().prepare("UPDATE booking_settings SET settings = ? WHERE workspace_id = ?").run(JSON.stringify(SettingsSchema.parse(settings)), workspaceId);
  return getBookingSettings(workspaceId);
}

export function workspaceByBookingToken(token: string): string | null {
  return (db().prepare("SELECT workspace_id FROM booking_settings WHERE public_token = ?").get(token) as { workspace_id: string } | undefined)?.workspace_id ?? null;
}

/** Bookable services: from the business profile, with their length in minutes. */
export function bookableServices(workspaceId: string) {
  const { settings } = getBookingSettings(workspaceId);
  const w = db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(workspaceId) as { profile: string };
  const fromProfile = parseProfile(w.profile)
    .services.filter((s) => s.name.trim())
    .map((s) => ({ name: s.name, price: s.price, minutes: parseDuration(s.duration, settings.slotMinutes) }));
  // 7D.13-B: services the owner defined for the calendar come first (their length, price and seats); the
  // profile's price list fills in the rest, and the price when the calendar's service has none.
  const cat = listServices(workspaceId);
  if (!cat.length) return fromProfile;
  const key = (n: string) => n.trim().toLowerCase();
  return [
    ...cat.map((c) => ({ name: c.name, price: c.price || fromProfile.find((p) => key(p.name) === key(c.name))?.price || "", minutes: c.minutes, ...(c.capacity > 1 ? { seats: c.capacity } : {}) })),
    ...fromProfile.filter((p) => !cat.some((c) => key(c.name) === key(p.name))),
  ];
}

function minutesFor(workspaceId: string, service?: string) {
  const { settings } = getBookingSettings(workspaceId);
  if (!service) return settings.slotMinutes;
  const s = bookableServices(workspaceId).find((x) => x.name.trim().toLowerCase() === service.trim().toLowerCase());
  return s?.minutes ?? settings.slotMinutes;
}

function busyBetween(workspaceId: string, from: number, to: number, excludeId = "") {
  // excludeId: the booking being moved does not block its own new time.
  const own = db()
    .prepare("SELECT starts_at AS start, ends_at AS end FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') AND ends_at > ? AND starts_at < ? AND id != ?")
    .all(workspaceId, from, to, excludeId) as { start: number; end: number }[];
  // 7D.13-B: the business's own days off (a vacation set on the calendar).
  own.push(...(db().prepare("SELECT starts_at AS start, ends_at AS end FROM booking_timeoff WHERE workspace_id = ? AND staff_id = '' AND room_id = '' AND ends_at > ? AND starts_at < ?").all(workspaceId, from, to) as { start: number; end: number }[]));
  // The owner's own Google Calendar (private meetings, days off), when connected.
  return [...own, ...googleBusyBetween(workspaceId, from, to)];
}

export type AvailabilityOpts = { fromDate?: string; days?: number; service?: string; limit?: number; at?: number; excludeId?: string; staff?: string; addServices?: string[]; seats?: number; minutes?: number };

export function availability(workspaceId: string, opts: AvailabilityOpts): { minutes: number; timeZone: string; slots: (ProSlot | import("../../shared/booking").Slot)[]; full?: { date: string; time: string }[]; label?: string } {
  const at = opts.at ?? now();
  const { settings } = getBookingSettings(workspaceId);
  const zone = tz(workspaceId);
  const fromDate = opts.fromDate ?? utcToZoned(at, zone).date;
  const toDate = addDays(fromDate, Math.max(0, (opts.days ?? 7) - 1));
  // 7D.13-B: staff, services, rooms and seats (schedule.ts). A business without them keeps the code below.
  if (proMode(workspaceId)) {
    const plan = planFor(workspaceId, [opts.service ?? "", ...(opts.addServices ?? [])], settings);
    if (opts.minutes) plan.minutes = opts.minutes;
    const staff = findStaff(workspaceId, opts.staff);
    if (staff === null) throw new UserError("err.invalidInput", undefined, 400);
    const r = proSlots(workspaceId, settings, { fromDate, toDate, plan, staffId: staff?.id, at, limit: opts.limit, excludeId: opts.excludeId, seats: opts.seats });
    return { minutes: plan.minutes, timeZone: zone, slots: r.slots, full: r.full.map((f) => ({ date: f.date, time: f.time })), label: plan.label };
  }
  const minutes = minutesFor(workspaceId, opts.service);
  const busy = busyBetween(workspaceId, zonedToUtc(fromDate, "00:00", zone) - 864e5, zonedToUtc(toDate, "23:59", zone) + 864e5, opts.excludeId);
  return { minutes, timeZone: zone, slots: freeSlots({ settings, timeZone: zone, fromDate, toDate, minutes, busy, now: at, limit: opts.limit }) };
}

export type BookingInput = {
  service: string;
  date: string;
  time: string;
  customer_name: string;
  phone?: string;
  email?: string;
  notes?: string;
  source: "agent" | "public" | "manual";
  conversationId?: string | null;
  /** 7D.13-B: who the customer asked for (name or id); empty = whoever is free. */
  staff?: string;
  /** 7D.13-B: more services in the same visit, back to back with the same staff member. */
  add_services?: string[];
  /** 7D.13-B: places in a group session. */
  seats?: number;
};

/** 7D.13-B decision 3 (7D.14-T1A: on every customer entry point): more places at once are arranged with the team. */
export const MAX_CUSTOMER_SEATS = 4;

/** Books a slot if it is still free (checked inside a transaction, so two people can't take it). */
export function createBooking(workspaceId: string, input: BookingInput, opts: { at?: number; ignoreRules?: boolean; needsConfirm?: boolean } = {}) {
  const zone = tz(workspaceId);
  const pro = proMode(workspaceId);
  const { settings } = getBookingSettings(workspaceId);
  const plan = pro ? planFor(workspaceId, [input.service, ...(input.add_services ?? [])], settings) : null;
  const wanted = pro ? findStaff(workspaceId, input.staff) : undefined;
  if (wanted === null) throw new UserError("err.invalidInput", undefined, 400);
  const seats = Math.max(1, Math.min(50, input.seats ?? 1));
  const minutes = plan ? plan.minutes : minutesFor(workspaceId, input.service);
  const start = zonedToUtc(input.date, input.time, zone);
  const end = start + minutes * 60000;
  const firstService = input.service;
  if (plan) input = { ...input, service: plan.label };
  const phone = input.phone ? normalizePhone(input.phone, workspaceLocale(workspaceId)) : "";
  // The name goes into the confirmation and reminder we send: a name, never a link to send to someone.
  const name = noLinks(input.customer_name, 60);
  if (!name) throw new UserError("err.invalidInput", undefined, 400);
  input = { ...input, customer_name: name };
  const id = newId();
  // The owner may want to confirm bookings made without them (agents, booking page).
  const status = input.source !== "manual" && (opts.needsConfirm || getApprovals(workspaceId).bookings === "approve") ? "pending" : "confirmed";
  let same: string | undefined;
  tx(db(), () => {
    let held = { staff_id: "", room_id: "", service_id: "", seats: 1, resource: "" };
    // 7D.13-B: the same customer asking again for the same visit at the same time (a retried tool call,
    // a double click) gets the booking they already have, never a second one with another staff member.
    if (plan && (phone || (input.email ?? "").trim())) {
      same = (db()
        .prepare("SELECT id FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') AND starts_at = ? AND service = ? AND ((? != '' AND phone = ?) OR (? != '' AND lower(email) = lower(?)))")
        .get(workspaceId, start, input.service, phone, phone, (input.email ?? "").trim(), (input.email ?? "").trim()) as { id: string } | undefined)?.id;
      if (same) return;
    }
    if (plan) {
      // 7D.13-B: inside the write lock: inside someone's hours (unless the owner books by hand), and
      // nobody holds this staff member, room or the session's last seat right now.
      if (!opts.ignoreRules && !availability(workspaceId, { fromDate: input.date, days: 1, service: firstService, addServices: input.add_services, staff: wanted?.id, at: opts.at, seats }).slots.some((s) => s.start === start))
        throw new UserError("err.slotTaken", undefined, 409);
      const a = assign(bookingContext(workspaceId, settings, start, end), plan, start, { staffId: wanted?.id, seats });
      if (!a) throw new UserError("err.slotTaken", undefined, 409);
      // The database's own guard is per staff member (and per seat in a group session).
      held = { staff_id: a.staffId, room_id: a.roomId, service_id: plan.serviceId, seats, resource: plan.capacity > 1 ? `seat:${id}` : a.staffId ? `staff:${a.staffId}` : "" };
    } else if (!opts.ignoreRules) {
      const free = availability(workspaceId, { fromDate: input.date, days: 1, service: input.service, at: opts.at }).slots.some((s) => s.start === start);
      if (!free) throw new UserError("err.slotTaken", undefined, 409);
    } else if (busyBetween(workspaceId, start, end).length) {
      throw new UserError("err.slotTaken", undefined, 409);
    }
    try {
      db()
        .prepare(
          `INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, notes, starts_at, ends_at, status, source, conversation_id, created_at, staff_id, room_id, service_id, seats, resource)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
        )
        .run(id, workspaceId, input.service, input.customer_name.trim(), phone, (input.email ?? "").trim(), (input.notes ?? "").trim(), start, end, status, input.source, input.conversationId ?? null, now(), held.staff_id, held.room_id, held.service_id, held.seats, held.resource);
    } catch (e) {
      // Someone else took this start a moment ago (the database guard): the same answer as a taken slot.
      if (/UNIQUE constraint failed: bookings/.test((e as Error).message)) throw new UserError("err.slotTaken", undefined, 409);
      throw e;
    }
  }, "IMMEDIATE");
  if (same) return { ...getBooking(workspaceId, same)!, repeated: true as const };
  if (status === "confirmed") syncBookingSoon(workspaceId, id);
  // 7D.12: a follow-up an agent wrote to this person before they booked is out of date: withdrawn, not sent.
  const reason = "the customer booked after this message was written";
  if (phone) withdrawMessages(workspaceId, outreachRef(workspaceId, "whatsapp", phone), reason);
  if ((input.email ?? "").trim()) withdrawMessages(workspaceId, outreachRef(workspaceId, "email", input.email!), reason);
  // Whoever just booked is no longer waiting.
  bookedFromWaitlist(workspaceId, { phone, email: (input.email ?? "").trim(), service: input.service });
  logActivity(workspaceId, "booking", wsText(workspaceId, "activity.bookingCreated", { name: input.customer_name, when: `${input.date} ${input.time}`, service: input.service || "" }), { id, source: input.source });
  return getBooking(workspaceId, id)!;
}

export type Booking = {
  id: string;
  service: string;
  customer_name: string;
  phone: string;
  email: string;
  notes: string;
  starts_at: number;
  ends_at: number;
  status: "pending" | "confirmed" | "cancelled" | "completed" | "no_show";
  source: string;
  created_at: number;
  /** 7D.13-B: '' = the business's one calendar. */
  staff_id: string;
  room_id: string;
  service_id: string;
  seats: number;
};

export function getBooking(workspaceId: string, id: string) {
  return (db().prepare("SELECT * FROM bookings WHERE id = ? AND workspace_id = ?").get(id, workspaceId) as Booking | undefined) ?? null;
}

export function listBookings(workspaceId: string, from: number, to: number) {
  return db().prepare("SELECT * FROM bookings WHERE workspace_id = ? AND starts_at >= ? AND starts_at < ? ORDER BY starts_at").all(workspaceId, from, to) as Booking[];
}

export async function setBookingStatus(workspaceId: string, id: string, status: Booking["status"]) {
  const b = getBooking(workspaceId, id);
  if (!b) throw new UserError("err.notFound", undefined, 404);
  // 7D.12: the same event twice (a retried tool call, two clicks) changes nothing and sends nothing again.
  if (b.status === status) return getBooking(workspaceId, id)!;
  const ACTIVE = ["confirmed", "pending"];
  if (!ACTIVE.includes(b.status) && ACTIVE.includes(status)) {
    // 7D.14-T1A: a cancelled / no-show / completed booking made active again takes its time back only if it
    // is still free (its staff member, room, the class's seats), checked inside the write lock like a move.
    tx(db(), () => {
      if (!stillFree(workspaceId, b)) throw new UserError("err.slotTaken", undefined, 409);
      try {
        // Its reminder was withdrawn with the cancellation: prepared again (the outbox key keeps it to one).
        db().prepare("UPDATE bookings SET status = ?, reminder_at = NULL WHERE id = ?").run(status, id);
      } catch (e) {
        if (/UNIQUE constraint failed: bookings/.test((e as Error).message)) throw new UserError("err.slotTaken", undefined, 409);
        throw e;
      }
    }, "IMMEDIATE");
  } else db().prepare("UPDATE bookings SET status = ? WHERE id = ?").run(status, id);
  // No longer happening: what still waits to go out about it (the reminder, a confirmation) is withdrawn.
  if (status === "cancelled" || status === "no_show") withdrawMessages(workspaceId, `booking:${id}@`, `the booking was ${status === "cancelled" ? "cancelled" : "marked no-show"}`);
  // F14: what happened to the customer's confirmation comes back with the booking (the page shows it).
  let customerNotice: { state: "queued" | "sent" | "failed" | "duplicate"; reason?: string } | undefined;
  // A request the owner just confirmed: tell the customer (through the message rule).
  if (b.status === "pending" && status === "confirmed" && (b.phone || b.email)) {
    const w = utcToZoned(b.starts_at, tz(workspaceId));
    const business = (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(workspaceId) as { name: string }).name;
    const r = await queueMessageDetailed(workspaceId, "messages", {
      channel: b.phone ? "whatsapp" : "email",
      recipient: b.phone || b.email,
      subject: b.phone ? "" : wsText(workspaceId, "booking.confirmedSubject", { business }),
      body: wsText(workspaceId, "booking.confirmedText", { name: b.customer_name, business, date: w.date, time: w.time, service: b.service }),
      ref: bookingRef(b),
    });
    customerNotice = { state: r.state, ...(r.reason ? { reason: r.reason } : {}) };
    if (r.state === "failed") {
      const { recordAction } = await import("../actionResults");
      recordAction({ workspaceId, kind: "booking.notice", status: "FAILED", failure: "temporary", reason: `the customer's confirmation was not sent: ${r.reason ?? "unknown"}`, recovery: "the booking stays confirmed; the message is in the outbox marked failed, to resend or to tell the customer another way", proof: { booking: id, outbox: String(r.id) }, needsHuman: true });
    }
  }
  if (status === "confirmed" || status === "cancelled") syncBookingSoon(workspaceId, id);
  if (status === "cancelled") logActivity(workspaceId, "booking", wsText(workspaceId, "activity.bookingCancelled", { name: b.customer_name }), { id });
  // A time that was taken is free again: offered to the customers waiting for that day.
  if (status === "cancelled" && (b.status === "confirmed" || b.status === "pending")) {
    const { settings } = getBookingSettings(workspaceId);
    await offerFreedTime(workspaceId, b, settings.enabled && settings.waitlist !== false, settings.minNoticeHours).catch((e) => console.error("waitlist offer:", (e as Error).message));
  }
  return { ...getBooking(workspaceId, id)!, ...(customerNotice ? { customerNotice } : {}) };
}

/** 7D.14-T1A: is a booking's own time (staff member, room, seats) still free of every other booking? */
function stillFree(workspaceId: string, b: Booking) {
  if (proMode(workspaceId) && b.staff_id) {
    const { settings } = getBookingSettings(workspaceId);
    const svcs = b.service_id ? [b.service_id] : b.service.split(" + ");
    let plan: ReturnType<typeof planFor>;
    try {
      plan = planFor(workspaceId, svcs, settings);
    } catch {
      return false; // the service is gone: book again
    }
    plan.minutes = Math.round((b.ends_at - b.starts_at) / 60000);
    return Boolean(assign(bookingContext(workspaceId, settings, b.starts_at, b.ends_at, b.id), plan, b.starts_at, { staffId: b.staff_id, seats: b.seats || 1 }));
  }
  // The business's one calendar (or an old booking with no staff member, which blocks everyone).
  return !busyBetween(workspaceId, b.starts_at, b.ends_at, b.id).length;
}

/** Upcoming confirmed bookings of a customer, found by phone or e-mail. */
export function findCustomerBookings(workspaceId: string, contact: string) {
  const phone = normalizePhone(contact, workspaceLocale(workspaceId));
  return db()
    .prepare("SELECT * FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') AND starts_at > ? AND (phone = ? OR lower(email) = lower(?)) ORDER BY starts_at")
    .all(workspaceId, now(), phone, contact.trim()) as Booking[];
}

/**
 * 7D.12: moves a booking to a new time in one step (the same booking id, never a second booking): the new
 * time must be free (the booking's own old time does not count), the old reminder or confirmation that
 * still waits is withdrawn, the reminder is prepared again for the new time, the calendar follows, and
 * the freed time is offered to the waiting list. Unverified against the owner's calendar: the moved
 * booking becomes a request the team confirms.
 */
export async function moveBooking(workspaceId: string, id: string, date: string, time: string, opts: { at?: number; ignoreRules?: boolean; needsConfirm?: boolean; by?: "agent" | "manual"; staff?: string } = {}) {
  const b = getBooking(workspaceId, id);
  if (!b || !["confirmed", "pending"].includes(b.status)) throw new UserError("err.notFound", undefined, 404);
  const zone = tz(workspaceId);
  const start = zonedToUtc(date, time, zone);
  const end = start + (b.ends_at - b.starts_at);
  const pro = proMode(workspaceId);
  // 7D.13-B: the same staff member keeps the booking unless another one is asked for.
  const wanted = pro ? (opts.staff ? findStaff(workspaceId, opts.staff) : b.staff_id ? listStaff(workspaceId).find((s) => s.id === b.staff_id) : undefined) : undefined;
  if (wanted === null) throw new UserError("err.invalidInput", undefined, 400);
  if (start === b.starts_at && (!wanted || wanted.id === b.staff_id)) return getBooking(workspaceId, id)!;
  const status = opts.needsConfirm ? "pending" : b.status;
  tx(db(), () => {
    if (pro) {
      const { settings } = getBookingSettings(workspaceId);
      // The visit as booked: its service (or the services of a combined visit), its length kept as it is.
      const svcs = b.service_id ? [b.service_id] : b.service.split(" + ");
      const plan = planFor(workspaceId, svcs, settings);
      plan.minutes = Math.round((b.ends_at - b.starts_at) / 60000);
      if (!opts.ignoreRules) {
        const free = availability(workspaceId, { fromDate: date, days: 1, service: svcs[0], addServices: svcs.slice(1), staff: wanted?.id, at: opts.at, excludeId: id, seats: b.seats, minutes: plan.minutes }).slots.some((s) => s.start === start);
        if (!free) throw new UserError("err.slotTaken", undefined, 409);
      }
      const a = assign(bookingContext(workspaceId, settings, start, end, id), plan, start, { staffId: wanted?.id, seats: b.seats });
      if (!a) throw new UserError("err.slotTaken", undefined, 409);
      const resource = plan.capacity > 1 ? `seat:${id}` : a.staffId ? `staff:${a.staffId}` : "";
      try {
        db().prepare("UPDATE bookings SET starts_at = ?, ends_at = ?, status = ?, reminder_at = NULL, review_asked_at = NULL, staff_id = ?, room_id = ?, resource = ? WHERE id = ? AND workspace_id = ?").run(start, end, status, a.staffId, a.roomId, resource, id, workspaceId);
      } catch (e) {
        if (/UNIQUE constraint failed: bookings/.test((e as Error).message)) throw new UserError("err.slotTaken", undefined, 409);
        throw e;
      }
      return;
    }
    if (!opts.ignoreRules) {
      const free = availability(workspaceId, { fromDate: date, days: 1, service: b.service, at: opts.at, excludeId: id }).slots.some((s) => s.start === start);
      if (!free) throw new UserError("err.slotTaken", undefined, 409);
    } else if (busyBetween(workspaceId, start, end, id).length) {
      throw new UserError("err.slotTaken", undefined, 409);
    }
    try {
      db().prepare("UPDATE bookings SET starts_at = ?, ends_at = ?, status = ?, reminder_at = NULL, review_asked_at = NULL WHERE id = ? AND workspace_id = ?").run(start, end, status, id, workspaceId);
    } catch (e) {
      if (/UNIQUE constraint failed: bookings/.test((e as Error).message)) throw new UserError("err.slotTaken", undefined, 409);
      throw e;
    }
  }, "IMMEDIATE");
  withdrawMessages(workspaceId, `booking:${id}@`, "the booking was moved to another time");
  syncBookingSoon(workspaceId, id);
  logActivity(workspaceId, "booking", wsText(workspaceId, "activity.bookingMoved", { name: b.customer_name, when: `${date} ${time}` }), { id, from: b.starts_at, by: opts.by ?? "agent" });
  const { settings } = getBookingSettings(workspaceId);
  await offerFreedTime(workspaceId, b, settings.enabled && settings.waitlist !== false, settings.minNoticeHours).catch((e) => console.error("waitlist offer:", (e as Error).message));
  return getBooking(workspaceId, id)!;
}

/**
 * Day-before reminders: for confirmed bookings starting in the next 18–30 hours, prepare a
 * message in the outbox (the owner approves it). Runs from the scheduler.
 */
export async function prepareReminders(at = now()) {
  const due = db()
    .prepare("SELECT b.*, w.name AS business FROM bookings b JOIN workspaces w ON w.id = b.workspace_id WHERE b.status = 'confirmed' AND b.reminder_at IS NULL AND b.starts_at BETWEEN ? AND ?")
    .all(at + 18 * 3600e3, at + 30 * 3600e3) as (Booking & { workspace_id: string; business: string })[];
  let made = 0;
  for (const b of due) {
    if (!getBookingSettings(b.workspace_id).settings.reminders || !(b.phone || b.email)) continue;
    const when = utcToZoned(b.starts_at, tz(b.workspace_id));
    const body = wsText(b.workspace_id, "booking.reminderText", { name: b.customer_name, business: b.business, date: when.date, time: when.time, service: b.service });
    const channel = b.phone ? "whatsapp" : "email";
    // Mark first, so a slow send never produces a second reminder.
    db().prepare("UPDATE bookings SET reminder_at = ? WHERE id = ?").run(at, b.id);
    const r = await queueMessageDetailed(b.workspace_id, "reminders", {
      channel,
      recipient: b.phone || b.email,
      subject: channel === "email" ? wsText(b.workspace_id, "booking.reminderSubject", { business: b.business }) : "",
      body,
      ref: bookingRef(b),
      // 7D.13: one reminder per booking and time, whoever drafts it (the reminders agent may have already).
      dedupeKey: reminderKey(b),
    });
    if (r.state === "duplicate") continue;
    // F14: a failed reminder is never silent. Not resent automatically (reminder_at is set): the owner decides.
    if (r.state === "failed") {
      const { recordAction } = await import("../actionResults");
      recordAction({ workspaceId: b.workspace_id, kind: "booking.reminder", status: "FAILED", failure: "temporary", reason: `the day-before reminder was not sent: ${r.reason ?? "unknown"}`, recovery: "in the outbox marked failed: resend it or remind the customer another way", proof: { booking: b.id, outbox: String(r.id) }, needsHuman: true, idemKey: `reminder:${b.id}` });
      const { notifyOwner } = await import("./ownerline");
      await notifyOwner(b.workspace_id, wsText(b.workspace_id, "booking.reminderFailed", { name: b.customer_name, date: when.date, time: when.time })).catch(() => false);
    }
    made++;
  }
  return made;
}

// ---------------------------------------------------------------------------
// Agent tools
// ---------------------------------------------------------------------------

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/**
 * 7D.17-N4: at most `max` free times, spread so that every day of the range keeps some (its first and last, and times
 * evenly between). With `max` or fewer times, all of them, unchanged.
 */
export function spread<T extends { date: string }>(slots: T[], max: number): T[] {
  if (slots.length <= max) return slots;
  const days = [...new Set(slots.map((s) => s.date))];
  const per = Math.max(1, Math.floor(max / days.length));
  return days.flatMap((d) => {
    const list = slots.filter((s) => s.date === d);
    if (list.length <= per) return list;
    if (per === 1) return [list[0]];
    return [...new Set(Array.from({ length: per }, (_, k) => Math.round((k * (list.length - 1)) / (per - 1))))].map((ix) => list[ix]);
  });
}

/** A customer's own upcoming bookings: made in this conversation, or under their verified number. */
function ownBookings(workspaceId: string, conversationId: string | undefined, verified: string | undefined) {
  const mine = conversationId
    ? (db().prepare("SELECT * FROM bookings WHERE workspace_id = ? AND conversation_id = ? AND status IN ('confirmed','pending') AND starts_at > ? ORDER BY starts_at").all(workspaceId, conversationId, now()) as Booking[])
    : [];
  const byContact = verified ? findCustomerBookings(workspaceId, verified) : [];
  const seen = new Set<string>();
  return [...mine, ...byContact].filter((b) => !seen.has(b.id) && seen.add(b.id));
}

/**
 * `customer` set: the other side is a customer, who may only see and cancel their own bookings (the
 * contact the model passes is ignored, so a stranger can't look someone up by their phone number).
 */
export function bookingTools(workspaceId: string, conversationId?: string, customer?: { verifiedContact?: string; channelPhone?: string }): ToolImpl[] {
  const lookup = (contact: string) => (customer ? ownBookings(workspaceId, conversationId, customer.verifiedContact) : findCustomerBookings(workspaceId, contact));
  // 7D.17-N4: the number the customer writes or calls from (WhatsApp sender, caller ID). Used only as the contact of a
  // NEW booking or waiting-list place they make in this conversation when the model gave none, so the desk never has to
  // ask for a number the channel already has. Never used to look anything up (that stays verifiedContact only).
  const channelPhone = customer?.channelPhone ? customer.channelPhone.replace(/^whatsapp:/, "").trim() : "";
  const pro = proMode(workspaceId);
  const staffNames = pro ? listStaff(workspaceId).map((s) => s.name) : [];
  // 7D.13-D2: the calendar's own services (names, length, who does them, classes and their seats), so an
  // agent never has to guess a name; a name the calendar does not have is refused below with this list.
  const catalog = pro ? listServices(workspaceId) : [];
  const offeredNames = catalog.length ? bookableServices(workspaceId).map((x) => x.name) : [];
  const serviceHint = catalog.length
    ? bookableServices(workspaceId)
        .slice(0, 40)
        .map((x) => {
          const c = catalog.find((s) => s.name.trim().toLowerCase() === x.name.trim().toLowerCase());
          const who = c?.staff_ids.length ? listStaff(workspaceId).filter((s) => c.staff_ids.includes(s.id)).map((s) => s.name).join(", ") : "";
          const when = c?.session_times.length ? `; sessions ${c.session_times.map((t) => `${WEEKDAYS[t.day]} ${t.time}`).join(", ")}` : "";
          return c && c.capacity > 1 ? `${x.name} (class, ${c.capacity} seats, ${x.minutes} min${who ? `; ${who}` : ""}${when})` : `${x.name} (${x.minutes} min${who ? `; ${who}` : ""})`;
        })
        .join("; ")
    : "";
  const serviceProp = serviceHint ? { service: { type: "string", description: `exactly one of the business's services: ${serviceHint}` } } : {};
  // 7D.13-B: who, what else in the same visit, how many places (only when the business set staff or services up).
  const proFields = { staff: z.string().max(80).optional(), add_services: z.array(z.string().max(80)).max(4).optional(), seats: z.number().int().min(1).max(20).optional() };
  const proProps = pro
    ? {
        staff: { type: "string", description: `staff member the customer asked for${staffNames.length ? ` (${staffNames.join(", ")})` : ""}; leave out for whoever is free` },
        add_services: { type: "array", items: { type: "string" }, description: "more services in the SAME visit, done back to back by the same staff member (e.g. cut + colour): one booking with the total length" },
        seats: { type: "integer", description: "places in a group session/class, default 1" },
      }
    : {};
  const check = z.object({ from_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), days: z.number().int().min(1).max(14).optional(), service: z.string().optional(), ...proFields });
  const book = z.object({
    ...proFields,
    service: z.string(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^\d{2}:\d{2}$/),
    customer_name: z.string().min(1).max(120),
    phone: z.string().optional(),
    email: z.string().optional(),
    notes: z.string().optional(),
  });
  const find = z.object({ contact: z.string().min(3) });
  const move = z.object({ booking_id: z.string(), contact: z.string().min(3), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/), staff: z.string().max(80).optional() });
  const cancel = z.object({ booking_id: z.string(), contact: z.string().min(3) });
  const wait = z.object({
    customer_name: z.string().min(1).max(120),
    phone: z.string().optional(),
    email: z.string().optional(),
    service: z.string().optional(),
    from_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    notes: z.string().optional(),
  });
  const findServiceRow = (name: string) => listServices(workspaceId).find((s) => s.id === name || s.name.trim().toLowerCase() === name.trim().toLowerCase());
  /** A staff member or service the business doesn't have: said plainly, with the real names. */
  const proCheck = (i: { staff?: string; service?: string; add_services?: string[] }) => {
    if (!pro) return "";
    if (i.staff && !findStaff(workspaceId, i.staff)) return `No staff member "${i.staff}". Staff: ${staffNames.join(", ") || "none listed"}.`;
    const unknown = offeredNames.length ? [i.service, ...(i.add_services ?? [])].find((n) => n && !offeredNames.some((x) => x.trim().toLowerCase() === n.trim().toLowerCase())) : undefined;
    if (unknown) return `No service "${unknown}". Services: ${serviceHint}. Use one of these names exactly; if none fits, say so and offer to have the team call back.`;
    if (i.add_services?.length && [i.service, ...i.add_services].some((n) => n && (findServiceRow(n)?.capacity ?? 1) > 1)) return "A group session can't be combined with other services in one visit: book them separately.";
    return "";
  };
  /** The free times nearest to the one asked for (that day and the next week), for a refused booking or move. */
  const alternatives = (i: { service: string; add_services?: string[]; date: string; time?: string; staff?: string; seats?: number }, excludeId?: string) => {
    try {
      const wantedAt = zonedToUtc(i.date, i.time ?? "12:00", tz(workspaceId));
      const nearest = <T extends { start: number }>(list: T[], n: number) => [...list].sort((a, b) => Math.abs(a.start - wantedAt) - Math.abs(b.start - wantedAt)).slice(0, n).sort((a, b) => a.start - b.start);
      const r = availability(workspaceId, { fromDate: i.date, days: 7, service: i.service, addServices: i.add_services, staff: i.staff, seats: i.seats, excludeId });
      const named = i.staff ? findStaff(workspaceId, i.staff) : undefined;
      const others = named ? (availability(workspaceId, { fromDate: i.date, days: 1, service: i.service, addServices: i.add_services, seats: i.seats, excludeId }).slots as ProSlot[]).map((s) => ({ ...s, staff: (s.staff ?? []).filter((x) => x.id !== named.id) })).filter((s) => s.staff.length) : [];
      const fmt = (s: (typeof r.slots)[number]) => `${s.date} ${s.time}${(s as ProSlot).staff?.length ? ` (${(s as ProSlot).staff.map((x) => x.name).join(", ")})` : ""}`;
      const parts = [r.slots.length ? `Nearest free times${i.staff ? ` with ${i.staff}` : ""}: ${nearest(r.slots, 4).map(fmt).join("; ")}.` : "No free time in the next week for this."];
      if (others.length) parts.push(`Same day with another staff member: ${nearest(others, 3).map(fmt).join("; ")}.`);
      if (r.full?.length && !r.slots.length) parts.push("The sessions are full.");
      return parts.join(" ") + " Offer these; never a time that isn't listed.";
    } catch {
      return "Call check_availability for other times.";
    }
  };
  /** 7D.17-N4: this customer's own active booking at exactly this start for this service (same conversation or same contact). */
  const sameBooking = (i: { service: string; date: string; time: string; phone?: string; email?: string }) => {
    const start = zonedToUtc(i.date, i.time, tz(workspaceId));
    const phone = i.phone ? normalizePhone(i.phone, workspaceLocale(workspaceId)) : "";
    const email = (i.email ?? "").trim();
    return (db()
      .prepare("SELECT id, service FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') AND starts_at = ? AND lower(service) = lower(?) AND ((? != '' AND phone = ?) OR (? != '' AND lower(email) = lower(?)) OR (? != '' AND conversation_id = ?))")
      .get(workspaceId, start, i.service.trim(), phone, phone, email, email, conversationId ?? "", conversationId ?? "") as { id: string; service: string } | undefined) ?? null;
  };
  const waitlistTool = {
    name: "join_waitlist",
    description:
      "Put a customer on the waiting list when no free time suits them. If an appointment on one of their days is cancelled, they get a message with a link to book it (first come, first served). " +
      "Only with their agreement, their name and phone (or e-mail), and the days they could come (from_date..to_date, up to two months). Tell them plainly it is not a booking.",
    schema: wait,
    inputSchema: {
      type: "object",
      properties: {
        customer_name: { type: "string" },
        phone: { type: "string" },
        email: { type: "string" },
        service: { type: "string", description: "the service they want, from the profile" },
        from_date: { type: "string", description: "YYYY-MM-DD, local; first day they could come" },
        to_date: { type: "string", description: "YYYY-MM-DD, local; last day they could come" },
        notes: { type: "string", description: "e.g. mornings only" },
      },
      required: ["customer_name"],
    },
    run: async (i: z.infer<typeof wait>) => {
      const s = getBookingSettings(workspaceId).settings;
      if (!s.enabled || s.waitlist === false) return "This business has no waiting list. Offer other dates, or to have the team call back.";
      if (!i.phone && !i.email && channelPhone) i = { ...i, phone: channelPhone };
      if (!i.phone && !i.email) throw new Error("Ask for a phone number or e-mail first.");
      if (customer && conversationId && (db().prepare("SELECT count(*) AS n FROM waitlist WHERE workspace_id = ? AND conversation_id = ? AND status IN ('waiting','offered')").get(workspaceId, conversationId) as { n: number }).n >= 2)
        return "Not added: this conversation already has two places on the waiting list.";
      if (customer) {
        const offered = bookableServices(workspaceId);
        const match = i.service ? offered.find((x) => x.name.trim().toLowerCase() === i.service!.trim().toLowerCase()) : undefined;
        if (i.service && offered.length && !match) return `Not added: choose one of the business's services: ${offered.map((x) => x.name).join(", ")}.`;
        i = { ...i, service: match?.name ?? i.service, notes: i.notes ? noLinks(i.notes, 300) : i.notes };
      }
      const e = addToWaitlist(workspaceId, i, conversationId);
      return `On the waiting list for ${e.service || "any service"}, ${e.from_date} to ${e.to_date}. Tell the customer: if a time opens on those days they will get a message with a link to book it, first come first served; it is not a booking.`;
    },
  };
  const tools = [
    {
      name: "check_availability",
      description:
        "Free appointment times, in the business's local time. Call it before offering times; offer two or three options, never a time that isn't listed. Optional service name (from the profile) sets the length.",
      schema: check,
      inputSchema: {
        type: "object",
        properties: {
          from_date: { type: "string", description: "YYYY-MM-DD, local; default today" },
          days: { type: "integer", description: "how many days to look at, default 7" },
          service: { type: "string" },
          ...proProps,
          ...serviceProp,
        },
      },
      run: async (i: z.infer<typeof check>) => {
        const { getBookingSettings: g } = { getBookingSettings };
        if (!g(workspaceId).settings.enabled) return "Online booking is not enabled for this business. Offer to have the team call back (record a lead if you can, or hand off).";
        const bad = proCheck(i);
        if (bad) return bad;
        await freshBusy(workspaceId);
        const r = availability(workspaceId, { fromDate: i.from_date, days: i.days, service: i.service, limit: 1000, staff: i.staff, addServices: i.add_services, seats: i.seats });
        // 7D.17-N4: at most 40 times, but every day of the range is shown. Before, the first 40 times were listed and the
        // rest dropped silently (a 7-day look showed about two days), so "Wednesday afternoon?" looked full.
        const picked = spread(r.slots, 40);
        const sampled = picked.length < r.slots.length;
        r.slots = picked;
        // The owner's own calendar could not be read: these times are not verified against it.
        const unsure =
          calendarState(workspaceId) === "stale"
            ? "\nWARNING: could not check the owner's Google Calendar just now, so these times may clash with the owner's own plans. Do not present a time as certain: a booking now is a request the team confirms."
            : "";
        const waitOk = g(workspaceId).settings.waitlist !== false && (!pro || !i.service || findServiceRow(i.service)?.waitlist !== false);
        const full = r.full?.length ? `\nFULL (no seats left): ${r.full.map((f) => `${f.date} ${f.time}`).join(", ")}. Never book a full session: offer one of the times listed${waitOk ? " or the waiting list (join_waitlist)" : " (this class has no waiting list)"}.` : "";
        if (!r.slots.length) return `No free times in that range (appointment length ${r.minutes} min${i.staff ? ` with ${i.staff}` : ""}). Try later dates${i.staff ? " or another staff member" : ""}${waitOk ? ", or offer the waiting list (join_waitlist)" : ""}.${full}${unsure}`;
        const who = (s: (typeof r.slots)[number]) => {
          const p = s as ProSlot;
          const names = p.staff?.length ? ` (${p.staff.map((x) => x.name).join(", ")})` : "";
          return names + (p.seatsLeft !== undefined ? ` [${p.seatsLeft} seats left]` : "");
        };
        const more = sampled ? "\n(A sample spread over each day: there are more free times between these. For one day's full list, call again with from_date and days 1.)" : "";
        return `Free times (${r.timeZone}, ${r.minutes} min${r.label && i.add_services?.length ? `, ${r.label} in one visit` : ""}):\n` + r.slots.map((s) => `${WEEKDAYS[new Date(`${s.date}T12:00:00Z`).getUTCDay()]} ${s.date} ${s.time}${who(s)}`).join("\n") + more + full + unsure;
      },
    },
    {
      name: "book_appointment",
      description:
        "Book a free time for a customer. Only after they chose a time from check_availability and gave their name and phone (or e-mail). Repeat the details back to them after booking.",
      schema: book,
      inputSchema: {
        type: "object",
        properties: {
          service: { type: "string" },
          date: { type: "string", description: "YYYY-MM-DD, local" },
          time: { type: "string", description: "HH:MM, local, exactly as listed by check_availability" },
          customer_name: { type: "string" },
          phone: { type: "string" },
          email: { type: "string" },
          notes: { type: "string" },
          ...proProps,
          ...serviceProp,
        },
        required: ["service", "date", "time", "customer_name"],
      },
      run: async (i: z.infer<typeof book>) => {
        if (!i.phone && !i.email && channelPhone) i = { ...i, phone: channelPhone };
        if (!i.phone && !i.email) throw new Error("Ask for a phone number or e-mail before booking.");
        const bad = proCheck(i);
        if (bad) return `Not booked: ${bad}`;
        if (customer) {
          // A customer books for themselves: a couple of bookings a conversation, for a service the
          // business offers (its name, not free text that lands in reminders sent from the business's line).
          if (conversationId && (db().prepare("SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND conversation_id = ? AND status IN ('confirmed','pending') AND starts_at > ?").get(workspaceId, conversationId, now()) as { n: number }).n >= 2)
            return "Not booked: this conversation already has two upcoming bookings. Offer to change one of them instead.";
          const offered = bookableServices(workspaceId);
          const match = offered.find((x) => x.name.trim().toLowerCase() === i.service.trim().toLowerCase());
          if (offered.length && !match) return `Not booked: choose one of the business's services: ${offered.map((x) => x.name).join(", ")}.`;
          if ((i.seats ?? 1) > MAX_CUSTOMER_SEATS) return "Not booked: more than 4 places at once is arranged with the team. Offer to have the team call back.";
          if (offered.length && i.add_services?.some((n) => !offered.some((x) => x.name.trim().toLowerCase() === n.trim().toLowerCase()))) return `Not booked: choose the services from the business's list: ${offered.map((x) => x.name).join(", ")}.`;
          i = { ...i, service: match?.name ?? noLinks(i.service, 60), notes: i.notes ? noLinks(i.notes, 300) : i.notes };
        }
        await freshBusy(workspaceId);
        // 7D.17-N4: the same customer asking again for the same time (a retried call, a second "yes") gets the booking
        // they already hold, not "taken" (the calendar with staff and services already did this inside createBooking).
        if (!pro) {
          const held = sameBooking(i);
          if (held) return `Already booked (nothing new was made): id ${held.id}, ${held.service}, ${i.date} ${i.time}. Tell the customer it is the same booking.`;
        }
        // Unverified against the owner's calendar: held as a request the owner confirms, never "booked".
        let b: Booking;
        try {
          b = createBooking(workspaceId, { ...i, source: "agent", conversationId }, { needsConfirm: calendarState(workspaceId) === "stale" });
        } catch (e) {
          // 7D.13-B: a taken time comes back with the nearest times that fit (same staff member first).
          // 7D.17-N4: a taken time comes back with free times on the business's one calendar too (before: an error text, no times).
          if (!pro && (e as { status?: number }).status === 409) return `Not booked: ${i.date} ${i.time} is not free (someone else took it). ${alternatives(i)}`;
          if (pro && (e as { status?: number }).status === 409) {
            const isFull = (availability(workspaceId, { fromDate: i.date, days: 1, service: i.service, seats: i.seats }).full ?? []).some((f) => f.time === i.time);
            return `Not booked: ${isFull ? `the ${i.date} ${i.time} session is full (no seats left${(i.seats ?? 1) > 1 ? ` for ${i.seats}` : ""})` : `${i.date} ${i.time} is not free${i.staff ? ` with ${i.staff}` : ""}`}. ${alternatives(i)}${isFull && findServiceRow(i.service)?.waitlist !== false && getBookingSettings(workspaceId).settings.waitlist !== false ? " Or offer the waiting list (join_waitlist)." : ""}`;
          }
          throw e;
        }
        if (!pro) {
          return b.status === "pending"
            ? `Request recorded (id ${b.id}), ${i.service}, ${i.date} ${i.time}. The time is held, but the team confirms it: tell the customer they will get a confirmation shortly.`
            : `Booked: id ${b.id}, ${i.service}, ${i.date} ${i.time}, ${i.customer_name}.`;
        }
        if ((b as { repeated?: boolean }).repeated) return `Already booked (nothing new was made): id ${b.id}, ${b.service}, ${i.date} ${i.time}. Tell the customer it is the same booking.`;
        const with_ = b.staff_id ? ` with ${listStaff(workspaceId).find((s) => s.id === b.staff_id)?.name ?? ""}` : "";
        const len = ` (${Math.round((b.ends_at - b.starts_at) / 60000)} min)`;
        return b.status === "pending"
          ? `Request recorded (id ${b.id}), ${b.service}${with_}, ${i.date} ${i.time}${len}. The time is held, but the team confirms it: tell the customer they will get a confirmation shortly.`
          : `Booked: id ${b.id}, ${b.service}${with_}, ${i.date} ${i.time}${len}, ${i.customer_name}.`;
      },
    },
    {
      name: "find_booking",
      description: "Find a customer's upcoming appointments by the phone number or e-mail they booked with.",
      schema: find,
      inputSchema: { type: "object", properties: { contact: { type: "string" } }, required: ["contact"] },
      run: async (i: z.infer<typeof find>) => {
        const list = lookup(i.contact);
        // 7D.17-N4: a customer chat sees only bookings made in this conversation or under the number the message really
        // came from. Finding none there does not mean the person has none: said so, so the desk never tells a customer
        // "you have no appointment" about a booking it simply cannot see.
        if (!list.length && customer)
          return customer.verifiedContact
            ? "No upcoming appointments under the number this customer is writing from, or made in this conversation. If they booked with another number or e-mail, it can't be looked up here: don't say they have none; offer to pass it to the team (handoff_to_human)."
            : "No upcoming appointments made in this conversation. In this chat the customer's identity is not verified, so appointments made elsewhere can't be looked up here: don't say they have none. Offer to pass the change to the team (handoff_to_human), or ask them to write from the WhatsApp number they booked with.";
        if (!list.length) return "No upcoming appointments for that contact.";
        const zone = tz(workspaceId);
        const staff = pro ? listStaff(workspaceId, true) : [];
        return list.map((b) => { const w = utcToZoned(b.starts_at, zone); const who = staff.find((s) => s.id === b.staff_id)?.name; return `id ${b.id}: ${b.service} ${w.date} ${w.time}${who ? ` with ${who}` : ""} (${b.customer_name})`; }).join("\n");
      },
    },
    {
      name: "cancel_booking",
      description: "Cancel an appointment, only when the customer asks. Requires the booking id (from find_booking) and the same contact it was booked with.",
      schema: cancel,
      inputSchema: { type: "object", properties: { booking_id: { type: "string" }, contact: { type: "string" } }, required: ["booking_id", "contact"] },
      run: async (i: z.infer<typeof cancel>) => {
        if (!lookup(i.contact).some((b) => b.id === i.booking_id)) throw new Error("No upcoming booking with that id for this contact.");
        await setBookingStatus(workspaceId, i.booking_id, "cancelled");
        return "Cancelled. Tell the customer, and offer to book another time.";
      },
    },
    {
      name: "reschedule_booking",
      description:
        "Move a customer's appointment to another free time, only when the customer asks. The same booking moves (never book a second one and never cancel first): call check_availability, then this with the booking id (from find_booking), the same contact it was booked with, and the new date and time.",
      schema: move,
      inputSchema: {
        type: "object",
        properties: {
          booking_id: { type: "string" },
          contact: { type: "string" },
          date: { type: "string", description: "YYYY-MM-DD, local" },
          time: { type: "string", description: "HH:MM, local, exactly as listed by check_availability" },
          ...(pro ? { staff: { type: "string", description: "only if the customer asks for another staff member; default: the same one" } } : {}),
        },
        required: ["booking_id", "contact", "date", "time"],
      },
      run: async (i: z.infer<typeof move>) => {
        if (!lookup(i.contact).some((b) => b.id === i.booking_id)) throw new Error("No upcoming booking with that id for this contact.");
        if (i.staff && pro && !findStaff(workspaceId, i.staff)) return `Not moved: no staff member "${i.staff}". Staff: ${staffNames.join(", ")}.`;
        await freshBusy(workspaceId);
        let b: Booking;
        try {
          b = await moveBooking(workspaceId, i.booking_id, i.date, i.time, { needsConfirm: calendarState(workspaceId) === "stale", staff: i.staff });
        } catch (e) {
          if (!pro && (e as { status?: number }).status === 409) {
            const old = getBooking(workspaceId, i.booking_id)!;
            return `Not moved (the booking stays as it was): ${i.date} ${i.time} is not free. ${alternatives({ service: old.service, date: i.date, time: i.time }, old.id)}`;
          }
          if (pro && (e as { status?: number }).status === 409) {
            const old = getBooking(workspaceId, i.booking_id)!;
            const svcs = old.service_id ? [old.service_id] : old.service.split(" + ");
            return `Not moved (the booking stays as it was): ${i.date} ${i.time} is not free. ${alternatives({ service: svcs[0], add_services: svcs.slice(1), date: i.date, time: i.time, staff: i.staff ?? listStaff(workspaceId).find((s) => s.id === old.staff_id)?.name, seats: old.seats }, old.id)}`;
          }
          throw e;
        }
        const w = utcToZoned(b.starts_at, tz(workspaceId));
        return b.status === "pending"
          ? `Moved as a request (id ${b.id}) to ${w.date} ${w.time}: the team confirms it. The old time is released. Tell the customer they will get a confirmation shortly.`
          : `Moved: id ${b.id}, ${b.service}, now ${w.date} ${w.time}. The old time is released and nothing will be sent about it.`;
      },
    },
    waitlistTool,
  ] as unknown as ToolImpl[];
  return customer ? tools : withRefusalRecords(workspaceId, tools);
}

/**
 * 7D.14-T4: on the team's side, a booking or a move the calendar refused is a system fact, not only words in the
 * agent's tool result. Before, a specialist could answer "booked" after a refusal and the head, the CEO and the
 * owner had nothing else to go on. Now the refusal is recorded (FAILED, missing_info): it travels up the
 * delegation chain in the system-verified block and under the owner's answer. A later success in the same turn
 * for the same contact closes it with the booking's id as proof. Customer chats are not recorded (a customer's
 * typo is part of the conversation, not something the owner must act on).
 */
function withRefusalRecords(workspaceId: string, tools: ToolImpl[]): ToolImpl[] {
  const open = new Map<string, string>();
  const contactOf = (i: Record<string, unknown>) => String(i.phone ?? i.email ?? i.contact ?? "").trim().toLowerCase();
  return tools.map((t) => {
    if (t.name !== "book_appointment" && t.name !== "reschedule_booking") return t;
    const run = t.run as (i: Record<string, unknown>) => Promise<string>;
    return {
      ...t,
      run: async (i: Record<string, unknown>) => {
        const out = await run(i);
        const { recordAction, updateAction } = await import("../actionResults");
        const who = contactOf(i);
        if (/^Not (booked|moved)/.test(out)) {
          const r = recordAction({ workspaceId, kind: t.name === "book_appointment" ? "booking.request" : "booking.move", status: "FAILED", failure: "missing_info", reason: out.slice(0, 300), recovery: "nothing changed in the calendar: ask for what is missing or offer one of the listed times" });
          if (who) open.set(who, r.id);
        } else if (who && open.has(who)) {
          const id = /id (\S+?)[,:]/.exec(out)?.[1];
          if (id) updateAction(open.get(who)!, workspaceId, { status: "SUCCESS", proof: { booking: id }, reason: "done on a later try in the same request" });
          open.delete(who);
        }
        return out;
      },
    } as ToolImpl;
  });
}
