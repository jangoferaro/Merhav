import { z } from "zod";
import { db, newId, now, logActivity } from "../db";
import { workspaceLocale, wsText } from "../locale";
import { UserError } from "../errors";
import { localeInfo } from "../../shared/locale";
import { normalizePhone } from "../../shared/phone";
import { noLinks } from "../../shared/noLinks";
import { addDays, utcToZoned } from "../../shared/booking";
import { queueMessage } from "../approvals";
import { linkBase } from "../mailer";

/**
 * The waiting list. A customer who can't find a time leaves their name, the service and the days
 * they could come. When an appointment on one of those days is cancelled, the first few who wait for
 * it get a message with a link to the booking page on that day: whoever books first has it, and the
 * page shows the time only while it is still free. The messages follow the owner's message rule
 * (waiting for approval unless the owner let them go on their own).
 */

export type WaitEntry = {
  id: string;
  customer_name: string;
  phone: string;
  email: string;
  service: string;
  from_date: string;
  to_date: string;
  notes: string;
  status: "waiting" | "offered" | "booked" | "expired" | "removed";
  offered_at: number | null;
  conversation_id: string | null;
  created_at: number;
};

/** How many get the same freed time at once: enough to fill it, few enough not to annoy. */
const OFFER_TO = 3;
/** Someone offered a time and didn't take it may be offered another after this. */
const OFFER_AGAIN_AFTER = 6 * 3600e3;
const MAX_WAITING = 300;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const zone = (ws: string) => localeInfo(workspaceLocale(ws)).timeZone;
const today = (ws: string) => utcToZoned(now(), zone(ws)).date;

export const WaitInput = z.object({
  customer_name: z.string().trim().min(1).max(120),
  phone: z.string().trim().max(30).optional(),
  email: z.string().trim().max(200).optional(),
  service: z.string().trim().max(120).optional(),
  from_date: z.string().regex(DATE).optional(),
  to_date: z.string().regex(DATE).optional(),
  notes: z.string().trim().max(300).optional(),
});

export function addToWaitlist(ws: string, input: z.infer<typeof WaitInput>, conversationId?: string) {
  const i = WaitInput.parse(input);
  const phone = i.phone ? normalizePhone(i.phone, workspaceLocale(ws)) : "";
  const email = (i.email ?? "").toLowerCase();
  if (!phone && !email) throw new UserError("waitlist.err.contact");
  const t = today(ws);
  const from = i.from_date && i.from_date > t ? i.from_date : t;
  // Up to two months ahead: a waiting list is for the near future.
  const last = addDays(t, 60);
  const to = i.to_date && i.to_date >= from ? (i.to_date < last ? i.to_date : last) : addDays(from, 14) < last ? addDays(from, 14) : last;
  const service = noLinks(i.service ?? "", 120);
  // The same person for the same service: one entry, with the new days.
  const same = db()
    .prepare("SELECT id FROM waitlist WHERE workspace_id = ? AND status IN ('waiting','offered') AND lower(service) = lower(?) AND ((? != '' AND phone = ?) OR (? != '' AND lower(email) = ?))")
    .get(ws, service, phone, phone, email, email) as { id: string } | undefined;
  if (same) {
    db().prepare("UPDATE waitlist SET from_date = ?, to_date = ?, customer_name = ?, notes = ?, status = 'waiting', offered_at = NULL WHERE id = ?").run(from, to, i.customer_name, noLinks(i.notes ?? "", 300), same.id);
    return getEntry(ws, same.id)!;
  }
  if ((db().prepare("SELECT count(*) AS n FROM waitlist WHERE workspace_id = ? AND status IN ('waiting','offered')").get(ws) as { n: number }).n >= MAX_WAITING) throw new UserError("waitlist.err.full");
  const id = newId();
  db()
    .prepare("INSERT INTO waitlist (id, workspace_id, customer_name, phone, email, service, from_date, to_date, notes, conversation_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, ws, i.customer_name, phone, email, service, from, to, noLinks(i.notes ?? "", 300), conversationId ?? null, now());
  logActivity(ws, "waitlist", wsText(ws, "waitlist.activity.added", { name: i.customer_name, service: service || "—" }), { id });
  return getEntry(ws, id)!;
}

export const getEntry = (ws: string, id: string) => (db().prepare("SELECT * FROM waitlist WHERE workspace_id = ? AND id = ?").get(ws, id) as WaitEntry | undefined) ?? null;

/** Who is waiting now (the owner's list). */
export function listWaitlist(ws: string) {
  return db().prepare("SELECT * FROM waitlist WHERE workspace_id = ? AND status IN ('waiting','offered') AND to_date >= ? ORDER BY created_at").all(ws, today(ws)) as WaitEntry[];
}

export function removeFromWaitlist(ws: string, id: string) {
  if (!Number(db().prepare("UPDATE waitlist SET status = 'removed' WHERE workspace_id = ? AND id = ? AND status IN ('waiting','offered')").run(ws, id).changes)) throw new UserError("err.notFound", undefined, 404);
}

/** A booking was made: whoever booked is no longer waiting (for that service, or for anything if none was named). */
export function bookedFromWaitlist(ws: string, b: { phone: string; email: string; service: string }) {
  if (!b.phone && !b.email) return;
  db()
    .prepare(
      "UPDATE waitlist SET status = 'booked' WHERE workspace_id = ? AND status IN ('waiting','offered') AND ((? != '' AND phone = ?) OR (? != '' AND lower(email) = lower(?))) AND (service = '' OR ? = '' OR lower(service) = lower(?))"
    )
    .run(ws, b.phone, b.phone, b.email, b.email, b.service, b.service);
}

/**
 * A time was freed (an appointment cancelled): offered to the first who wait for that day and service.
 * Returns how many were told.
 */
export async function offerFreedTime(ws: string, b: { starts_at: number; service: string }, enabled: boolean, minNoticeHours: number) {
  if (!enabled) return 0;
  // Too close to fill, or already past.
  if (b.starts_at < now() + Math.max(1, minNoticeHours) * 3600e3) return 0;
  const { date, time } = utcToZoned(b.starts_at, zone(ws));
  const rows = db()
    .prepare(
      `SELECT * FROM waitlist WHERE workspace_id = ? AND status IN ('waiting','offered') AND from_date <= ? AND to_date >= ?
       AND (service = '' OR ? = '' OR lower(service) = lower(?)) AND (offered_at IS NULL OR offered_at < ?) ORDER BY created_at LIMIT ?`
    )
    .all(ws, date, date, b.service, b.service, now() - OFFER_AGAIN_AFTER, OFFER_TO) as WaitEntry[];
  if (!rows.length) return 0;
  const { getBookingSettings } = await import("./booking");
  const token = getBookingSettings(ws).publicToken;
  const business = (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string }).name;
  const link = `${linkBase("")}/b/${token}?date=${date}${b.service ? `&service=${encodeURIComponent(b.service)}` : ""}`;
  let told = 0;
  for (const w of rows) {
    // Marked first: a slow send never offers the same time twice.
    db().prepare("UPDATE waitlist SET status = 'offered', offered_at = ? WHERE id = ?").run(now(), w.id);
    const channel = w.phone ? "whatsapp" : "email";
    await queueMessage(ws, "messages", {
      channel,
      recipient: w.phone || w.email,
      subject: channel === "email" ? wsText(ws, "waitlist.offerSubject", { business }) : "",
      body: wsText(ws, "waitlist.offerText", { name: w.customer_name, business, date, time, service: b.service || w.service ? ` (${b.service || w.service})` : "", link }),
    });
    told++;
  }
  logActivity(ws, "waitlist", wsText(ws, "waitlist.activity.offered", { date, time, n: told }), {});
  return told;
}

/** The scheduler: entries whose days have passed leave the list. */
export function dueWaitlist() {
  const rows = db().prepare("SELECT DISTINCT workspace_id FROM waitlist WHERE status IN ('waiting','offered')").all() as { workspace_id: string }[];
  for (const { workspace_id } of rows) db().prepare("UPDATE waitlist SET status = 'expired' WHERE workspace_id = ? AND status IN ('waiting','offered') AND to_date < ?").run(workspace_id, today(workspace_id));
}
