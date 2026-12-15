/**
 * 7D.8 part 4: unit economics from the dry runs' per-call costs (sizes measured where marked) and the measured
 * run 02. Every figure is labelled measured / calculated / estimate (unproven). Writes docs/agents-audit/7d8/economics.json.
 *
 *   npx tsx scripts/studio-lab/phase7d8/economics.mts
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const SIM = path.join(ROOT, "docs/agents-audit/7d8/sim");
const read = (d: string) => JSON.parse(fs.readFileSync(path.join(SIM, d, "summary.json"), "utf8")) as { calls: { kind: string; usd: number }[] };
const base = read("pipeline-h1-cap1.00");
const cost = (k: string, nth = 0) => base.calls.filter((c) => c.kind === k)[nth]?.usd ?? 0;
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

const plan = cost("plan");
const concepts = cost("concepts");
const produce = cost("produce");
const critique = cost("blind") + cost("judge");
const fix = cost("fix");
const firstVersion = plan + concepts + produce + critique;
const withFix = firstVersion + fix;
const full = withFix + critique;
const APPROVAL = 0.8; // estimate: the target's own assumption, no owner decisions measured yet
const AI_IMAGE = 0.19; // calculated: gpt-image-2 high 1024x1536 = 5,488 tokens x $30/M + input
const ADAPT = plan + produce * 0.5 + critique; // estimate: an adaptation has no concept call and a shorter document
const perApprovedOriginal = full / APPROVAL;

// A month per business, as pieces delivered: originals vs adaptations, sizes in code, reuse.
const mixes = {
  all_original: { original: 1, adapt: 0, formats: 0, reuse: 0, aiImageShare: 0.25 },
  mixed: { original: 1, adapt: 1, formats: 2, reuse: 1, aiImageShare: 0.25 }, // 5 pieces: 1 new idea, 1 text/price change, 2 other sizes, 1 reused
};
const month = (n: number, m: (typeof mixes)["mixed"]) => {
  const pieces = m.original + m.adapt + m.formats + m.reuse;
  const perSet = (m.original * full + m.adapt * ADAPT) / APPROVAL + m.original * m.aiImageShare * AI_IMAGE;
  const perPiece = perSet / pieces;
  return { pieces: n, usd: r4(perPiece * n), perPiece: r4(perPiece) };
};
const out = {
  note: "Per-call costs: the dry runs' usage sized from measurements (see scripted8.ts SIZE: concepts output, produce output and the critic pair measured; plan, produce input and fix calculated). Prices Opus 5.5 $4/$20 per 1M, no cache (fresh structured calls).",
  perCall: { plan: r4(plan), concepts: r4(concepts), produce: r4(produce), critique: r4(critique), fix: r4(fix), basis: { plan: "calculated", concepts: "measured run 02 + photo", produce: "output measured, input calculated", critique: "measured 7D.4", fix: "calculated" } },
  perAttempt: { critiquedFirstVersion: r4(firstVersion), withFix: r4(withFix), withFixAndRecritique: r4(full), basis: "calculated from the above" },
  comparison: { agentPath7D7Sim: 0.7605, run02Measured: 0.5903, basis: "7D.7 dry simulation; run 02 measured (stopped before the critique)" },
  target: { perApproved: 0.3, approval: APPROVAL, perAttempt: 0.24, perApprovedOriginal: r4(perApprovedOriginal), gapPerAttempt: r4(full - 0.24), basis: "approval 80% is an estimate (no owner decisions measured)" },
  kinds: {
    original: { usd: r4(full), basis: "calculated" },
    adaptation_text_or_price: { usd: r4(ADAPT), basis: "estimate (not run): no concept call, half the document" },
    format_adaptation: { usd: 0, basis: "measured: derive_formats is local code" },
    fix_round: { usd: r4(fix + critique), basis: "calculated (fix + its critique)" },
    ai_image: { usd: AI_IMAGE, basis: "calculated from the provider's token formula (5,488 tokens measured in 6C)" },
    reuse: { usd: 0, basis: "measured: a picture already made is reused (visualTools test)" },
  },
  monthly: Object.fromEntries(Object.entries(mixes).map(([k, m]) => [k, [10, 30, 60, 100].map((n) => month(n, m))])),
};
fs.writeFileSync(path.join(ROOT, "docs/agents-audit/7d8/economics.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
