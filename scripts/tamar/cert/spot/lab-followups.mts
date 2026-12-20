/**
 * The follow-ups spot test on the lab, once (followups.ts; prepared 2026-12-20, runs only after the owner approves
 * APPROVED_SPOT2 and its caps): G1 and K1, turn 2 only (the owner's follow-up), turn 1 restored for free from the
 * first spot test's records through the real product; one arm (today's designer, guidance off); hard caps $1.50 a
 * case, $3.00 in all. Started by the lab service (staging.mts, RUN_EXPERIMENT=spot2-<n>).
 *
 *   tsx scripts/tamar/cert/spot/lab-followups.mts <labKeyPem> <privateDir> <resultsDir> <spot1ResultsDir> [--simulate-cases=<dir>]
 *
 * 1. Readiness, free; all must pass or nothing is spent: SPOT2.json is the approved freeze; its limits (G1 and K1, the
 *    caps, guidance off); the code here is the frozen code, file by file; the final bundle is the frozen one and opens;
 *    only G1 and K1 are written out, each file as sealed; the first spot test's records of G1 and K1 are here and are
 *    the pinned ones (sha256); both AI keys are present (yes/no only); the ledger is new; the disk has room; then a
 *    keyless dry run of both cases (turn 1 restored, turn 2 scripted): $0.
 * 2. The real run, G1 then K1, each through run-one.mts --restore in its own process, database and conversation, with
 *    only the allowed variables: turn 1 restored ($0, no model call), turn 2 with the real model, capped at min(its
 *    cap, what is left of $3.00) by the spend guard and the product's own ledger. A case that fails is not run again.
 * 3. The mechanical check of turn 2 (check-spot.mts with judge [2]: checks.json, deliverables/), the evidence list,
 *    and status.json with done: true and what the restore cannot preserve.
 * --simulate-cases (the experimenter's machine only): the cases are read from that folder (the bundle is not opened,
 * so the case files' sealed hashes are not checked, and status.json says so); every other step runs, but the "real"
 * phase is the dry run again: no key is read or passed, nothing can be spent.
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { openBox, sha256 } from "../lib";
import { guidanceMode } from "../switches";
import { checkSpot } from "./check-spot.mts";
import { armsProblems, sha16 } from "./spot";
import { BASE_ENV, FU_FILE, FU_TOTAL_USD, MIN_FREE_MB, RUN_ENV_ALLOWED, SPOT_ARM, fuGate, fuProblems, fuRecordsFile, labPlan, proofOf, verifyFuTree, type FuCaseId, type FuFreeze } from "./followups";

// The follow-ups freeze (SPOT2.json); the run starts only on the owner's approval of this id.
const APPROVED_SPOT2 = "078ce3c80f7c19af";
const args = process.argv.slice(2);
const [labKey, privDir, resDir, spot1Res] = args.filter((a) => !a.startsWith("--"));
const simulate = args.find((a) => a.startsWith("--simulate-cases="))?.slice("--simulate-cases=".length) ?? "";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../../..");
fs.mkdirSync(resDir, { recursive: true });
const statusFile = path.join(resDir, "status.json");
const status: Record<string, unknown> = {
  startedAt: new Date().toISOString(),
  simulation: !!simulate,
  steps: [] as string[],
  // What restoring turn 1 cannot keep as it was (said with the results, not hidden):
  notPreserved: [
    "turn 1 is not a new model run: its tool calls are the recorded ones, sent again through today's product; the pieces are rendered again from the same layer documents",
    "turn 1's critiques are the recorded answers of the first run, given back for those re-rendered pictures (no critic call)",
    "turn 1 is checked against the first run's delivery record before turn 2 (restore-check.json): the same delivered piece, picture bytes, layer document, status and critique of record, or the case stops at $0",
    "turn 1 costs $0 here, so the business's monthly money before turn 2 is not what it was in the first run (turn 2 has its own cap)",
    "the model is not deterministic: turn 2 is one sample, not a rate",
  ],
};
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
if (!spot1Res) stop("usage: lab-followups.mts <labKeyPem> <privateDir> <resultsDir> <spot1ResultsDir>");
const casesDir = path.join(privDir, "cases");
if (fs.existsSync(casesDir)) stop("this order already opened its cases once: one run only");

// ------------------------------------------------------------------ 1. readiness (free)
const fuText = fs.readFileSync(path.join(root, FU_FILE));
const fuId = sha16(fuText);
// A simulation may run before the owner approves an id (it cannot spend); the lab never runs without one.
const gate = simulate && !APPROVED_SPOT2 ? null : fuGate(fuText, APPROVED_SPOT2);
if (gate) stop(gate);
const fu = JSON.parse(fuText.toString("utf8")) as FuFreeze;
step(`freeze ${fuId} ${APPROVED_SPOT2 ? "= approved" : "(simulation before approval: no approved id yet)"}`);
const limits = [...fuProblems(fu), ...armsProblems(JSON.parse(fs.readFileSync(path.join(root, "scripts/tamar/cert/arms.json"), "utf8")))];
const mode = await guidanceMode({ ...SPOT_ARM.env });
if (mode !== "off") limits.push(`the product reads TAMAR_GUIDANCE=${SPOT_ARM.env.TAMAR_GUIDANCE} as "${mode}"`);
if (limits.length) stop(limits.join("; "));
const order = fu.order as FuCaseId[];
const caps = Object.fromEntries(order.map((id) => [id, fu.cases[id].capUsd])) as Record<FuCaseId, number>;
status.caps = { perCase: caps, totalUsd: fu.totalCapUsd };
step(`limits: ${order.join(", ")} only, turn 2 only (turn 1 restored), caps ${order.map((id) => `${id} $${caps[id]}`).join(", ")} (sum $${Object.values(caps).reduce((a, b) => a + b, 0).toFixed(2)} <= $${FU_TOTAL_USD.toFixed(2)}), guidance ${mode}`);
const code = verifyFuTree(root, fu.tree);
if (code.length) stop(`the code here is not the frozen code: ${code.slice(0, 5).join("; ")}${code.length > 5 ? ` (+${code.length - 5})` : ""}`);
step(`code: ${Object.keys(fu.tree).length} files identical to the freeze`);
if (simulate) {
  for (const id of order) fs.cpSync(path.join(path.resolve(simulate), id), path.join(casesDir, id), { recursive: true });
  status.simulationNote = "cases read from a local folder (reconstructions): their sealed hashes are not checked in a simulation";
  step(`simulation: ${order.join(", ")} copied from ${path.basename(simulate)} (sealed hashes not checked)`);
} else {
  const box = fs.readFileSync(path.join(root, fu.bundle.file));
  if (sha256(box) !== fu.bundle.sha256) stop("the bundle is not the frozen one");
  let bundle: Record<string, string>;
  try {
    bundle = JSON.parse(openBox(box, fs.readFileSync(labKey, "utf8")).toString("utf8")) as Record<string, string>;
  } catch {
    stop("the bundle does not open with this lab's key");
  }
  const wanted = new Set<string>(order);
  let written = 0;
  for (const [rel, b64] of Object.entries(bundle!)) {
    if (!/^[A-Z][0-9]\/(case\.json|business\.json|brief\.txt|followup\.txt|photo\.jpg)$/.test(rel)) stop(`unexpected file in the bundle: ${rel}`);
    if (!wanted.has(rel.split("/")[0])) continue; // only G1 and K1 are ever written out
    fs.mkdirSync(path.join(casesDir, path.dirname(rel)), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(casesDir, rel), Buffer.from(b64, "base64"));
    written++;
  }
  step(`bundle opened: ${written} files of ${order.join(", ")} written, the other cases left sealed`);
  for (const id of order) {
    const c = fu.cases[id];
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
}
// The first spot test's records (what turn 1 is restored from), pinned by the freeze; the plan the lab uses points to them.
const plans: Record<string, string> = {};
for (const id of order) {
  const f = fuRecordsFile(path.resolve(spot1Res), id);
  if (!fs.existsSync(f)) stop(`${id}: the first spot test's records are not here (${path.relative(path.dirname(path.resolve(spot1Res)), f)})`);
  if (sha256(fs.readFileSync(f)) !== fu.cases[id].restore.recordsSha256) stop(`${id}: the first spot test's records are not the pinned ones`);
  plans[id] = labPlan(root, id, f, path.join(privDir, `${id}-restore.plan.json`));
}
step(`restore: the first spot test's records of ${order.join(", ")} are here and are the pinned ones`);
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
type Res = { dry: boolean; envProof: string; cost: { guardUsd: number }; imageRequests: { status: string; usd: number }[]; restored?: { turns: number; recordsSha256: string }; turns: { n: number; restored?: boolean; error: string }[] };
const runCase = (id: FuCaseId, out: string, capUsd: number, dry: boolean, label: string) => {
  const env: Record<string, string> = { ...base, ...SPOT_ARM.env, CERT_IMAGES_SEEN: "1", CERT_SALT: salt, CERT_PROVE_KEYS: Object.keys(SPOT_ARM.env).join(","), DATA_DIR: path.join(privDir, `data-${label}`) };
  if (!dry) Object.assign(env, { ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY!, OPENAI_API_KEY: process.env.OPENAI_API_KEY!, CERT_REAL: "yes" });
  const bad = Object.keys(env).filter((k) => !RUN_ENV_ALLOWED.has(k));
  if (bad.length) stop(`refusing to pass ${bad.join(", ")} to a case`);
  const c = fu.cases[id];
  const startedAt = Date.now();
  const r = spawnSync(tsx, ["scripts/tamar/cert/run-one.mts", path.join(casesDir, id), out, `--cap-usd=${capUsd}`, `--restore=${plans[id]}`, `--restore-turns=${c.restoreTurns}`, `--restore-sha256=${c.restore.recordsSha256}`, ...(dry ? ["--dry"] : [])], { cwd: root, env, encoding: "utf8", maxBuffer: 1 << 28, timeout: 45 * 60 * 1000 });
  const endedAt = Date.now();
  fs.writeFileSync(path.join(resDir, `${label}.log`), `${r.stdout ?? ""}\n--- stderr\n${r.stderr ?? ""}\nexit ${r.status}${r.signal ? ` (${r.signal})` : ""}\n`);
  const resFile = path.join(out, "result.json");
  const res = fs.existsSync(resFile) ? (JSON.parse(fs.readFileSync(resFile, "utf8")) as Res) : null;
  const spotRun = { case: id, capUsd, envNames: Object.keys(env).sort(), guidance: mode, expectedProof, startedAt, endedAt, exit: r.status, dry };
  if (fs.existsSync(out)) fs.writeFileSync(path.join(out, "spot-run.json"), JSON.stringify(spotRun, null, 1));
  const usd = res ? res.cost.guardUsd + res.imageRequests.filter((x) => x.status === "settled").reduce((s, x) => s + (x.usd ?? 0), 0) : capUsd;
  const restoredOk = !!res?.restored && res.restored.turns === c.restoreTurns && res.restored.recordsSha256 === c.restore.recordsSha256 && res.turns.filter((t) => t.restored).length === c.restoreTurns;
  return { ok: r.status === 0 && !!res && res.envProof === expectedProof && res.dry === dry && restoredOk, res, usd, proofOk: !!res && res.envProof === expectedProof, restoredOk, exit: r.status };
};

// The dry run has no key at all: it cannot spend. It proves the wiring (the restore, then turn 2) end to end, never quality.
const dryDir = path.join(resDir, "dry");
fs.mkdirSync(dryDir, { recursive: true });
for (const id of order) {
  const out = path.join(privDir, `dry-${id}`);
  const d = runCase(id, out, caps[id], true, `dry-${id}`);
  if (!d.ok) stop(`${id}: the free dry run failed (dry-${id}.log${d.res && !d.restoredOk ? "; turn 1 was not restored as pinned" : ""})`);
  if (d.usd > caps[id] + 1e-9) stop(`${id}: the dry run's scripted usage ($${d.usd.toFixed(4)}) would pass its cap`);
  fs.copyFileSync(path.join(out, "result.json"), path.join(dryDir, `${id}.result.json`));
  for (const x of [out, path.join(privDir, `data-dry-${id}`)]) fs.rmSync(x, { recursive: true, force: true });
  step(`${id}: free dry run passed (turn 1 restored; turn 2 scripted usage $${d.usd.toFixed(4)} of its $${caps[id]} cap, $0 spent)`);
}
if (freeMb() < MIN_FREE_MB) stop(`only ${freeMb()} MB free after the dry run`);

// ------------------------------------------------------------------ 2. the real run (simulation: dry again)
const ledger = { at: new Date().toISOString(), freeze: fuId, reservedUsd: FU_TOTAL_USD, spentUsd: 0, simulation: !!simulate, cases: [] as { case: string; capUsd: number; startedCapUsd: number; spentUsd: number | null; exit: number | null; at: string }[] };
const saveLedger = () => fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
saveLedger(); // the whole approved total is reserved before the first call
step(`${simulate ? "simulation" : "real run"}: $${FU_TOTAL_USD.toFixed(2)} reserved in the ledger`);
for (const id of order) {
  const left = Math.round((FU_TOTAL_USD - ledger.spentUsd) * 1e4) / 1e4;
  if (caps[id] > left + 1e-9) {
    step(`${id}: not started: $${ledger.spentUsd.toFixed(4)} spent, its cap $${caps[id]} would pass the $${FU_TOTAL_USD.toFixed(2)} total`);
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
  step(`${id}: ${simulate ? "simulated" : "real"} run exit ${r.exit} (run-${id}.log), $${(entry.spentUsd ?? 0).toFixed(4)} of $${cap.toFixed(2)}, total $${ledger.spentUsd.toFixed(4)} of $${FU_TOTAL_USD.toFixed(2)}${r.ok ? "" : " — NOT OK (not run again)"}`);
  if (r.res && !r.proofOk) {
    step(`${id}: the arm's switch did not reach its process: stopping before more money is spent`);
    break;
  }
}
fs.copyFileSync(ledgerFile, path.join(resDir, "ledger.json"));
status.spentUsd = ledger.spentUsd;

// ------------------------------------------------------------------ 3. the mechanical check of turn 2, then the evidence
try {
  const c = checkSpot(resDir, casesDir, { order, totalUsd: FU_TOTAL_USD, judge: [2] });
  status.checks = { verdict: c.verdict, totalUsd: c.total.usd, cases: Object.fromEntries(c.cases.map((x) => [x.case, x.verdict])) };
  step(`checks (turn 2; turn 1 restored): ${c.verdict} (checks.json, deliverables/)`);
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
