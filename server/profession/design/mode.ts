/**
 * The local experiment switch of the design profession (both markets: Tamar in Hebrew, Giada in Italian).
 * TAMAR_GUIDANCE=off|shadow|apply (anything else, or unset, = off); the name is kept from the Tamar track.
 * Read on every call.
 *  off     nothing is computed, nothing is recorded, every request is byte-identical to before, in every market;
 *  shadow  the selection is computed and recorded (ids, signals, sizes; never content), requests unchanged;
 *  apply   the selected cards in the business's market wording, the code-chosen school units, the market's font
 *          list and local conventions and the judgement steps are sent.
 * A market without a locale layer, or any drift between the core and a locale layer (locale.ts PROBLEMS), keeps
 * the business at off. TAMAR_GUIDANCE_LOCALES=he (comma list) narrows the markets, for a staged trial.
 * It never turns on Prime Brains (PROFESSIONAL_GUIDANCE) or the critic's guidance, and changes no budget, cap,
 * permission or check.
 */
import { workspaceLocale } from "../../locale";
import { layerFor, PROBLEMS, type DesignLocale } from "./locale";

export type TamarMode = "off" | "shadow" | "apply";
export const systemTamarMode = (): TamarMode => {
  const v = process.env.TAMAR_GUIDANCE?.trim();
  return v === "shadow" || v === "apply" ? v : "off";
};
/** The business's market layer, when the switch is on for it. */
export function designLocale(ws: string): DesignLocale | null {
  if (systemTamarMode() === "off" || PROBLEMS.length) return null;
  try {
    const loc = workspaceLocale(ws);
    const only = process.env.TAMAR_GUIDANCE_LOCALES?.split(",").map((s) => s.trim()).filter(Boolean);
    if (only?.length && !only.includes(loc)) return null;
    return layerFor(loc);
  } catch {
    return null;
  }
}
export function tamarMode(ws: string): TamarMode {
  const m = systemTamarMode();
  if (m === "off") return "off";
  return designLocale(ws) ? m : "off";
}
export const tamarApply = (ws: string) => tamarMode(ws) === "apply";
