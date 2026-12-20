/**
 * The follow-ups spot test (prepared 2026-12-20, NOT approved yet: it runs only after the owner approves its freeze id
 * and its caps). It measures the adaptation path (server/modules/design/adapt.ts) on the two follow-up requests of the
 * first spot test, and nothing else:
 *   - cases: G1 (he) and K1 (it), turn 2 only (the owner's follow-up: the corrected price in the post AND a story);
 *   - turn 1 is not run again: it is restored for free from the first spot test's own records (spot-1 runs/<id>/
 *     records.json, pinned here by sha256) through the real product (run-one.mts --restore, spot/replay.ts): the same
 *     tool calls, the recorded concepts and critiques, the pieces rendered again by the product; $0, no model call;
 *   - turn 2 runs with the real model, one arm (today's designer, the guidance layer OFF), the real product path;
 *   - hard caps: $1.50 a case, $3.00 in all; one run only; a case that fails is not run again. Measured turn 2 of
 *     spot-1 (its ledgers): G1 $0.907, K1 $0.924 (neither delivered the story). The new path, rehearsed for free with
 *     the recorded calls' own measured usage (replay.ts recordedUsage): G1 $0.985 (now with the story), K1 $0.795;
 *     at 1.5 x that usage K1 $1.19 fits $1.50 and G1 stops cleanly on its budget at $1.26 (the product's own
 *     reservation for a fix step), with both pieces saved. $1.40 stopped K1 at 1.5 x (the guard's worst case).
 * The pass conditions are mechanical (check.ts, turn 2): both formats delivered in the turn, the corrected price on
 * both and not the old one, an art critique of record on each delivered picture and each format's critique its own,
 * the owner's photo preserved, the profile unchanged, made / delivered / told consistent, the owner's message
 * complete and clean (no internal ids, one status block), within cost, no bypass. Time is reported.
 *
 * What the restore cannot preserve is said in the report (lab-followups.mts writes it into status.json): the turn-1
 * critiques are the recorded answers, given back for pictures the product renders again from the same layer
 * documents (restoreCheck.ts stops the case unless turn 1 ends on the very piece, picture, layers, status and critique
 * the first run delivered); the business's money spent in turn 1 is $0 here (the turn-2 cap is the case's own).
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { sha256 } from "../lib";
import { LAB_CODE, SPOT_ARM, sha16 } from "./spot";

export const FU_DIR = "scripts/tamar/cert/spot";
export const FU_FILE = `${FU_DIR}/SPOT2.json`;
export const FU_RUNNER = `${FU_DIR}/lab-followups.mts`;
/** The owner's limits for this test, once approved: these two cases, these caps, one arm, turn 2 only. */
export const FU_CASES = {
  G1: { market: "he", restoreTurns: 1, capUsd: 1.5, measuredTurn2Usd: 0.907, restorePlan: `${FU_DIR}/replay/G1-restore.plan.json`, recordsSha256: "9103b1dac23d286ad6aec8a883acfbdb7334b013b9d01b67dafca4ec26009078" },
  K1: { market: "it", restoreTurns: 1, capUsd: 1.5, measuredTurn2Usd: 0.924, restorePlan: `${FU_DIR}/replay/K1-restore.plan.json`, recordsSha256: "538dcf2f87491717f15116660b21dd4c00295c0b1390872901cb2facbad7975d" },
} as const;
export type FuCaseId = keyof typeof FU_CASES;
export const FU_ORDER: FuCaseId[] = ["G1", "K1"];
export const FU_TOTAL_USD = 3;
/** The first spot test's records, as the lab keeps them (staging.mts: out/7d3/spot-1/runs/<id>/records.json). */
export const fuRecordsFile = (spot1Res: string, id: FuCaseId) => path.join(spot1Res, "runs", id, "records.json");
/** A case process may receive these names only (the spot test's list): no check can be switched off. */
export { BASE_ENV, RUN_ENV_ALLOWED, proofOf, MIN_FREE_MB, SPOT_ARM } from "./spot";

/** The runner's text with its approved id blanked: what the freeze hashes for lab-followups.mts. */
export const normalizeFuRunner = (text: string) => text.replace(/const APPROVED_SPOT2 = "[^"]*"/, 'const APPROVED_SPOT2 = "<spot2>"');
function codeHash(root: string, rel: string): string | null {
  const p = path.join(root, rel);
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return null;
  const b = fs.readFileSync(p);
  return rel === FU_RUNNER ? sha256(normalizeFuRunner(b.toString("utf8"))) : sha256(b);
}
/** The code the lab carries (spot.ts LAB_CODE), minus SPOT2.json. */
export function fuTree(root: string): Record<string, string> {
  const files = spawnSync("git", ["ls-files"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }).stdout.split("\n");
  const tree: Record<string, string> = {};
  for (const f of files.filter((f) => f && LAB_CODE(f) && f !== FU_FILE).sort()) {
    const h = codeHash(root, f);
    if (h) tree[f] = h;
  }
  return tree;
}
export function verifyFuTree(root: string, tree: Record<string, string>): string[] {
  const bad: string[] = [];
  for (const [f, h] of Object.entries(tree)) {
    const got = codeHash(root, f);
    if (got === null) bad.push(`${f}: missing`);
    else if (got !== h) bad.push(`${f}: changed`);
  }
  if (Object.keys(tree).length < 100) bad.push("the freeze lists too few files to stand for the code");
  if (!tree[FU_RUNNER]) bad.push("the freeze does not cover the runner");
  for (const id of FU_ORDER) if (!tree[FU_CASES[id].restorePlan]) bad.push(`the freeze does not cover ${id}'s restore plan`);
  return bad;
}

export type FuFreeze = {
  kind: "studio-followups-freeze";
  note: string;
  cases: Record<string, { market: string; restoreTurns: number; capUsd: number; files: Record<string, string>; material: { file: string; sha256: string; bytes: number }; restore: { plan: string; records: string; recordsSha256: string } }>;
  order: string[];
  arm: { name: string; env: Record<string, string> };
  totalCapUsd: number;
  bundle: { file: string; sha256: string };
  manifestSha256: string;
  materialsSha256: string;
  tree: Record<string, string>;
};

export function fuProblems(s: FuFreeze): string[] {
  const p: string[] = [];
  if (s.kind !== "studio-followups-freeze") p.push("not a follow-ups freeze");
  if (JSON.stringify(Object.keys(s.cases).sort()) !== JSON.stringify([...FU_ORDER].sort())) p.push(`the test runs exactly ${FU_ORDER.join(" and ")}`);
  if (JSON.stringify(s.order) !== JSON.stringify(FU_ORDER)) p.push(`the order must be ${FU_ORDER.join(", ")}`);
  for (const [id, c] of Object.entries(s.cases)) {
    const want = FU_CASES[id as FuCaseId];
    if (!want) continue;
    if (c.capUsd !== want.capUsd || c.market !== want.market || c.restoreTurns !== want.restoreTurns) p.push(`${id}: cap, market or restored turns differ from the approval`);
    if (c.restore.plan !== want.restorePlan || c.restore.recordsSha256 !== want.recordsSha256) p.push(`${id}: the restore is not pinned to the first spot test's records`);
  }
  const sum = Math.round(Object.values(s.cases).reduce((a, c) => a + c.capUsd, 0) * 100) / 100;
  if (s.totalCapUsd !== FU_TOTAL_USD) p.push(`the total cap is $${s.totalCapUsd}, the approval is $${FU_TOTAL_USD.toFixed(2)}`);
  if (sum > FU_TOTAL_USD + 1e-9) p.push(`the per-case caps sum to $${sum.toFixed(2)}, above $${FU_TOTAL_USD.toFixed(2)}`);
  if (s.arm.name !== SPOT_ARM.name || JSON.stringify(s.arm.env) !== JSON.stringify(SPOT_ARM.env)) p.push("the arm is not today's designer with the guidance layer off");
  return p;
}

export function fuGate(text: Buffer | string, approved: string): string | null {
  const id = sha16(text);
  return id === approved && /^[0-9a-f]{16}$/.test(approved) ? null : `SPOT2.json is ${id}, not the approved ${approved}`;
}

/** The restore plan for one case, as the lab uses it: the committed plan with the records file at its lab path. */
export function labPlan(root: string, id: FuCaseId, recordsFile: string, outFile: string) {
  const plan = JSON.parse(fs.readFileSync(path.join(root, FU_CASES[id].restorePlan), "utf8")) as Record<string, unknown>;
  fs.writeFileSync(outFile, JSON.stringify({ ...plan, records: recordsFile }, null, 1));
  return outFile;
}
