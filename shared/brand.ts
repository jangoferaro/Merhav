import { asLocale, type Locale } from "./locale";

/**
 * Brand settings: change these to rename the whole platform.
 * They are used by the UI, the public pages, the widget and the AI prompts.
 * Each market is its own product: BEESNESS.ai in Israel, AIGENTI.it in Italy.
 */
export type Brand = {
  /** Stable id, set as <html data-brand> so the stylesheet can apply the brand's look. */
  key: "beesness" | "aiuto";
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
    // BEESNESS.ai brand book v1.0: Forest for logo and headings, Lavender surfaces, Orange for action.
    key: "beesness",
    name: "BEESNESS.ai",
    nameEn: "BEESNESS.ai",
    tagline: "צוות שלם. מטרה אחת: יותר מכירות.",
    primary: "#193D33",
    domain: "beesness.ai",
    supportEmail: "",
  },
  it: {
    key: "aiuto",
    name: "AIGENTI.it",
    nameEn: "AIGENTI.it",
    tagline: "Più contatti. Più vendite.", // from the AIGENTI brand pack
    // Mandarino, a shade deeper than the guide's #FF6235 so white text on it passes WCAG AA.
    primary: "#C93F12",
    domain: "aigenti.it",
    supportEmail: "",
  },
};

export const brandFor = (locale: unknown): Brand => BRANDS[asLocale(locale)];

/** Default (Hebrew market) brand. Prefer brandFor(locale) in new code. */
export const BRAND = BRANDS.he;
