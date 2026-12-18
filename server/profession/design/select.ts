/**
 * The selector (the package's guidance(), re-keyed to the product), shared by every market: it chooses card IDS
 * from the core's logic; the market only supplies the wording. No model call; the input is verified signals only
 * (an unverified or dormant signal is dropped before anything is matched).
 *
 * The cap (N6, at most 2 doctrine principles per request), shared with Prime Brains at the designer's stages:
 *  - Prime Brains off or shadow (nothing of it sent): up to 2 cards;
 *  - Prime Brains apply: up to 1 card, and Prime Brains keeps 2 - (cards sent), so the total is never above 2;
 *  - a card citing the Prime Brains rule that is sent in the same request is skipped (the same principle twice).
 */
import { pbIdsOf, sourcesOf, type CardStage } from "./core";
import { cardsFor, verifiedFor, type DesignCard } from "./locale";

export const CAP = 2;
const ORDER: CardStage[] = ["brief", "choose", "compose", "revise", "handoff"];

export function selectCards(i: { locale: string; stages: CardStage[]; signals: string[]; remaining: number; excludePb?: string[] }): { items: DesignCard[]; reason: string; signals: string[] } {
  const verified = verifiedFor(i.locale);
  const signals = [...new Set(i.signals.filter((s) => verified.has(s)))];
  // T17: no implicit new_work: it is the job's kind, passed by the signal functions like every other signal.
  const have = new Set(signals);
  if (!Number.isSafeInteger(i.remaining) || i.remaining < 1) return { items: [], reason: "no_capacity", signals };
  const ex = new Set(i.excludePb ?? []);
  const options = cardsFor(i.locale)
    .filter((c) => c.text && i.stages.includes(c.stage) && have.has(c.signal))
    .sort((a, b) => a.priority - b.priority || ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage));
  const items: DesignCard[] = [];
  const used = new Set<string>();
  for (const c of options) {
    if (pbIdsOf(c).some((id) => ex.has(id))) continue;
    if (sourcesOf(c).every((s) => used.has(s))) continue;
    items.push(c);
    sourcesOf(c).forEach((s) => used.add(s));
    if (items.length >= Math.min(CAP, i.remaining)) break;
  }
  return { items, reason: items.length ? `signals:${signals.join(",") || "default"}` : "no_match", signals };
}
/** How many cards a request may carry, given whether Prime Brains sends text in it. */
export const cardRoom = (pbSends: boolean) => (pbSends ? 1 : CAP);
