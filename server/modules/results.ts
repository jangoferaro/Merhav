import { db, now } from "../db";
import { workspaceLocale } from "../locale";
import { localeInfo, type Locale } from "../../shared/locale";
import type { AppSpec } from "../../shared/appSpec";
import { lastLocalDays } from "../../shared/time";

const DAY_MS = 864e5;
const CUSTOMER_CHANNELS = ["widget", "whatsapp", "email", "phone"];
/** Record authors that are a person working in the dashboard; everything else came in by itself. */
const MANUAL_AUTHORS = new Set(["user", "import", "api"]);

/** Business hours per market, used to count inquiries that came in while the business was closed. */
const HOURS: Record<Locale, { open: number; close: number; closedDays: number[]; shortDay?: { day: number; close: number } }> = {
  he: { open: 8, close: 19, closedDays: [6], shortDay: { day: 5, close: 14 } }, // Saturday closed, Friday until 14:00
  // Italian pilot is hospitality: guests write every day, so "after hours" means evening and night.
  it: { open: 9, close: 20, closedDays: [] },
};

/** Whether a moment falls outside the market's usual business hours (in the market's time zone). */
export function isAfterHours(t: number, locale: Locale): boolean {
  const info = localeInfo(locale);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: info.timeZone, weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(new Date(t));
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.find((p) => p.type === "weekday")?.value ?? "");
  const h = HOURS[locale];
  if (h.closedDays.includes(day)) return true;
  const close = h.shortDay && h.shortDay.day === day ? h.shortDay.close : h.close;
  return hour < h.open || hour >= close;
}

type Period = { from: number; to: number };

function periodStats(workspaceId: string, locale: Locale, p: Period) {
  const convs = db()
    .prepare(
      `SELECT c.channel, c.created_at FROM conversations c
       WHERE c.workspace_id = ? AND c.kind = 'agent' AND c.channel IN (${CUSTOMER_CHANNELS.map(() => "?").join(",")})
       AND c.created_at >= ? AND c.created_at < ?
       AND EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.role = 'assistant')`
    )
    .all(workspaceId, ...CUSTOMER_CHANNELS, p.from, p.to) as { channel: string; created_at: number }[];

  const records = db()
    .prepare("SELECT r.app_id, r.entity, r.data, r.created_by, r.created_at FROM records r WHERE r.workspace_id = ? AND r.created_at >= ? AND r.created_at < ?")
    .all(workspaceId, p.from, p.to) as { app_id: string; entity: string; data: string; created_by: string; created_at: number }[];
  const auto = records.filter((r) => !MANUAL_AUTHORS.has(r.created_by));
  const forms = auto.filter((r) => r.created_by === "public_form");

  // Value of what came in by itself: currency fields of records from forms and agents.
  const specs = new Map<string, AppSpec>();
  for (const a of db().prepare("SELECT id, spec FROM apps WHERE workspace_id = ?").all(workspaceId) as { id: string; spec: string }[]) {
    specs.set(a.id, JSON.parse(a.spec));
  }
  let value = 0;
  for (const r of auto) {
    const entity = specs.get(r.app_id)?.entities.find((e) => e.key === r.entity);
    const data = JSON.parse(r.data) as Record<string, unknown>;
    for (const f of entity?.fields ?? []) if (f.type === "currency" && typeof data[f.key] === "number") value += data[f.key] as number;
  }

  const outbox = db()
    .prepare("SELECT status, count(*) AS n FROM outbox WHERE workspace_id = ? AND created_at >= ? AND created_at < ? GROUP BY status")
    .all(workspaceId, p.from, p.to) as { status: string; n: number }[];
  const prepared = outbox.reduce((s, o) => s + o.n, 0);
  const sent = outbox.find((o) => o.status === "sent")?.n ?? 0;

  const bookings = (
    db()
      .prepare("SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND source IN ('agent','public') AND created_at >= ? AND created_at < ?")
      .get(workspaceId, p.from, p.to) as { n: number }
  ).n;

  const byChannel = Object.fromEntries(CUSTOMER_CHANNELS.map((ch) => [ch, convs.filter((c) => c.channel === ch).length]));
  const inquiries = convs.length + forms.length;
  const afterHours = convs.filter((c) => isAfterHours(c.created_at, locale)).length + forms.filter((r) => isAfterHours(r.created_at, locale)).length;
  return {
    inquiries,
    conversations: convs.length,
    byChannel,
    formSubmissions: forms.length,
    afterHours,
    recordsCreatedAutomatically: auto.length,
    bookings,
    value,
    messagesPrepared: prepared,
    messagesSent: sent,
    // Rough estimate, shown as such: ~4 minutes per conversation answered, ~3 per message drafted.
    minutesSaved: convs.length * 4 + prepared * 3,
    _events: [...convs.map((c) => c.created_at), ...forms.map((r) => r.created_at)],
  };
}

/** Results for the last `days` days, the period before it for comparison, and a daily series. */
export function workspaceResults(workspaceId: string, days = 30, at = now()) {
  const locale = workspaceLocale(workspaceId);
  const current = periodStats(workspaceId, locale, { from: at - days * DAY_MS, to: at });
  const previous = periodStats(workspaceId, locale, { from: at - 2 * days * DAY_MS, to: at - days * DAY_MS });
  // 7D.17 N3: one bar per local calendar day of the business (midnight to midnight in its zone), today last.
  const daily = lastLocalDays(at, localeInfo(locale).timeZone, days).map(({ date, from, to }) => ({ day: date, inquiries: current._events.filter((t) => t >= from && t < to).length }));
  const { _events: _a, ...cur } = current;
  const { _events: _b, ...prev } = previous;
  return { days, current: cur, previous: prev, daily };
}
