/**
 * How selected cards read in one market: the heading, the cards (local ones under their own heading), the freedom
 * line, the truth line, and the Unslop credit whenever an Unslop-derived card is in the text (CC BY 4.0).
 */
import { UNSLOP_CREDIT, usesUnslop } from "./core";
import { LOCALES, type KitRendered } from "./locale";

export function renderCards(market: "he" | "it", cards: readonly KitRendered[], o: { freedom?: boolean; truth?: boolean } = {}): string {
  if (!cards.length) return "";
  const L = LOCALES[market];
  const core = cards.filter((c) => !c.local);
  const local = cards.filter((c) => c.local);
  const lines = [
    L.heads.cards,
    ...core.map((c) => `- [${c.id}] ${c.text}`),
    ...(local.length ? [L.heads.local, ...local.map((c) => `- [${c.id}] ${c.text}`)] : []),
    ...(o.freedom === false ? [] : [L.freedom]),
    ...(o.truth === false ? [] : [L.truth]),
    ...(cards.some(usesUnslop) ? [`(${UNSLOP_CREDIT}.)`] : []),
  ];
  return lines.join("\n");
}
