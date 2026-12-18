/**
 * Tamar certification (T4): the blind comparison of today's Tamar (baseline) and Tamar with the new guidance switch on
 * (candidate), on the same cases. PREPARED: a real run needs the owner's approval of the total cap.
 *
 *   tsx scripts/tamar/cert/run-cert.mts <casesDir> <outDir> [--dry] [--only=C1,C2] [--arms=arms.json]
 *       [--manifest=scripts/tamar/cert/sealed/MANIFEST.json] [--seal-pub=scripts/studio-lab/phase7d3/seal.pub.pem]
 *       [--shared-concepts]   both arms of a case get the same concept proposals (the first arm's, recorded)
 *
 * <casesDir>: the opened certification cases (one folder per case, see lib.ts), with the owner's photos added.
 * Real mode (no --dry) refuses unless: CERT_REAL=yes; CERT_TOTAL_CAP_USD is set and covers every run's cap; the cases
 * are byte-identical to the sealed manifest; the working tree is clean; the candidate's switch differs from the
 * baseline's and its name is read somewhere under server/.
 *
 * For every case, in a random case order: the two arms in a random order (crypto), each in its own process, database,
 * media and conversation (run-one.mts), with identical arguments; only the arm's environment differs. Run folders get
 * opaque ids; which arm made which run is written ONLY into key.box, sealed with the lab's public key, so nobody
 * running or reviewing the comparison can read it before the reveal (reveal.mts, with the private key).
 * Each pair gets the labels א / ב at random, independently of the run order.
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { listCases, opaqueId, sealBox, sha256, shuffle, verifyAgainstManifest, SEAL_PUB_DEFAULT, type Manifest } from "./lib";

const args = process.argv.slice(2);
const flag = (k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const dry = args.includes("--dry");
const [casesArg, outArg] = args.filter((a) => !a.startsWith("--"));
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const casesDir = path.resolve(casesArg);
const out = path.resolve(outArg);
const only = flag("only", "").split(",").filter(Boolean);
const refuse = (reason: string) => {
  console.error(`refused: ${reason}`);
  process.exit(2);
};
if (fs.existsSync(out) && fs.readdirSync(out).length) refuse(`${out} is not empty: every comparison gets a new folder`);
fs.mkdirSync(path.join(out, "runs"), { recursive: true });

type ArmCfg = { env: Record<string, string> };
const arms = JSON.parse(fs.readFileSync(path.resolve(flag("arms", path.join(root, "scripts/tamar/cert/arms.json"))), "utf8")) as { common: ArmCfg; baseline: ArmCfg; candidate: ArmCfg };
const switchKeys = [...new Set([...Object.keys(arms.baseline.env), ...Object.keys(arms.candidate.env)])].sort();
const same = switchKeys.every((k) => arms.baseline.env[k] === arms.candidate.env[k]);
if (!switchKeys.length || same) refuse("the two arms do not differ: arms.json candidate.env must set the guidance switch");
for (const k of switchKeys) if (k in arms.common.env) refuse(`${k} is both common and per arm`);

// Is the switch read anywhere in the product? (A switch nobody reads makes two identical arms.)
const serverReads = (k: string) => {
  const r = spawnSync("git", ["grep", "-l", "-F", k, "--", "server"], { cwd: root, encoding: "utf8" });
  return r.stdout.split("\n").filter((f) => f && !/\.test\.ts$/.test(f));
};
const switchReadBy = Object.fromEntries(switchKeys.map((k) => [k, serverReads(k)]));
const unread = switchKeys.filter((k) => !switchReadBy[k].length);

const git = (a: string[]) => spawnSync("git", a, { cwd: root, encoding: "utf8" }).stdout.trim();
const commit = git(["rev-parse", "HEAD"]);
const dirty = git(["status", "--porcelain", "--untracked-files=no"]);

let cases = listCases(casesDir).filter((c) => !only.length || only.includes(c.meta.id));
if (!cases.length) refuse("no cases");
const manifestFile = path.resolve(flag("manifest", path.join(root, "scripts/tamar/cert/sealed/MANIFEST.json")));
let manifestCheck: string[] | "not checked (dry)" = "not checked (dry)";
const totalCapNeeded = Math.round(cases.reduce((s, c) => s + 2 * c.meta.capUsd, 0) * 100) / 100;
if (!dry) {
  if (process.env.CERT_REAL !== "yes") refuse("this run spends money: CERT_REAL=yes only on the lab, after the owner approved the total cap");
  const total = Number(process.env.CERT_TOTAL_CAP_USD ?? NaN);
  if (!(total > 0)) refuse("CERT_TOTAL_CAP_USD (the owner-approved total for both arms, all cases) is not set");
  if (total + 1e-9 < totalCapNeeded) refuse(`the approved total $${total} is below the sum of the per-arm caps $${totalCapNeeded}; run fewer cases (--only) or ask for more`);
  if (unread.length) refuse(`the candidate switch is not read anywhere under server/: ${unread.join(", ")}`);
  if (dirty) refuse("the working tree has uncommitted changes: the baseline must be exactly the commit");
  const m = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as Manifest;
  manifestCheck = verifyAgainstManifest({ ...m, cases: m.cases.filter((x) => cases.some((c) => c.meta.id === x.id)) }, casesDir);
  if (manifestCheck.length) refuse(`the cases are not the sealed ones: ${manifestCheck.join("; ")}`);
}

const { fingerprint } = await import("../../studio-lab/phase7d4ad/fingerprint");
const fp = await fingerprint(root);
const salt = crypto.randomBytes(16).toString("hex");
const proofOf = (env: Record<string, string>) => sha256(`${salt}\n${JSON.stringify(switchKeys.map((k) => [k, env[k] ?? null]))}`);
const expectedProof = { baseline: proofOf(arms.baseline.env), candidate: proofOf(arms.candidate.env) };

type Arm = "baseline" | "candidate";
const key: Record<string, Arm> = {};
// A follow-up case is two pairs on the same two runs: its first message (a brief, judged like any brief) and its
// follow-up (judged against that first piece); each pair gets its own labels.
const pairs: { pair: string; case: string; market: string; kind: string; acceptance: number; turn: number; labels: Record<"א" | "ב", string>; ranFirst: string }[] = [];
const runs: { run: string; case: string; ok: boolean; note: string; usd: number }[] = [];
let spent = 0;
const total = Number(process.env.CERT_TOTAL_CAP_USD ?? Infinity);
cases = shuffle(cases);
for (const [i, c] of cases.entries()) {
  const order = shuffle<Arm>(["baseline", "candidate"]);
  const ids: Record<Arm, string> = { baseline: opaqueId("r"), candidate: opaqueId("r") };
  for (const arm of order) {
    const run = ids[arm];
    key[run] = arm;
    // Never start a run whose own cap does not fit in what is left of the approved total.
    if (!dry && spent + c.meta.capUsd > total + 1e-9) {
      runs.push({ run, case: c.meta.id, ok: false, note: `not started: $${spent.toFixed(4)} spent, its cap $${c.meta.capUsd} would pass the total $${total}`, usd: 0 });
      continue;
    }
    const env = { ...process.env, ...arms.common.env, ...arms[arm].env, CERT_SALT: salt, CERT_PROVE_KEYS: switchKeys.join(",") } as NodeJS.ProcessEnv;
    if (args.includes("--shared-concepts")) {
      fs.mkdirSync(path.join(out, "concepts"), { recursive: true });
      env.CERT_CONCEPTS_FILE = path.join(out, "concepts", `${c.meta.id}.json`);
    } else delete env.CERT_CONCEPTS_FILE;
    for (const k of switchKeys) if (!(k in arms[arm].env)) delete env[k];
    const r = spawnSync("npx", ["tsx", path.join(root, "scripts/tamar/cert/run-one.mts"), c.dir, path.join(out, "runs", run), ...(dry ? ["--dry"] : [])], { cwd: root, env, encoding: "utf8", timeout: 20 * 60 * 1000 });
    const resFile = path.join(out, "runs", run, "result.json");
    const res = fs.existsSync(resFile) ? (JSON.parse(fs.readFileSync(resFile, "utf8")) as { envProof: string; cost: { guardUsd: number } }) : null;
    const usd = res?.cost.guardUsd ?? 0;
    if (!dry) spent += usd;
    const proofOk = res?.envProof === expectedProof[arm];
    runs.push({ run, case: c.meta.id, ok: r.status === 0 && !!res && proofOk, note: r.status !== 0 ? `exit ${r.status}: ${(r.stderr || "").slice(-300)}` : !proofOk ? "the arm's switch did not reach the process" : "", usd });
    if (!dry && res && !proofOk) refuse("an arm's switch did not reach its process: stopping before more money is spent");
  }
  for (const turn of c.followup ? [1, 2] : [1]) {
    const lab = shuffle([ids.baseline, ids.candidate]);
    const kind = c.followup && turn === 1 ? "brief" : c.meta.kind;
    pairs.push({ pair: `p${String(i + 1).padStart(2, "0")}${turn === 2 ? "b" : ""}`, case: c.meta.id, market: c.business.market, kind, acceptance: turn === 2 ? 4 : c.followup ? 1 : c.meta.acceptance, turn, labels: { א: lab[0], ב: lab[1] }, ranFirst: ids[order[0]] });
  }
}

const pub = fs.readFileSync(path.resolve(flag("seal-pub", path.join(root, SEAL_PUB_DEFAULT))), "utf8");
const keyDoc = { salt, key, expectedProof, switchKeys, arms, fingerprint: { sha256: fp.sha256, model: fp.model } };
fs.writeFileSync(path.join(out, "key.box"), sealBox(Buffer.from(JSON.stringify(keyDoc)), pub));
fs.writeFileSync(path.join(out, "pairs.json"), JSON.stringify(pairs, null, 2));
const meta = {
  dry,
  at: new Date().toISOString(),
  commit,
  dirty: !!dirty,
  designerFingerprint: fp.sha256,
  casesDir,
  cases: cases.map((c) => c.meta.id),
  manifest: path.relative(root, manifestFile),
  manifestCheck,
  switchKeys,
  switchReadBy,
  caps: { perArm: Object.fromEntries(cases.map((c) => [c.meta.id, c.meta.capUsd])), totalNeeded: totalCapNeeded, totalApproved: Number.isFinite(total) ? total : null },
  spentUsd: dry ? 0 : Math.round(spent * 1e4) / 1e4,
  runs: runs.map(({ usd, ...r }) => r), // per-run cost stays out of the open files until the reveal
  keySha256: sha256(fs.readFileSync(path.join(out, "key.box"))),
};
fs.writeFileSync(path.join(out, "run.json"), JSON.stringify(meta, null, 2));
console.log(JSON.stringify({ dry, cases: meta.cases, runs: runs.length, failed: runs.filter((r) => !r.ok).map((r) => `${r.case}: ${r.note.slice(0, 120)}`), spentUsd: meta.spentUsd, unreadSwitch: unread }));
