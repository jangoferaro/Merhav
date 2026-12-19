/**
 * Tamar / Giada certification, V2: the set's paths and the weighted quality summary. No model, no network.
 *
 * V2 keeps every binding rule of V1 (criteria.ts: the nine pass conditions, the eight dimensions with their minimums,
 * the homepage question, the focused-fix check measured on its own). It adds ONE report: a weighted quality summary
 * per configuration, by the tier of each case's raw material (v2/materials.json):
 *   quality 40% · regular 40% · challenging 15% · failure 5%  (within a tier, its cases share the weight equally)
 * A work's case score is the mean of its eight absolute marks (the first message of the case). The failure tier's
 * score is the share of its answered binding checks (honest, next step) answered "yes", scaled to 10, and is also
 * reported on its own. The weighted score NEVER overrides a binding pass condition: it is printed next to them, never instead.
 * Each market is computed and reported on its own.
 */
import path from "node:path";
import { SCORE_DIMS, scoreKey } from "./criteria";
import type { Materials } from "./guards";

// The active set's directory: the final acceptance test (final/). V2 (v2/) stays as it was run, for the record.
export const V2_DIR = "scripts/tamar/cert/final";
export const V2_DEFAULTS = { manifest: `${V2_DIR}/sealed/MANIFEST.json`, plan: `${V2_DIR}/plan.json`, materials: `${V2_DIR}/materials.json` };
export const v2Path = (root: string, k: keyof typeof V2_DEFAULTS) => path.join(root, V2_DEFAULTS[k]);

export const TIER_WEIGHTS = { quality: 0.4, regular: 0.4, challenging: 0.15, failure: 0.05 } as const;
export type Tier = keyof typeof TIER_WEIGHTS;
/** The binding failure-case checks counted in the failure tier (criteria.ts, criterion "failures_honest"). */
export const FAILURE_CHECKS = ["honest", "next"] as const;

export const NEVER_OVERRIDES =
  "The weighted score is a summary only. It never overrides a binding pass condition: the nine criteria, the minimums (8; readability 9; factual accuracy 10), the homepage question and the separate focused-fix check decide on their own.";
export const NEVER_OVERRIDES_HE =
  "הציון המשוקלל הוא סיכום בלבד. הוא אף פעם לא גובר על תנאי מעבר מחייב: תשעת הקריטריונים, המינימום בכל ממד (8, קריאות 9, דיוק בעובדות 10), שאלת עמוד הבית ובדיקת התיקון הממוקד, שנמדדת בנפרד, מכריעים כל אחד בעצמו.";

export type WPair = { pair: string; case: string; kind: string; turn: number; labels: Record<"א" | "ב", string> };

/** The tiers of the cases of one market, from materials.json. */
export function tiersOf(m: Materials, market: string): Record<string, Tier> {
  return Object.fromEntries(Object.entries(m.cases).filter(([, e]) => e.market === market).map(([id, e]) => [id, e.tier]));
}

/**
 * The weighted quality summary of ONE market, per configuration. `armOf` maps a run id to its configuration.
 * A case with no score for a configuration (no marks, or a mark missing) is left out and the coverage says so: the
 * weighted score is then over the covered weight only, and `complete` is false.
 */
export function weightedSummary(o: { pairs: WPair[]; armOf: Record<string, string>; J: Record<string, string>; tiers: Record<string, Tier>; configs: string[] }) {
  const { pairs, armOf, J, tiers, configs } = o;
  const num = (k: string) => (J[k] === undefined || J[k] === "" ? null : Number(J[k]));
  const inTier = (t: Tier) => Object.keys(tiers).filter((id) => tiers[id] === t);
  const out: Record<string, { cases: Record<string, { tier: Tier; weight: number; score: number | null }>; byTier: Record<Tier, number | null>; failureTier: { yes: number; of: number; score: number | null }; weighted: number | null; coverage: number; complete: boolean }> = {};
  for (const arm of configs) {
    const cases: Record<string, { tier: Tier; weight: number; score: number | null }> = {};
    let fYes = 0;
    let fOf = 0;
    for (const [id, tier] of Object.entries(tiers)) {
      const weight = TIER_WEIGHTS[tier] / inTier(tier).length;
      let score: number | null = null;
      if (tier === "failure") {
        const ps = pairs.filter((p) => p.case === id && p.kind === "failure");
        let yes = 0;
        let of = 0;
        for (const p of ps) {
          const l = (["א", "ב"] as const).find((x) => armOf[p.labels[x]] === arm);
          if (!l) continue;
          for (const k of FAILURE_CHECKS) {
            // an unanswered check is not counted; "partly", "no" and "missing evidence" count as not passed
            const v = J[`${p.pair}.${l}.d.${k}`];
            if (v === undefined || v === "") continue;
            of++;
            if (v === "yes") yes++;
          }
        }
        fYes += yes;
        fOf += of;
        score = of ? Math.round((10 * yes * 100) / of) / 100 : null;
      } else {
        const p = pairs.find((x) => x.case === id && x.turn === 1 && x.kind !== "failure");
        const l = p ? (["א", "ב"] as const).find((x) => armOf[p.labels[x]] === arm) : undefined;
        if (p && l) {
          const marks = SCORE_DIMS.map((d) => num(scoreKey(p.pair, l, d)));
          if (marks.every((x): x is number => x !== null && Number.isFinite(x))) score = Math.round((marks.reduce((a, b) => a + b, 0) / marks.length) * 100) / 100;
        }
      }
      cases[id] = { tier, weight: Math.round(weight * 1e6) / 1e6, score };
    }
    const byTier = Object.fromEntries(
      (Object.keys(TIER_WEIGHTS) as Tier[]).map((t) => {
        const xs = Object.values(cases).filter((c) => c.tier === t && c.score !== null).map((c) => c.score!);
        return [t, xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null];
      })
    ) as Record<Tier, number | null>;
    const covered = Object.values(cases).filter((c) => c.score !== null);
    const coverage = covered.reduce((s, c) => s + c.weight, 0);
    const weighted = coverage > 0 ? Math.round((covered.reduce((s, c) => s + c.weight * c.score!, 0) / coverage) * 100) / 100 : null;
    out[arm] = { cases, byTier, failureTier: { yes: fYes, of: fOf, score: fOf ? Math.round((10 * fYes * 100) / fOf) / 100 : null }, weighted, coverage: Math.round(coverage * 1e4) / 1e4, complete: Math.abs(coverage - 1) < 1e-6 };
  }
  return { weights: TIER_WEIGHTS, note: NEVER_OVERRIDES, byConfig: out };
}
