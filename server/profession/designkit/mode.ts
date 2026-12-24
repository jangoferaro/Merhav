/**
 * The design toolkit's local switch: DESIGN_TOOLKIT=apply (also "on" or "1") turns it on; anything else, or unset,
 * is off. Read on every call. Off: every function of this profession returns null / "" / the list it was given
 * BEFORE reading anything else, so every request, tool list and tool result is byte-identical to before
 * (offIdentity.test.ts proves it against the pre-change commit).
 *
 * Independent of TAMAR_GUIDANCE (the designers' own training layer: never read or changed here), of
 * SHOTS_KNOWLEDGE (the photography library) and of PROFESSIONAL_GUIDANCE. It changes no budget, cap, permission,
 * check or model choice, and spends nothing: every capability it adds is text and code run locally.
 * DESIGN_TOOLKIT_LOCALES=he (comma list) narrows the markets, for a staged trial.
 * A drift between the core and a locale layer (locale.ts PROBLEMS) keeps every business at off.
 */
import { workspaceLocale } from "../../locale";
import { PROBLEMS } from "./locale";

export type KitMarket = "he" | "it";

export const kitOn = (): boolean => {
  const v = process.env.DESIGN_TOOLKIT?.trim().toLowerCase();
  return v === "apply" || v === "on" || v === "1";
};

/** The business's market when the toolkit is on for it; null otherwise (= off for this business). */
export function kitMarket(ws: string): KitMarket | null {
  if (!kitOn() || PROBLEMS.length) return null;
  try {
    const loc = workspaceLocale(ws);
    if (loc !== "he" && loc !== "it") return null;
    const only = process.env.DESIGN_TOOLKIT_LOCALES?.split(",").map((s) => s.trim()).filter(Boolean);
    if (only?.length && !only.includes(loc)) return null;
    return loc;
  } catch {
    return null;
  }
}
