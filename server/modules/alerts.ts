import { db, now, logActivity } from "../db";
import { workspaceLocale, wsText } from "../locale";
import { localeInfo } from "../../shared/locale";
import { notifyOwner, ownerPhones, teamLead } from "./ownerline";
import { OUTSIDE_NOTICE, appendMessages, findOrCreateConversation } from "./agents";
import { getBookingSettings } from "./booking";

/**
 * Proactive alerts during the day: only what is worth an interruption, at most two a day per business,
 * never at night, and each kind once a day. Everything else waits for the morning brief.
 *  - waiting: a customer conversation handed to a person has been waiting for over two hours;
 *  - unanswered: a request someone left (an app record from the site or an agent) is untouched for three hours;
 *  - quiet: with online booking on, tomorrow has nothing booked by 16:00, a good moment for a post.
 */
const HOUR = 3600e3;
const MAX_PER_DAY = 2;

function local(workspaceId: string) {
  const tz = localeInfo(workspaceLocale(workspaceId)).timeZone;
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false });
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}

type Kind = "waiting" | "unanswered" | "quiet";

function findAlerts(workspaceId: string, hour: number): { kind: Kind; text: string }[] {
  const out: { kind: Kind; text: string }[] = [];
  const waiting = (
    db().prepare("SELECT count(*) AS n FROM conversations WHERE workspace_id = ? AND mode = 'human' AND handoff_at < ?").get(workspaceId, now() - 2 * HOUR) as { n: number }
  ).n;
  if (waiting) out.push({ kind: "waiting", text: wsText(workspaceId, waiting === 1 ? "alert.waitingOne" : "alert.waiting", { n: waiting }) });
  const unanswered = (
    db()
      .prepare("SELECT count(*) AS n FROM records WHERE workspace_id = ? AND created_by != 'user' AND created_at BETWEEN ? AND ? AND updated_at = created_at")
      .get(workspaceId, now() - 24 * HOUR, now() - 3 * HOUR) as { n: number }
  ).n;
  if (unanswered) out.push({ kind: "unanswered", text: wsText(workspaceId, unanswered === 1 ? "alert.unansweredOne" : "alert.unanswered", { n: unanswered }) });
  if (hour >= 16 && getBookingSettings(workspaceId).settings.enabled) {
    const tomorrow = (
      db().prepare("SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') AND starts_at BETWEEN ? AND ?").get(workspaceId, now() + 8 * HOUR, now() + 32 * HOUR) as { n: number }
    ).n;
    // "Tomorrow is empty" means something only once customers have booked before.
    const booked = db().prepare("SELECT 1 FROM bookings WHERE workspace_id = ? AND source != 'manual' LIMIT 1").get(workspaceId);
    if (!tomorrow && booked) out.push({ kind: "quiet", text: wsText(workspaceId, "alert.quiet") });
  }
  return out;
}

/** Called by the scheduler. Sends nothing between 21:00 and 8:00, or to businesses without an owner line. */
export async function dueAlerts() {
  const rows = db().prepare("SELECT id FROM workspaces WHERE owner_whatsapp != '' AND morning_brief = 1").all() as { id: string }[];
  for (const { id } of rows) {
    const { day, hour } = local(id);
    if (hour < 8 || hour >= 21 || !ownerPhones(id).length) continue;
    const sent = db().prepare("SELECT kind FROM alerts WHERE workspace_id = ? AND day = ?").all(id, day) as { kind: string }[];
    if (sent.length >= MAX_PER_DAY) continue;
    const next = findAlerts(id, hour).find((a) => !sent.some((s) => s.kind === a.kind));
    if (!next) continue;
    db().prepare("INSERT INTO alerts (workspace_id, day, kind, created_at) VALUES (?,?,?,?)").run(id, day, next.kind, now());
    // In the owner's conversation with the team, so a short reply ("yes") has the context.
    const lead = teamLead(id);
    if (lead) {
      const conv = findOrCreateConversation(id, lead.id, "agent", "owner_whatsapp", `whatsapp:${ownerPhones(id)[0]}`, wsText(id, "ownerLine.title"));
      appendMessages(conv, [
        { role: "user", content: wsText(id, "alert.trigger") },
        { role: "assistant", content: [{ type: "text", text: next.text }] },
      ], OUTSIDE_NOTICE);
    }
    if (await notifyOwner(id, next.text)) logActivity(id, "alert", next.text, { kind: next.kind });
  }
}

export { findAlerts };
