/**
 * The studio close-out spot test on the lab, once (owner approval 2026-12-19: hard cumulative cap $7.00, G1, K1 and G2
 * only, one arm: today's designer with the guidance layer off, the real product path). Started by the lab service
 * (staging.mts, RUN_EXPERIMENT=spot-<n>).
 *
 *   tsx scripts/tamar/cert/spot/lab-spot.mts <labKeyPem> <privateDir> <resultsDir> [--simulate-bundle=<box>]
 *
 * 1. Readiness, free; all must pass or nothing is spent: SPOT.json is the approved freeze (APPROVED_SPOT); its limits
 *    (three cases, caps summing to at most $7.00, guidance off); the code here is the frozen code, file by file; the
 *    final bundle (final/lab-bundle.box, the 12 cases sealed for this lab's own key) is the frozen one and opens; only
 *    G1, K1 and G2 are written out, and each of their files matches the sealed manifest and the frozen materials; both
 *    AI keys are present (yes/no only); the ledger is new; a full dry run of the three cases with no key at all.
 * 2. The real run, one case after the other, each through run-one.mts (the final test's baseline path) in its own
 *    process, database and conversation, with only the allowed variables. One shared ledger: the whole $7.00 is
 *    reserved before the first call; a case starts only if its cap fits in what is left, and its process is capped at
 *    min(its cap, what is left) by the spend guard and the product's own ledger. A case that fails is not run again.
 * 3. The mechanical check (check-spot.mts: checks.json, deliverables/), then a sha256 list of every file (evidence.json)
 *    and status.json with done: true.
 * --simulate-bundle (the experimenter's machine only): a throwaway bundle for a throwaway key; every step runs, but the
 * "real" phase is the dry run again: no key is read or passed, nothing can be spent, and status.json says simulation.
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { openBox, sha256 } from "../lib";
import { guidanceMode } from "../switches";
import { checkSpot } from "./check-spot.mts";
import { armsProblems, BASE_ENV, freezeGate, MIN_FREE_MB, proofOf, RUN_ENV_ALLOWED, sha16, SPOT_ARM, SPOT_FILE, SPOT_ORDER, SPOT_TOTAL_USD, spotProblems, verifyTree, type SpotFreeze } from "./spot";

// The spot freeze (SPOT.json); the run starts only on the owner's approval of this id.
const APPROVED_SPOT = "e31f0bc9655e4f13";
const args = process.argv.slice(2);
const [labKey, privDir, resDir] = args.filter((a) => !a.startsWith("--"));
const simulate = args.find((a) => a.startsWith("--simulate-bundle="))?.slice("--simulate-bundle=".length) ?? "";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../..");
fs.mkdirSync(resDir, { recursive: true });
const statusFile = path.join(resDir, "status.json");
const status: Record<string, unknown> = { startedAt: new Date().toISOString(), simulation: !!simulate, steps: [] as string[] };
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
if (simulate) {
  // A simulation can never spend: no key reaches anything it starts.
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.OPENAI_API_KEY;
}
const casesDir = path.join(privDir, "cases");
if (fs.existsSync(casesDir)) stop("this spot order already opened its cases once: one run only");

// ------------------------------------------------------------------ 1. readiness (free)
const spotText = fs.readFileSync(path.join(root, SPOT_FILE));
const spotId = sha16(spotText);
const gate = freezeGate(spotText, APPROVED_SPOT);
if (gate) stop(gate);
const spot = JSON.parse(spotText.toString("utf8")) as SpotFreeze;
step(`freeze ${spotId} = approved`);
const limits = [...spotProblems(spot), ...armsProblems(JSON.parse(fs.readFileSync(path.join(root, "scripts/tamar/cert/arms.json"), "utf8")))];
const mode = await guidanceMode({ ...SPOT_ARM.env });
if (mode !== "off") limits.push(`the product reads TAMAR_GUIDANCE=${SPOT_ARM.env.TAMAR_GUIDANCE} as "${mode}"`);
if (limits.length) stop(limits.join("; "));
const caps = Object.fromEntries(spot.order.map((id) => [id, spot.cases[id].capUsd]));
status.caps = { perCase: caps, totalUsd: spot.totalCapUsd };
step(`limits: ${spot.order.join(", ")} only, caps ${spot.order.map((id) => `${id} $${caps[id]}`).join(", ")} (sum $${Object.values(caps).reduce((a, b) => a + b, 0).toFixed(2)} <= $${SPOT_TOTAL_USD.toFixed(2)}), guidance ${mode}`);
const code = verifyTree(root, spot.tree);
if (code.length) stop(`the code here is not the frozen code: ${code.slice(0, 5).join("; ")}${code.length > 5 ? ` (+${code.length - 5})` : ""}`);
step(`code: ${Object.keys(spot.tree).length} files identical to the freeze`);
const boxFile = simulate ? path.resolve(simulate) : path.join(root, spot.bundle.file);
const box = fs.readFileSync(boxFile);
if (!simulate && sha256(box) !== spot.bundle.sha256) stop("the bundle is not the frozen one");
let bundle: Record<string, string>;
try {
  bundle = JSON.parse(openBox(box, fs.readFileSync(labKey, "utf8")).toString("utf8")) as Record<string, string>;
} catch {
  stop("the bundle does not open with this lab's key");
}
const wanted = new Set(spot.order);
let written = 0;
for (const [rel, b64] of Object.entries(bundle!)) {
  if (!/^[A-Z][0-9]\/(case\.json|business\.json|brief\.txt|followup\.txt|photo\.jpg)$/.test(rel)) stop(`unexpected file in the bundle: ${rel}`);
  if (!wanted.has(rel.split("/")[0])) continue; // only the three cases of the approval are ever written out
  fs.mkdirSync(path.join(casesDir, path.dirname(rel)), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(casesDir, rel), Buffer.from(b64, "base64"));
  written++;
}
step(`bundle ${simulate ? "(simulation) " : ""}opened: ${written} files of ${spot.order.join(", ")} written, the other cases left sealed`);
for (const id of spot.order) {
  const c = spot.cases[id];
  for (const [f, h] of Object.entries(c.files)) {
    const p = path.join(casesDir, id, f);
    if (!fs.existsSync(p)) stop(`${id}/${f}: missing`);
    if (sha256(fs.readFileSync(p)) !== h) stop(`${id}/${f}: not the sealed file`);
  }
  const extra = fs.readdirSync(path.join(casesDir, id)).filter((f) => !(f in c.files) && f !== c.material.file);
  if (extra.length) stop(`${id}: unexpected files ${extra.join(", ")}`);
  const photo = path.join(casesDir, id, c.material.file);
  if (!fs.existsSync(photo)) stop(`${id}: material missing`);
  const b = fs.readFileSync(photo);
  if (sha256(b) !== c.material.sha256 || b.length !== c.material.bytes) stop(`${id}: material not intact`);
}
step("cases and materials: identical to the sealed manifest and the frozen materials");
const keys = { anthropic: !!process.env.ANTHROPIC_API_KEY, openai: !!process.env.OPENAI_API_KEY };
status.keys = keys;
if (!simulate && (!keys.anthropic || !keys.openai)) stop("a required AI key is missing");
step(`keys: anthropic ${keys.anthropic ? "yes" : "no"}, openai ${keys.openai ? "yes" : "no"}${simulate ? " (simulation: none is used)" : ""}`);
const ledgerFile = path.join(privDir, "ledger.json");
if (fs.existsSync(ledgerFile)) stop("the ledger is not new");
const freeMb = () => Math.floor((() => { const s = fs.statfsSync(resDir); return s.bavail * s.bsize; })() / 1e6);
if (freeMb() < MIN_FREE_MB) stop(`only ${freeMb()} MB free on the disk: at least ${MIN_FREE_MB} MB before the run`);
step(`disk: ${freeMb()} MB free`);

const tsx = path.join(root, "node_modules/.bin/tsx");
const base: Record<string, string> = Object.fromEntries(BASE_ENV.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
const salt = crypto.randomBytes(16).toString("hex");
const expectedProof = proofOf(salt, mode);
const runCase = (id: string, out: string, capUsd: number, dry: boolean, label: string) => {
  const env: Record<string, string> = { ...base, ...SPOT_ARM.env, CERT_IMAGES_SEEN: "1", CERT_SALT: salt, CERT_PROVE_KEYS: Object.keys(SPOT_ARM.env).join(","), DATA_DIR: path.join(privDir, `data-${label}`) };
  if (!dry) Object.assign(env, { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY!, OPENAI_API_KEY: process.env.OPENAI_API_KEY!, CERT_REAL: "yes" });
  const bad = Object.keys(env).filter((k) => !RUN_ENV_ALLOWED.has(k));
  if (bad.length) stop(`refusing to pass ${bad.join(", ")} to a case`);
  const startedAt = Date.now();
  const r = spawnSync(tsx, ["scripts/tamar/cert/run-one.mts", path.join(casesDir, id), out, `--cap-usd=${capUsd}`, ...(dry ? ["--dry"] : [])], { cwd: root, env, encoding: "utf8", maxBuffer: 1 << 28, timeout: 45 * 60 * 1000 });
  const endedAt = Date.now();
  fs.writeFileSync(path.join(resDir, `${label}.log`), `${r.stdout ?? ""}\n--- stderr\n${r.stderr ?? ""}\nexit ${r.status}${r.signal ? ` (${r.signal})` : ""}\n`);
  const resFile = path.join(out, "result.json");
  const res = fs.existsSync(resFile) ? (JSON.parse(fs.readFileSync(resFile, "utf8")) as { dry: boolean; envProof: string; cost: { guardUsd: number }; imageRequests: { status: string; usd: number }[] }) : null;
  const spotRun = { case: id, capUsd, envNames: Object.keys(env).sort(), guidance: mode, expectedProof, startedAt, endedAt, exit: r.status, dry };
  if (fs.existsSync(out)) fs.writeFileSync(path.join(out, "spot-run.json"), JSON.stringify(spotRun, null, 1));
  // Spent: model calls (the guard's ledger) and settled pictures. Without a result, the whole cap counts as spent.
  const usd = res ? res.cost.guardUsd + res.imageRequests.filter((x) => x.status === "settled").reduce((s, x) => s + (x.usd ?? 0), 0) : capUsd;
  return { ok: r.status === 0 && !!res && res.envProof === expectedProof && res.dry === dry, res, usd, proofOk: !!res && res.envProof === expectedProof, exit: r.status };
};

// The dry run has no key at all: it cannot spend. It proves the wiring of the three cases end to end, never quality.
const dryDir = path.join(resDir, "dry");
fs.mkdirSync(dryDir, { recursive: true });
for (const id of spot.order) {
  const out = path.join(privDir, `dry-${id}`);
  const d = runCase(id, out, caps[id], true, `dry-${id}`);
  if (!d.ok) stop(`${id}: the free dry run failed (dry-${id}.log)`);
  if (d.usd > caps[id] + 1e-9) stop(`${id}: the dry run's scripted usage ($${d.usd.toFixed(4)}) would pass its cap`);
  fs.copyFileSync(path.join(out, "result.json"), path.join(dryDir, `${id}.result.json`));
  // The rehearsal's files are not evidence (and not money: $0, no key); only its result is kept.
  for (const x of [out, path.join(privDir, `data-dry-${id}`)]) fs.rmSync(x, { recursive: true, force: true });
  step(`${id}: free dry run passed (scripted usage $${d.usd.toFixed(4)} of its $${caps[id]} cap, $0 spent)`);
}
if (freeMb() < MIN_FREE_MB) stop(`only ${freeMb()} MB free after the dry run`);

// ------------------------------------------------------------------ 2. the real run (simulation: dry again)
const ledger = { at: new Date().toISOString(), freeze: spotId, reservedUsd: SPOT_TOTAL_USD, spentUsd: 0, simulation: !!simulate, cases: [] as { case: string; capUsd: number; startedCapUsd: number; spentUsd: number | null; exit: number | null; at: string }[] };
const saveLedger = () => fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
saveLedger(); // the whole approved total is reserved before the first call
step(`${simulate ? "simulation" : "real run"}: $${SPOT_TOTAL_USD.toFixed(2)} reserved in the ledger`);
for (const id of spot.order) {
  const left = Math.round((SPOT_TOTAL_USD - ledger.spentUsd) * 1e4) / 1e4;
  if (caps[id] > left + 1e-9) {
    step(`${id}: not started: $${ledger.spentUsd.toFixed(4)} spent, its cap $${caps[id]} would pass the $${SPOT_TOTAL_USD.toFixed(2)} total`);
    continue;
  }
  const cap = Math.min(caps[id], left);
  const entry = { case: id, capUsd: caps[id], startedCapUsd: cap, spentUsd: null as number | null, exit: null as number | null, at: new Date().toISOString() };
  ledger.cases.push(entry);
  saveLedger();
  const r = runCase(id, path.join(resDir, "runs", id), cap, !!simulate, `run-${id}`);
  entry.spentUsd = simulate ? 0 : Math.round(r.usd * 1e4) / 1e4;
  entry.exit = r.exit;
  ledger.spentUsd = Math.round(ledger.cases.reduce((s, c) => s + (c.spentUsd ?? 0), 0) * 1e4) / 1e4;
  saveLedger();
  step(`${id}: ${simulate ? "simulated" : "real"} run exit ${r.exit} (run-${id}.log), $${(entry.spentUsd ?? 0).toFixed(4)} of $${cap.toFixed(2)}, total $${ledger.spentUsd.toFixed(4)} of $${SPOT_TOTAL_USD.toFixed(2)}${r.ok ? "" : " — NOT OK (not run again)"}`);
  if (r.res && !r.proofOk) {
    step(`${id}: the arm's switch did not reach its process: stopping before more money is spent`);
    break;
  }
}
fs.copyFileSync(ledgerFile, path.join(resDir, "ledger.json"));
status.spentUsd = ledger.spentUsd;

// ------------------------------------------------------------------ 3. the mechanical check, then the evidence
try {
  const c = checkSpot(resDir, casesDir);
  status.checks = { verdict: c.verdict, totalUsd: c.total.usd, cases: Object.fromEntries(c.cases.map((x) => [x.case, x.verdict])) };
  step(`checks: ${c.verdict} (checks.json, deliverables/)`);
} catch (e) {
  status.checks = { error: String(e).slice(0, 500) };
  step("checks: the checker failed (status.checks.error); the evidence below is complete");
}
const list = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(path.join(d, e.name)) : [path.join(d, e.name)]));
const evidence = list(resDir)
  .filter((f) => !f.endsWith("evidence.json") && !f.endsWith("status.json") && !f.endsWith("lab.exit") && !f.endsWith("lab.log") && !/\.db(-wal|-shm)?$/.test(f))
  .map((f) => ({ file: path.relative(resDir, f), bytes: fs.statSync(f).size, sha256: sha256(fs.readFileSync(f)) }));
fs.writeFileSync(path.join(resDir, "evidence.json"), JSON.stringify(evidence, null, 1));
status.evidence = { files: evidence.length, sha256: sha256(fs.readFileSync(path.join(resDir, "evidence.json"))) };
status.endedAt = new Date().toISOString();
status.done = true;
save();
