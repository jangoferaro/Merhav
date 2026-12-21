import { db, now, logActivity } from "../db";
import { wsText } from "../locale";
import { queueMessage } from "../approvals";
import { linkBase } from "../mailer";
import { customerCards, type Customer } from "./customers";
import { getBookingSettings } from "./booking";
import { inCallingHours } from "./leadCallback";
import { isPaused } from "./pause";

/**
 * The next appointment, offered at the right time. A customer who came and has nothing booked gets
 * one short message when it's about time to come again: a regular by their own rhythm (the usual gap
 * between their visits), anyone else after the weeks the owner chose. Once per customer in a while,
 * never to someone who asked to be left alone, in daytime hours only, and through the owner's message
 * rule (by default each one waits for approval). Off until the owner turns it on.
 */

const DAY = 864e5;
/** Past this much later than due, it is no longer "about time": the weekly brief lists them instead. */
const LATE = 21 * DAY;
/** At most one such message per customer in this time. */
const QUIET = 60 * DAY;
const PER_RUN = 10;

/** When this customer is due to come again (ms since their last visit), or null when they aren't. */
export function recallGap(c: Customer, weeks: number) {
  if (!c.visits || c.lastVisit === null || c.nextVisit !== null) return null;
  if (c.visits >= 2 && c.firstVisit !== null) {
    const usual = (c.lastVisit - c.firstVisit) / (c.visits - 1);
    if (usual >= 7 * DAY && usual <= 180 * DAY) return usual;
  }
  return weeks * 7 * DAY;
}

/** The customers it is about time to invite now. */
export function dueForRecall(ws: string, at = now()) {
  const { settings } = getBookingSettings(ws);
  const weeks = settings.recallWeeks || 6;
  const lastSent = new Map((db().prepare("SELECT phone, sent_at FROM recalls WHERE workspace_id = ?").all(ws) as { phone: string; sent_at: number }[]).map((r) => [r.phone, r.sent_at]));
  return customerCards(ws, at).filter((c) => {
    if (c.onList === false) return false;
    const gap = recallGap(c, weeks);
    if (gap === null) return false;
    const since = at - c.lastVisit!;
    if (since < gap || since > gap + LATE) return false;
    const sent = lastSent.get(c.phone);
    return !sent || at - sent > QUIET;
  });
}

export async function dueRecalls(at = now()) {
  let made = 0;
  for (const { workspace_id: ws, settings } of db().prepare("SELECT workspace_id, settings FROM booking_settings").all() as { workspace_id: string; settings: string }[]) {
    let s: { enabled?: boolean; recall?: boolean };
    try {
      s = JSON.parse(settings);
    } catch {
      continue;
    }
    if (!s.enabled || !s.recall || isPaused(ws) || !inCallingHours(ws, at)) continue;
    const business = (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string } | undefined)?.name;
    if (!business) continue;
    const link = `${linkBase("")}/b/${getBookingSettings(ws).publicToken}`;
    let n = 0;
    for (const c of dueForRecall(ws, at).slice(0, PER_RUN)) {
      // Marked first: a slow send never invites twice.
      db().prepare("INSERT INTO recalls (workspace_id, phone, sent_at) VALUES (?,?,?) ON CONFLICT(workspace_id, phone) DO UPDATE SET sent_at = excluded.sent_at").run(ws, c.phone, at);
      const weeks = Math.max(1, Math.round((at - c.lastVisit!) / (7 * DAY)));
      await queueMessage(ws, "messages", {
        channel: "whatsapp",
        recipient: c.phone,
        body: wsText(ws, c.services[0] ? "recall.text" : "recall.textNoService", { name: c.name ? ` ${c.name}` : "", business, weeks, service: c.services[0] ?? "", link }),
      // 7D.13: an invitation (a review, a come-back) is marketing: never to someone who opted out.
      purpose: "marketing",
      });
      n++;
    }
    if (n) logActivity(ws, "recall", wsText(ws, "recall.activity", { n }), {});
    made += n;
  }
  return made;
}
