/**
 * 7D.14-T4 blind professional test (prepared, NOT run with money).
 *   Plan only (cases, calls, estimated cost, hard cap):  npx tsx scripts/studio-lab/phase7d14/T4/blind/run.mts --plan
 *   Dry run (fake model, no network, no money):           npx tsx scripts/studio-lab/phase7d14/T4/blind/run.mts <out> --dry [--only=fd] [--cap=0.3]
 *   Real run (only with the owner's approval):            T4_BLIND_REAL=yes npx tsx .../run.mts <out> --approved-cap=<cap from --plan>
 *   Options: --arms=claude-opus-5-5,claude-sonnet-5-5  --only=<id part,...>  --limit=<n>  --judge-model=<id>
 */
import { parseArgs, plan, runBlind, selectCases } from "./harness";

const o = parseArgs();
if (process.argv.includes("--plan")) {
  console.log(JSON.stringify(plan(selectCases(o), o.arms), null, 1));
  process.exit(0);
}
const s = await runBlind(o);
console.log(JSON.stringify(s, null, 1));
process.exit(0);
