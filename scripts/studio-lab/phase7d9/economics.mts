/**
 * 7D.9 part 4: the unit economics again, with the full formula. Same per-call costs as 7D.8 (dry runs sized from
 * measurements). Fixes one thing in 7D.8: an AI picture made for an attempt the owner rejects is paid too, so it is
 * part of the attempt and divided by the approval rate (7D.8 added it after the division).
 *   npx tsx scripts/studio-lab/phase7d9/economics.mts   -> docs/agents-audit/7d9/economics.json
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const sum = JSON.parse(fs.readFileSync(path.join(ROOT, "docs/agents-audit/7d8/sim/pipeline-h1-cap1.00/summary.json"), "utf8")) as { calls: { kind: string; usd: number }[] };
const c = (k: string) => sum.calls.find((x) => x.kind === k)?.usd ?? 0;
const r4 = (x: number) => Math.round(x * 1e4) / 1e4;

const plan = c("plan"), concepts = c("concepts"), produce = c("produce"), critique = c("blind") + c("judge"), fix = c("fix");
const APPROVAL = 0.8; // estimate (the target's own number; no owner decisions measured)
const AI_IMAGE = 0.19; // calculated (provider token formula)
const AI_SHARE = 0.25; // estimate: share of originals that need an AI picture
const FIX_SHARE = 1; // assumption: every original gets one fix round and its re-critique (the worst case of one round)

const originalAttempt = plan + concepts + produce + critique + FIX_SHARE * (fix + critique);
const originalAttemptAi = originalAttempt + AI_SHARE * AI_IMAGE;
const contentAttempt = plan + produce * 0.5 + critique; // estimate, not run
const kinds = {
  original_attempt: { usd: r4(originalAttempt), basis: "calculated: plan + team + produce + critique + fix + re-critique" },
  original_approved: { usd: r4(originalAttempt / APPROVAL), basis: "calculated / approval 80% (estimate)" },
  original_approved_with_ai_share: { usd: r4(originalAttemptAi / APPROVAL), basis: "calculated, AI picture in 25% of attempts (estimate)" },
  content_change_attempt: { usd: r4(contentAttempt), basis: "estimate (not run): no team call, half the document, one critique" },
  content_change_approved: { usd: r4(contentAttempt / APPROVAL), basis: "estimate" },
  format_adaptation: { usd: 0, basis: "measured: local code, no model call" },
  reuse: { usd: 0, basis: "measured: no model call" },
  ai_image_each: { usd: AI_IMAGE, basis: "calculated" },
};
// Approved pieces per 100, by kind.
const MIXES: Record<string, { original: number; content: number; format: number; reuse: number; note: string }> = {
  all_original: { original: 100, content: 0, format: 0, reuse: 0, note: "every piece a new idea (a new business, or one that only wants new ideas)" },
  half_original: { original: 50, content: 20, format: 20, reuse: 10, note: "" },
  third_original: { original: 33, content: 27, format: 27, reuse: 13, note: "" },
  fifth_original: { original: 20, content: 20, format: 40, reuse: 20, note: "the 7D.8 mix (1 new, 1 change, 2 sizes, 1 reuse); not every customer" },
};
const per100 = (m: (typeof MIXES)[string], ai: boolean) => m.original * ((ai ? originalAttemptAi : originalAttempt) / APPROVAL) + m.content * (contentAttempt / APPROVAL);
const mixes = Object.fromEntries(
  Object.entries(MIXES).map(([k, m]) => [k, { ...m, per100NoAi: r4(per100(m, false)), per100WithAi: r4(per100(m, true)), perPieceWithAi: r4(per100(m, true) / 100), monthly: Object.fromEntries([10, 30, 60, 100].map((n) => [n, r4((per100(m, true) / 100) * n)])) }])
);
const out = {
  perCall: { plan: r4(plan), concepts: r4(concepts), produce: r4(produce), critiquePair: r4(critique), fix: r4(fix) },
  assumptions: { approval: APPROVAL, aiShare: AI_SHARE, fixShare: FIX_SHARE, rejectedAttemptIsRedoneInFull: true },
  kinds,
  reconcile7d8: {
    userCheck: "0.58 / 0.8 x 100 = 72.50",
    exactAttempt: r4(originalAttempt),
    exact100NoAi: r4((originalAttempt / APPROVAL) * 100),
    aiAdded7d8: r4(AI_SHARE * AI_IMAGE * 100),
    total7d8: r4((originalAttempt / APPROVAL) * 100 + AI_SHARE * AI_IMAGE * 100),
    corrected7d9: r4((originalAttemptAi / APPROVAL) * 100),
  },
  mixes,
};
fs.mkdirSync(path.join(ROOT, "docs/agents-audit/7d9"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "docs/agents-audit/7d9/economics.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
