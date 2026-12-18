/**
 * 7D.17 N9: writes docs/agents-audit/7d17/N9/numbers.json (every figure of ECONOMICS.md and NEXT-REAL-TEST.md).
 * Run: npx tsx scripts/economy7d17/build.mts   (no network, no money)
 */
import fs from "node:fs";
import path from "node:path";
import * as P from "./pilot";
import * as C from "./costModel";
import * as M from "./measure";
import * as T from "./nextTest";

const out = path.join(P.REPO, "docs/agents-audit/7d17/N9/numbers.json");
const records = M.fromPilot();
const data = {
  generatedBy: "scripts/economy7d17/build.mts",
  tags: { measured: "read from a paid run's usage or from the code", calculated: "arithmetic on measured numbers only", estimated: "at least one assumption" },
  pilot: {
    reconcile: P.reconcile(),
    perRole: P.perRole(),
    cache: P.cacheFacts(),
    forecastCalibration: P.forecastCalibration(),
    judge: P.judgeFacts(),
    aggregate: M.aggregate(records),
    coverage: M.coverage(records),
    priceMismatches: M.priceCheck(records).length,
  },
  anchors: C.anchors(),
  customerReply: C.customerReplyTable(),
  pilotDeskReplyReproduced: C.reproducePilotDeskReply(),
  units: C.units(),
  revenue: C.revenueCheck(),
  busy: C.busyBusiness(),
  businessPlan: C.businessPlanScenarios(),
  breakEven: {
    full70: C.breakEvenReply(0.7, "full_allowance"),
    full0: C.breakEvenReply(0, "full_allowance"),
    typical70: C.breakEvenReply(0.7, "typical"),
    typical50: C.breakEvenReply(0.5, "typical"),
  },
  perCall: C.perCallPrices(),
  nextTest: {
    scenarios: T.SCENARIOS.map((s) => ({ ...s, calls: T.callsOf(s), usdHe: T.scenarioUsd(s, "he"), usdIt: T.scenarioUsd(s, "it") })),
    judgeCallUsd: T.judgeCallUsd(),
    options: T.OPTIONS.map((o) => T.price(o)),
    lowerBoundAllPass: Object.fromEntries([1, 2, 3, 4, 5, 10].map((k) => [k, T.lowerBoundAllPass(k)])),
    runsToShow: { "0.8": T.runsToShow(0.8), "0.9": T.runsToShow(0.9) },
  },
};
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(data, (_, v) => (typeof v === "number" && !Number.isInteger(v) ? Math.round(v * 1e6) / 1e6 : v), 1) + "\n");
console.log(`wrote ${path.relative(P.REPO, out)}`);
for (const o of data.nextTest.options) console.log(o.id, `expected $${o.expectedUsd.toFixed(2)} (agents $${o.agentUsd.toFixed(2)}, judge $${o.judgeUsd.toFixed(2)}), hard cap $${o.hardCapUsd}, ${o.agentCalls} agent calls, ${o.judgeCalls} judge calls`);
console.log("break-even", JSON.stringify(data.breakEven));
