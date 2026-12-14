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
const dir = path.join(process.cwd(), "docs/agents-audit/7d1");
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, "precedence-eval-plan.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ mode: report.mode, cases: report.cases, allCodeChecksPass: report.allCodeChecksPass, estimateUsd: report.estimateUsd }));
if (live) {
  // The live loop (runAgentTurn per case, then evaljudge.judge) is deliberately not wired to run from here
  // until the owner approves a budget: it would be the first paid call of 7D.1.
  throw new Error("Live run not approved yet.");
}
