/**
 * 7D.14 T2: writes docs/agents-audit/7d14/T2/breakdown.json (every number with its tag and source) and prints the
 * tables used in ECONOMICS.md and EXPERIMENTS.md. No network, no money.
 *   npx tsx scripts/studio-lab/phase7d14/T2/measure-requests.mts   # re-measure the requests (optional)
 *   npx tsx scripts/studio-lab/phase7d14/T2/build-breakdown.mts
 */
import fs from "node:fs";
import path from "node:path";
import * as X from "./economics";
import { PROFILES } from "../../phase7d13/E/forecast";
import { PLANS } from "../../../../shared/plans";

const req = X.loadRequests();
const rows = X.rebuiltUnits(req);
const $ = (v: number, d = 2) => `$${v.toFixed(d)}`;
const pct = (v: number) => `${Math.round(v * 100) || 0}%`;
const lines: string[] = [];
const p = (s = "") => lines.push(s);

// 1. E's $424.46
const e = X.decomposeE("busy");
p("## E busy decomposition");
p("| line | group | units/month | calls/unit | in tok/unit | out tok/unit | input tok/month | output tok/month | input $ | output $ | total $ | unit tag |");
p("|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const l of e.lines) p(`| ${l.id} | ${l.group} | ${l.units.v.toFixed(1)} | ${l.callsPerUnit ?? "n/a"} | ${l.inPerUnit?.v ?? "-"} | ${l.outPerUnit?.v ?? "-"} | ${l.inputTokensMonth?.toLocaleString("en") ?? "-"} | ${l.outputTokensMonth?.toLocaleString("en") ?? "-"} | ${l.inputUsd === null ? "-" : $(l.inputUsd)} | ${l.outputUsd === null ? "-" : $(l.outputUsd)} | ${$(l.usd)} | ${l.unitTag} |`);
p(`| total | | | | | | ${e.inputTokens.toLocaleString("en")} | ${e.outputTokens.toLocaleString("en")} | ${$(e.inputUsd)} | ${$(e.outputUsd)} | ${$(e.total)} (+ ${$(e.fixedUsd)} fixed-$ designer lines inside) | |`);
p();
p("By group: " + Object.entries(e.byGroup).map(([g, v]) => `${g} ${$(v)} (${pct(v / e.total)})`).join("; "));
const calls = e.lines.reduce((s, l) => s + (l.callsPerMonth ?? 0), 0);
p(`Model calls a month implied by E's sources (lines with a stated count): ${Math.round(calls).toLocaleString("en")}`);
p();

// 2. Allowances
p("## Allowance check");
p("| profile | plan | AI replies used / allowed | team tasks used / allowed | media used / allowed | phone minutes |");
p("|---|---|---|---|---|---|");
const checks = PROFILES.map((pr) => X.allowanceCheck(pr));
for (const c of checks) p(`| ${c.profile} | ${c.plan} | ${c.aiReplies.used} / ${c.aiReplies.allowed} (${pct(c.aiReplies.share)}) | ${c.teamTasks.used} / ${c.teamTasks.allowed} (${pct(c.teamTasks.share)}) | ${c.media.used} / ${c.media.allowed} | ${c.phoneMinutes.used} / ${Math.round(c.phoneMinutes.allowed)} |`);
p();

// 3. Customer turn
p("## Customer turn rebuilt");
for (const m of X.MARKETS) {
  const fd = X.frontDeskComposition(req[m]);
  p(`${m}: front desk first call: system ${fd.systemChars.v} chars, ${fd.tools} tool definitions ${fd.toolChars.v} chars, message ${fd.messageChars.v} chars = ~${fd.tokens.v} tokens; 25 owner preferences add ${fd.memories25AddChars.v} chars; phone system ${fd.phoneSystemChars.v} chars`);
}
p("| market | model | cache | calls/turn | prompt tok/turn | cache read/turn | cache write/turn | uncached/turn | output tok/turn | $ per turn |");
p("|---|---|---|---|---|---|---|---|---|---|");
const turnTable: Record<string, unknown>[] = [];
for (const m of X.MARKETS)
  for (const model of ["opus", "sonnet", "haiku"] as const)
    for (const cache of ["none", "auto"] as const) {
      const c = X.conversationCost(req[m].conversation, model, { cache });
      turnTable.push({ market: m, model, cache, ...c, perTurn: undefined });
      p(`| ${m} | ${model} | ${cache === "auto" ? "product (auto)" : "none (E)"} | ${c.callsPerTurn.toFixed(2)} | ${Math.round(c.inputPerTurn)} | ${Math.round(c.cacheReadPerTurn)} | ${Math.round(c.cacheWritePerTurn)} | ${Math.round(c.uncachedPerTurn)} | ${Math.round(c.outputPerTurn)} | ${$(c.usdPerTurn, 4)} |`);
    }
p();
p("Per turn of the he conversation (Opus, product cache):");
for (const [i, t] of X.conversationCost(req.he.conversation, "opus").perTurn.entries()) p(`- turn ${i + 1} (${req.he.conversation[i].toolsCalled.join(", ") || "no tool"}): ${t.calls} calls, prompt ${t.promptTokens} tok, output ${t.outputTokens} tok, ${$(t.usd, 4)}`);
const sens = X.customerSensitivity(req);
p();
p(`Sensitivity (Opus, product cache, he+it average): base ${$(sens.base, 4)}; chars/token ${Object.entries(sens.cpt).map(([k, v]) => `${k}: ${$(v as number, 4)}`).join(", ")}; thinking/call ${Object.entries(sens.thinking).map(([k, v]) => `${k}: ${$(v as number, 4)}`).join(", ")}; warm share ${Object.entries(sens.warmShare).map(([k, v]) => `${k}: ${$(v as number, 4)}`).join(", ")}; range ${$(sens.best, 4)}-${$(sens.worst, 4)}; no cache ${$(sens.noCache, 4)}`);
p();

// 4. Units
p("## Unit costs rebuilt");
p("| unit | Opus today | Sonnet | Haiku | E's Opus | tag | how |");
p("|---|---|---|---|---|---|---|");
const eOpus = Object.fromEntries(e.lines.map((l) => [l.id, l.unitUsd]));
for (const r of rows) p(`| ${r.id} | ${$(r.usd.opus, 4)} | ${$(r.usd.sonnet, 4)} | ${$(r.usd.haiku, 4)} | ${$(eOpus[r.id] ?? 0, 4)} | ${r.tag} | ${r.how} |`);
p();

// 5. Bridge
const br = X.bridge(req);
p("## Bridge for E's busy business");
for (const s of br.steps) p(`- ${s.step}: ${$(s.usd)} (${s.tag})`);
p();

// 6. Scenarios
const sc = X.scenarios(req) as { plan: string; market: string; scenario: string; aiReplies: number; teamTasks: number; revenueUsd: number; revenueLocalNet: number; currency: string; byRouting: Record<string, { modelUsd: number; servicesUsd: number; paymentFeeUsd: number; totalUsd: number; grossMargin: number }> }[];
p("## Scenarios");
p("| plan | market | scenario | AI replies | team tasks | revenue net | model Opus today | margin today | model Sonnet-proven | margin | model Haiku-customer | margin |");
p("|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const s of sc) {
  const r = s.byRouting;
  p(`| ${s.plan} | ${s.market} | ${s.scenario} | ${Math.round(s.aiReplies)} | ${Math.round(s.teamTasks)} | ${$(s.revenueUsd)} (${s.currency} ${s.revenueLocalNet.toFixed(2)}) | ${$(r.opus_today.modelUsd)} | ${pct(r.opus_today.grossMargin)} | ${$(r.sonnet_proven.modelUsd)} | ${pct(r.sonnet_proven.grossMargin)} | ${$(r.haiku_customer.modelUsd)} | ${pct(r.haiku_customer.grossMargin)} |`);
}
p("(margin = 1 - (model + services at E's unverified prices + 3% payment fee) / net revenue; compute and carrier fees not included)");
p();

// 7. Margin ceilings
p("## Margin ceilings");
p("| plan | market | net revenue | max cost @60% | @70% | @75% | @80% | max $ per AI reply @70% (allowance used in full) |");
p("|---|---|---|---|---|---|---|---|");
const ceil = X.marginCeilings();
for (const c of ceil) p(`| ${c.plan} | ${c.market} | ${$(c.revenueUsd)} | ${$(c.maxCostUsd["60%"])} | ${$(c.maxCostUsd["70%"])} | ${$(c.maxCostUsd["75%"])} | ${$(c.maxCostUsd["80%"])} | ${$(c.maxPerAiReplyUsd["70%"], 4)} |`);
p();

// 8. Busy-realistic business month by group and model
const busyRealistic = X.breakdownByGroup(X.scenarioUnits("business", "busy_realistic"), rows, "opus_today");
p("## Business plan, busy-realistic, Opus today: by group / model");
p(Object.entries(busyRealistic.byGroup).map(([g, v]) => `${g} ${$(v)}`).join("; ") + ` = ${$(busyRealistic.total)}`);
p();

// 9. Experiments
const e1 = X.e1CapDerivation();
const cust = rows.find((r) => r.id === "customer_turn")!;
const e1r = X.e1CapDerivation(cust.usd.opus, cust.usd.haiku);
p("## E1 cap");
p(`E's: perCase ${$(e1.perCase, 5)} = Opus turn ${$(e1.customerTurnOpus, 5)} + Haiku turn ${$(e1.customerTurnCand, 5)} + judge pair ${$(e1.judgePair, 5)}; expected ${$(e1.expected, 4)}; cap ceil((1.5 x ${e1.expected} + 0.40) x 10)/10 = ${$(e1.cap)}`);
p(`Rebuilt units: perCase ${$(e1r.perCase, 5)}, expected ${$(e1r.expected, 4)}, cap ${$(e1r.cap)}`);
const budgets = [1, 2, 3, 6].map((b) => ({ budget: b, casesE: X.casesForBudget(b, e1.perCase), casesRebuilt: X.casesForBudget(b, e1r.perCase) }));
p("Cases a budget buys (E's cap rule): " + budgets.map((b) => `$${b.budget}: ${b.casesE} (E sizes) / ${b.casesRebuilt} (rebuilt)`).join("; "));
const ns = [5, 10, 15, 25, 40, 60, 100];
p("95% upper bound on a failure rate with 0 failures seen: " + ns.map((k) => `n=${k}: ${pct(X.upper95(0, k))}`).join(", "));
for (const x of X.experimentPlan(req)) p(`Experiment ${x.id} (${x.title}): ${x.calls} calls, expected ${$(x.expected)}, cap ${$(x.cap)}`);
p("... with 1 failure seen: " + ns.map((k) => `n=${k}: ${pct(X.upper95(1, k))}`).join(", "));

const out = {
  generatedFrom: { requests: path.relative(process.cwd(), X.REQUESTS_FILE), measuredAt: req.measuredAt, code: "scripts/studio-lab/phase7d14/T2/economics.ts" },
  tags: { measured: "read from a run or from the code", calculated: "arithmetic on measured numbers only", estimated: "needs an assumption" },
  constants: { CHARS_PER_TOKEN: X.CHARS_PER_TOKEN, CHARS_PER_TOKEN_E: X.CHARS_PER_TOKEN_E, THINKING_PER_CALL: X.THINKING_PER_CALL, VISIBLE_OUT: X.VISIBLE_OUT, WARM_SHARE: X.WARM_SHARE, FX: X.FX_NOTE, PAYMENT_FEE: X.PAYMENT_FEE, PHONE_REPLIES_PER_CALL: X.PHONE_REPLIES_PER_CALL, SHARE: X.SHARE },
  plans: PLANS,
  eDecomposition: e,
  allowanceChecks: checks,
  frontDesk: { he: X.frontDeskComposition(req.he), it: X.frontDeskComposition(req.it) },
  customerTurn: turnTable,
  customerSensitivity: sens,
  units: rows,
  bridge: br,
  scenarios: sc,
  marginCeilings: ceil,
  businessBusyRealistic: busyRealistic,
  experiments: { plan: X.experimentPlan(req), e1: e1, e1Rebuilt: e1r, budgets, upper95: Object.fromEntries(ns.map((k) => [k, { zeroFail: X.upper95(0, k), oneFail: X.upper95(1, k) }])) },
};
const file = path.resolve(import.meta.dirname, "../../../../docs/agents-audit/7d14/T2/breakdown.json");
fs.writeFileSync(file, JSON.stringify(out, null, 2));
console.log(lines.join("\n"));
console.log(`\nwrote ${file}`);
