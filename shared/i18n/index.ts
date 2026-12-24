import { asLocale, localeInfo, type Locale } from "../locale";
import { he, type MessageKey } from "./he";
import { it } from "./it";

export type { MessageKey };
export type Vars = Record<string, string | number>;

const DICTS: Record<Locale, Record<MessageKey, string>> = { he, it };

/** Translates a key for a locale, filling {placeholders}. Unknown keys fall back to Hebrew, then to the key. */
export function translate(locale: unknown, key: MessageKey, vars?: Vars): string {
  const text = DICTS[asLocale(locale)][key] ?? he[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : text;
}

/** Whether a string is a known message key (for keys built at runtime, e.g. tool names). */
export const hasKey = (key: string): key is MessageKey => key in he;

// Formatting helpers, all driven by the locale.
export const fmtNumber = (locale: unknown, n: number) => n.toLocaleString(localeInfo(locale).intl);

export const fmtMoney = (locale: unknown, n: number) => {
  const info = localeInfo(locale);
  return new Intl.NumberFormat(info.intl, { style: "currency", currency: info.currency, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
};

/**
 * 7D.17 N3: instants are shown in the market's time zone (the business's clock), never the browser's or the server's.
 * A value that is already a local calendar date ("2026-12-19") or a local wall time without a zone ("2026-12-19T09:30",
 * a record's date / datetime field) is shown as written.
 */
const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
const zoneFor = (locale: unknown, t: number | string | Date) =>
  typeof t === "string" && (LOCAL_DATE.test(t) || LOCAL_DATE_TIME.test(t)) ? { at: Date.parse(`${t.length === 10 ? `${t}T12:00` : t}Z`), timeZone: "UTC" } : { at: new Date(t).getTime(), timeZone: localeInfo(locale).timeZone };

export const fmtDateTime = (locale: unknown, t: number | string | Date) => {
  const z = zoneFor(locale, t);
  return new Date(z.at).toLocaleString(localeInfo(locale).intl, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: z.timeZone });
};

/** The calendar day in the market's own time zone, so a date near midnight is not shown a day early on the server. */
export const fmtDay = (locale: unknown, t: number | string | Date) => {
  const z = zoneFor(locale, t);
  return new Date(z.at).toLocaleDateString(localeInfo(locale).intl, { timeZone: z.timeZone });
};

/** When something happens, the way people say it: today at 18:00, tomorrow at 9:00, Friday 10:00, 27 Dec 10:00 (the business's clock). */
export const fmtWhen = (locale: unknown, t: number, from = Date.now()) => {
  const { intl, timeZone } = localeInfo(locale);
  const date = (at: number) => new Date(at).toLocaleDateString("en-CA", { timeZone }), day = 864e5;
  const time = new Date(t).toLocaleTimeString(intl, { hour: "2-digit", minute: "2-digit", timeZone }), on = date(t);
  if (on === date(from)) return translate(locale, "when.today", { time });
  if (on === date(from + day)) return translate(locale, "when.tomorrow", { time });
  if (on === date(from - day)) return translate(locale, "when.yesterday", { time });
  return `${new Date(t).toLocaleDateString(intl, t > from && t < from + 6 * day ? { weekday: "long", timeZone } : { day: "numeric", month: "short", timeZone })}, ${time}`;
};

/** The day something is from, in as few words as people use: today, yesterday, 12 Dec, 12 Dec 2025. */
export const fmtFrom = (locale: unknown, t: number, from = Date.now()) => {
  const { intl, timeZone } = localeInfo(locale);
  const date = (at: number) => new Date(at).toLocaleDateString("en-CA", { timeZone }), on = date(t);
  if (on === date(from)) return translate(locale, "when.day.today");
  if (on === date(from - 864e5)) return translate(locale, "when.day.yesterday");
  return new Date(t).toLocaleDateString(intl, { day: "numeric", month: "short", ...(on.slice(0, 4) !== date(from).slice(0, 4) && { year: "numeric" }), timeZone });
};

export const fmtShortDateTime = (locale: unknown, t: number | string | Date) => {
  const z = zoneFor(locale, t);
  return new Date(z.at).toLocaleString(localeInfo(locale).intl, { dateStyle: "short", timeStyle: "short", timeZone: z.timeZone });
};
