/**
 * Focused retrieval: for one stage, the few cards whose verified signals hold (never the whole library). Shared by
 * both markets: the core chooses card IDS, the market supplies the wording.
 *  - at most CORE_CAP core cards (by priority), and at most one local card of the market for that stage;
 *  - an unverified signal is dropped before anything is matched.
 */
import { STAGES, type KitStage } from "./core";
import { cardsFor, verifiedFor, type KitRendered } from "./locale";

export const CORE_CAP = 3;

export function selectKit(i: { market: "he" | "it"; stage: KitStage; signals: string[]; cap?: number }): { cards: KitRendered[]; signals: string[]; reason: string } {
  if (!STAGES.includes(i.stage)) return { cards: [], signals: [], reason: "unknown_stage" };
  const verified = verifiedFor(i.market);
  const signals = [...new Set(i.signals.filter((s) => verified.has(s)))];
  const have = new Set(signals);
  const pool = cardsFor(i.market).filter((c) => c.stage === i.stage && have.has(c.signal));
  const core = pool.filter((c) => !c.local).sort((a, b) => a.priority - b.priority).slice(0, Math.max(0, i.cap ?? CORE_CAP));
  const local = pool.filter((c) => c.local).sort((a, b) => a.priority - b.priority).slice(0, 1);
  const cards = [...core, ...local];
  return { cards, signals, reason: cards.length ? `stage:${i.stage};signals:${signals.join(",")}` : "no_match" };
}
