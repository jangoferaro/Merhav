/**
 * The design toolkit's locale registry: one layer per market, both checked against the ONE core with the shared
 * drift guard (../core.ts checkProfession). A drift keeps every business at off (mode.ts).
 */
import { checkProfession, render, type LocaleLayer, type Rendered } from "../core";
import { CORE, type KitStage } from "./core";
import { HE } from "./locales/he";
import { IT } from "./locales/it";

export type KitLocale = LocaleLayer & {
  heads: { cards: string; local: string; checks: string };
  /** Creative freedom, said once per rendering. */
  freedom: string;
  /** The product's truth rule, said once per rendering (never negotiable, unlike the cards). */
  truth: string;
  /** Hype words the deterministic copy check looks for, in this market's language. */
  hype: readonly string[];
};

export const LOCALES: Readonly<Record<"he" | "it", KitLocale>> = Object.freeze({ he: HE, it: IT });
export const PROBLEMS: readonly string[] = Object.freeze(checkProfession(CORE, Object.values(LOCALES)));

export type KitRendered = Rendered & { stage: KitStage };
const cache = new Map<string, KitRendered[]>();
export function cardsFor(market: "he" | "it"): KitRendered[] {
  if (!cache.has(market)) cache.set(market, render(CORE, LOCALES[market]) as KitRendered[]);
  return cache.get(market)!;
}
/** Verified signals in this market: the core's plus the locale's own. */
export function verifiedFor(market: "he" | "it"): Set<string> {
  const out = new Set(Object.entries(CORE.signals).filter(([, v]) => v.source).map(([k]) => k));
  for (const [k, v] of Object.entries(LOCALES[market].localSignals)) if (v.source) out.add(k);
  return out;
}
