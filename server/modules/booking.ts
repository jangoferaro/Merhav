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
  return parseProfile(w.profile)
    .services.filter((s) => s.name.trim())
    .map((s) => ({ name: s.name, price: s.price, minutes: parseDuration(s.duration, settings.slotMinutes) }));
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
  // The owner's own Google Calendar (private meetings, days off), when connected.
  return [...own, ...googleBusyBetween(workspaceId, from, to)];
}

export function availability(workspaceId: string, opts: { fromDate?: string; days?: number; service?: string; limit?: number; at?: number; excludeId?: string }) {
  const at = opts.at ?? now();
  const { settings } = getBookingSettings(workspaceId);
  const zone = tz(workspaceId);
  const fromDate = opts.fromDate ?? utcToZoned(at, zone).date;
  const toDate = addDays(fromDate, Math.max(0, (opts.days ?? 7) - 1));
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
};

/** Books a slot if it is still free (checked inside a transaction, so two people can't take it). */
export function createBooking(workspaceId: string, input: BookingInput, opts: { at?: number; ignoreRules?: boolean; needsConfirm?: boolean } = {}) {
  const zone = tz(workspaceId);
  const minutes = minutesFor(workspaceId, input.service);
  const start = zonedToUtc(input.date, input.time, zone);
  const end = start + minutes * 60000;
  const phone = input.phone ? normalizePhone(input.phone, workspaceLocale(workspaceId)) : "";
  // The name goes into the confirmation and reminder we send: a name, never a link to send to someone.
  const name = noLinks(input.customer_name, 60);
  if (!name) throw new UserError("err.invalidInput", undefined, 400);
  input = { ...input, customer_name: name };
  const id = newId();
  // The owner may want to confirm bookings made without them (agents, booking page).
  const status = input.source !== "manual" && (opts.needsConfirm || getApprovals(workspaceId).bookings === "approve") ? "pending" : "confirmed";
  tx(db(), () => {
    if (!opts.ignoreRules) {
      const free = availability(workspaceId, { fromDate: input.date, days: 1, service: input.service, at: opts.at }).slots.some((s) => s.start === start);
      if (!free) throw new UserError("err.slotTaken", undefined, 409);
    } else if (busyBetween(workspaceId, start, end).length) {
      throw new UserError("err.slotTaken", undefined, 409);
    }
    try {
      db()
        .prepare(
          `INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, notes, starts_at, ends_at, status, source, conversation_id, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
        )
        .run(id, workspaceId, input.service, input.customer_name.trim(), phone, (input.email ?? "").trim(), (input.notes ?? "").trim(), start, end, status, input.source, input.conversationId ?? null, now());
    } catch (e) {
      // Someone else took this start a moment ago (the database guard): the same answer as a taken slot.
      if (/UNIQUE constraint failed: bookings/.test((e as Error).message)) throw new UserError("err.slotTaken", undefined, 409);
      throw e;
    }
  }, "IMMEDIATE");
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
  db().prepare("UPDATE bookings SET status = ? WHERE id = ?").run(status, id);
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
export async function moveBooking(workspaceId: string, id: string, date: string, time: string, opts: { at?: number; ignoreRules?: boolean; needsConfirm?: boolean; by?: "agent" | "manual" } = {}) {
  const b = getBooking(workspaceId, id);
  if (!b || !["confirmed", "pending"].includes(b.status)) throw new UserError("err.notFound", undefined, 404);
  const zone = tz(workspaceId);
  const start = zonedToUtc(date, time, zone);
  const end = start + (b.ends_at - b.starts_at);
  if (start === b.starts_at) return getBooking(workspaceId, id)!;
  const status = opts.needsConfirm ? "pending" : b.status;
  tx(db(), () => {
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
export function bookingTools(workspaceId: string, conversationId?: string, customer?: { verifiedContact?: string }): ToolImpl[] {
  const lookup = (contact: string) => (customer ? ownBookings(workspaceId, conversationId, customer.verifiedContact) : findCustomerBookings(workspaceId, contact));
  const check = z.object({ from_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), days: z.number().int().min(1).max(14).optional(), service: z.string().optional() });
  const book = z.object({
    service: z.string(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    time: z.string().regex(/^\d{2}:\d{2}$/),
    customer_name: z.string().min(1).max(120),
    phone: z.string().optional(),
    email: z.string().optional(),
    notes: z.string().optional(),
  });
  const find = z.object({ contact: z.string().min(3) });
  const move = z.object({ booking_id: z.string(), contact: z.string().min(3), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/) });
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
  return [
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
        },
      },
      run: async (i: z.infer<typeof check>) => {
        const { getBookingSettings: g } = { getBookingSettings };
        if (!g(workspaceId).settings.enabled) return "Online booking is not enabled for this business. Offer to have the team call back (record a lead if you can, or hand off).";
        await freshBusy(workspaceId);
        const r = availability(workspaceId, { fromDate: i.from_date, days: i.days, service: i.service, limit: 40 });
        // The owner's own calendar could not be read: these times are not verified against it.
        const unsure =
          calendarState(workspaceId) === "stale"
            ? "\nWARNING: could not check the owner's Google Calendar just now, so these times may clash with the owner's own plans. Do not present a time as certain: a booking now is a request the team confirms."
            : "";
        if (!r.slots.length) return `No free times in that range (appointment length ${r.minutes} min). Try later dates${g(workspaceId).settings.waitlist !== false ? ", or offer the waiting list (join_waitlist)" : ""}.${unsure}`;
        return `Free times (${r.timeZone}, ${r.minutes} min):\n` + r.slots.map((s) => `${WEEKDAYS[new Date(`${s.date}T12:00:00Z`).getUTCDay()]} ${s.date} ${s.time}`).join("\n") + unsure;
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
        },
        required: ["service", "date", "time", "customer_name"],
      },
      run: async (i: z.infer<typeof book>) => {
        if (!i.phone && !i.email) throw new Error("Ask for a phone number or e-mail before booking.");
        if (customer) {
          // A customer books for themselves: a couple of bookings a conversation, for a service the
          // business offers (its name, not free text that lands in reminders sent from the business's line).
          if (conversationId && (db().prepare("SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND conversation_id = ? AND status IN ('confirmed','pending') AND starts_at > ?").get(workspaceId, conversationId, now()) as { n: number }).n >= 2)
            return "Not booked: this conversation already has two upcoming bookings. Offer to change one of them instead.";
          const offered = bookableServices(workspaceId);
          const match = offered.find((x) => x.name.trim().toLowerCase() === i.service.trim().toLowerCase());
          if (offered.length && !match) return `Not booked: choose one of the business's services: ${offered.map((x) => x.name).join(", ")}.`;
          i = { ...i, service: match?.name ?? noLinks(i.service, 60), notes: i.notes ? noLinks(i.notes, 300) : i.notes };
        }
        await freshBusy(workspaceId);
        // Unverified against the owner's calendar: held as a request the owner confirms, never "booked".
        const b = createBooking(workspaceId, { ...i, source: "agent", conversationId }, { needsConfirm: calendarState(workspaceId) === "stale" });
        return b.status === "pending"
          ? `Request recorded (id ${b.id}), ${i.service}, ${i.date} ${i.time}. The time is held, but the team confirms it: tell the customer they will get a confirmation shortly.`
          : `Booked: id ${b.id}, ${i.service}, ${i.date} ${i.time}, ${i.customer_name}.`;
      },
    },
    {
      name: "find_booking",
      description: "Find a customer's upcoming appointments by the phone number or e-mail they booked with.",
      schema: find,
      inputSchema: { type: "object", properties: { contact: { type: "string" } }, required: ["contact"] },
      run: async (i: z.infer<typeof find>) => {
        const list = lookup(i.contact);
        if (!list.length) return "No upcoming appointments for that contact.";
        const zone = tz(workspaceId);
        return list.map((b) => { const w = utcToZoned(b.starts_at, zone); return `id ${b.id}: ${b.service} ${w.date} ${w.time} (${b.customer_name})`; }).join("\n");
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
        },
        required: ["booking_id", "contact", "date", "time"],
      },
      run: async (i: z.infer<typeof move>) => {
        if (!lookup(i.contact).some((b) => b.id === i.booking_id)) throw new Error("No upcoming booking with that id for this contact.");
        await freshBusy(workspaceId);
        const b = await moveBooking(workspaceId, i.booking_id, i.date, i.time, { needsConfirm: calendarState(workspaceId) === "stale" });
        const w = utcToZoned(b.starts_at, tz(workspaceId));
        return b.status === "pending"
          ? `Moved as a request (id ${b.id}) to ${w.date} ${w.time}: the team confirms it. The old time is released. Tell the customer they will get a confirmation shortly.`
          : `Moved: id ${b.id}, ${b.service}, now ${w.date} ${w.time}. The old time is released and nothing will be sent about it.`;
      },
    },
    waitlistTool,
  ] as unknown as ToolImpl[];
}
