/**
 * 7D.10: run the free readiness check of the Harsit fix experiment in the exact configuration of the real run.
 *   npx tsx scripts/studio-lab/phase7d10/readiness.mts <photo input dir> <out dir> [--outcome=keep_original|take_fix|neither_ready] [--env=KEY=VALUE,...]
 * The real run's environment is the lab order's (STUDIO_TRACK=professional); the dry run gets the same variables.
 * --env changes the dry run's environment only (to show that a difference is caught).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { readiness } from "./readinessRule";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const args = process.argv.slice(2);
const [inArg, outArg] = args.filter((a) => !a.startsWith("--"));
const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const outcome = opt("outcome") ?? "keep_original";
const CAP = Number(opt("cap") ?? "0.40");
const REAL_ENV: Record<string, string | undefined> = { STUDIO_TRACK: "professional" };
const extra = Object.fromEntries((opt("env") ?? "").split(",").filter(Boolean).map((kv) => kv.split("=") as [string, string]));
const out = path.resolve(outArg);
const env = { ...process.env, ...REAL_ENV, ...extra } as Record<string, string>;
delete env.ANTHROPIC_API_KEY;
delete env.OPENAI_API_KEY;
const r = spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), [path.join(ROOT, "scripts/studio-lab/phase7d8/harsit-fix.mts"), path.resolve(inArg), out, "--dry", `--cap=${CAP}`, "--heavy=1.5", `--outcome=${outcome}`], { env, encoding: "utf8", cwd: ROOT });
if (r.status !== 0) {
  console.error(r.stdout.slice(-2000), r.stderr.slice(-2000));
  process.exit(1);
}
const res = JSON.parse(fs.readFileSync(path.join(out, "result.json"), "utf8"));
const v = readiness(res, { capUsd: CAP, realEnv: REAL_ENV, dryEnv: res.env ?? {} });
fs.writeFileSync(path.join(out, "readiness.json"), JSON.stringify({ ...v, outcome, spentUsd: res.spentUsd, critiques: res.critiques, choice: res.choice, delivered: res.delivered, message: res.message }, null, 2));
console.log(JSON.stringify({ ...v, spentUsd: res.spentUsd, critiques: res.critiques, choice: res.choice, delivered: res.delivered }, null, 1));
console.log(res.message);
process.exit(v.ok ? 0 : 3);
