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

/** A selected card; `folded` = the folded cards whose wording rides on it (T21), in the order appended. */
export type SelectedCard = DesignCard & { folded?: string[] };

export function selectCards(i: { locale: string; stages: CardStage[]; signals: string[]; remaining: number; excludePb?: string[] }): { items: SelectedCard[]; reason: string; signals: string[]; folded: { id: string; host: string }[] } {
  const verified = verifiedFor(i.locale);
  const signals = [...new Set(i.signals.filter((s) => verified.has(s)))];
  // T17: no implicit new_work: it is the job's kind, passed by the signal functions like every other signal.
  const have = new Set(signals);
  if (!Number.isSafeInteger(i.remaining) || i.remaining < 1) return { items: [], reason: "no_capacity", signals, folded: [] };
  const ex = new Set(i.excludePb ?? []);
  const options = cardsFor(i.locale)
    .filter((c) => c.text && !c.foldInto?.length && i.stages.includes(c.stage) && have.has(c.signal))
    .sort((a, b) => a.priority - b.priority || ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage));
  const items: SelectedCard[] = [];
  const used = new Set<string>();
  for (const c of options) {
    if (pbIdsOf(c).some((id) => ex.has(id))) continue;
    if (sourcesOf(c).every((s) => used.has(s))) continue;
    items.push(c);
    sourcesOf(c).forEach((s) => used.add(s));
    if (items.length >= Math.min(CAP, i.remaining)) break;
  }
  // T21: a folded card (core foldInto) is never a card of its own and takes no room under the cap. Only when ITS
  // signal holds, its wording is appended to a host sent in this request (its first named host, else the last card
  // of its stage). Nothing is appended when no card of its stage was sent, or when its principle is already there.
  const folded: { id: string; host: string }[] = [];
  for (const f of cardsFor(i.locale).filter((c) => c.text && c.foldInto?.length && i.stages.includes(c.stage) && have.has(c.signal))) {
    if (pbIdsOf(f).some((id) => ex.has(id)) || sourcesOf(f).every((s) => used.has(s))) continue;
    const named = items.findIndex((x) => f.foldInto!.includes(x.id));
    const at = named >= 0 ? named : items.map((x) => x.stage).lastIndexOf(f.stage);
    if (at < 0) continue;
    items[at] = { ...items[at], text: `${items[at].text} ${f.text}`, folded: [...(items[at].folded ?? []), f.id] };
    sourcesOf(f).forEach((s) => used.add(s));
    folded.push({ id: f.id, host: items[at].id });
  }
  const why = folded.length ? `; folded ${folded.map((x) => `${x.id} into ${x.host}`).join(", ")}` : "";
  return { items, reason: items.length ? `signals:${signals.join(",") || "default"}${why}` : "no_match", signals, folded };
}
/** How many cards a request may carry, given whether Prime Brains sends text in it. */
export const cardRoom = (pbSends: boolean) => (pbSends ? 1 : CAP);
