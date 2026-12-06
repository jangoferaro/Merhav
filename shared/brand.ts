import { asLocale, type Locale } from "./locale";

/**
 * Brand settings: change these to rename the whole platform.
 * They are used by the UI, the public pages, the widget and the AI prompts.
 * Each market can have its own brand name (Italy sells the product as AIUTO.it).
 */
export type Brand = {
  name: string;
  /** Latin-script name, used inside AI prompts. */
  nameEn: string;
  tagline: string;
  /** Main colour (Tailwind-compatible hex). */
  primary: string;
  domain: string;
  supportEmail: string;
};

const BRANDS: Record<Locale, Brand> = {
  he: {
    name: "מבנה",
    nameEn: "Mivne",
    tagline: "בונים, מפעילים ומגדילים את העסק שלכם עם AI",
    primary: "#4f46e5",
    domain: "",
    supportEmail: "",
  },
  it: {
    name: "AIUTO.it",
    nameEn: "AIUTO.it",
    tagline: "Più clienti. Più vendite.",
    primary: "#4f46e5",
    domain: "aiuto.it",
    supportEmail: "",
  },
};

export const brandFor = (locale: unknown): Brand => BRANDS[asLocale(locale)];

/** Default (Hebrew market) brand. Prefer brandFor(locale) in new code. */
export const BRAND = BRANDS.he;
