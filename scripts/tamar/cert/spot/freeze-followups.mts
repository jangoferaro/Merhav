/**
 * The follow-ups spot test's freeze (followups.ts): run on the experimenter's checkout, at the commit to be pushed,
 * with a clean tree. Writes SPOT2.json and prints its id (the first 16 hex of its sha256), to be set as APPROVED_SPOT2
 * in lab-followups.mts. Reads only hashes (the sealed manifest, the frozen materials, the bundle, and the first spot
 * test's records when they are on this machine): no case is opened, no key is needed.
 *
 *   tsx scripts/tamar/cert/spot/freeze-followups.mts [<spot1ResultsDir>]
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { sha256 } from "../lib";
import type { Manifest } from "../lib";
import type { Materials } from "../guards";
import { BUNDLE_FILE, FINAL_DIR, sha16 } from "./spot";
import { FU_CASES, FU_FILE, FU_ORDER, FU_RUNNER, FU_TOTAL_USD, SPOT_ARM, fuProblems, fuRecordsFile, fuTree, type FuFreeze } from "./followups";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../..");
const dirty = spawnSync("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: root, encoding: "utf8" })
  .stdout.split("\n")
  .filter((l) => l.trim() && !l.endsWith(FU_FILE) && !l.endsWith(FU_RUNNER));
if (dirty.length) throw new Error(`commit first: the freeze must stand for a commit (${dirty.slice(0, 5).join("; ")})`);
const spot1 = process.argv[2] ? path.resolve(process.argv[2]) : "";
const manifestFile = path.join(root, FINAL_DIR, "sealed/MANIFEST.json");
const materialsFile = path.join(root, FINAL_DIR, "materials.json");
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as Manifest;
const materials = JSON.parse(fs.readFileSync(materialsFile, "utf8")) as Materials;
const cases: FuFreeze["cases"] = {};
for (const id of FU_ORDER) {
  const m = manifest.cases.find((c) => c.id === id);
  const mat = materials.cases[id];
  if (!m || !mat?.sha256 || !mat.file || mat.bytes === undefined) throw new Error(`${id}: not in the final manifest or materials`);
  const want = FU_CASES[id];
  // The first spot test's records, when this machine has them: they must be the pinned ones.
  if (spot1) {
    const f = fuRecordsFile(spot1, id);
    if (!fs.existsSync(f) || sha256(fs.readFileSync(f)) !== want.recordsSha256) throw new Error(`${id}: ${f} is not the pinned record of the first spot test`);
  }
  cases[id] = { market: want.market, restoreTurns: want.restoreTurns, capUsd: want.capUsd, files: m.files, material: { file: mat.file, sha256: mat.sha256, bytes: mat.bytes }, restore: { plan: want.restorePlan, records: `runs/${id}/records.json`, recordsSha256: want.recordsSha256 } };
}
const freeze: FuFreeze = {
  kind: "studio-followups-freeze",
  note: "Studio close-out, the follow-ups spot test (prepared 2026-12-20; runs only once the owner approves this id and its caps): G1 and K1 of the final acceptance set, turn 2 only (the owner's follow-up), turn 1 restored for free from the first spot test's records (pinned by sha256) through the real product; one arm, today's designer with the guidance layer off; hard caps $1.50 a case, $3.00 in all; one run only. The cases and materials are the final test's, by hash; the code is every file the lab carries, by hash (SPOT2.json excluded, lab-followups.mts with its APPROVED_SPOT2 blanked). No commit is named here.",
  cases,
  order: FU_ORDER,
  arm: { name: SPOT_ARM.name, env: { ...SPOT_ARM.env } },
  totalCapUsd: FU_TOTAL_USD,
  bundle: { file: BUNDLE_FILE, sha256: sha256(fs.readFileSync(path.join(root, BUNDLE_FILE))) },
  manifestSha256: sha256(fs.readFileSync(manifestFile)),
  materialsSha256: sha256(fs.readFileSync(materialsFile)),
  tree: fuTree(root),
};
const problems = fuProblems(freeze);
if (problems.length) throw new Error(problems.join("; "));
const text = JSON.stringify(freeze, null, 1) + "\n";
fs.writeFileSync(path.join(root, FU_FILE), text);
console.log(JSON.stringify({ spot2: sha16(text), files: Object.keys(freeze.tree).length, caps: Object.fromEntries(FU_ORDER.map((id) => [id, cases[id].capUsd])), totalCapUsd: FU_TOTAL_USD, recordsChecked: !!spot1 }));
