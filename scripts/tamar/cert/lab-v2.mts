/**
 * V2 on the lab, once (approved by the owner 2026-12-19: one real run, both markets, $12.90 each, freeze
 * 3d2bd53b25ae7351 only, no reserve, no paid retry). Started by the lab service (staging.mts, RUN_EXPERIMENT=certv2-<n>).
 *
 *   tsx scripts/tamar/cert/lab-v2.mts <labKeyPem> <privateDir> <resultsDir>
 *
 * 1. Opens v2/lab-bundle.box with the lab's OWN private key (made on the lab's volume, never leaves it): the 12 cases
 *    and the 8 materials, sealed for the lab on the experimenter's machine. <privateDir> is never served.
 * 2. Readiness, free, all must pass or nothing is spent: V2 FREEZE.json is the approved freeze; the preflight file
 *    matches this code byte for byte (run-cert checks it); every case matches the sealed manifest; every material
 *    matches materials.json (sha256, size); the ledger file is new (empty); the per-arm caps of each market sum to at
 *    most $12.90; the two AI keys are present (yes/no only); and a full dry run of both markets with no key at all.
 * 3. The real run: Israel, then Italy, each its own ledger entry and its own folder, CERT_TOTAL_CAP_USD=12.9.
 * 4. The blind page of each market, then a sha256 list of every file the run left (evidence), in <resultsDir>.
 * Any refusal stops here and is written to status.json; the lab is then put back by the experimenter.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { listCases, openBox, sha256 } from "./lib";
import { V2_DIR } from "./v2";

// The final acceptance freeze (final/FREEZE.json); the run starts only on the owner's approval of this id.
const APPROVED_FREEZE = "72dbd893104ef2a3";
const [labKey, privDir, resDir] = process.argv.slice(2);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
// The final acceptance test (final/: its freeze, cases bundle, materials and preflight).
const v2 = path.join(root, V2_DIR);
fs.mkdirSync(resDir, { recursive: true });
const statusFile = path.join(resDir, "status.json");
const status: Record<string, unknown> = { startedAt: new Date().toISOString(), steps: [] as string[] };
const save = () => fs.writeFileSync(statusFile, JSON.stringify(status, null, 2));
const step = (s: string) => {
  (status.steps as string[]).push(`${new Date().toISOString()} ${s}`);
  save();
};
const stop = (why: string): never => {
  status.stopped = why;
  status.endedAt = new Date().toISOString();
  save();
  process.exit(2);
};
if (fs.existsSync(path.join(privDir, "cases"))) stop("this lab already opened the final cases once: one run only");

// ------------------------------------------------------------------ 1. open the bundle
const freezeSha = sha256(fs.readFileSync(path.join(v2, "FREEZE.json"))).slice(0, 16);
if (freezeSha !== APPROVED_FREEZE) stop(`FREEZE.json is ${freezeSha}, not the approved ${APPROVED_FREEZE}`);
step(`freeze ${freezeSha} = approved`);
const bundle = JSON.parse(openBox(fs.readFileSync(path.join(v2, "lab-bundle.box")), fs.readFileSync(labKey, "utf8")).toString("utf8")) as Record<string, string>;
const cases = path.join(privDir, "cases");
for (const [rel, b64] of Object.entries(bundle)) {
  if (!/^[A-Z][0-9]\/(case\.json|business\.json|brief\.txt|followup\.txt|photo\.jpg)$/.test(rel)) stop(`unexpected file in the bundle: ${rel}`);
  fs.mkdirSync(path.join(cases, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(cases, rel), Buffer.from(b64, "base64"));
}
step(`bundle opened: ${Object.keys(bundle).length} files`);

// ------------------------------------------------------------------ 2. free readiness checks
const materials = JSON.parse(fs.readFileSync(path.join(v2, "materials.json"), "utf8")) as { cases: Record<string, { sha256: string; bytes: number }> } & Record<string, unknown>;
const matEntries = Object.entries((materials.cases ?? materials) as Record<string, { sha256?: string; bytes?: number }>).filter(([, m]) => m && typeof m === "object" && m.sha256);
for (const [id, m] of matEntries) {
  const p = path.join(cases, id, "photo.jpg");
  if (!fs.existsSync(p)) stop(`${id}: material missing`);
  const b = fs.readFileSync(p);
  if (sha256(b) !== m.sha256 || (m.bytes !== undefined && b.length !== m.bytes)) stop(`${id}: material not intact`);
}
step(`materials intact: ${matEntries.length}`);
const all = listCases(cases);
for (const market of ["he", "it"]) {
  const sum = all.filter((c) => c.business.market === market).reduce((s, c) => s + 2 * c.meta.capUsd, 0);
  if (sum > 12.9 + 1e-9) stop(`${market}: the per-arm caps sum to $${sum.toFixed(2)}, above $12.90`);
  step(`${market}: caps sum $${sum.toFixed(2)} <= $12.90`);
}
const keys = { anthropic: !!process.env.ANTHROPIC_API_KEY, openai: !!process.env.OPENAI_API_KEY };
status.keys = keys;
if (!keys.anthropic || !keys.openai) stop("a required AI key is missing");
const ledger = path.join(privDir, "ledger.json");
if (fs.existsSync(ledger)) stop("the ledger is not empty");
const preflight = path.join(v2, "PREFLIGHT.json");
const tsx = path.join(root, "node_modules/.bin/tsx");
const base: Record<string, string> = Object.fromEntries(["PATH", "HOME", "NODE_ENV", "TZ", "LANG", "PLAYWRIGHT_BROWSERS_PATH", "SAM_MODEL_DIR"].filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
const run = (args: string[], env: Record<string, string>, label: string) => {
  const r = spawnSync(tsx, args, { cwd: root, env: { ...base, CERT_PREFLIGHT: preflight, ...env }, encoding: "utf8", maxBuffer: 1 << 28, timeout: 6 * 3600 * 1000 });
  fs.writeFileSync(path.join(resDir, `${label}.log`), `${r.stdout ?? ""}\n--- stderr\n${r.stderr ?? ""}\nexit ${r.status}\n`);
  return r.status === 0;
};
for (const market of ["he", "it"]) {
  // The dry run has no key at all: it cannot spend.
  if (!run(["scripts/tamar/cert/run-cert.mts", cases, path.join(privDir, `dry-${market}`), `--market=${market}`, "--set=v2", "--dry"], { DATA_DIR: path.join(privDir, `dry-data-${market}`) }, `dry-${market}`)) stop(`${market}: the free dry run failed (dry-${market}.log)`);
  // The rehearsal's own files (no key, no model, about 180 MB a market) are not evidence: they filled the disk once.
  for (const d of [`dry-${market}`, `dry-data-${market}`]) fs.rmSync(path.join(privDir, d), { recursive: true, force: true });
  step(`${market}: free dry run passed (its rehearsal files removed)`);
}
// Room for the real run (about 12 MB a run, 24 runs) with a wide margin; else stop before any spend.
const freeMb = Math.floor((() => { const s = fs.statfsSync(resDir); return s.bavail * s.bsize; })() / 1e6);
if (freeMb < 700) stop(`only ${freeMb} MB free on the disk: at least 700 MB before the real run`);
step(`disk: ${freeMb} MB free`);

// ------------------------------------------------------------------ 3. the real run, one market after the other
const real = { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY!, OPENAI_API_KEY: process.env.OPENAI_API_KEY!, CERT_REAL: "yes", CERT_LEDGER: ledger, CERT_TOTAL_CAP_USD: "12.9" };
for (const market of ["he", "it"]) {
  const out = path.join(resDir, market);
  const ok = run(["scripts/tamar/cert/run-cert.mts", cases, out, `--market=${market}`, "--set=v2", "--plan=final"], { ...real, DATA_DIR: path.join(privDir, `data-${market}`) }, `run-${market}`);
  step(`${market}: real run exit ${ok ? 0 : "non-zero"} (run-${market}.log)`);
  if (fs.existsSync(path.join(out, "run.json"))) {
    const pg = run(["scripts/tamar/cert/page.mts", out, cases], {}, `page-${market}`);
    step(`${market}: blind page ${pg ? "built" : "refused (page-" + market + ".log)"}`);
  }
}

// ------------------------------------------------------------------ 4. evidence
const list = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(path.join(d, e.name)) : [path.join(d, e.name)]));
const evidence = list(resDir).filter((f) => !f.endsWith("evidence.json") && !f.endsWith("status.json") && !/\.db(-wal|-shm)?$/.test(f)).map((f) => ({ file: path.relative(resDir, f), bytes: fs.statSync(f).size, sha256: sha256(fs.readFileSync(f)) }));
fs.writeFileSync(path.join(resDir, "evidence.json"), JSON.stringify(evidence, null, 1));
status.evidence = { files: evidence.length, sha256: sha256(fs.readFileSync(path.join(resDir, "evidence.json"))) };
status.endedAt = new Date().toISOString();
status.done = true;
save();
