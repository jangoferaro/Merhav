/**
 * 7D.14 T3: a paid routine run is skipped only when the business has nothing at all the routine could work on,
 * checked in code before any model call. Behind ROUTINE_PRECHECK=1 (off by default: skipping a routine changes what
 * the owner sees in the activity log, which waits for the owner's decision). Conservative by construction:
 *  - only the routines below have a check; every other routine always runs;
 *  - a check that cannot read its table (a table not created yet, any error) answers "run";
 *  - the checks look for the routine's raw material, never at whether the model "would" find something.
 *
 *   reminders    (tomorrow's reminders)  no stay arriving in the next 48 hours, no records at all, and no booking in
 *                                        the next 48 hours unless code already reminds bookings (the default)
 *   followup     (lead follow-up)        no records at all (leads and offers live in the business's records)
 *   collections  (weekly collections)    no records at all and no payment request ever made
 *   analyst, ceo (weekly report / brief) nothing new in the last 7 days: no record, booking, stay, payment or message
 *
 * A skip is written to the activity log with the reason, so the owner sees the routine did not run and why.
 */
import { db } from "../../db";
import { wsDay } from "../localTime";

export type SkipReason = "noRecords" | "noUpcoming" | "codeReminds" | "quietWeek";

const DAY = 864e5;

/** True when the query finds a row; true as well when it cannot run (missing table, any error): then the routine runs. */
function any(sql: string, ...args: (string | number)[]): boolean {
  try {
    return !!db().prepare(sql).get(...args);
  } catch {
    return true;
  }
}

/** Day-before reminders on (the default): read without creating the settings row. Unreadable → false (the routine runs). */
function codeRemindsBookings(ws: string): boolean {
  try {
    const row = db().prepare("SELECT settings FROM booking_settings WHERE workspace_id = ?").get(ws) as { settings: string } | undefined;
    return row ? JSON.parse(row.settings).reminders !== false : true;
  } catch {
    return false;
  }
}
const hasRecords = (ws: string) => any("SELECT 1 FROM records WHERE workspace_id = ? LIMIT 1", ws);
/** 7D.17 N3: stays are booked by local dates, so the window is counted in the business's days, not UTC's. */
const ymd = (ws: string, t: number) => wsDay(ws, t);

export function routineSkip(ws: string, agentKey: string, at: number = Date.now()): SkipReason | null {
  switch (agentKey) {
    case "reminders": {
      // Bookings are reminded by code (booking.prepareReminders, every few minutes, one per booking) unless the owner
      // turned day-before reminders off; then the routine's own drafts are the reminders, and it runs.
      const upcoming =
        (!codeRemindsBookings(ws) && any("SELECT 1 FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') AND starts_at BETWEEN ? AND ? LIMIT 1", ws, at, at + 2 * DAY)) ||
        any("SELECT 1 FROM stays WHERE workspace_id = ? AND status <> 'cancelled' AND check_in BETWEEN ? AND ? LIMIT 1", ws, ymd(ws, at), ymd(ws, at + 2 * DAY));
      if (upcoming || hasRecords(ws)) return null;
      return any("SELECT 1 FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') AND starts_at BETWEEN ? AND ? LIMIT 1", ws, at, at + 2 * DAY) ? "codeReminds" : "noUpcoming";
    }
    case "followup":
      return hasRecords(ws) ? null : "noRecords";
    case "collections":
      return hasRecords(ws) || any("SELECT 1 FROM biz_pay_requests WHERE workspace_id = ? LIMIT 1", ws) ? null : "noRecords";
    case "analyst":
    case "ceo": {
      const since = at - 7 * DAY;
      const moved =
        any("SELECT 1 FROM records WHERE workspace_id = ? AND updated_at > ? LIMIT 1", ws, since) ||
        any("SELECT 1 FROM bookings WHERE workspace_id = ? AND (created_at > ? OR starts_at BETWEEN ? AND ?) LIMIT 1", ws, since, since, at) ||
        any("SELECT 1 FROM stays WHERE workspace_id = ? AND updated_at > ? LIMIT 1", ws, since) ||
        any("SELECT 1 FROM biz_pay_requests WHERE workspace_id = ? AND updated_at > ? LIMIT 1", ws, since) ||
        // A message in any conversation that is not a routine's own report.
        any("SELECT 1 FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.workspace_id = ? AND c.channel <> 'routine' AND m.created_at > ? LIMIT 1", ws, since);
      return moved ? null : "quietWeek";
    }
    default:
      return null;
  }
}

export const routinePrecheckOn = () => process.env.ROUTINE_PRECHECK === "1";
