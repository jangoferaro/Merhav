/**
 * Design profession core: craft reference chosen by code, per stage and verified signal (gap G1 / chat finding c).
 * No model call, no word matching: a fixed table from signal to one unit of the design school (school/*.json).
 * At most two units per request. Shared by every market (the school is one); a unit keyed to a
 * locale's own signal (mixed_script) can only fire in that locale. The font list is the locale's (locales/*.ts).
 *
 * These are reference units (like the result of recall_design_knowledge), not doctrine principles: N6's limit of
 * two principles per request is applied to the decision cards (select.ts), and the units have their own limit of
 * two. TAMAR_GUIDANCE_SCHOOL=off removes them (ablation).
 * T9: a unit is sent in the market's version (its market spans resolved), and a unit tagged for another market is
 * skipped, like any unit that does not exist: the next row of the table takes its place.
 */
import { domains, forMarket, type Market } from "../../modules/design/school";
import type { CardStage } from "./core";

type Ref = { domain: string; kind: "principle" | "failure"; name: string };
const P = (domain: string, name: string): Ref => ({ domain, kind: "principle", name });
const F = (domain: string, name: string): Ref => ({ domain, kind: "failure", name });

/** Signal -> unit, per stage, in priority order (the first matching signals win). */
export const UNIT_FOR: Record<CardStage, [string, Ref][]> = {
  brief: [
    ["no_photo", P("illustration", "Use illustration for what photos cannot show")],
    ["new_work", P("visual_concept_development", "Start from one sharp insight")],
    ["new_work", P("ad_design", "Benefit, not feature")],
  ],
  choose: [
    ["similar_routes", F("art_direction", "Layout variations mistaken for concepts")],
    ["no_photo", P("visual_concept_development", "The concept must be renderable")],
    ["new_work", F("visual_concept_development", "No idea, just style")],
  ],
  compose: [
    ["many_prices", P("visual_hierarchy", "Price and offer hierarchy")],
    ["photo_weak", P("product_photography", "Source quality gate")],
    ["vertical_format", P("social_design", "Safe zones for vertical formats")],
    ["mixed_script", P("hebrew_typography", "Optical size matching with Latin")],
    ["owner_photo", P("compositing", "Decide: believable or graphic")],
    ["price_fact", P("visual_hierarchy", "Price and offer hierarchy")],
    ["series", P("visual_identity_branding", "Flexible but bounded")],
    ["new_work", P("visual_hierarchy", "Write the reading order first")],
    ["new_work", P("social_design", "Minimum type sizes at native resolution")],
  ],
  revise: [
    ["material", P("critique", "Prioritize by severity")],
    ["tech_block", P("critique", "Separate technical from artistic")],
    ["no_stop", P("visual_psychology", "Pre-attentive features win the first glance")],
    ["typography", P("social_design", "Minimum type sizes at native resolution")],
    ["restates", F("visual_concept_development", "No idea, just style")],
    ["not_owned", F("art_direction", "Generic stock look")],
    ["*", P("visual_hierarchy", "One variable per level change")],
  ],
  handoff: [],
};

export type Unit = { key: string; text: string };
function unitText(r: Ref, market: Market): Unit | null {
  const d = domains().find((x) => x.key === r.domain);
  if (!d) return null;
  if (r.kind === "principle") {
    const raw = d.principles.find((x) => x.name === r.name);
    const p = raw && forMarket(d, raw, market);
    return p ? { key: `${r.domain}/${r.name}`, text: `[${d.title.en}] ${p.name}: ${p.rule}${p.apply ? ` Apply: ${p.apply}` : ""}` } : null;
  }
  const raw = d.failures.find((x) => x.failure === r.name);
  const f = raw && forMarket(d, raw, market);
  return f ? { key: `${r.domain}/${r.name}`, text: `[${d.title.en}, common failure] ${f.failure}: ${f.symptom} Fix: ${f.fix}` } : null;
}

/** Up to `max` units for these stages and signals, in table order, never the same unit twice. */
export function schoolUnits(stages: CardStage[], signals: string[], max = 2, exclude: string[] = [], market: Market = "he"): Unit[] {
  if (process.env.TAMAR_GUIDANCE_SCHOOL === "off") return [];
  // T17: new_work comes with the signals (the job's kind); "*" rows are the stage's own default.
  const have = new Set([...signals, "*"]);
  const out: Unit[] = [];
  const seen = new Set(exclude);
  for (const st of stages)
    for (const [sig, ref] of UNIT_FOR[st]) {
      if (out.length >= max) return out;
      if (!have.has(sig)) continue;
      const u = unitText(ref, market);
      if (!u || seen.has(u.key)) continue;
      seen.add(u.key);
      out.push(u);
    }
  return out;
}

