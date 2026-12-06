import { asLocale, type Locale } from "./locale";

/**
 * Brand settings: change these to rename the whole platform.
 * They are used by the UI, the public pages, the widget and the AI prompts.
 * Each market can have its own brand name (Italy sells the product as AIUTO.it).
 */
export type Brand = {
  /** Stable id, set as <html data-brand> so the stylesheet can apply the brand's look. */
  key: "mivne" | "aiuto";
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
    key: "mivne",
    name: "מבנה",
    nameEn: "Mivne",
    tagline: "בונים, מפעילים ומגדילים את העסק שלכם עם AI",
    primary: "#4f46e5",
    domain: "",
    supportEmail: "",
  },
  it: {
    key: "aiuto",
    name: "AIUTO.it",
    nameEn: "AIUTO.it",
    tagline: "Più clienti. Più vendite.",
    // Mandarino, a shade deeper than the guide's #FF6235 so white text on it passes WCAG AA.
    primary: "#C93F12",
    domain: "aiuto.it",
    supportEmail: "",
  },
};

export const brandFor = (locale: unknown): Brand => BRANDS[asLocale(locale)];

/** Default (Hebrew market) brand. Prefer brandFor(locale) in new code. */
export const BRAND = BRANDS.he;
