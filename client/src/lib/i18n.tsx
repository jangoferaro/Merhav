import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { asLocale, DEFAULT_LOCALE, isLocale, localeForHost, localeInfo, LOCALES, type Locale } from "@shared/locale";
import { brandFor } from "@shared/brand";
import { fmtDateTime, fmtDay, fmtFrom, fmtMoney, fmtNumber, fmtWhen, translate, type MessageKey, type Vars } from "@shared/i18n";
import { useAuth } from "./auth";

const STORAGE_KEY = "locale";

/**
 * Locale for visitors who are not logged in: ?lang= wins, then the market domain
 * (aigenti.it is Italian), then the visitor's last choice, then the browser language.
 */
export function guessLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  // A single-market server marks the page itself (<html data-market="it">).
  const market = document.documentElement.dataset.market;
  if (isLocale(market)) return market;
  const q = new URLSearchParams(window.location.search).get("lang");
  if (isLocale(q)) {
    // Remember it, so a campaign link (?lang=it) still holds on the next page.
    safeStorage()?.setItem(STORAGE_KEY, q);
    return q;
  }
  const host = localeForHost(window.location.host);
  if (host) return host;
  const stored = safeStorage()?.getItem(STORAGE_KEY);
  if (isLocale(stored)) return stored;
  const nav = (navigator.language || "").slice(0, 2);
  return isLocale(nav) ? nav : DEFAULT_LOCALE;
}

const safeStorage = () => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

// The locale in effect right now, for helpers that run outside React (fmtDate, api errors).
let current: Locale = DEFAULT_LOCALE;
export const getLocale = () => current;

const Ctx = createContext<{ locale: Locale; setLocale: (l: Locale) => void; locked: boolean }>({ locale: DEFAULT_LOCALE, setLocale: () => {}, locked: false });

/**
 * The workspace locale wins for logged-in users. Public pages (forms, widget) call setLocale with
 * the locale of the business that owns them. Everyone else gets guessLocale().
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const [chosen, setChosen] = useState<Locale>(guessLocale);
  const wsLocale = me?.workspace?.locale;
  const market = me?.market ?? document.documentElement.dataset.market;
  // Single-market instance: one language for everything. Otherwise the workspace decides.
  const locked = isLocale(market);
  const locale: Locale = isLocale(market) ? market : isLocale(wsLocale) ? wsLocale : chosen;
  current = locale;

  useEffect(() => {
    const info = localeInfo(locale);
    document.documentElement.lang = locale;
    document.documentElement.dir = info.dir;
    // The home page keeps the title it is found by (shared/home.ts).
    if (window.location.pathname !== "/") document.title = brandFor(locale).name;
    document.documentElement.dataset.brand = brandFor(locale).key;
  }, [locale]);

  const value = useMemo(
    () => ({
      locale,
      locked,
      setLocale: (l: Locale) => {
        // On a server of one market there is nothing to choose, so nothing of ours is left in a visitor's browser.
        if (!locked) safeStorage()?.setItem(STORAGE_KEY, l);
        setChosen(l);
      },
    }),
    [locale, locked]
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** A page drawn with nobody signed in and no browser: the build takes the words of our home pages this way (server/plainPages.tsx). */
export const InLocale = ({ locale, children }: { locale: Locale; children: ReactNode }) => <Ctx.Provider value={{ locale, setLocale: () => {}, locked: true }}>{children}</Ctx.Provider>;

export function useI18n() {
  const { locale, setLocale, locked } = useContext(Ctx);
  return useMemo(
    () => ({
      locale,
      setLocale,
      /** True on a single-market instance: hide language pickers. */
      locked,
      info: localeInfo(locale),
      brand: brandFor(locale),
      t: (key: MessageKey, vars?: Vars) => translate(locale, key, vars),
      num: (n: number) => fmtNumber(locale, n),
      money: (n: number) => fmtMoney(locale, n),
      date: (t: number | string) => fmtDateTime(locale, t),
      day: (t: number | string) => fmtDay(locale, t),
      /** Today, yesterday, 12 Dec. */
      from: (t: number) => fmtFrom(locale, t),
      /** Today at 18:00, tomorrow at 9:00, 27 Dec, 10:00. */
      when: (t: number) => fmtWhen(locale, t),
    }),
    [locale, setLocale, locked]
  );
}

/** Translation outside components (uses the current locale). */
export const t = (key: MessageKey, vars?: Vars) => translate(current, key, vars);

export const LOCALE_OPTIONS = Object.values(LOCALES).map((l) => ({ value: l.code, label: l.label }));
export { asLocale };
