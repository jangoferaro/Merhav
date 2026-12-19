/**
 * The spot test's freeze (spot.ts): run on the experimenter's checkout, at the commit to be pushed, with a clean tree.
 * Writes SPOT.json and prints its id (the first 16 hex of its sha256), to be set as APPROVED_SPOT in lab-spot.mts.
 * Reads only hashes (the sealed manifest, the frozen materials, the bundle): no case is opened, no key is needed.
 *
 *   tsx scripts/tamar/cert/spot/freeze.mts
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "../lib";
import type { Manifest } from "../lib";
import type { Materials } from "../guards";
import { BUNDLE_FILE, FINAL_DIR, RUNNER_FILE, SPOT_ARM, SPOT_CASES, SPOT_FILE, SPOT_ORDER, SPOT_TOTAL_USD, sha16, spotProblems, spotTree, type SpotFreeze } from "./spot";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../..");
const dirty = spawnSync("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: root, encoding: "utf8" })
  .stdout.split("\n")
  .filter((l) => l.trim() && !l.endsWith(SPOT_FILE) && !l.endsWith(RUNNER_FILE));
if (dirty.length) throw new Error(`commit first: the freeze must stand for a commit (${dirty.slice(0, 5).join("; ")})`);
const manifestFile = path.join(root, FINAL_DIR, "sealed/MANIFEST.json");
const materialsFile = path.join(root, FINAL_DIR, "materials.json");
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as Manifest;
const materials = JSON.parse(fs.readFileSync(materialsFile, "utf8")) as Materials;
const cases: SpotFreeze["cases"] = {};
for (const id of SPOT_ORDER) {
  const m = manifest.cases.find((c) => c.id === id);
  const mat = materials.cases[id];
  if (!m || !mat?.sha256 || !mat.file || mat.bytes === undefined) throw new Error(`${id}: not in the final manifest or materials`);
  cases[id] = { market: SPOT_CASES[id].market, turns: SPOT_CASES[id].turns, capUsd: SPOT_CASES[id].capUsd, files: m.files, material: { file: mat.file, sha256: mat.sha256, bytes: mat.bytes } };
}
const spot: SpotFreeze = {
  kind: "studio-spot-freeze",
  note: "Studio close-out spot test (owner approval 2026-12-19): G1, K1, G2 of the final acceptance set, unchanged; one arm, today's designer with the guidance layer off, the real product path; hard cumulative cap $7.00 for everything (model calls, pictures, critiques, failures); no paid retry of a case. The cases and materials are the final test's, by hash; the code is every file the lab carries, by hash (SPOT.json excluded, lab-spot.mts with its APPROVED_SPOT blanked). No commit is named here.",
  cases,
  order: SPOT_ORDER,
  arm: { name: SPOT_ARM.name, env: { ...SPOT_ARM.env } },
  totalCapUsd: SPOT_TOTAL_USD,
  bundle: { file: BUNDLE_FILE, sha256: sha256(fs.readFileSync(path.join(root, BUNDLE_FILE))) },
  manifestSha256: sha256(fs.readFileSync(manifestFile)),
  materialsSha256: sha256(fs.readFileSync(materialsFile)),
  tree: spotTree(root),
};
const problems = spotProblems(spot);
if (problems.length) throw new Error(problems.join("; "));
const text = JSON.stringify(spot, null, 1) + "\n";
fs.writeFileSync(path.join(root, SPOT_FILE), text);
console.log(JSON.stringify({ spot: sha16(text), files: Object.keys(spot.tree).length, caps: Object.fromEntries(SPOT_ORDER.map((id) => [id, cases[id].capUsd])), totalCapUsd: SPOT_TOTAL_USD }));
