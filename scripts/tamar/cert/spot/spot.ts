/**
 * The studio close-out spot test (owner-approved scope, 2026-12-19): three cases of the final acceptance set (G1, K1,
 * G2), ONE arm (today's designer, the professional guidance layer OFF), the real product path (run-one.mts, as the
 * baseline arm ran in the final test), one hard cumulative cap of $7.00 for everything (model calls, pictures,
 * critiques and any failure). No comparison, no judging: the pass condition is a mechanical check of the records
 * (check.ts). No model, no network here.
 *
 * The freeze (SPOT.json, built by freeze.mts) holds no commit: the cases, the arm, the caps, the hashes of the sealed
 * case files and of the frozen materials, the bundle's hash, and the sha256 of every code file the lab carries. Two
 * files are kept out of the circle: SPOT.json itself (it cannot hold its own hash), and lab-spot.mts is hashed with its
 * APPROVED_SPOT value blanked (the runner holds the freeze's id, the freeze holds the rest of the runner).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "../lib";

export const SPOT_DIR = "scripts/tamar/cert/spot";
export const SPOT_FILE = `${SPOT_DIR}/SPOT.json`;
export const RUNNER_FILE = `${SPOT_DIR}/lab-spot.mts`;
export const FINAL_DIR = "scripts/tamar/cert/final";
export const BUNDLE_FILE = `${FINAL_DIR}/lab-bundle.box`;

/** The owner's approval: these three cases only, in this order, with these caps (sum $7.00 = the total). */
export const SPOT_CASES = {
  G1: { market: "he", turns: 2, capUsd: 2.75 },
  K1: { market: "it", turns: 2, capUsd: 2.75 },
  G2: { market: "he", turns: 1, capUsd: 1.5 },
} as const;
export type SpotCaseId = keyof typeof SPOT_CASES;
export const SPOT_ORDER: SpotCaseId[] = ["G1", "K1", "G2"];
export const SPOT_TOTAL_USD = 7;
/** The one arm: the final test's baseline configuration (arms.json "baseline"): today's designer, guidance off. */
export const SPOT_ARM = { name: "baseline", env: { TAMAR_GUIDANCE: "off" } } as const;
export const MIN_FREE_MB = 300;

/** What a case process may receive (names only are recorded). Nothing else reaches it: no check can be switched off. */
export const BASE_ENV = ["PATH", "HOME", "NODE_ENV", "TZ", "LANG", "PLAYWRIGHT_BROWSERS_PATH", "SAM_MODEL_DIR"];
export const RUN_ENV_ALLOWED = new Set([...BASE_ENV, "DATA_DIR", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "CERT_REAL", "TAMAR_GUIDANCE", "CERT_IMAGES_SEEN", "CERT_SALT", "CERT_PROVE_KEYS"]);

export const sha16 = (b: Buffer | string) => sha256(b).slice(0, 16);
/** The runner's text with its approved id blanked: what the freeze hashes for lab-spot.mts. */
export const normalizeRunner = (text: string) => text.replace(/const APPROVED_SPOT = "[^"]*"/, 'const APPROVED_SPOT = "<spot>"');
export function codeHash(root: string, rel: string): string | null {
  const p = path.join(root, rel);
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return null;
  const b = fs.readFileSync(p);
  return rel === RUNNER_FILE ? sha256(normalizeRunner(b.toString("utf8"))) : sha256(b);
}

/**
 * The code the lab carries: the same files as preflight.ts LAB_CODE (tracked server, shared, scripts, client and
 * package files; no tests; no preflight attestation), written out here because "../preflight" is also the name of the
 * preflight.mts command, which some loaders pick first. SPOT.json is left out by spotTree.
 */
export const LAB_CODE = (f: string) => (/^(server|shared|scripts|client)\//.test(f) && !/\.test\.tsx?$/.test(f) && !/(^|\/)tests?\//.test(f) && f !== "scripts/tamar/cert/v2/PREFLIGHT.json" && f !== "scripts/tamar/cert/final/PREFLIGHT.json") || f === "package.json" || f === "package-lock.json";
/** The code the lab carries, minus SPOT.json. */
export function spotTree(root: string): Record<string, string> {
  const files = spawnSync("git", ["ls-files"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }).stdout.split("\n");
  const tree: Record<string, string> = {};
  for (const f of files.filter((f) => f && LAB_CODE(f) && f !== SPOT_FILE).sort()) {
    const h = codeHash(root, f);
    if (h) tree[f] = h;
  }
  return tree;
}
/** On the lab (no git): every frozen file must be there, byte for byte. */
export function verifyTree(root: string, tree: Record<string, string>): string[] {
  const bad: string[] = [];
  for (const [f, h] of Object.entries(tree)) {
    const got = codeHash(root, f);
    if (got === null) bad.push(`${f}: missing`);
    else if (got !== h) bad.push(`${f}: changed`);
  }
  if (Object.keys(tree).length < 100) bad.push("the freeze lists too few files to stand for the code");
  if (!tree[RUNNER_FILE]) bad.push("the freeze does not cover the runner");
  return bad;
}

export type SpotFreeze = {
  kind: "studio-spot-freeze";
  note: string;
  cases: Record<string, { market: string; turns: number; capUsd: number; files: Record<string, string>; material: { file: string; sha256: string; bytes: number } }>;
  order: string[];
  arm: { name: string; env: Record<string, string> };
  totalCapUsd: number;
  bundle: { file: string; sha256: string };
  manifestSha256: string;
  materialsSha256: string;
  tree: Record<string, string>;
};

/** The approval's limits, read from a freeze: any problem refuses the run (dry or real). */
export function spotProblems(s: SpotFreeze): string[] {
  const p: string[] = [];
  if (s.kind !== "studio-spot-freeze") p.push("not a spot freeze");
  const ids = Object.keys(s.cases).sort();
  if (JSON.stringify(ids) !== JSON.stringify(Object.keys(SPOT_CASES).sort())) p.push(`the spot runs exactly G1, K1 and G2, not ${ids.join(", ")}`);
  if (JSON.stringify(s.order) !== JSON.stringify(SPOT_ORDER)) p.push(`the order must be ${SPOT_ORDER.join(", ")}`);
  for (const [id, c] of Object.entries(s.cases)) {
    const want = SPOT_CASES[id as SpotCaseId];
    if (!want) continue;
    if (c.capUsd !== want.capUsd || c.market !== want.market || c.turns !== want.turns) p.push(`${id}: cap, market or turns differ from the approval`);
    if (!(c.capUsd > 0)) p.push(`${id}: no cap`);
  }
  const sum = Math.round(Object.values(s.cases).reduce((a, c) => a + c.capUsd, 0) * 100) / 100;
  if (s.totalCapUsd !== SPOT_TOTAL_USD) p.push(`the total cap is $${s.totalCapUsd}, the approval is $${SPOT_TOTAL_USD.toFixed(2)}`);
  if (sum > SPOT_TOTAL_USD + 1e-9) p.push(`the per-case caps sum to $${sum.toFixed(2)}, above $${SPOT_TOTAL_USD.toFixed(2)}`);
  if (s.arm.name !== SPOT_ARM.name || JSON.stringify(s.arm.env) !== JSON.stringify(SPOT_ARM.env)) p.push("the arm is not today's designer with the guidance layer off");
  return p;
}

/** The arm in arms.json must still be the same configuration (the final test's baseline). */
export function armsProblems(arms: { configs: Record<string, { env: Record<string, string> }> }): string[] {
  const b = arms.configs[SPOT_ARM.name];
  return b && JSON.stringify(b.env) === JSON.stringify(SPOT_ARM.env) ? [] : ["arms.json baseline is no longer TAMAR_GUIDANCE=off only"];
}

/** The proof run-one.mts writes when the arm's switch reached its process (as run-cert.mts computes it). */
export const proofOf = (salt: string, mode: string) => sha256(`${salt}\n${JSON.stringify([["TAMAR_GUIDANCE", SPOT_ARM.env.TAMAR_GUIDANCE]])}\n${mode}`);

/** The freeze gate of lab-spot.mts: null when SPOT.json is the approved one, else why the run is refused. */
export function freezeGate(spotText: Buffer | string, approved: string): string | null {
  const id = sha16(spotText);
  return id === approved && /^[0-9a-f]{16}$/.test(approved) ? null : `SPOT.json is ${id}, not the approved ${approved}`;
}
