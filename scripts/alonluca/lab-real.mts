/**
 * Alon/Luca acceptance, the REAL run on the lab, once (owner approval 2026-12-21: the 16 runs of the frozen plan,
 * hard cap $22.00 in all, no retries, freeze local-freeze-r3 = cf4f42c, CREATIVE_FREEDOM=on, CREATIVE_CARDS and
 * STUDIO_LAB_IT off). Started by the lab service (staging.mts, RUN_EXPERIMENT=alonluca-<n>).
 *
 *   tsx scripts/alonluca/lab-real.mts <labKeyPem> <privateDir> <resultsDir>
 *
 * 1. Readiness, free; all must pass or nothing is spent: every frozen file is byte-identical to the freeze
 *    (lab/FREEZE-TREE.json); the sealed bundle (lab/bundle.box) is the frozen one, opens with this lab's key, and every
 *    file in it (PLAN, briefs, photos) matches lab/BUNDLE.json; the plan's caps sum to at most $22.00 with 0 retries;
 *    the model key is present (yes/no only); a full keyless dry run of the 16 runs on the real photos exits 0.
 * 2. The real run: dryrun.mts --real, the same runner the dry runs used, one run after the other, each with its own
 *    hard cap from the plan (the caps sum to $22.00, so the total cannot pass it), with ONLY the allowed variables:
 *    no STUDIO_*, MARKET or other lab leftovers reach the product.
 * 3. Evidence: the summary, per-run costs and times (costs.json), every run folder, database included, as one tar
 *    (runs.tar, opened and extracted on the experimenter's machine, since this image may have no python3), a sha256
 *    list of every result file (evidence.json) and status.json with done: true. Results are served only sealed.
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const TOTAL_CAP_USD = 22.0;
const BUNDLE_BOX_SHA256 = "c378a2b756decb24927a7cd676eceb4eb52d4457c100a5abfd5575e3a63fef10";
const [labKey, privDir, resDir] = process.argv.slice(2);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const sha = (b: Buffer | string) => crypto.createHash("sha256").update(b).digest("hex");
fs.mkdirSync(resDir, { recursive: true });
const status: Record<string, unknown> = { startedAt: new Date().toISOString(), steps: [] as string[] };
const save = () => fs.writeFileSync(path.join(resDir, "status.json"), JSON.stringify(status, null, 2));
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
const opened = path.join(privDir, "opened");
if (fs.existsSync(opened)) stop("this order already opened its bundle once: one run only");

// ------------------------------------------------------------------ 1. readiness (free)
const tree = JSON.parse(fs.readFileSync(path.join(root, "scripts/alonluca/lab/FREEZE-TREE.json"), "utf8")) as { commit: string; files: Record<string, string> };
const bad: string[] = [];
for (const [f, h] of Object.entries(tree.files)) {
  const p = path.join(root, f);
  if (!fs.existsSync(p)) bad.push(`${f}: missing`);
  else if (sha(fs.readFileSync(p)) !== h) bad.push(`${f}: changed`);
}
if (Object.keys(tree.files).length < 900) bad.push("the freeze lists too few files");
if (bad.length) stop(`the code here is not the frozen code: ${bad.slice(0, 5).join("; ")}${bad.length > 5 ? ` (+${bad.length - 5})` : ""}`);
step(`code: ${Object.keys(tree.files).length} files identical to the freeze ${tree.commit.slice(0, 7)}`);

const box = fs.readFileSync(path.join(root, "scripts/alonluca/lab/bundle.box"));
if (sha(box) !== BUNDLE_BOX_SHA256) stop("the bundle is not the frozen one");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "scripts/alonluca/lab/BUNDLE.json"), "utf8")) as { boxSha256: string; files: Record<string, string> };
if (manifest.boxSha256 !== BUNDLE_BOX_SHA256) stop("the bundle manifest does not name the frozen bundle");
let files: Record<string, string>;
try {
  const n = box.readUInt16BE(0);
  const key = crypto.privateDecrypt({ key: fs.readFileSync(labKey, "utf8"), padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, box.subarray(2, 2 + n));
  const d = crypto.createDecipheriv("aes-256-gcm", key, box.subarray(2 + n, 14 + n));
  d.setAuthTag(box.subarray(14 + n, 30 + n));
  files = (JSON.parse(Buffer.concat([d.update(box.subarray(30 + n)), d.final()]).toString("utf8")) as { files: Record<string, string> }).files;
} catch {
  stop("the bundle does not open with this lab's key");
}
fs.mkdirSync(opened, { recursive: true, mode: 0o700 });
if (Object.keys(files!).sort().join() !== Object.keys(manifest.files).sort().join()) stop("the bundle does not hold exactly the frozen files");
for (const [k, b64] of Object.entries(files!)) {
  const b = Buffer.from(b64, "base64");
  if (sha(b) !== manifest.files[k]) stop(`${k}: not the frozen file`);
  fs.mkdirSync(path.dirname(path.join(opened, k)), { recursive: true });
  fs.writeFileSync(path.join(opened, k), b, { mode: 0o600 });
}
step(`bundle: ${Object.keys(files!).length} files opened, each equal to the freeze (PLAN ${manifest.files["PLAN.json"].slice(0, 8)}, briefs he ${manifest.files["briefs.he.json"].slice(0, 8)}, it ${manifest.files["briefs.it.json"].slice(0, 8)})`);

const planFile = path.join(opened, "PLAN.json");
const plan = JSON.parse(fs.readFileSync(planFile, "utf8")) as { retries: number; runs: { run: string; capUsd: number }[] };
const capSum = Math.round(plan.runs.reduce((a, r) => a + r.capUsd, 0) * 100) / 100;
if (plan.runs.length !== 16 || plan.retries !== 0 || capSum > TOTAL_CAP_USD + 1e-9) stop(`plan limits: ${plan.runs.length} runs, retries ${plan.retries}, caps sum $${capSum}`);
status.caps = { totalUsd: TOTAL_CAP_USD, sumOfRunCapsUsd: capSum, retries: 0, perRun: Object.fromEntries(plan.runs.map((r) => [r.run, r.capUsd])) };
step(`limits: 16 runs, caps sum $${capSum.toFixed(2)} <= $${TOTAL_CAP_USD.toFixed(2)}, retries 0`);

// Only these variables reach the runs (nothing else of the lab's environment: no STUDIO_*, MARKET, OPENAI_VISION_*).
const BASE = ["PATH", "HOME", "NODE_ENV", "TZ", "LANG", "PLAYWRIGHT_BROWSERS_PATH", "SAM_MODEL_DIR"];
const baseEnv: Record<string, string> = Object.fromEntries(BASE.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
const keys = { anthropic: !!process.env.ANTHROPIC_API_KEY, openai: !!process.env.OPENAI_API_KEY };
status.keys = keys;
if (!keys.anthropic) stop("no model key on this service");
const py = spawnSync("python3", ["--version"], { encoding: "utf8" });
status.python3 = py.status === 0 ? (py.stdout || py.stderr).trim() : "absent (extraction runs on the experimenter's machine from runs.tar)";
step(`keys present: anthropic ${keys.anthropic ? "yes" : "no"}, openai ${keys.openai ? "yes" : "no"}; python3: ${status.python3}`);

const tsx = path.join(root, "node_modules/.bin/tsx");
const dryrun = path.join(root, "scripts/alonluca/dryrun.mts");
const common = [`--repo=${root}`, `--private=${opened}`, `--plan=${planFile}`, `--head=${tree.commit}`];
const run = (args: string[], env: Record<string, string>, log: string) => {
  const t0 = Date.now();
  const r = spawnSync(tsx, [dryrun, ...args], { cwd: root, env, encoding: "utf8", maxBuffer: 256 << 20, timeout: 6 * 3600e3 });
  fs.writeFileSync(log, `${r.stdout ?? ""}\n${r.stderr ?? ""}\nexit ${r.status}\n`);
  return { code: r.status ?? -1, ms: Date.now() - t0, out: r.stdout ?? "" };
};

// The keyless dry run on the real photos: the scripted model, no key in its environment at all.
const dryDir = path.join(privDir, "dry");
const ph = path.join(privDir, "dryphotos");
fs.mkdirSync(ph, { recursive: true });
for (const f of fs.readdirSync(path.join(opened, "photos"))) fs.copyFileSync(path.join(opened, "photos", f), path.join(ph, f.replace(/\.jpg$/, ".placeholder.jpg")));
const dry = run([...common, `--placeholders=${ph}`, `--out=${dryDir}`, `--summary=${path.join(resDir, "dry-summary.json")}`], { ...baseEnv }, path.join(resDir, "dry.log"));
const dryRows = fs.existsSync(path.join(resDir, "dry-summary.json")) ? (JSON.parse(fs.readFileSync(path.join(resDir, "dry-summary.json"), "utf8")) as { runs: { run: string; exit: number }[] }).runs : [];
if (dry.code !== 0 || dryRows.length !== 16 || dryRows.some((r) => r.exit !== 0)) {
  // Diagnosis only (served sealed): the end of each failing run's log, and the machine's ffmpeg and fonts.
  const diag = path.join(resDir, "dry-fail");
  fs.mkdirSync(diag, { recursive: true });
  for (const d of fs.existsSync(path.join(dryDir, "runs")) ? fs.readdirSync(path.join(dryDir, "runs")) : []) {
    if (!dryRows.some((r) => r.exit !== 0 && d.startsWith(`${r.run}-`))) continue;
    for (const f of ["run.log", "result.json", "REFUSED.json"]) {
      const p = path.join(dryDir, "runs", d, f);
      if (fs.existsSync(p)) fs.writeFileSync(path.join(diag, `${d}.${f}`), fs.readFileSync(p, "utf8").slice(-20000));
    }
  }
  const probe = spawnSync("node", ["-e", "try{const b=require('ffmpeg-static');console.log('ffmpeg-static', b, require('fs').existsSync(b))}catch(e){console.log('ffmpeg-static error', String(e))}"], { cwd: root, encoding: "utf8" });
  fs.writeFileSync(path.join(diag, "machine.txt"), `${probe.stdout}${probe.stderr}\nfree MB: ${Math.round(Number(spawnSync("sh", ["-c", "df -m /data | tail -1 | awk '{print $4}'"], { encoding: "utf8" }).stdout.trim()))}\n`);
  stop(`the keyless dry run did not pass (exit ${dry.code}, ${dryRows.filter((r) => r.exit === 0).length}/16 runs exit 0)`);
}
step(`keyless dry run: 16/16 exit 0 on the real photos (${Math.round(dry.ms / 1000)} s)`);

// ------------------------------------------------------------------ 2. the real run (spends, within the caps)
const realDir = path.join(privDir, "real");
const env: Record<string, string> = { ...baseEnv, ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY!, CERT_REAL: "yes" };
if (keys.openai) env.OPENAI_API_KEY = process.env.OPENAI_API_KEY!;
status.realStartedAt = new Date().toISOString();
step("real run: started (16 runs, one after the other)");
const real = run([...common, "--real", `--photos=${path.join(opened, "photos")}`, `--placeholders=${ph}`, `--out=${realDir}`, `--summary=${path.join(resDir, "summary.json")}`], env, path.join(resDir, "real.log"));
status.realEndedAt = new Date().toISOString();
step(`real run: exit ${real.code} (${Math.round(real.ms / 1000)} s)`);

// ------------------------------------------------------------------ 3. evidence
const costs: Record<string, unknown>[] = [];
let total = 0;
const runsRoot = path.join(realDir, "runs");
for (const d of fs.existsSync(runsRoot) ? fs.readdirSync(runsRoot).sort() : []) {
  const rf = path.join(runsRoot, d, "result.json");
  const r = fs.existsSync(rf) ? (JSON.parse(fs.readFileSync(rf, "utf8")) as { cost?: { guardUsd?: number; measuredUsd?: number; estimatedUsd?: number; label?: string } }) : null;
  const g = r?.cost?.guardUsd ?? 0;
  total += g;
  costs.push({ run: d, guardUsd: g, measuredUsd: r?.cost?.measuredUsd ?? null, estimatedUsd: r?.cost?.estimatedUsd ?? null, label: r?.cost?.label ?? null, result: !!r });
}
fs.writeFileSync(path.join(resDir, "costs.json"), JSON.stringify({ capUsd: TOTAL_CAP_USD, totalGuardUsd: Math.round(total * 1e4) / 1e4, runs: costs }, null, 1));
step(`costs: $${total.toFixed(4)} by the spend guard (cap $${TOTAL_CAP_USD.toFixed(2)})`);
const tar = spawnSync("tar", ["-cf", path.join(resDir, "runs.tar"), "-C", privDir, "real"], { encoding: "utf8" });
step(`runs.tar: exit ${tar.status}`);
const walk = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const evidence = walk(resDir)
  .filter((f) => !/(status\.json|evidence\.json|lab\.log|lab\.exit)$/.test(f))
  .sort()
  .map((f) => ({ file: path.relative(resDir, f), sha256: sha(fs.readFileSync(f)), bytes: fs.statSync(f).size }));
fs.writeFileSync(path.join(resDir, "evidence.json"), JSON.stringify(evidence, null, 1));
status.done = true;
status.endedAt = new Date().toISOString();
step(`evidence: ${evidence.length} files hashed; done`);
