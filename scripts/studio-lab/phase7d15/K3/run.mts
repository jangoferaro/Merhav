/**
 * 7D.15-K3 blind A/B of the professional-guidance layer (prepared, NOT run with money).
 *   Plan (cases, calls, estimate with derivation, hard cap):  npx tsx scripts/studio-lab/phase7d15/K3/run.mts --plan [--market=it]
 *   Free preflight (fake model): only the switch differs:     npx tsx .../run.mts <out> --preflight [--market=it]
 *   Dry run end to end (fake model, SIMULATED):               npx tsx .../run.mts <out> --dry [--market=it] [--cap=0.3]
 *   Real run (only with the owner's approval):                K3_AB_REAL=yes npx tsx .../run.mts <out> --approved-cap=<cap from --plan>
 *   Reveal (only after the owner read transcripts.md):        npx tsx .../run.mts <out> --reveal
 *   7D.16 (free, fake model, no key):
 *   (7D.16 freeze = historical evidence in docs/agents-audit/7d16/M3/freeze: never rewritten; checked against its own
 *    code with --verify-historical-freeze [--market=it])
 *   7D.17: freeze of the NEXT real test, once, by the integrator at the end of 7D.17 (both arms + judge, per market):
 *                                                               npx tsx .../run.mts <out> --freeze-next [--market=it] [--overwrite]
 *   Pre-run report (which rules fire in B, per case):          npx tsx .../run.mts <out> --readiness [--market=it]
 *   The lab's order ab15he-<n> calls exactly:                   K3_AB_REAL=yes tsx .../run.mts <dir>/run --market=he --approved-cap=5
 *     (refused unless the keyless preflight passes, A == its snapshot, B == its freeze, the judge == its freeze, and
 *      the plan with B's measured text fits $5; writes transcripts.md and blind.html before anything is revealed)
 *   7D.17 (free unless approved):
 *   Judge calibration, fake model (plumbing only):             npx tsx .../run.mts <out> --calibrate --dry
 *   Judge calibration on a real model (owner's approval only): K3_AB_REAL=yes npx tsx .../run.mts <out> --calibrate --approved-cap=<cap from --calibrate-plan>
 *   Its estimate and cap:                                      npx tsx .../run.mts --calibrate-plan
 *   Rebuild a sealed run's reveal from its saved data:         npx tsx .../run.mts <out> --rebuild=<sealed.json> [--seal=<SEAL.sha256>]
 *   Options: --market=he|it  --only=<id part,...>  --all (all 12 of the market)  --experiment=guidance|model
 *            --model=<id> (both arms)  --models=a,b (model experiment only)  --judge-model=<id>  --judge-orders=1|2
 */
import "./envfix";
import fs from "node:fs";
import path from "node:path";
import { armsOf, calibrate, calibrationPlan, freezeJudge, freezeNext, verifyHistoricalFreeze, loadPrices, parseArgs, plan, preflight, readiness, reveal, runAB, selectCases } from "./harness";
import { rebuild } from "./rebuild";

const o = parseArgs();
if (process.argv.includes("--calibrate-plan")) {
  console.log(JSON.stringify(await calibrationPlan(o.judgeModel), null, 1));
  process.exit(0);
}
if (process.argv.includes("--calibrate")) {
  const r = await calibrate(o);
  console.log(JSON.stringify({ banner: r.banner, passed: r.passed, total: r.total, rows: r.rows }, null, 1));
  process.exit(0);
}
if (process.argv.includes("--freeze-judge")) {
  console.log(JSON.stringify(freezeJudge(process.argv.includes("--overwrite")), null, 1));
  process.exit(0);
}
const rb = process.argv.find((a) => a.startsWith("--rebuild="));
if (rb) {
  await loadPrices();
  const seal = process.argv.find((a) => a.startsWith("--seal="))?.slice(7);
  const r = rebuild(rb.slice(10), o.out, seal);
  console.log(JSON.stringify(r.summary, null, 1));
  process.exit(0);
}
if (process.argv.includes("--plan")) {
  console.log(JSON.stringify(plan(selectCases(o.market, o.only, o.all), armsOf(o), o.judgeOrders, o.judgeModel), null, 1));
  process.exit(0);
}
if (process.argv.includes("--reveal")) {
  await loadPrices();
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
if (process.argv.includes("--verify-historical-freeze")) {
  const r = verifyHistoricalFreeze(o.market, o.out);
  console.log(JSON.stringify(r, null, 1));
  process.exit(r.ok ? 0 : 1);
}
if (process.argv.includes("--freeze-a") || process.argv.includes("--freeze")) {
  console.error("K3: the 7D.16 freeze is historical and is never rewritten. Use --freeze-next for the next real test.");
  process.exit(2);
}
if (process.argv.includes("--freeze-next") || process.argv.includes("--readiness")) {
  // every sealed case of the market (a pilot case can be swapped later without a new snapshot)
  const p = await preflight(selectCases(o.market, "", true), o.model, o.out);
  fs.mkdirSync(o.out, { recursive: true });
  fs.writeFileSync(path.join(o.out, "preflight.json"), JSON.stringify(p, null, 1));
  if (process.argv.includes("--freeze-next")) console.log(JSON.stringify(freezeNext(p, o.market, process.argv.includes("--overwrite")), null, 1));
  else {
    const r = await readiness(p, o.market);
    fs.writeFileSync(path.join(o.out, "readiness.json"), JSON.stringify(r, null, 1));
    console.log(JSON.stringify({ verdict: r.verdict, versions: r.versions, cacheEnv: r.cacheEnv, rows: r.rows.map(({ addedText, ...x }) => ({ ...x, addedText: addedText.slice(0, 120) })) }, null, 1));
  }
  process.exit(0);
}
const s = await runAB(o);
console.log(JSON.stringify(s, null, 1));
process.exit(0);
