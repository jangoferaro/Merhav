/** Languages a business page can be shown in besides the business's own (the "languages" add-on). */
export const SITE_LANGS = {
  en: { label: "English", name: "English", dir: "ltr" },
  ar: { label: "العربية", name: "Arabic (Modern Standard, simple and warm)", dir: "rtl" },
  ru: { label: "Русский", name: "Russian (polite вы)", dir: "ltr" },
  fr: { label: "Français", name: "French (vous)", dir: "ltr" },
  es: { label: "Español", name: "Spanish", dir: "ltr" },
  de: { label: "Deutsch", name: "German (Sie)", dir: "ltr" },
  am: { label: "አማርኛ", name: "Amharic", dir: "ltr" },
  he: { label: "עברית", name: "Hebrew", dir: "rtl" },
  it: { label: "Italiano", name: "Italian", dir: "ltr" },
} as const;
export type SiteLang = keyof typeof SITE_LANGS;
export const SITE_LANG_KEYS = Object.keys(SITE_LANGS) as SiteLang[];
export const isSiteLang = (v: unknown): v is SiteLang => typeof v === "string" && v in SITE_LANGS;

/** The order each market offers them in, its own language left out: Italy's visitors are mostly tourists (en, de, fr, es). */
const MARKET_ORDER: Record<string, SiteLang[]> = {
  he: ["en", "ar", "ru", "fr", "es", "de", "am", "it"],
  it: ["en", "de", "fr", "es", "ru", "ar", "he"],
};
export const siteLangOptions = (base: string): SiteLang[] => MARKET_ORDER[base] ?? SITE_LANG_KEYS.filter((l) => l !== base);
