/**
 * The switch of the photography knowledge (commercial shots). SHOTS_KNOWLEDGE=on turns it on; anything else, or
 * unset, is off: nothing is read, nothing is added, every request is byte-identical to before, in every market.
 * SHOTS_KNOWLEDGE_LOCALES=he (comma list) narrows the markets, for a staged trial. Read on every call.
 *
 * It is a separate capability from the designers' guidance layer (TAMAR_GUIDANCE) and from Prime Brains
 * (PROFESSIONAL_GUIDANCE): it never reads, turns on or changes either, and changes no budget, cap, permission or check.
 * A library that fails its drift or market-leak check (core.ts PROBLEMS) keeps every business at off.
 */
import { workspaceLocale } from "../../locale";
import { LOCALES, PROBLEMS } from "./core";

export const shotsOn = () => process.env.SHOTS_KNOWLEDGE?.trim() === "on";

/** The business's market for this knowledge, or null when it is off for that business. */
export function shotsMarket(ws: string): "he" | "it" | null {
  if (!shotsOn() || PROBLEMS.length) return null;
  try {
    const loc = workspaceLocale(ws);
    const only = process.env.SHOTS_KNOWLEDGE_LOCALES?.split(",").map((s) => s.trim()).filter(Boolean);
    if (only?.length && !only.includes(loc)) return null;
    return loc === "he" || loc === "it" ? (LOCALES[loc] ? loc : null) : null;
  } catch {
    return null;
  }
}
