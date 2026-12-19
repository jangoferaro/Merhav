/**
 * Tamar / Giada certification: the blind comparison of two configurations of the same designer on the same sealed
 * cases, through the owner's chat path. T4 built it; T8 brought it to the owner's decisions 2 (items 5 and 6).
 * PREPARED: a real run needs the owner's approval of the total cap.
 *
 *   tsx scripts/tamar/cert/run-cert.mts <casesDir> <outDir> --market=he|it [--compare=main|postfix] [--dry]
 *       [--plan=minimal|recommended]  (reserve, postfix: disabled, not approved) [--only=C1,C2] [--arms=arms.json] [--plan-file=plan.json]
 *       [--manifest=scripts/tamar/cert/sealed/MANIFEST.json] [--seal-pub=scripts/studio-lab/phase7d3/seal.pub.pem]
 *       [--shared-concepts]   both arms of a case get the same concept proposals (the first arm's, recorded)
 *       [--set=v2] [--materials=scripts/tamar/cert/v2/materials.json]
 *
 * --set=v2 (the V2 set, docs/agents-audit/tamar/FINAL/V2.he.md): the defaults become v2/sealed/MANIFEST.json and
 * v2/plan.json, and the raw material of each case is checked by materialProblems (guards.ts: the frozen sha256 of
 * v2/materials.json, dry and real) instead of photoProblems. Both arms also record the sha256 of every image sent to a
 * model (result.json imagesSeen). Everything else (arms, randomness, blindness, ledger, budget, refusals) is the same.
 * V2 also replaces the business-type screen by exposureCheck when v2/plan.json carries the owner's waiver (2026-12-19):
 * the industry may be known (reported in run.json), the specific case may not (identity terms, brief similarity).
 * Without --set the run is V1, unchanged.
 *
 * The comparisons (arms.json): "main" = today's designer (TAMAR_GUIDANCE=off) vs the profession core
 * (TAMAR_GUIDANCE=apply); "postfix" (optional add-on) = the core vs the core plus T6's post-fix look
 * (TAMAR_POSTFIX_LOOK). The readability gate (T5) is product behaviour in every arm.
 *
 * Refuses, dry or real: a switch no non-test file under server/ reads; a TAMAR_GUIDANCE value the product reads as
 * something else; two arms that do not differ; an arm that sets a variable the readability gate reads; cases of two
 * markets in one comparison (each market passes or fails on its own).
 * Refuses, real only: no CERT_REAL=yes; no --plan; cases outside the plan's option; CERT_TOTAL_CAP_USD above the
 * plan's hard cap or below the sum of the per-arm caps; the lab ledger (CERT_LEDGER) showing the market's ceiling
 * would be passed; T24 (owner decisions 5): a disabled option (the reserve and the post-fix add-on: not approved), any
 * total above the owner's $12.90 per market (guards.ts APPROVED_MARKET_USD, whatever plan.json says), and a market
 * whose ledger, across every comparison and invocation, would pass $12.90; cases not byte-identical to the sealed manifest; a screened business type that now appears in the
 * training sources; a missing, reused, edited or AI-marked owner photo; a dirty working tree.
 *
 * For every case, in a random case order: the two arms in a random order (crypto), each in its own process, database,
 * media and conversation (run-one.mts), with identical arguments; only the arm's environment differs. Run folders get
 * opaque ids; which configuration made which run is written ONLY into key.box, sealed with the lab's public key.
 * Each pair gets the labels א / ב at random, independently of the run order.
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { listCases, opaqueId, sealBox, sha256, shuffle, verifyAgainstManifest, SEAL_PUB_DEFAULT, type Manifest } from "./lib";
import { armProblems, guidanceMode, GUIDANCE, type ArmsFile } from "./switches";
import { exposureCheck, materialProblems, requirementProblems, photoProblems, planProblems, readLedger, repoImageHashes, screenProblems, type Exposure, type LedgerEntry, type Materials, type Plan } from "./guards";
import { tiersOf, V2_DEFAULTS } from "./v2";
import { gitAvailable, verifyPreflight, type Preflight } from "./preflight";

const args = process.argv.slice(2);
const flag = (k: string, d: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const dry = args.includes("--dry");
const [casesArg, outArg] = args.filter((a) => !a.startsWith("--"));
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const casesDir = path.resolve(casesArg);
const out = path.resolve(outArg);
const only = flag("only", "").split(",").filter(Boolean);
const refuse = (reason: string): never => {
  console.error(`refused: ${reason}`);
  process.exit(2);
};
const set = flag("set", "v1");
if (set !== "v1" && set !== "v2") refuse("--set=v1 or --set=v2");
const v2 = set === "v2";
if (fs.existsSync(out) && fs.readdirSync(out).length) refuse(`${out} is not empty: every comparison gets a new folder`);
fs.mkdirSync(path.join(out, "runs"), { recursive: true });

const arms = JSON.parse(fs.readFileSync(path.resolve(flag("arms", path.join(root, "scripts/tamar/cert/arms.json"))), "utf8")) as ArmsFile;
const comparison = flag("compare", "main");
const market = flag("market", "");
if (market !== "he" && market !== "it") refuse("--market=he or --market=it: each market is its own comparison and its own verdict");
// The lab image has no git: there a V2 run needs the preflight taken on the pushed commit (preflight.ts), and the lab's
// code must be byte-identical to it. With git, nothing changes.
let pre: Preflight | null = null;
let preflightSha: string | null = null;
if (!gitAvailable(root)) {
  if (!v2) refuse("no git here: only a V2 run can rely on a preflight file");
  const pf = process.env.CERT_PREFLIGHT ?? "";
  if (!pf || !fs.existsSync(pf)) refuse("no git here and no CERT_PREFLIGHT file (scripts/tamar/cert/preflight.mts)");
  pre = JSON.parse(fs.readFileSync(pf, "utf8")) as Preflight;
  preflightSha = sha256(fs.readFileSync(pf));
  const pb = verifyPreflight(root, pre);
  if (pb.length) refuse(`the code here is not the code the preflight was taken on: ${pb.slice(0, 5).join("; ")}`);
  if (!pre.arms[comparison]) refuse(`the preflight has no comparison "${comparison}"`);
}
const chk = pre ? pre.arms[comparison] : await armProblems(root, arms, comparison);
if (chk.problems.length) refuse(chk.problems.join("; "));
const [armA, armB] = arms.comparisons[comparison];
const switchKeys = chk.switchKeys;
const switchReadBy = chk.readBy;
const unread: string[] = [];

const git = (a: string[]) => spawnSync("git", a, { cwd: root, encoding: "utf8" }).stdout.trim();
const commit = pre ? pre.commit : git(["rev-parse", "HEAD"]);
const dirty = pre ? "" : git(["status", "--porcelain", "--untracked-files=no"]);
const repoHashes = () => (pre ? new Set(pre.repoImageHashes) : repoImageHashes(root));

let cases = listCases(casesDir).filter((c) => (!only.length || only.includes(c.meta.id)) && c.business.market === market);
if (!cases.length) refuse(`no ${market} cases`);
const otherMarket = listCases(casesDir).filter((c) => only.includes(c.meta.id) && c.business.market !== market);
if (otherMarket.length) refuse(`--only names cases of another market (${otherMarket.map((c) => c.meta.id).join(", ")}): never pool two markets`);
const manifestFile = path.resolve(flag("manifest", path.join(root, v2 ? V2_DEFAULTS.manifest : "scripts/tamar/cert/sealed/MANIFEST.json")));
const materialsFile = v2 ? path.resolve(flag("materials", path.join(root, V2_DEFAULTS.materials))) : "";
const materials = v2 ? (JSON.parse(fs.readFileSync(materialsFile, "utf8")) as Materials) : null;
if (materials) {
  // V2: the raw material is checked in a dry run too (it is what the dry run proves reaches the models).
  const mp = await materialProblems(cases, materials, repoHashes());
  if (mp.length) refuse(mp.join("; "));
}
let manifestCheck: string[] | "not checked (dry)" = "not checked (dry)";
let exposure: Exposure | "not checked (dry)" = "not checked (dry)";
const totalCapNeeded = Math.round(cases.reduce((s, c) => s + 2 * c.meta.capUsd, 0) * 100) / 100;
const option = flag("plan", "");
const ledgerFile = process.env.CERT_LEDGER ? path.resolve(process.env.CERT_LEDGER) : "";
let ledger: LedgerEntry[] = [];
const total = Number(process.env.CERT_TOTAL_CAP_USD ?? NaN);
if (!dry) {
  if (process.env.CERT_REAL !== "yes") refuse("this run spends money: CERT_REAL=yes only on the lab, after the owner approved the total cap");
  if (!option) refuse("--plan=<option> (plan.json): a real run is one of the options the owner approved");
  if (!ledgerFile) refuse("CERT_LEDGER (the lab's spend ledger for this experiment) is not set");
  ledger = readLedger(ledgerFile);
  const plan = JSON.parse(fs.readFileSync(path.resolve(flag("plan-file", path.join(root, v2 ? V2_DEFAULTS.plan : "scripts/tamar/cert/plan.json"))), "utf8")) as Plan;
  const pp = planProblems(plan, { market, option, comparison, caseIds: cases.map((c) => c.meta.id), approvedUsd: total, neededUsd: totalCapNeeded, ledger });
  if (pp.length) refuse(pp.join("; "));
  if (dirty) refuse("the working tree has uncommitted changes: the baseline must be exactly the commit");
  const m = JSON.parse(fs.readFileSync(manifestFile, "utf8")) as Manifest;
  manifestCheck = verifyAgainstManifest({ ...m, cases: m.cases.filter((x) => cases.some((c) => c.meta.id === x.id)) }, casesDir);
  if (manifestCheck.length) refuse(`the cases are not the sealed ones: ${manifestCheck.join("; ")}`);
  const reqs = requirementProblems(cases);
  if (reqs.length) refuse(reqs.join("; "));
  if (v2 && plan.waiver?.scope === "v2") {
    // V2, the owner's waiver: the industry may be known (reported, accepted); the specific case may not (refused).
    if (pre) {
      const e = pre.exposure[market];
      if (!e || cases.some((c) => !e.cases.includes(c.meta.id))) refuse("the preflight's exposure check does not cover these cases");
      exposure = e.result;
    } else exposure = exposureCheck(root, cases, { waiver: `${plan.waiver.date} ${plan.waiver.by}: ${plan.waiver.what}` });
    if (exposure.problems.length) refuse(exposure.problems.join("; "));
  } else {
    const screened = screenProblems(root, cases);
    if (screened.length) refuse(screened.join("; "));
  }
  if (!v2) {
    const photos = photoProblems(cases, repoImageHashes(root));
    if (photos.length) refuse(photos.join("; "));
  }
}

const { fingerprint } = await import("../../studio-lab/phase7d4ad/fingerprint");
const fp = await fingerprint(root);
const salt = crypto.randomBytes(16).toString("hex");
// The proof covers the switch values AND what the product's own parser made of TAMAR_GUIDANCE inside the process.
const proofOf = async (env: Record<string, string>) => sha256(`${salt}\n${JSON.stringify(switchKeys.map((k) => [k, env[k] ?? null]))}\n${await guidanceMode({ ...arms.common.env, ...env })}`);
const expectedProof: Record<string, string> = { [armA]: await proofOf(arms.configs[armA].env), [armB]: await proofOf(arms.configs[armB].env) };

type Arm = string;
const key: Record<string, Arm> = {};
// A follow-up case is two pairs on the same two runs: its first message (a brief, judged like any brief) and its
// follow-up (judged against that first piece); each pair gets its own labels.
const pairs: { pair: string; case: string; market: string; kind: string; acceptance: number; turn: number; labels: Record<"א" | "ב", string>; ranFirst: string }[] = [];
const runs: { run: string; case: string; ok: boolean; note: string; usd: number }[] = [];
let spent = 0;
let entry: LedgerEntry | null = null;
if (!dry) {
  // Reserve the whole approved total in the lab ledger BEFORE the first call; the spend replaces it at the end.
  entry = { at: new Date().toISOString(), market, comparison, option, reservedUsd: total, spentUsd: null, commit, out };
  ledger.push(entry);
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
}
cases = shuffle(cases);
// Every draw (case order, arm order, run ids, labels) is made, and the key and pairs are written, BEFORE the first
// run: a crash later (a full disk, 2026-12-19) can no longer lose which configuration made which run.
const draws = cases.map((c, i) => {
  const order = shuffle<Arm>([armA, armB]);
  const ids: Record<Arm, string> = { [armA]: opaqueId("r"), [armB]: opaqueId("r") };
  for (const arm of order) key[ids[arm]] = arm;
  for (const turn of c.followup ? [1, 2] : [1]) {
    const lab = shuffle([ids[armA], ids[armB]]);
    const kind = c.followup && turn === 1 ? "brief" : c.meta.kind;
    pairs.push({ pair: `p${String(i + 1).padStart(2, "0")}${turn === 2 ? "b" : ""}`, case: c.meta.id, market: c.business.market, kind, acceptance: turn === 2 ? 4 : c.followup ? 1 : c.meta.acceptance, turn, labels: { א: lab[0], ב: lab[1] }, ranFirst: ids[order[0]] });
  }
  return { c, order, ids };
});
const pub = fs.readFileSync(path.resolve(flag("seal-pub", path.join(root, SEAL_PUB_DEFAULT))), "utf8");
const keyDoc = { salt, key, expectedProof, switchKeys, comparison, configs: { [armA]: arms.configs[armA], [armB]: arms.configs[armB] }, arms, fingerprint: { sha256: fp.sha256, model: fp.model } };
const keyBox = sealBox(Buffer.from(JSON.stringify(keyDoc)), pub);
fs.writeFileSync(path.join(out, "key.box"), keyBox);
if (!fs.readFileSync(path.join(out, "key.box")).equals(keyBox)) refuse("the key could not be written whole: nothing was run");
fs.writeFileSync(path.join(out, "pairs.json"), JSON.stringify(pairs, null, 2));
for (const { c, order, ids } of draws) {
  for (const arm of order) {
    const run = ids[arm];
    // Never start a run whose own cap does not fit in what is left of the approved total.
    if (!dry && spent + c.meta.capUsd > total + 1e-9) {
      runs.push({ run, case: c.meta.id, ok: false, note: `not started: $${spent.toFixed(4)} spent, its cap $${c.meta.capUsd} would pass the total $${total}`, usd: 0 });
      continue;
    }
    const env = { ...process.env, ...arms.common.env, ...arms.configs[arm].env, CERT_SALT: salt, CERT_PROVE_KEYS: switchKeys.join(",") } as NodeJS.ProcessEnv;
    if (args.includes("--shared-concepts")) {
      fs.mkdirSync(path.join(out, "concepts"), { recursive: true });
      env.CERT_CONCEPTS_FILE = path.join(out, "concepts", `${c.meta.id}.json`);
    } else delete env.CERT_CONCEPTS_FILE;
    for (const k of switchKeys) if (!(k in arms.configs[arm].env)) delete env[k];
    // V2: both arms record the images sent to the models (the same setting in both; V1 never records).
    if (v2) env.CERT_IMAGES_SEEN = "1";
    else delete env.CERT_IMAGES_SEEN;
    const r = spawnSync("npx", ["tsx", path.join(root, "scripts/tamar/cert/run-one.mts"), c.dir, path.join(out, "runs", run), ...(dry ? ["--dry"] : [])], { cwd: root, env, encoding: "utf8", timeout: 20 * 60 * 1000 });
    const resFile = path.join(out, "runs", run, "result.json");
    const res = fs.existsSync(resFile) ? (JSON.parse(fs.readFileSync(resFile, "utf8")) as { envProof: string; cost: { guardUsd: number } }) : null;
    const usd = res?.cost.guardUsd ?? 0;
    if (!dry) spent += usd;
    const proofOk = res?.envProof === expectedProof[arm];
    runs.push({ run, case: c.meta.id, ok: r.status === 0 && !!res && proofOk, note: r.status !== 0 ? `exit ${r.status}: ${(r.stderr || "").slice(-300)}` : !proofOk ? "the arm's switch did not reach the process" : "", usd });
    if (entry) {
      entry.spentUsd = Math.round(spent * 1e4) / 1e4;
      fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));
    }
    if (!dry && res && !proofOk) refuse("an arm's switch did not reach its process: stopping before more money is spent");
  }
}

const meta = {
  dry,
  at: new Date().toISOString(),
  commit,
  dirty: !!dirty,
  designerFingerprint: fp.sha256,
  casesDir,
  market,
  comparison,
  option: option || null,
  readabilityGate: "product behaviour (T5), no switch: the same in both arms",
  cases: cases.map((c) => c.meta.id),
  manifest: path.relative(root, manifestFile),
  manifestCheck,
  switchKeys,
  switchReadBy,
  caps: { perArm: Object.fromEntries(cases.map((c) => [c.meta.id, c.meta.capUsd])), totalNeeded: totalCapNeeded, totalApproved: Number.isFinite(total) ? total : null, ledger: ledgerFile || null },
  spentUsd: dry ? 0 : Math.round(spent * 1e4) / 1e4,
  runs: runs.map(({ usd, ...r }) => r), // per-run cost stays out of the open files until the reveal
  keySha256: sha256(fs.readFileSync(path.join(out, "key.box"))),
  ...(v2 ? { set: "v2", materials: { file: path.relative(root, materialsFile), sha256: sha256(fs.readFileSync(materialsFile)), check: "passed" }, tiers: tiersOf(materials!, market), preflight: preflightSha, waiver: (JSON.parse(fs.readFileSync(path.resolve(flag("plan-file", path.join(root, V2_DEFAULTS.plan))), "utf8")) as Plan).waiver ?? null, exposure } : {}),
};
fs.writeFileSync(path.join(out, "run.json"), JSON.stringify(meta, null, 2));
console.log(JSON.stringify({ dry, cases: meta.cases, runs: runs.length, failed: runs.filter((r) => !r.ok).map((r) => `${r.case}: ${r.note.slice(0, 120)}`), spentUsd: meta.spentUsd, unreadSwitch: unread }));
