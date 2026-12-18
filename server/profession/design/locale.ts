/**
 * The design profession's locale registry: one layer per market, all checked against the ONE core.
 * Adding a market = adding a file in locales/ and a line here; the drift check (../core.ts) then requires a native
 * rendering of every live core card before anything is sent in that market.
 */
import { checkProfession, render, type LocaleLayer, type Rendered } from "../core";
import { CORE, type CardStage } from "./core";
import { HE } from "./locales/he";
import { IT } from "./locales/it";

/** What a design market adds to the generic locale layer. */
export type DesignLocale = LocaleLayer & {
  /** The market's designer (for records and documents only; never used to select anything). */
  designer: string;
  heads: { cards: string; units: string; local: string };
  /** Local signals from the business's structured characters (never from meaning or free text). */
  detect: (b: { name: string; serviceNames: string[] }) => string[];
  /** The families the engine can set in this market's script. */
  fontsText: () => string;
  /** Local typography, culture and reading conventions, sent with the compose step. */
  craft: string;
  /** Hebrew morphology in her recall (heb.ts). */
  hebrewStems: boolean;
  /** Gate the 7D.7 pottery-line connotation words in her recall glossary (G6). */
  neutralGlossary: boolean;
};

export const LOCALES: Readonly<Record<string, DesignLocale>> = Object.freeze({ he: HE, it: IT });
export const PROBLEMS: readonly string[] = Object.freeze(checkProfession(CORE, Object.values(LOCALES)));

export const layerFor = (locale: string): DesignLocale | null => LOCALES[locale] ?? null;

export type DesignCard = Rendered & { stage: CardStage };
const cache = new Map<string, DesignCard[]>();
/** The cards one market can be sent: core logic with that market's wording, plus its local cards. */
export function cardsFor(locale: string): DesignCard[] {
  const L = layerFor(locale);
  if (!L) return [];
  if (!cache.has(locale)) cache.set(locale, render(CORE, L) as DesignCard[]);
  return cache.get(locale)!;
}
/** Verified signals in this market: the core's plus the locale's own. */
export function verifiedFor(locale: string): Set<string> {
  const L = layerFor(locale);
  const out = new Set(Object.entries(CORE.signals).filter(([, v]) => v.source).map(([k]) => k));
  for (const [k, v] of Object.entries(L?.localSignals ?? {})) if (v.source) out.add(k);
  return out;
}
