/**
 * The isolated staging service for phase 5.5 (its own Railway project; never the live sites).
 *
 * It does not start the product server: no customers, no WhatsApp, no payments, no scheduled jobs.
 * It serves only the experiment's output folder, behind a random token, and runs the experiment once,
 * and only when RUN_EXPERIMENT=go is set on this service. The run itself is run.mts: its budget guard,
 * its own empty database, one run per folder (a restart never starts it again).
 *
 *   start command: sh scripts/studio-lab/phase55/start-staging.sh
 *   variables: RESULTS_TOKEN (random), OUT_DIR (on the volume), the gates of run.mts, the two AI keys.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const token = process.env.RESULTS_TOKEN ?? "";
if (!/^[A-Za-z0-9_-]{32,}$/.test(token)) throw new Error("RESULTS_TOKEN must be a random string of at least 32 characters");
const out = path.resolve(process.env.OUT_DIR ?? "/data/phase55");
fs.mkdirSync(out, { recursive: true });

// Tamar/Giada V2: the lab's own key pair, made once on the volume. The private half never leaves the volume; the
// public half (a lock, not a secret) is served at /api/cert-v2/pub so the cases can be sealed for this lab only.
const certPriv = path.join(out, "certv2-private");
fs.mkdirSync(certPriv, { recursive: true, mode: 0o700 });
const certKeyFile = path.join(certPriv, "lab.key.pem");
if (!fs.existsSync(certKeyFile)) {
  const kp = crypto.generateKeyPairSync("rsa", { modulusLength: 3072, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  fs.writeFileSync(certKeyFile, kp.privateKey, { mode: 0o600 });
  fs.writeFileSync(path.join(certPriv, "lab.pub.pem"), kp.publicKey);
}
const certPub = fs.readFileSync(path.join(certPriv, "lab.pub.pem"), "utf8");
console.log(`CERTV2|lab public key sha256|${crypto.createHash("sha256").update(certPub).digest("hex")}`);

// RUN_EXPERIMENT=go starts the run once. After a crash, RUN_EXPERIMENT=resume-<n> (a new n each time)
// continues it once; a restart or redeploy with the same value starts nothing.
const order = process.env.RUN_EXPERIMENT ?? "";
const mark = path.join(out, `order-${order.replace(/[^a-z0-9-]/gi, "")}`);
const fresh = order === "go" && !fs.existsSync(path.join(out, "STARTED"));
const resume = /^resume-\d+$/.test(order) && fs.existsSync(path.join(out, "STARTED"));
// Phase 6C stills: RUN_EXPERIMENT=stills-<n> runs the stills script once per n. It has its own ledger and
// its own $1.93 cap across all its runs, and never asks again for a still it already made.
const stills = /^stills-\d+$/.test(order);
if (stills && !fs.existsSync(mark)) {
  fs.writeFileSync(mark, new Date().toISOString());
  const log = fs.openSync(path.join(out, "stills.log"), "a");
  const child = spawn("./node_modules/.bin/tsx", ["scripts/studio-lab/phase6c/stills.mts", out], { stdio: ["ignore", log, log], env: process.env });
  child.on("exit", (code) => fs.appendFileSync(path.join(out, "stills.log"), `\nexit ${code}\n`));
} else if (/^show-\d+$/.test(order)) {
  // 7D.3: RUN_EXPERIMENT=show-<n> starts nothing; it prints what the 7D.3 runs left (results, ledgers, logs) to
  // the service log, so they can be read without the results token. Pictures stay behind the token.
  const dir = path.join(out, "7d3");
  const walk = (d: string): string[] => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "data" ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)])) : []);
  for (const f of walk(dir).sort()) {
    const rel = path.relative(dir, f);
    if (/\.(json|jsonl|log)$/.test(f) && fs.statSync(f).size < 2_000_000) {
      const text = fs.readFileSync(f, "utf8");
      // One log line per 8,000 characters, numbered, so a long file comes back whole and in order.
      for (let i = 0, n = 0; i < text.length; i += 8000, n++) console.log(`7D3|${rel}|${n}|${JSON.stringify(text.slice(i, i + 8000))}`);
      console.log(`7D3|${rel}|end`);
    } else console.log(`7D3|${rel}|file|${fs.statSync(f).size}`);
  }
  console.log("7D3|show|done");
} else if (/^(precedence|designer)-\d+$/.test(order) && !fs.existsSync(mark)) {
  // 7D.3: RUN_EXPERIMENT=precedence-<n> runs the 12 precedence cases (hard cap $0.50, its own ledger);
  // RUN_EXPERIMENT=designer-<n> runs the designer test (hard cap $1.00 a business, $3.00 in all, its own ledgers).
  // Each once per n; the ledgers sum every run, so running again can never raise what is spent. Only the Anthropic
  // key goes to the child: no other provider (pictures, music, voice, video) can be paid from here.
  fs.writeFileSync(mark, new Date().toISOString());
  const kind = order.split("-")[0];
  const dir = path.join(out, "7d3");
  fs.mkdirSync(path.join(dir, "precedence"), { recursive: true });
  const keep = ["PATH", "HOME", "NODE_ENV", "PLAYWRIGHT_BROWSERS_PATH", "ANTHROPIC_API_KEY", "TZ", "LANG"];
  const env: Record<string, string> = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
  Object.assign(env, { DATA_DIR: path.join(dir, kind, "data") });
  const args =
    kind === "precedence"
      ? ["scripts/eval/precedence.ts"]
      : ["scripts/studio-lab/phase7d3/designer.mts", dir];
  // precedence-1: the 12 cases ($0.50). precedence-2 (7D.3 approval): only the five the cap stopped, up to $0.30
  // more, $0.80 in all.
  if (kind === "precedence") Object.assign(env, { EVAL_LIVE: "1", EVAL_MAX_USD: order === "precedence-1" ? "0.5" : "0.8", EVAL_OUT_DIR: path.join(dir, "precedence") });
  if (order === "precedence-2") env.EVAL_ONLY = "it-permission,he-policy,it-policy,he-outside,it-outside";
  const log = fs.openSync(path.join(dir, `${kind}.log`), "a");
  const child = spawn("./node_modules/.bin/tsx", args, { stdio: ["ignore", log, log], env });
  child.on("exit", (code) => fs.appendFileSync(path.join(dir, `${kind}.log`), `\nexit ${code} (${order})\n`));
} else if (/^e1-\d+$/.test(order) && !fs.existsSync(mark)) {
  // 7D.4 E1 (approved alone, hard cap $3.00 in all): RUN_EXPERIMENT=e1-<n> runs it once per n. Its ledger sums every
  // run, so running again can never raise what is spent. Only the Anthropic key goes to the child. Results go under
  // 7d3/e1, so they come back only through the sealed download.
  fs.writeFileSync(mark, new Date().toISOString());
  const dir = path.join(out, "7d3", "e1");
  fs.mkdirSync(dir, { recursive: true });
  const keep = ["PATH", "HOME", "NODE_ENV", "PLAYWRIGHT_BROWSERS_PATH", "CHROMIUM_PATH", "ANTHROPIC_API_KEY", "TZ", "LANG"];
  const env: Record<string, string> = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
  Object.assign(env, { DATA_DIR: path.join(dir, "data") });
  const log = fs.openSync(path.join(dir, "e1.log"), "a");
  const child = spawn("./node_modules/.bin/tsx", ["scripts/studio-lab/phase7d4e1/e1.mts", dir], { stdio: ["ignore", log, log], env });
  child.on("exit", (code) => fs.appendFileSync(path.join(dir, "e1.log"), `\nexit ${code} (${order})\n`));
} else if (/^pizza-\d+$/.test(order) && !fs.existsSync(mark)) {
  // 7D.4 pizza experiment (approved alone, hard cap $0.50 in all, at most 4 pictures): RUN_EXPERIMENT=pizza-<n> runs it
  // once per n. Its ledger sums every run, so running again can never raise what is spent, and a picture already made
  // is never asked for again. Only the OpenAI key goes to the child (no Anthropic call is made). Results go under
  // 7d3/pizza, so they come back only through the sealed download.
  fs.writeFileSync(mark, new Date().toISOString());
  const dir = path.join(out, "7d3");
  fs.mkdirSync(path.join(dir, "pizza"), { recursive: true });
  const keep = ["PATH", "HOME", "NODE_ENV", "OPENAI_API_KEY", "TZ", "LANG"];
  const env: Record<string, string> = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
  const log = fs.openSync(path.join(dir, "pizza", "pizza.log"), "a");
  const child = spawn("./node_modules/.bin/tsx", ["scripts/studio-lab/phase7d4pizza/pizza.mts", dir], { stdio: ["ignore", log, log], env });
  child.on("exit", (code) => fs.appendFileSync(path.join(dir, "pizza", "pizza.log"), `\nexit ${code} (${order})\n`));
} else if (/^accept-\d+$/.test(order) && !fs.existsSync(mark)) {
  // 7D.4 part 6 acceptance (approved: hard cap $3.30 in all, up to $1.10 per business of which up to $0.10 pictures):
  // RUN_EXPERIMENT=accept-<n> runs it once per n. The runner checks the freeze, gives each business its own clean
  // workspace and its own spend guard, and stops on a system fault. Results go under 7d3/accept (sealed download only).
  fs.writeFileSync(mark, new Date().toISOString());
  const dir = path.join(out, "7d3", "accept");
  fs.mkdirSync(dir, { recursive: true });
  const keep = ["PATH", "HOME", "NODE_ENV", "PLAYWRIGHT_BROWSERS_PATH", "CHROMIUM_PATH", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "TZ", "LANG"];
  const env: Record<string, string> = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
  Object.assign(env, { ACCEPT_LLM_USD: "1.00", ACCEPT_IMAGE_USD: "0.10" });
  const log = fs.openSync(path.join(dir, "accept.log"), "a");
  const child = spawn("./node_modules/.bin/tsx", ["scripts/studio-lab/phase7d4ad/accept.mts", "scripts/studio-lab/phase7d4ad/input", path.join(dir, "run")], { stdio: ["ignore", log, log], env });
  child.on("exit", (code) => fs.appendFileSync(path.join(dir, "accept.log"), `\nexit ${code} (${order})\n`));
} else if (/^accept7d5-\d+$/.test(order) && !fs.existsSync(mark)) {
  // 7D.5 repeat run (approved once: hard cap $3.30 in all, up to $1.10 per business of which up to $0.10 pictures).
  // First the readiness check inside this service (free, no model call); only if every central capability is there
  // does the run start. Same runner, same three businesses, same inputs; results under 7d3/accept7d5 (sealed only).
  fs.writeFileSync(mark, new Date().toISOString());
  const dir = path.join(out, "7d3", "accept7d5");
  fs.mkdirSync(dir, { recursive: true });
  const keep = ["PATH", "HOME", "NODE_ENV", "PLAYWRIGHT_BROWSERS_PATH", "CHROMIUM_PATH", "SAM_MODEL_DIR", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "TZ", "LANG"];
  const env: Record<string, string> = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
  Object.assign(env, { ACCEPT_LLM_USD: "1.00", ACCEPT_IMAGE_USD: "0.10" });
  const logFile = path.join(dir, "accept.log");
  const log = fs.openSync(logFile, "a");
  const input = "scripts/studio-lab/phase7d4ad/input";
  // The readiness check gets no key at all: it cannot spend.
  const pfEnv = Object.fromEntries(Object.entries(env).filter(([k]) => !k.endsWith("_API_KEY")));
  const pf = spawn("./node_modules/.bin/tsx", ["scripts/studio-lab/phase7d5/preflight.mts", input, path.join(dir, "preflight.json")], { stdio: ["ignore", log, log], env: { ...pfEnv, DATA_DIR: path.join(dir, "preflight-data") } });
  pf.on("exit", (code) => {
    fs.appendFileSync(logFile, `\npreflight exit ${code}\n`);
    if (code !== 0) return void fs.appendFileSync(logFile, "NOT STARTED: a central capability is missing (see preflight.json); nothing was spent\n");
    const child = spawn("./node_modules/.bin/tsx", ["scripts/studio-lab/phase7d4ad/accept.mts", input, path.join(dir, "run")], { stdio: ["ignore", log, log], env });
    child.on("exit", (c) => fs.appendFileSync(logFile, `\nexit ${c} (${order})\n`));
  });
} else if (/^accept7d5d-\d+$/.test(order) && !fs.existsSync(mark)) {
  // 7D.5-D (approved once): business 02 (חרסית) alone, the professional track, one hard cap of $1.00 for every
  // model call and AI picture together, of which up to $0.10 pictures. The earlier experiment's spend stays where it
  // is (7d3/accept7d5, untouched). Before any paid call, two free checks inside this service, without keys:
  //   1. the readiness check (preflight.mts, with the track's own check);
  //   2. the whole professional path of 02, scripted with the simulation's real-sized usage, through the real turn,
  //      budget and $1.00 cap: it must end with a delivered piece under the cap.
  // Only if both pass does the paid run start. Results under 7d3/accept7d5d (sealed download only).
  fs.writeFileSync(mark, new Date().toISOString());
  const dir = path.join(out, "7d3", "accept7d5d");
  fs.mkdirSync(dir, { recursive: true });
  const keep = ["PATH", "HOME", "NODE_ENV", "PLAYWRIGHT_BROWSERS_PATH", "CHROMIUM_PATH", "SAM_MODEL_DIR", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "TZ", "LANG"];
  const env: Record<string, string> = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
  Object.assign(env, { ACCEPT_LLM_USD: "1.00", ACCEPT_IMAGE_USD: "0.10", ACCEPT_ONLY: "02", STUDIO_TRACK: "professional" });
  const logFile = path.join(dir, "accept.log");
  const log = fs.openSync(logFile, "a");
  const input = "scripts/studio-lab/phase7d4ad/input";
  const noKeys = Object.fromEntries(Object.entries(env).filter(([k]) => !k.endsWith("_API_KEY")));
  const note = (m: string) => fs.appendFileSync(logFile, `\n${new Date().toISOString()} ${m}\n`);
  const pf = spawn("./node_modules/.bin/tsx", ["scripts/studio-lab/phase7d5/preflight.mts", input, path.join(dir, "preflight.json")], { stdio: ["ignore", log, log], env: { ...noKeys, PREFLIGHT_TRACK: "professional", DATA_DIR: path.join(dir, "preflight-data") } });
  pf.on("exit", (code) => {
    note(`preflight exit ${code}`);
    if (code !== 0) return note("NOT STARTED: a central capability is missing (see preflight.json); nothing was spent");
    const dryDir = path.join(dir, "dry");
    const dry = spawn("./node_modules/.bin/tsx", ["scripts/studio-lab/phase7d4ad/accept.mts", input, dryDir, "--dry", "--scripted-pro"], { stdio: ["ignore", log, log], env: noKeys });
    dry.on("exit", (dc) => {
      let ok = false;
      let why = `dry run exit ${dc}`;
      try {
        const r = JSON.parse(fs.readFileSync(path.join(dryDir, "02", "result.json"), "utf8")) as { llmUsd: number; error: string; delivered: { status: string }[] };
        ok = dc === 0 && !r.error && r.delivered.length === 1 && r.llmUsd <= 1.0;
        why = `dry professional path: ${r.delivered.length ? `piece ${r.delivered[0].status}` : "no piece delivered"}, $${r.llmUsd} of $1.00${r.error ? `, ${r.error}` : ""}`;
      } catch (e) {
        why += `: ${String(e).slice(0, 200)}`;
      }
      fs.writeFileSync(path.join(dir, "readiness.json"), JSON.stringify({ ok, why, at: new Date().toISOString() }, null, 2));
      note(why);
      if (!ok) return note("NOT STARTED: the professional path did not finish under the cap in the free check; nothing was spent");
      const child = spawn("./node_modules/.bin/tsx", ["scripts/studio-lab/phase7d4ad/accept.mts", input, path.join(dir, "run")], { stdio: ["ignore", log, log], env });
      child.on("exit", (c) => note(`exit ${c} (${order})`));
    });
  });
} else if (/^harsit7d9-\d+$/.test(order) && !fs.existsSync(mark)) {
  // 7D.9 (approved once): the חרסית fix experiment. One hard cap of $0.40 for every model call together, retries
  // included (the product's own budget and the spend guard, both at $0.40). No picture is generated (no OpenAI key).
  // Before any paid call, three free checks inside this service, without keys:
  //   1. the freeze (designer, fix step, owner message, runner, trimmed inputs) matches freeze.json;
  //   2. the readiness check (preflight.mts, professional track);
  //   3. the whole experiment scripted (no key) with measured usage x1.5 under the same $0.40: it must finish
  //      without error, under the cap, with a critique on record.
  // Only if all three pass does the one paid run start. Results under 7d3/harsit7d9 (sealed download only).
  fs.writeFileSync(mark, new Date().toISOString());
  const dir = path.join(out, "7d3", "harsit7d9");
  fs.mkdirSync(dir, { recursive: true });
  const keep = ["PATH", "HOME", "NODE_ENV", "PLAYWRIGHT_BROWSERS_PATH", "CHROMIUM_PATH", "SAM_MODEL_DIR", "ANTHROPIC_API_KEY", "TZ", "LANG"];
  const env: Record<string, string> = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
  Object.assign(env, { STUDIO_TRACK: "professional" });
  const logFile = path.join(dir, "harsit.log");
  const log = fs.openSync(logFile, "a");
  const input = "scripts/studio-lab/phase7d4ad/input/02";
  const noKeys = Object.fromEntries(Object.entries(env).filter(([k]) => !k.endsWith("_API_KEY")));
  const note = (m: string) => fs.appendFileSync(logFile, `\n${new Date().toISOString()} ${m}\n`);
  const tsx = "./node_modules/.bin/tsx";
  const fc = spawn(tsx, ["scripts/studio-lab/phase7d9/check-freeze.mts", path.join(dir, "freeze-check.json")], { stdio: ["ignore", log, log], env: noKeys });
  fc.on("exit", (fcode) => {
    note(`freeze check exit ${fcode}`);
    if (fcode !== 0) return note("NOT STARTED: the code is not what was frozen; nothing was spent");
    const pf = spawn(tsx, ["scripts/studio-lab/phase7d5/preflight.mts", "scripts/studio-lab/phase7d4ad/input", path.join(dir, "preflight.json")], { stdio: ["ignore", log, log], env: { ...noKeys, PREFLIGHT_TRACK: "professional", DATA_DIR: path.join(dir, "preflight-data") } });
    pf.on("exit", (code) => {
      note(`preflight exit ${code}`);
      if (code !== 0) return note("NOT STARTED: a central capability is missing (see preflight.json); nothing was spent");
      const dryDir = path.join(dir, "dry");
      const dry = spawn(tsx, ["scripts/studio-lab/phase7d8/harsit-fix.mts", input, dryDir, "--dry", "--cap=0.40", "--heavy=1.5"], { stdio: ["ignore", log, log], env: noKeys });
      dry.on("exit", (dc) => {
        let ok = false;
        let why = `dry run exit ${dc}`;
        try {
          const r = JSON.parse(fs.readFileSync(path.join(dryDir, "result.json"), "utf8")) as { spentUsd: number; stopped: string | null; critiques: unknown[] };
          ok = dc === 0 && r.stopped === null && r.spentUsd <= 0.4 && r.critiques.length >= 1;
          why = `dry experiment x1.5: $${r.spentUsd} of $0.40, ${r.critiques.length} critiques, stopped ${r.stopped}`;
        } catch (e) {
          why += `: ${String(e).slice(0, 200)}`;
        }
        fs.writeFileSync(path.join(dir, "readiness.json"), JSON.stringify({ ok, why, at: new Date().toISOString() }, null, 2));
        note(why);
        if (!ok) return note("NOT STARTED: the experiment did not finish under the cap in the free check; nothing was spent");
        const child = spawn(tsx, ["scripts/studio-lab/phase7d8/harsit-fix.mts", input, path.join(dir, "run"), "--cap=0.40"], { stdio: ["ignore", log, log], env: { ...env, HARSIT_APPROVED: "yes" } });
        child.on("exit", (c) => note(`exit ${c} (${order})`));
      });
    });
  });
} else if (/^certv2-\d+$/.test(order) && !fs.existsSync(mark)) {
  // Tamar/Giada acceptance test V2 (approved once by the owner, 2026-12-19: one real run, both markets, $12.90 each,
  // freeze 3d2bd53b25ae7351 only). lab-v2.mts repeats every free readiness check and stops before any spend if one fails.
  // The cases stay in certv2-private (never served); results go to 7d3/certv2 (served only sealed, see below).
  if (!fs.existsSync("scripts/tamar/cert/final/lab-bundle.box") || !fs.existsSync("scripts/tamar/cert/final/PREFLIGHT.json")) console.log("CERTV2|NOT STARTED: the bundle or the preflight is not in this image");
  else {
    fs.writeFileSync(mark, new Date().toISOString());
    // Run 1 (certv2-1) ended on a full disk; each later run (owner, 2026-12-19) gets its own private folder, ledger
    // and results folder, so nothing of an earlier run is reused or overwritten. The lab key stays the same.
    const n = Number(order.slice("certv2-".length));
    const res = path.join(out, "7d3", n === 1 ? "certv2" : `certv2-${n}`);
    const priv = n === 1 ? certPriv : path.join(certPriv, `run-${n}`);
    fs.mkdirSync(res, { recursive: true });
    fs.mkdirSync(priv, { recursive: true, mode: 0o700 });
    const log = fs.openSync(path.join(res, "lab.log"), "a");
    const child = spawn("./node_modules/.bin/tsx", ["scripts/tamar/cert/lab-v2.mts", certKeyFile, priv, res], { stdio: ["ignore", log, log], env: process.env });
    // A full disk must not take the server down with it.
    // V2 run 3: the exit line went into lab.log after the run's evidence manifest had hashed it (one mismatch). It
    // now has its own file, written after the manifest, so lab.log stays as hashed.
    child.on("exit", (c) => { try { fs.writeFileSync(path.join(res, "lab.exit"), `exit ${c} (${order})\n`); } catch { console.log(`CERTV2|exit ${c} (${order}), exit file not writable`); } });
  }
} else if (/^spot-\d+$/.test(order) && !fs.existsSync(mark)) {
  // Studio close-out spot test (approved once by the owner, 2026-12-19: hard cumulative cap $7.00 for everything, G1,
  // K1 and G2 of the final set only, one arm: today's designer with the guidance layer off). lab-spot.mts checks its own
  // freeze (SPOT.json, APPROVED_SPOT) and repeats every free readiness check, a keyless dry run included, before any
  // spend. It reuses final/lab-bundle.box (sealed for this lab's key). Each spot-<n> has its own private folder (cases,
  // ledger; never served) and its own results folder 7d3/spot-<n> (served only sealed, see below).
  if (!fs.existsSync("scripts/tamar/cert/final/lab-bundle.box") || !fs.existsSync("scripts/tamar/cert/spot/SPOT.json")) console.log("SPOT|NOT STARTED: the bundle or the spot freeze is not in this image");
  else {
    fs.writeFileSync(mark, new Date().toISOString());
    const res = path.join(out, "7d3", order);
    const priv = path.join(certPriv, order);
    fs.mkdirSync(res, { recursive: true });
    fs.mkdirSync(priv, { recursive: true, mode: 0o700 });
    const log = fs.openSync(path.join(res, "lab.log"), "a");
    const child = spawn("./node_modules/.bin/tsx", ["scripts/tamar/cert/spot/lab-spot.mts", certKeyFile, priv, res], { stdio: ["ignore", log, log], env: process.env });
    // The exit line has its own file, written after the evidence manifest (as certv2).
    child.on("exit", (c) => { try { fs.writeFileSync(path.join(res, "lab.exit"), `exit ${c} (${order})\n`); } catch { console.log(`SPOT|exit ${c} (${order}), exit file not writable`); } });
  }
} else if (/^spot2-\d+$/.test(order) && !fs.existsSync(mark)) {
  // Studio close-out, the follow-ups spot test (prepared 2026-12-20; runs only once the owner approves its freeze id in
  // lab-followups.mts and its caps: $1.50 a case, $3.00 in all, G1 and K1 turn 2 only, one arm, guidance off). Turn 1
  // of each case is restored for free from the first spot test's records (7d3/spot-1/runs/<id>/records.json, pinned by
  // sha256 in SPOT2.json). lab-followups.mts repeats every free readiness check, a keyless dry run included, before any
  // spend. Each spot2-<n> has its own private folder and its own results folder 7d3/spot2-<n> (served only sealed).
  if (!fs.existsSync("scripts/tamar/cert/final/lab-bundle.box") || !fs.existsSync("scripts/tamar/cert/spot/SPOT2.json")) console.log("SPOT2|NOT STARTED: the bundle or the follow-ups freeze is not in this image");
  else if (!fs.existsSync(path.join(out, "7d3", "spot-1", "runs"))) console.log("SPOT2|NOT STARTED: the first spot test's results (7d3/spot-1) are not on this volume");
  else {
    fs.writeFileSync(mark, new Date().toISOString());
    const res = path.join(out, "7d3", order);
    const priv = path.join(certPriv, order);
    fs.mkdirSync(res, { recursive: true });
    fs.mkdirSync(priv, { recursive: true, mode: 0o700 });
    const log = fs.openSync(path.join(res, "lab.log"), "a");
    const child = spawn("./node_modules/.bin/tsx", ["scripts/tamar/cert/spot/lab-followups.mts", certKeyFile, priv, res, path.join(out, "7d3", "spot-1")], { stdio: ["ignore", log, log], env: process.env });
    child.on("exit", (c) => { try { fs.writeFileSync(path.join(res, "lab.exit"), `exit ${c} (${order})\n`); } catch { console.log(`SPOT2|exit ${c} (${order}), exit file not writable`); } });
  }
} else if (/^alonluca-\d+$/.test(order) && !fs.existsSync(mark)) {
  // Alon/Luca acceptance, the real run (approved once by the owner, 2026-12-21: the 16 frozen runs, hard cap $22.00 in
  // all, no retries, freeze local-freeze-r3 = cf4f42c). lab-real.mts checks the frozen code file by file and the sealed
  // bundle (sealed for this lab's key), runs a keyless dry run first, and passes the runs only an allowlist of
  // variables. Its private folder (opened bundle, runs) is never served; results go to 7d3/<order> (served sealed only).
  if (!fs.existsSync("scripts/alonluca/lab/bundle.box") || !fs.existsSync("scripts/alonluca/lab/FREEZE-TREE.json")) console.log("ALONLUCA|NOT STARTED: the bundle or the freeze is not in this image");
  else {
    fs.writeFileSync(mark, new Date().toISOString());
    const res = path.join(out, "7d3", order);
    const priv = path.join(certPriv, order);
    fs.mkdirSync(res, { recursive: true });
    fs.mkdirSync(priv, { recursive: true, mode: 0o700 });
    const log = fs.openSync(path.join(res, "lab.log"), "a");
    const child = spawn("./node_modules/.bin/tsx", ["scripts/alonluca/lab-real.mts", certKeyFile, priv, res], { stdio: ["ignore", log, log], env: process.env });
    child.on("exit", (c) => { try { fs.writeFileSync(path.join(res, "lab.exit"), `exit ${c} (${order})\n`); } catch { console.log(`ALONLUCA|exit ${c} (${order}), exit file not writable`); } });
  }
} else if (/^ab15he-\d+$/.test(order) && !fs.existsSync(mark)) {
  // 7D.15 blind A/B pilot, Hebrew, 7 cases (approved once by the owner: hard cap $5.00 for every model call, the
  // judge included). Same model in both arms; only the professional-guidance layer differs. The runner first repeats
  // the free preflight in a child process without any key and stops unless it passes. transcripts.md is written
  // before anything else; scores, key and costs stay in sealed/ until the owner has read the transcripts.
  fs.writeFileSync(mark, new Date().toISOString());
  const dir = path.join(out, "7d3", "ab15he");
  fs.mkdirSync(dir, { recursive: true });
  const keep = ["PATH", "HOME", "NODE_ENV", "ANTHROPIC_API_KEY", "TZ", "LANG"];
  const env: Record<string, string> = Object.fromEntries(keep.filter((k) => process.env[k]).map((k) => [k, process.env[k]!]));
  Object.assign(env, { K3_AB_REAL: "yes", DATA_DIR: path.join(dir, "data") });
  const logFile = path.join(dir, "run.log");
  const log = fs.openSync(logFile, "a");
  const child = spawn("./node_modules/.bin/tsx", ["scripts/studio-lab/phase7d15/K3/run.mts", path.join(dir, "run"), "--market=he", "--approved-cap=5"], { stdio: ["ignore", log, log], env });
  child.on("exit", (c) => fs.appendFileSync(logFile, `\nexit ${c} (${order})\n`));
} else if ((fresh || resume) && !fs.existsSync(mark)) {
  fs.writeFileSync(mark, new Date().toISOString());
  const log = fs.openSync(path.join(out, "run.log"), "a");
  // Which experiment: phase 5.5 (the default) or phase 6B; nothing else can be started from here.
  const RUNS: Record<string, string> = { "5.5": "scripts/studio-lab/phase55/run.mts", "6b": "scripts/studio-lab/phase6b/run.mts" };
  const run = RUNS[process.env.EXPERIMENT ?? "5.5"];
  if (!run) throw new Error("EXPERIMENT must be 5.5 or 6b");
  const child = spawn("./node_modules/.bin/tsx", [run, out, ...(resume ? ["--resume"] : [])], { stdio: ["ignore", log, log], env: process.env });
  child.on("exit", (code) => fs.appendFileSync(path.join(out, "run.log"), `\nexit ${code}\n`));
}

// 7D.3 sealed download: every file under 7d3/ can be fetched, without the results token, only as a sealed box:
// AES-256-GCM with a fresh key per request, that key locked with the experiment's PUBLIC key (seal.pub.pem, a lock,
// not a secret). Only the matching private key, which never leaves the experimenter's machine, opens it.
const SEAL_PUB = fs.readFileSync("scripts/studio-lab/phase7d3/seal.pub.pem", "utf8");
const d7 = path.join(out, "7d3");
fs.mkdirSync(d7, { recursive: true });
// A dummy picture (a 1x1 PNG) to prove the download works before any paid run; its sha256 goes to the log.
const DUMMY = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
fs.writeFileSync(path.join(d7, "dummy-test.png"), DUMMY);
console.log(`7D3|dummy-test.png|sha256|${crypto.createHash("sha256").update(DUMMY).digest("hex")}`);
function seal(data: Buffer) {
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  const wrapped = crypto.publicEncrypt({ key: SEAL_PUB, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(wrapped.length);
  return Buffer.concat([len, wrapped, iv, c.getAuthTag(), body]);
}

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".mp4": "video/mp4", ".png": "image/png", ".jpg": "image/jpeg", ".json": "application/json", ".jsonl": "text/plain; charset=utf-8", ".log": "text/plain; charset=utf-8" };
http
  .createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/api/healthz") return void res.writeHead(200).end("ok");
    if (url.pathname === "/api/cert-v2/pub") return void res.writeHead(200, { "content-type": "text/plain" }).end(certPub);
    if (url.pathname === "/sealed" || url.pathname.startsWith("/sealed/")) {
      const rel = decodeURIComponent(url.pathname.slice("/sealed".length).replace(/^\//, ""));
      const file = path.resolve(d7, rel);
      if (file !== d7 && !file.startsWith(d7 + path.sep)) return void res.writeHead(404).end();
      if (!rel) {
        const list = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "data" ? [] : list(path.join(dir, e.name))) : [path.relative(d7, path.join(dir, e.name))]));
        return void res.writeHead(200, { "content-type": "application/octet-stream" }).end(seal(Buffer.from(list(d7).filter((f) => !/\.db(-wal|-shm)?$/.test(f)).join("\n"))));
      }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory() || /\.db(-wal|-shm)?$/.test(file)) return void res.writeHead(404).end();
      return void res.writeHead(200, { "content-type": "application/octet-stream" }).end(seal(fs.readFileSync(file)));
    }
    const [, t, ...rest] = url.pathname.split("/");
    if (t !== token) return void res.writeHead(404).end();
    const rel = decodeURIComponent(rest.join("/"));
    const file = path.resolve(out, rel);
    if (!file.startsWith(out)) return void res.writeHead(404).end();
    // V2: the lab's private key and the opened cases are never served, not even with the token.
    if (file === certPriv || file.startsWith(certPriv + path.sep)) return void res.writeHead(404).end();
    if (!rel || (fs.existsSync(file) && fs.statSync(file).isDirectory())) {
      // A plain list of what the run produced (videos, results, ledger, log).
      const list = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? list(path.join(dir, d.name)) : [path.relative(out, path.join(dir, d.name))]));
      return void res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end(list(out).filter((f) => !f.endsWith(".db") && !f.startsWith("certv2-private")).join("\n"));
    }
    if (!fs.existsSync(file) || file.endsWith(".db")) return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  })
  .listen(Number(process.env.PORT ?? 8080));
