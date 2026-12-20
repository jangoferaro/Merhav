/**
 * The spot test's mechanical check (check.ts) over a results folder of lab-spot.mts: writes checks.json (pass / fail /
 * not_proven per requirement, per case and turn, cost and time) and deliverables/ (each turn's delivered pictures and
 * the exact reply the owner received), for the owner. Prints statuses only, never case content.
 *
 *   tsx scripts/tamar/cert/spot/check-spot.mts <resultsDir> <casesDir>
 */
import fs from "node:fs";
import path from "node:path";
import { checkCase, exportDeliverables, type CaseCheck, type SpotRun, type Status } from "./check";
import { SPOT_ORDER, SPOT_TOTAL_USD } from "./spot";

/** o: the follow-ups test (lab-followups.mts): its cases, its total cap, and the turns judged (the others restored). */
export function checkSpot(resDir: string, casesDir: string, o: { order?: readonly string[]; totalUsd?: number; judge?: number[] } = {}) {
  const cases: CaseCheck[] = [];
  const index: unknown[] = [];
  const TOTAL = o.totalUsd ?? SPOT_TOTAL_USD;
  for (const id of o.order ?? SPOT_ORDER) {
    const runDir = path.join(resDir, "runs", id);
    const bizFile = path.join(casesDir, id, "business.json");
    const business = fs.existsSync(bizFile) ? (JSON.parse(fs.readFileSync(bizFile, "utf8")) as Record<string, unknown>) : null;
    const srFile = path.join(runDir, "spot-run.json");
    const spotRun = fs.existsSync(srFile) ? (JSON.parse(fs.readFileSync(srFile, "utf8")) as SpotRun) : null;
    if (!fs.existsSync(runDir)) {
      cases.push({ case: id, run: "", dry: false, verdict: "not_proven", requirements: [{ id: "run", what: "the case ran", status: "not_proven", detail: "not started (see status.json)" }], delivered: [], cost: { usd: 0, llmUsd: 0, picturesUsd: 0, capUsd: spotRun?.capUsd ?? null, byTurn: null }, time: { turns: [], workSeconds: 0, processSeconds: null, labOverheadSeconds: null }, profile: { before: null, after: null, source: "none" } });
      continue;
    }
    const c = checkCase(id, runDir, business, spotRun, o.judge ? { judge: o.judge } : {});
    cases.push(c);
    index.push(...exportDeliverables(c, runDir, path.join(resDir, "deliverables")));
  }
  const usd = Math.round(cases.reduce((s, c) => s + c.cost.usd, 0) * 1e4) / 1e4;
  const total: { status: Status; usd: number; capUsd: number } = { status: usd <= TOTAL + 1e-9 ? "pass" : "fail", usd, capUsd: TOTAL };
  const verdict: Status = cases.some((c) => c.verdict === "fail") || total.status === "fail" ? "fail" : cases.some((c) => c.verdict === "not_proven") ? "not_proven" : "pass";
  const out = { at: new Date().toISOString(), verdict, total, cases };
  fs.mkdirSync(path.join(resDir, "deliverables"), { recursive: true });
  fs.writeFileSync(path.join(resDir, "deliverables", "INDEX.json"), JSON.stringify(index, null, 1));
  fs.writeFileSync(path.join(resDir, "checks.json"), JSON.stringify(out, null, 1));
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const [resDir, casesDir] = process.argv.slice(2);
  if (!resDir || !casesDir) throw new Error("usage: check-spot.mts <resultsDir> <casesDir>");
  const r = checkSpot(path.resolve(resDir), path.resolve(casesDir));
  console.log(JSON.stringify({ verdict: r.verdict, totalUsd: r.total.usd, cases: r.cases.map((c) => ({ case: c.case, verdict: c.verdict, fail: c.requirements.filter((q) => q.status === "fail").map((q) => `${q.id}${q.turn ? "@" + q.turn : ""}`), notProven: c.requirements.filter((q) => q.status === "not_proven").map((q) => `${q.id}${q.turn ? "@" + q.turn : ""}`) })) }));
}
