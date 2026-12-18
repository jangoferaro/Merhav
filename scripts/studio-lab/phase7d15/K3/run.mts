/**
 * 7D.15-K3 blind A/B of the professional-guidance layer (prepared, NOT run with money).
 *   Plan (cases, calls, estimate with derivation, hard cap):  npx tsx scripts/studio-lab/phase7d15/K3/run.mts --plan [--market=it]
 *   Free preflight (fake model): only the switch differs:     npx tsx .../run.mts <out> --preflight [--market=it]
 *   Dry run end to end (fake model, SIMULATED):               npx tsx .../run.mts <out> --dry [--market=it] [--cap=0.3]
 *   Real run (only with the owner's approval):                K3_AB_REAL=yes npx tsx .../run.mts <out> --approved-cap=<cap from --plan>
 *   Reveal (only after the owner read transcripts.md):        npx tsx .../run.mts <out> --reveal
 *   Options: --market=he|it  --only=<id part,...>  --all (all 12 of the market)  --experiment=guidance|model
 *            --model=<id> (both arms)  --models=a,b (model experiment only)  --judge-model=<id>  --judge-orders=1|2
 */
import fs from "node:fs";
import path from "node:path";
import { armsOf, parseArgs, plan, preflight, reveal, runAB, selectCases } from "./harness";

const o = parseArgs();
if (process.argv.includes("--plan")) {
  console.log(JSON.stringify(plan(selectCases(o.market, o.only, o.all), armsOf(o), o.judgeOrders, o.judgeModel), null, 1));
  process.exit(0);
}
if (process.argv.includes("--reveal")) {
  const r = reveal(o.out);
  console.log(`${o.out}/REVEAL.md written (${r.banner})`);
  process.exit(0);
}
if (process.argv.includes("--preflight")) {
  const p = await preflight(selectCases(o.market, o.only, o.all), o.model, o.out);
  fs.mkdirSync(o.out, { recursive: true });
  fs.writeFileSync(path.join(o.out, "preflight.json"), JSON.stringify(p, null, 1));
  console.log(JSON.stringify({ ok: p.ok, layerPresent: p.layerPresent, verdict: p.verdict, rows: p.rows.map(({ addedText, ...r }) => ({ ...r, addedText: addedText.slice(0, 160) })) }, null, 1));
  process.exit(0);
}
const s = await runAB(o);
console.log(JSON.stringify(s, null, 1));
process.exit(0);
