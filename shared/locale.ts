/**
 * Markets and locales. Adding a market = adding an entry here (plus a dictionary in shared/i18n).
 * The workspace locale decides the UI language, number/date/currency formats and the default
 * language the AI answers in.
 */
export const LOCALE_CODES = ["he", "it"] as const;
export type Locale = (typeof LOCALE_CODES)[number];
export const DEFAULT_LOCALE: Locale = "he";

export type LocaleInfo = {
  code: Locale;
  /** Name of the language in itself, for language pickers. */
  label: string;
  /** English name of the language, used inside AI prompts. */
  languageName: string;
  dir: "rtl" | "ltr";
  /** BCP 47 tag for Intl formatting. */
  intl: string;
  currency: string;
  currencySymbol: string;
  /** International dialling prefix of the market, e.g. "+39". */
  phonePrefix: string;
  /** IANA time zone of the market. */
  timeZone: string;
};

export const LOCALES: Record<Locale, LocaleInfo> = {
  he: {
    code: "he",
    label: "עברית",
    languageName: "Hebrew",
    dir: "rtl",
    intl: "he-IL",
    currency: "ILS",
    currencySymbol: "₪",
    phonePrefix: "+972",
    timeZone: "Asia/Jerusalem",
  },
  it: {
    code: "it",
    label: "Italiano",
    languageName: "Italian",
    dir: "ltr",
    intl: "it-IT",
    currency: "EUR",
    currencySymbol: "€",
    phonePrefix: "+39",
    timeZone: "Europe/Rome",
  },
};

export const isLocale = (v: unknown): v is Locale => typeof v === "string" && (LOCALE_CODES as readonly string[]).includes(v);
export const asLocale = (v: unknown): Locale => (isLocale(v) ? v : DEFAULT_LOCALE);
export const localeInfo = (l: unknown): LocaleInfo => LOCALES[asLocale(l)];

/** English name of the workspace language, for prompts ("Italian", "Hebrew"). */
export const languageName = (l: unknown) => localeInfo(l).languageName;

/** The sentence every AI prompt uses to pick the answer language. */
export const answerLanguageRule = (l: unknown) =>
  `Answer in the language the person writes in. If that is unclear, answer in ${languageName(l)}.`;

/** Hostnames that belong to one market, so visitors who are not logged in see the right language. */
export const MARKET_HOSTS: Record<string, Locale> = {
  "aiuto.it": "it",
  "www.aiuto.it": "it",
};
export const localeForHost = (host: string): Locale | undefined => MARKET_HOSTS[host.toLowerCase().replace(/:\d+$/, "")];
