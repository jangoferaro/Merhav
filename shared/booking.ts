/**
 * Availability and time-zone arithmetic for bookings. Pure functions, shared by the server
 * (agent tools, public booking page) and the client.
 */

export type DayHours = { start: string; end: string }; // "09:00" - "19:00", local time
/** Weekly opening hours, index 0 = Sunday ... 6 = Saturday. */
export type WeeklyHours = DayHours[][];

export type BookingSettings = {
  enabled: boolean;
  slotMinutes: number; // default appointment length when a service has no duration
  stepMinutes: number; // how often slots start (e.g. every 15 / 30 minutes)
  bufferMinutes: number; // gap kept free after each appointment
  minNoticeHours: number;
  maxDaysAhead: number;
  weekly: WeeklyHours;
  reminders: boolean; // prepare a reminder the day before
  waitlist: boolean; // a cancelled time is offered to the customers waiting for one
  recall: boolean; // offer customers their next appointment when it's about time
  recallWeeks: number; // for a customer with one visit; regulars get their own rhythm
};

export const defaultSettings = (locale: string): BookingSettings => {
  const day = [{ start: "09:00", end: "18:00" }];
  // Israel works Sunday–Thursday (+ Friday morning); Italy Monday–Saturday.
  const weekly: WeeklyHours =
    locale === "he" ? [day, day, day, day, day, [{ start: "09:00", end: "13:00" }], []] : [[], day, day, day, day, day, [{ start: "09:00", end: "13:00" }]];
  return { enabled: false, slotMinutes: 60, stepMinutes: 30, bufferMinutes: 0, minNoticeHours: 2, maxDaysAhead: 30, weekly, reminders: true, waitlist: true, recall: false, recallWeeks: 6 };
};

const pad = (n: number) => String(n).padStart(2, "0");
const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** Offset of a time zone from UTC at a given instant, in minutes (e.g. +120 for Israel in winter). */
export function tzOffsetMinutes(at: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(at))
      .filter((p) => p.type !== "literal")
      .map((p) => [p.type, Number(p.value)])
  ) as Record<string, number>;
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return Math.round((asUtc - at) / 60000);
}

/** The UTC instant of a local date and time in a time zone. "2026-12-08", "10:30" → ms. */
export function zonedToUtc(date: string, time: string, timeZone: string): number {
  const [y, mo, d] = date.split("-").map(Number);
  const guess = Date.UTC(y, mo - 1, d, ...(time.split(":").map(Number) as [number, number]));
  let t = guess - tzOffsetMinutes(guess, timeZone) * 60000;
  t = guess - tzOffsetMinutes(t, timeZone) * 60000; // second pass around DST changes
  return t;
}

/** Local calendar date and time of an instant in a time zone. */
export function utcToZoned(at: number, timeZone: string): { date: string; time: string; weekday: number } {
  const local = new Date(at + tzOffsetMinutes(at, timeZone) * 60000);
  return {
    date: `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`,
    time: `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`,
    weekday: local.getUTCDay(),
  };
}

export const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};

/** Reads a duration like "45 דק'", "1.5 שעות", "60 min", "1h 30m", "90" as minutes. */
export function parseDuration(text: string | undefined, fallback: number): number {
  if (!text) return fallback;
  const s = text.toLowerCase().replace(",", ".");
  const h = s.match(/(\d+(?:\.\d+)?)\s*(h|hr|hrs|hour|hours|ore|ora|שעה|שעות)/);
  const m = s.match(/(\d+)\s*(m|min|mins|minutes|minuti|דק|דקות)/);
  if (h || m) return Math.round((h ? parseFloat(h[1]) * 60 : 0) + (m ? parseInt(m[1]) : 0)) || fallback;
  const n = s.match(/^\s*(\d{1,3})\s*$/);
  return n ? parseInt(n[1]) : fallback;
}

export type Busy = { start: number; end: number };
export type Slot = { start: number; end: number; date: string; time: string };

/**
 * Free slots between two local dates (inclusive), for an appointment of `minutes`.
 * Slots start every stepMinutes within the opening hours, end before closing, keep the buffer
 * around existing bookings, respect the minimum notice and the booking horizon.
 */
export function freeSlots(opts: {
  settings: BookingSettings;
  timeZone: string;
  fromDate: string;
  toDate: string;
  minutes: number;
  busy: Busy[];
  now: number;
  limit?: number;
}): Slot[] {
  const { settings: s, timeZone, minutes } = opts;
  const earliest = opts.now + s.minNoticeHours * 3600e3;
  const latest = opts.now + s.maxDaysAhead * 864e5;
  const out: Slot[] = [];
  for (let date = opts.fromDate; date <= opts.toDate; date = addDays(date, 1)) {
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    for (const range of s.weekly[weekday] ?? []) {
      const open = toMin(range.start);
      const close = toMin(range.end);
      for (let m = open; m + minutes <= close; m += Math.max(5, s.stepMinutes)) {
        const time = `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
        const start = zonedToUtc(date, time, timeZone);
        const end = start + minutes * 60000;
        if (start < earliest || start > latest) continue;
        const clash = opts.busy.some((b) => start < b.end + s.bufferMinutes * 60000 && b.start < end + s.bufferMinutes * 60000);
        if (clash) continue;
        out.push({ start, end, date, time });
        if (opts.limit && out.length >= opts.limit) return out;
      }
    }
  }
  return out;
}
