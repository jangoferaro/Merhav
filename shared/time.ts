/**
 * 7D.17 N3: time in the business's own time zone. Storage stays UTC (epoch ms / ISO with Z); what people and agents
 * read, and the calendar arithmetic (today, this week, this month), is local to the market's zone (shared/locale:
 * he = Asia/Jerusalem, it = Europe/Rome). Every function here takes the zone explicitly and never reads the server's
 * own TZ, so a server running in UTC or anywhere else gives the same answer.
 */
import { localeInfo, type Locale, asLocale } from "./locale";
import { addDays, tzOffsetMinutes, utcToZoned, zonedToUtc } from "./booking";

export const WEEKDAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** First day of the week as people in the market count it: Israel Sunday (0), Italy Monday (1). */
export const WEEK_STARTS_ON: Record<Locale, 0 | 1> = { he: 0, it: 1 };

const pad = (n: number) => String(n).padStart(2, "0");

/** "UTC+02:00", "UTC+03:00", "UTC+01:00": the zone's offset at that instant (changes with summer time). */
export function utcOffsetLabel(at: number, timeZone: string): string {
  const m = tzOffsetMinutes(at, timeZone);
  const a = Math.abs(m);
  return `UTC${m < 0 ? "-" : "+"}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

/** "2026-12-18 15:09": an instant as the local wall clock in the zone. */
export function localStamp(at: number, timeZone: string): string {
  const z = utcToZoned(at, timeZone);
  return `${z.date} ${z.time}`;
}

/** "2026-12-18": the local calendar day of an instant. */
export const localDay = (at: number, timeZone: string) => utcToZoned(at, timeZone).date;

/** Monday/Sunday-based week: the local date (YYYY-MM-DD) the week of `date` starts on, for the market. */
export function weekStartOf(date: string, locale: unknown): string {
  const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
  const back = (wd - WEEK_STARTS_ON[asLocale(locale)] + 7) % 7;
  const t = new Date(`${date}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() - back);
  return t.toISOString().slice(0, 10);
}

/**
 * The sentence that tells an agent where and when it is. It changes once an hour (the clock is given to the hour,
 * so a conversation's cached prompt is not rebuilt every minute) and at local midnight, never at UTC midnight.
 * Example: "Today is Friday 2026-12-18, local time zone Asia/Jerusalem (UTC+02:00); the local time now is between
 * 15:00 and 16:00. The week here starts on Sunday. Dates and times from your tools are local unless they end in Z
 * (UTC): convert those to local time before you quote them."
 */
export function nowLine(locale: unknown, at: number = Date.now()): string {
  const info = localeInfo(locale);
  const z = utcToZoned(at, info.timeZone);
  const h = Number(z.time.slice(0, 2));
  return (
    `Today is ${WEEKDAYS_EN[z.weekday]} ${z.date}, local time zone ${info.timeZone} (${utcOffsetLabel(at, info.timeZone)}); ` +
    `the local time now is between ${pad(h)}:00 and ${pad((h + 1) % 24)}:00. ` +
    `The week here starts on ${WEEKDAYS_EN[WEEK_STARTS_ON[info.code]]}. ` +
    "Dates and times from your tools are local unless they end in Z (UTC): convert those to local time before you quote them."
  );
}

/** Matches the whole sentence nowLine() writes (tests and fingerprints normalise it, as they did "Today is <date>."). */
export const NOW_LINE_RE = /Today is [A-Z][a-z]+day \d{4}-\d{2}-\d{2}, local time zone [^\s]+ \(UTC[+-]\d{2}:\d{2}\); the local time now is between \d{2}:00 and \d{2}:00\. The week here starts on [A-Z][a-z]+day\. Dates and times from your tools are local unless they end in Z \(UTC\): convert those to local time before you quote them\./;

/**
 * The last `n` local calendar days up to the day of `at` (oldest first), each with its UTC start and end. A day is
 * 23 or 25 hours long on a summer-time change day; the windows follow the local clock, not 24-hour steps.
 */
export function lastLocalDays(at: number, timeZone: string, n: number): { date: string; from: number; to: number }[] {
  const today = localDay(at, timeZone);
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(today, i - (n - 1));
    return { date, from: zonedToUtc(date, "00:00", timeZone), to: zonedToUtc(addDays(date, 1), "00:00", timeZone) };
  });
}
