/**
 * 7D.13 E: runs one prepared comparison. Dry by default in this work (fake model, no network, no money):
 *   npx tsx scripts/studio-lab/phase7d13/E/experiments/run.mts <out dir> --exp=E1 --dry [--limit=3] [--candidates=claude-sonnet-5-5]
 * A real run spends up to the experiment's cap and needs the owner's approval of that cap:
 *   npx tsx scripts/studio-lab/phase7d13/E/experiments/run.mts <out dir> --exp=E3 --approved-cap=<cap>
 * Print every experiment's plan (cost, cap, pass bar) without running: --plan
 */
import { args, runExperiment } from "./harness";

const o = args();
const { EXPERIMENTS } = await import("./defs");
if (process.argv.includes("--plan")) {
  for (const e of Object.values(EXPERIMENTS))
    console.log(JSON.stringify({ id: e.id, route: e.route, title: e.title, candidates: e.candidates, cases: e.cases().length || "set at setup", expectedUsd: e.expectedUsd, capUsd: e.capUsd, passBar: e.passBar }, null, 1));
  process.exit(0);
}
const e = EXPERIMENTS[o.exp];
if (!e) {
  console.error(`--exp must be one of ${Object.keys(EXPERIMENTS).join(", ")}`);
  process.exit(1);
}
const summary = await runExperiment(e, o);
console.log(JSON.stringify(summary, null, 1));
process.exit(0);
