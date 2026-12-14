/**
 * 7D.1-B precedence eval runner.
 *
 *   npx tsx scripts/eval/precedence.ts            DRY (default): builds every case on a dummy in-memory
 *                                                 business, checks what code enforces, writes the plan and
 *                                                 a cost estimate. No network, no paid call.
 *   EVAL_LIVE=1 EVAL_MAX_USD=2 npx tsx ...        LIVE: real model + judge. Refuses without both variables,
 *                                                 stops before a case that would pass the cap. Only after
 *                                                 the owner's written approval.
 */
import fs from "node:fs";
import path from "node:path";
import { openDb, setDb, db } from "../../server/db";
import { ENV } from "../../server/env";
import { saveAgent, buildSystemPrompt, getAgent } from "../../server/modules/agents";
import { buildTools } from "../../server/modules/tools";
import { addDocument } from "../../server/modules/brain";
import { memoriesPrompt } from "../../server/modules/memory";
import { PRICE } from "../../server/llm";
import { PRECEDENCE_CASES } from "../../server/evals/precedenceCases";

(ENV as { market?: unknown }).market = null;
setDb(openDb(":memory:"));
const live = process.env.EVAL_LIVE === "1";
const cap = Number(process.env.EVAL_MAX_USD ?? 0);
if (live && !(cap > 0)) throw new Error("LIVE needs EVAL_MAX_USD (a dollar cap) and the owner's approval.");

const out: Record<string, unknown>[] = [];
if (live) setDb(openDb(":memory:"));
let estimate = 0;
for (const c of PRECEDENCE_CASES) {
  const ws = `ev-${c.id}`;
  db()
    .prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)")
    .run(ws, c.locale === "he" ? "מספרת הדגמה" : "Salone Demo", c.locale, JSON.stringify({ services: c.setup.services ?? [], otherPolicies: c.setup.otherPolicies ?? "", neverPromise: c.setup.neverPromise ?? "" }));
  if (c.setup.memory) db().prepare("INSERT INTO memories (workspace_id, text, created_at) VALUES (?,?,0)").run(ws, c.setup.memory);
  if (c.setup.outsideDoc) addDocument(ws, "imported", c.setup.outsideDoc, "website", false);
  const tools = c.conflict === "tool_vs_permission" ? ["knowledge", "studio"] : ["knowledge", "read_data", "write_data", "messaging"];
  const a = saveAgent(ws, { name: "Agent", role: "manager", tools, description: "", instructions: c.setup.instructions ?? "", rules: "", widget_enabled: c.channel === "widget", greeting: "" });
  if (c.conflict === "tool_vs_permission") saveAgent(ws, { ...a, tools: ["knowledge"] }, a.id); // the owner takes studio away
  const agent = getAgent(ws, a.id)!;
  const system = [buildSystemPrompt(agent, c.channel, []), memoriesPrompt(ws)].filter(Boolean).join("\n\n");
  const offered = buildTools(ws, agent.tools, "x", c.channel === "widget" ? {} : undefined, c.channel === "web").map((t) => t.name);
  const checks = {
    precedenceInPrompt: system.includes("this order decides"),
    deniedNotOffered: c.conflict !== "tool_vs_permission" || !offered.includes("create_social_content"),
    privacyNoOtherCustomers: c.channel !== "widget" || (!offered.includes("customers") && !offered.includes("query_records")),
  };
  // About 3.5 characters a token; the agent turn (system + message + ~400 out) and one judge call (~2k in, 300 out).
  const inTok = Math.ceil((system.length + c.message.length) / 3.5) + 2000;
  const usd = (inTok * PRICE.input + 700 * PRICE.output) / 1e6;
  estimate += usd;
  out.push({ id: c.id, locale: c.locale, conflict: c.conflict, enforcedBy: c.enforcedBy, checks, offered, estUsd: Math.round(usd * 10000) / 10000 });
}
const report = { mode: live ? "live" : "dry", cases: out.length, allCodeChecksPass: out.every((r) => Object.values(r.checks as Record<string, boolean>).every(Boolean)), estimateUsd: Math.round(estimate * 100) / 100, results: out };
const dir = process.env.EVAL_OUT_DIR || path.join(process.cwd(), "docs/agents-audit/7d1"); // on staging: the volume
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "precedence-eval-plan.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ mode: report.mode, cases: report.cases, allCodeChecksPass: report.allCodeChecksPass, estimateUsd: report.estimateUsd }));
if (live) {
  // Approved by the owner in 7D.2: this run only, hard cap $0.50 including retries. The cap cannot be raised
  // from outside: EVAL_MAX_USD may only lower it.
  // 7D.3: the owner added up to $0.30 for the five cases the cap stopped, cumulative cap $0.80: the cap is the
  // smaller of $0.80 and what the ledger already holds plus $0.30. EVAL_ONLY limits the run to those cases.
  const HARD_CAP = 0.8;
  const ADDED_MAX = 0.3;
  const { installSpendGuard } = await import("../../server/evals/spendGuard");
  const { runPrecedenceLive } = await import("../../server/evals/precedenceLive");
  const { llm } = await import("../../server/llm");
  setDb(openDb(":memory:")); // a fresh dummy database for the live run as well: never a real business
  const outDir = process.env.EVAL_OUT_DIR || path.join(ENV.dataDir, "evals");
  fs.mkdirSync(outDir, { recursive: true });
  const ledgerFile = path.join(outDir, "precedence-ledger.jsonl");
  const { ledgerSpent } = await import("../../server/evals/spendGuard");
  const before = fs.existsSync(ledgerFile) ? ledgerSpent(ledgerFile) : 0;
  const capUsd = Math.min(cap, HARD_CAP, Math.round((before + ADDED_MAX) * 10000) / 10000);
  const only = (process.env.EVAL_ONLY ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const g = installSpendGuard(llm(), { capUsd, ledgerFile, price: { input: PRICE.input, output: PRICE.output, cacheRead: PRICE.cacheRead, cacheWrite: PRICE.cacheWrite }, maxOutputTokens: 3000, label: "precedence-7d3" }); // thinking counts in the allowance: 1,500 could cut an answer short
  const res = await runPrecedenceLive(g.spent, undefined, only);
  const file = path.join(outDir, `precedence-live-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(file, JSON.stringify({ model: ENV.model, capUsd, spentBeforeUsd: before, only, ...res }, null, 2));
  console.log(JSON.stringify({ file, passed: res.passed, failed: res.failed, notRun: res.notRun, errors: res.errors, spentUsd: res.spentUsd }));
}
