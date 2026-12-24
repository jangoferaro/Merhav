/**
 * CREATIVE_CARDS: the creative lead's small knowledge layer (core ./core.ts, native layers ./locales), sent only at
 * a NEW concept, to the creative lead only, in the business's own market. Pattern: studio7d15/studioGuidance.ts
 * (env switch, a trace without customer content, a locale table) and profession/core.ts (drift check, market audit).
 *
 * When something is sent (all must hold, all from server state; no free text is read and no model is called):
 *  - CREATIVE_CARDS is on (./switches.ts; default off: "" everywhere, every request byte-identical to before);
 *  - the stage is a new concept: the concept call of an ad job of kind "new", or the creative lead's plan_production;
 *  - the business has a creative lead installed, not paused, holding the studio permission and not denied it;
 *  - at plan_production, the agent whose turn it is IS that creative lead (catalog key "creative");
 *  - the business's market has a layer, and the knowledge passes the drift check and the market-leak audit.
 * The text is capped by size (MAX_CHARS): whole cards in priority order, never a cut card.
 * The cards are knowledge, not facts: they never name a business, a price or a service, and they arrive in their own
 * block after the business's facts, under a heading that says so.
 */
import { auditKnowledge, checkProfession, render, type Core, type LocaleLayer, type MarketMarkers } from "../core";
import { CORE } from "./core";
import { HE } from "./locales/he";
import { IT } from "./locales/it";
import { creativeCards } from "./switches";

export const LAYERS: Readonly<Record<string, LocaleLayer>> = Object.freeze({ he: HE, it: IT });
/** The most characters the block may take in one request (heading included). Whole cards only. */
export const MAX_CHARS = 2200;

const HEAD: Record<string, string> = {
  he: "מנקודת המבט של עמית ותיק (ידע מקצועי, לא עובדות על העסק הזה; העובדות הן רק אלה שלמעלה):",
  it: "Dal punto di vista di un collega esperto (mestiere, non fatti su questa attività; i fatti sono solo quelli sopra):",
};

export type Knowledge = { core: Core; layers: Readonly<Record<string, LocaleLayer>> };
let override: Knowledge | null = null;
/** For tests and the integrator: another knowledge base (null = the real one). */
export function setCreativeKnowledge(k: Knowledge | null) {
  override = k;
}
const knowledge = (): Knowledge => override ?? { core: CORE, layers: LAYERS };

const markersOf = (layers: Readonly<Record<string, LocaleLayer>>): Record<string, MarketMarkers | undefined> => Object.fromEntries(Object.entries(layers).map(([k, L]) => [k, L.markers]));

/** Drift (he/it in sync by id, see ../core.ts) and market leaks (no Hebrew or ₪ in it, no € or Italy in he). */
export function problemsOf(k: Knowledge = knowledge()): string[] {
  const layers = Object.values(k.layers);
  const drift = checkProfession(k.core, layers);
  const pieces = layers.flatMap((L) =>
    render(k.core, L).map((c) => ({ id: `${L.locale}:${c.id}`, scope: { markets: [L.locale] }, text: () => `${c.text} ${HEAD[L.locale] ?? ""}` })),
  );
  return [...drift, ...auditKnowledge(pieces, markersOf(k.layers))];
}

/** The block for one market: whole cards in priority order while they fit under `max`. "" when nothing fits. */
export function composeCards(core: Core, layer: LocaleLayer | undefined, max = MAX_CHARS): { text: string; ids: string[] } {
  if (!layer) return { text: "", ids: [] };
  const head = HEAD[layer.locale] ?? "";
  const cards = render(core, layer)
    .filter((c) => c.stage === "new_concept" && c.text.trim())
    .sort((a, b) => a.priority - b.priority);
  const ids: string[] = [];
  const lines: string[] = [];
  for (const c of cards) {
    const next = [head, ...lines, `- ${c.text.trim()}`].join("\n");
    if (next.length > max) continue;
    lines.push(`- ${c.text.trim()}`);
    ids.push(c.id);
  }
  return lines.length ? { text: [head, ...lines].join("\n"), ids } : { text: "", ids: [] };
}

export type CardsStage = "concepts" | "plan_production";
export type TraceRow = { at: number; ws: string; stage: CardsStage; locale: string; ids: string[]; chars: number; reason: string };
const TRACE: TraceRow[] = [];
/** The last selections (ids, sizes, reasons; never the prompt or any customer content). */
export const creativeCardsTrace = (): readonly TraceRow[] => TRACE;
export const clearCreativeCardsTrace = () => void TRACE.splice(0);
const note = (row: Omit<TraceRow, "at">) => {
  TRACE.push({ ...row, at: Date.now() });
  if (TRACE.length > 200) TRACE.splice(0, TRACE.length - 200);
};

/** The creative lead of the business when it may work: installed, not paused, holding studio and not denied it. */
async function creativeLead(ws: string) {
  const { listAgents } = await import("../../modules/agents");
  const { deniedTools } = await import("../../precedence");
  const a = listAgents(ws).find((x) => x.catalog_key === "creative");
  if (!a || a.paused || !a.tools.includes("studio") || (deniedTools(a.id) as string[]).includes("studio")) return null;
  return a;
}

/**
 * The cards for one request, or "" (off, another stage, an adaptation, another agent, no permission, no layer, a
 * knowledge base that fails its checks).
 */
export async function creativeCardsFor(ws: string, ctx: { stage: CardsStage; kind?: "new" | "adapt"; agentKey?: string | null }): Promise<string> {
  if (!creativeCards()) return "";
  const { workspaceLocale } = await import("../../locale");
  const locale = workspaceLocale(ws) as string;
  const skip = (reason: string) => (note({ ws, stage: ctx.stage, locale, ids: [], chars: 0, reason }), "");
  if (ctx.stage === "concepts" && ctx.kind !== "new") return skip("not_a_new_concept");
  if (ctx.stage === "plan_production" && ctx.agentKey !== "creative") return skip("not_the_creative_lead");
  if (!(await creativeLead(ws))) return skip("no_creative_lead_or_no_permission");
  const k = knowledge();
  if (problemsOf(k).length) return skip("knowledge_fails_checks");
  const { text, ids } = composeCards(k.core, k.layers[locale]);
  if (!text) return skip("no_knowledge_for_market");
  note({ ws, stage: ctx.stage, locale, ids, chars: text.length, reason: "sent" });
  return text;
}
