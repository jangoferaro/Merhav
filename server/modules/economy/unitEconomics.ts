/**
 * 7D.4 unit economics of visual production: what one APPROVED piece costs at commercial list prices
 * (also while we spend credits), and what that means for 100, 1,000 and 10,000 businesses.
 *
 * Every number says where it comes from:
 *   measured   from our own runs (7D.3 ledgers, 7D.4 benchmarks)
 *   list       a published list price (Anthropic models; Railway compute from Railway's docs)
 *   unverified a price we could not read at the source (OpenAI images, Railway disk and egress)
 *   assumed    a planning assumption, to be replaced by measurement
 */

export type Basis = "measured" | "list" | "unverified" | "assumed";
export type Num = { v: number; basis: Basis; source: string };
const n = (v: number, basis: Basis, source: string): Num => ({ v, basis, source });

export const INPUTS = {
  // --- model work for one brief that ends in one delivered piece (7D.3, 3 real runs, Opus 5.5) ---
  designerUsd: n(0.473, "measured", "7D.3 ledgers: designer turn incl. thinking, delegation to the copywriter, all rounds (0.439 / 0.464 / 0.516)"),
  criticUsd: n(0.1335, "measured", "7D.3 ledgers: blind + informed critic, 1-2 critiques a piece (0.212 / 0.102 / 0.087)"),
  critiqueUsd: n(0.051, "measured", "7D.3: one critique (blind + informed) averaged over 8 calls"),
  fixRoundsPerPiece: n(1.67, "measured", "7D.3: 3, 3 and 3 renders for 3 pieces with 2-3 rounds each, 1.67 fixes a piece"),
  fullDocOutTokens: n(1050, "measured", "7D.3 HTML 2,400-4,700 characters a round; 7D.4 measured the same picture as a short layer document at 2,603 characters (-14%), ~3.2 characters a token (estimate)"),
  patchOutTokens: n(110, "measured", "7D.4: a structural fix as a patch 652 characters, a colour/position fix 68 characters (vs 3,011 for the whole page)"),
  // --- prices ---
  opusOut: n(20, "list", "Claude Opus 5.5 $20 / million output tokens"),
  rejectRate: n(0.25, "assumed", "share of delivered pieces the owner sends back for another round"),
  aiImageUsd: n(0.2, "unverified", "gpt-image-2.5 1088x1360 high, 6C tokens x unverified price table, +25% margin (6C paid $0.172 a 1024x1536 picture)"),
  // --- compute (Railway list: $20 per vCPU-month, $10 per GB-month) ---
  vcpuSecondUsd: n(20 / (30 * 24 * 3600), "list", "Railway docs: $20 per vCPU-month, metered by the minute"),
  gbMonthRamUsd: n(10, "list", "Railway docs: $10 per GB of memory per month"),
  stillCpuSeconds: n(4, "measured", "7D.4: compose + inspect ~1-1.5 s a round, 2.7 rounds, plus plates"),
  clipCpuSeconds: n(36, "measured", "7D.4: 3 s at 30 fps, 1080x1350, 36 s (0.4 s a frame)"),
  rendererRamGb: n(0.5, "measured", "7D.4: Chromium ~320 MB + node ~250 MB while rendering"),
  storageMbPerPiece: n(6, "measured", "7D.4: 82 MB for 7 tests with all intermediate steps; ~2 MB if intermediates are cleaned after approval"),
  diskGbMonthUsd: n(0.15, "unverified", "Railway volume price, not read at the source"),
};

export type Scenario = { name: "low" | "average" | "high"; piecesPerMonth: number; formatVariants: number; aiImages: number; clips: number };
export const SCENARIOS: Scenario[] = [
  { name: "low", piecesPerMonth: 8, formatVariants: 0.5, aiImages: 0, clips: 0 },
  { name: "average", piecesPerMonth: 20, formatVariants: 1, aiImages: 4, clips: 4 },
  { name: "high", piecesPerMonth: 60, formatVariants: 2, aiImages: 15, clips: 12 },
];

export type Mode = "baseline" | "now" | "after_eval";
/**
 * baseline    7D.3 as measured: every fix re-writes the whole page, every round may be critiqued, a new
 *             format is a new design run.
 * now         what 7D.4 built (free, no quality change): fixes as patches, critic skipped where it cannot
 *             help, formats cut from the same picture and re-laid by patch, pictures never paid twice.
 * after_eval  if the candidates pass a blind comparison: the blind critic on Sonnet 5.5 and the designer
 *             at a lower effort for routine pieces. Not in force: shown so the eval's value is visible.
 */
export function perPiece(mode: Mode) {
  const I = INPUTS;
  let designer = I.designerUsd.v;
  let critic = I.criticUsd.v;
  if (mode !== "baseline") {
    designer -= I.fixRoundsPerPiece.v * ((I.fullDocOutTokens.v - I.patchOutTokens.v) * I.opusOut.v) / 1e6; // patches instead of whole pages
    critic -= 0.5 * I.critiqueUsd.v; // about every second piece skips a critique that could not change anything (7D.3: b01 was critiqued twice)
  }
  if (mode === "after_eval") {
    critic *= 0.75; // the blind half moves to a model at half the price
    designer *= 0.7; // assumed: lower effort on routine pieces cuts thinking by ~30%
  }
  const model = (designer + critic) * (1 + I.rejectRate.v);
  const variant = mode === "baseline" ? model : 0.08; // a new format: a patch of the same document and one check (estimate)
  const compute = I.stillCpuSeconds.v * I.vcpuSecondUsd.v;
  const storageMonth = (I.storageMbPerPiece.v / 1024) * I.diskGbMonthUsd.v;
  return { designer, critic, model, variant, compute, storageMonth, total: model + compute + storageMonth };
}

export function perBusinessMonth(mode: Mode, s: Scenario) {
  const p = perPiece(mode);
  const I = INPUTS;
  const pieces = s.piecesPerMonth * p.total;
  const variants = s.piecesPerMonth * s.formatVariants * (p.variant + p.compute);
  const images = s.aiImages * I.aiImageUsd.v;
  const clips = s.clips * I.clipCpuSeconds.v * I.vcpuSecondUsd.v;
  return { pieces, variants, images, clips, total: pieces + variants + images + clips };
}

/** Fleet forecast: model and picture spend scale with businesses; renderers are sized for the busy hour. */
export function forecast(mode: Mode, businesses: number, s: Scenario) {
  const b = perBusinessMonth(mode, s);
  const I = INPUTS;
  const renderSecondsMonth = businesses * (s.piecesPerMonth * (1 + s.formatVariants) * I.stillCpuSeconds.v + s.clips * I.clipCpuSeconds.v);
  // Busy hour = 3x the average hour; a renderer is busy 60% of the time at most.
  const renderers = Math.max(1, Math.ceil((renderSecondsMonth / (30 * 24 * 3600)) * 3 / 0.6));
  const rendererRam = renderers * I.rendererRamGb.v * I.gbMonthRamUsd.v;
  const total = businesses * b.total + rendererRam;
  return { businesses, scenario: s.name, perBusiness: b.total, renderers, rendererRam, total, perAttemptWithAssumedRedo: perPiece(mode).total };
}

/**
 * The 7D.3 funnel as it happened (measured, 3 briefs, Opus 5.5 at effort medium). The per-piece price above is a
 * cost per ATTEMPT with an ASSUMED 25% redo; it is not a cost per approved piece. Nothing was approved in 7D.3, so a
 * cost per approved piece cannot be measured yet: it is null here, never a guess.
 */
export const FUNNEL_7D3 = {
  spentUsd: 1.8201,
  attempts: 3,
  technicallyPassed: 1, // b03; b01 and b02 were blocked by the check (owner's own price not in the profile: a harness fault)
  artApprovedByCritic: 0, // every final critic verdict was "fix_first"
  approvedByOwnerForPublishing: 0, // the owner has not approved any of the three
  source: "docs/agents-audit/7d3/REPORT-7D3.md and outputs/designer/*/records.json",
};
export function funnel(f = FUNNEL_7D3) {
  const per = (n: number) => (n > 0 ? f.spentUsd / n : null);
  return {
    perAttempt: { usd: per(f.attempts), basis: "measured" as const, n: f.attempts },
    perTechnicalPass: { usd: per(f.technicallyPassed), basis: "measured" as const, n: f.technicallyPassed, note: "one case only: not enough data" },
    perArtApproved: { usd: per(f.artApprovedByCritic), basis: "measured" as const, n: f.artApprovedByCritic, note: "no piece reached the critic's approval: no data" },
    perPublishApproved: { usd: per(f.approvedByOwnerForPublishing), basis: "measured" as const, n: f.approvedByOwnerForPublishing, note: "the owner approved none: no data" },
  };
}
