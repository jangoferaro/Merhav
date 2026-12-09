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

export const fmtDateTime = (locale: unknown, t: number | string | Date) =>
  new Date(t).toLocaleString(localeInfo(locale).intl, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** The calendar day in the market's own time zone, so a date near midnight is not shown a day early on the server. */
export const fmtDay = (locale: unknown, t: number | string | Date) => new Date(t).toLocaleDateString(localeInfo(locale).intl, { timeZone: localeInfo(locale).timeZone });

export const fmtShortDateTime = (locale: unknown, t: number | string | Date) =>
  new Date(t).toLocaleString(localeInfo(locale).intl, { dateStyle: "short", timeStyle: "short" });
