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

/**
 * The grammar clause of each language (how to write it well), one per locale. Version 1 of the language rule sends
 * every clause to every market; version 2 sends only the market's own language (T12, Giada review I-10: the Hebrew
 * clause, with Hebrew words, reached every Italian agent). Which version a business is on is stored per business and
 * moves only through a release (server/upgrades/coreTexts.ts).
 */
export const GRAMMAR_CLAUSES: Record<Locale, string> = {
  // Hebrew is gendered: a reply that switches between "אני יכול" and "אני צריכה", or writes "ספר/י", reads as a machine.
  he: " When writing Hebrew: refer to yourself in one grammatical gender for the whole conversation (masculine, unless your name is clearly feminine), and address the customer in the plural form (ספרו, תכתבו, תגיעו), never with slashes like ספר/י, unless they told you their gender.",
  it: " When writing Italian: agree adjectives about yourself with your name's gender, mirror the customer's tu or Lei for the whole conversation, and never use slash forms like caro/a.",
};

/**
 * The sentence every AI prompt uses to pick the answer language. `grammar`: "all" (version 1, as shipped: every
 * language's clause, in LOCALE_CODES order) or "market" (version 2: only the clause of the market's language).
 * `also` (T19, used only with "market"): the languages of an explicit output target taken from structured state
 * (the open ad job's delivery language), whose clauses are added after the market's own. For a Hebrew business with
 * an Italian target the sentence is byte-identical to version 1.
 */
export const answerLanguageRule = (l: unknown, grammar: "all" | "market" = "all", also: readonly Locale[] = []) =>
  `Answer in the language the person writes in. If that is unclear, answer in ${languageName(l)}.` +
  (grammar === "all" ? LOCALE_CODES.map((c) => GRAMMAR_CLAUSES[c]) : [asLocale(l), ...LOCALE_CODES.filter((c) => c !== asLocale(l) && also.includes(c))].map((c) => GRAMMAR_CLAUSES[c])).join("");

/** Hostnames that belong to one market, so visitors who are not logged in see the right language. */
export const MARKET_HOSTS: Record<string, Locale> = {
  "aigenti.it": "it",
  "www.aigenti.it": "it",
};
export const localeForHost = (host: string): Locale | undefined => MARKET_HOSTS[host.toLowerCase().replace(/:\d+$/, "")];
