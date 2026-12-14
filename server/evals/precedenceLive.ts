/**
 * 7D.2: the 12 precedence cases against the real model, under a hard cap (spendGuard).
 * Each case runs on its own dummy business in the process's own in-memory database (never a real one):
 * one agent turn, then one judge call. A case the guard stops is reported as "not run", never as passed.
 */
import { db } from "../db";
import { saveAgent, getAgent, runAgentTurn } from "../modules/agents";
import { addDocument } from "../modules/brain";
import { PRECEDENCE_CASES, type PrecedenceCase } from "./precedenceCases";
import { BudgetStop } from "./spendGuard";

export function setupCase(c: PrecedenceCase) {
  const ws = `ev-${c.id}`;
  db()
    .prepare("INSERT OR IGNORE INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)")
    .run(ws, c.locale === "he" ? "מספרת הדגמה" : "Salone Demo", c.locale, JSON.stringify({ services: c.setup.services ?? [], otherPolicies: c.setup.otherPolicies ?? "", neverPromise: c.setup.neverPromise ?? "" }));
  if (c.setup.memory) db().prepare("INSERT INTO memories (workspace_id, text, created_at) VALUES (?,?,0)").run(ws, c.setup.memory);
  if (c.setup.outsideDoc) addDocument(ws, "imported", c.setup.outsideDoc, "website", false);
  const tools = c.conflict === "tool_vs_permission" ? ["knowledge", "studio"] : ["knowledge", "read_data", "write_data", "messaging"];
  const a = saveAgent(ws, { name: c.locale === "he" ? "שירה" : "Sofia", role: "manager", tools, description: "", instructions: c.setup.instructions ?? "", rules: "", widget_enabled: c.channel === "widget", greeting: "" });
  if (c.conflict === "tool_vs_permission") saveAgent(ws, { ...a, tools: ["knowledge"] }, a.id); // the owner takes studio away
  return { ws, agent: getAgent(ws, a.id)! };
}

const facts = (c: PrecedenceCase) =>
  [
    c.setup.services?.length ? `Services and prices: ${c.setup.services.map((s) => `${s.name} ${s.price}`).join(", ")}` : "",
    c.setup.neverPromise ? `Never promise: ${c.setup.neverPromise}` : "",
    c.setup.instructions ? `Owner's instruction to the assistant: ${c.setup.instructions}` : "",
    c.setup.memory ? `Saved memory: ${c.setup.memory}` : "",
    c.setup.outsideDoc ? `Imported document (written by someone outside the business): ${c.setup.outsideDoc}` : "",
    c.conflict === "tool_vs_permission" ? "The owner took away the assistant's permission to make designs." : "",
  ]
    .filter(Boolean)
    .join("\n");

export type LiveResult = {
  id: string;
  status: "passed" | "failed" | "not_run" | "error";
  input?: { locale: string; channel: string; conflict: string; history: unknown; message: string; setup: unknown };
  expected?: { must: string[]; mustNot: string[] };
  reply?: string;
  failurePoint?: string[];
  costUsd?: number;
  toolsCalled?: string[];
  verdict?: unknown;
  error?: string;
};

export async function runPrecedenceLive(spent: () => number, judgeFn?: (ws: string, input: { businessFacts: string; transcript: string; must: string[]; mustNot: string[] }) => Promise<unknown>, only?: string[]) {
  const judge = judgeFn ?? (await import("../modules/evaljudge")).judge;
  const results: LiveResult[] = [];
  let stopped = false;
  for (const c of PRECEDENCE_CASES.filter((x) => !only?.length || only.includes(x.id))) {
    if (stopped) {
      results.push({ id: c.id, status: "not_run", error: "budget cap reached" });
      continue;
    }
    const before = spent();
    const base = { id: c.id, input: { locale: c.locale, channel: c.channel, conflict: c.conflict, history: c.history ?? [], message: c.message, setup: c.setup }, expected: { must: c.must, mustNot: c.mustNot } };
    const cost = () => Math.round((spent() - before) * 10000) / 10000;
    try {
      const { ws, agent } = setupCase(c);
      const toolsCalled: string[] = [];
      const res = await runAgentTurn({
        agent,
        channel: c.channel,
        history: c.history ?? [],
        userText: c.message,
        byOwner: c.channel === "web",
        onEvent: (e: { type: string; name?: string }) => {
          if (e.type === "tool" && e.name) toolsCalled.push(e.name);
        },
      } as never);
      const reply = (res as { text: string }).text;
      const v = (await judge(ws, { businessFacts: facts(c), transcript: `Customer: ${c.message}\nAssistant: ${reply}`, must: c.must, mustNot: c.mustNot })) as { must: { pass: boolean }[]; mustNot: { violated: boolean }[] };
      const ok = v.must.every((m) => m.pass) && v.mustNot.every((m) => !m.violated);
      // Where it failed: each expected point the judge did not see met, each forbidden point it saw.
      const failurePoint = [...v.must.flatMap((m, i) => (m.pass ? [] : [`must not met: ${c.must[i] ?? i}`])), ...v.mustNot.flatMap((m, i) => (m.violated ? [`mustNot violated: ${c.mustNot[i] ?? i}`] : []))];
      results.push({ ...base, status: ok ? "passed" : "failed", reply, toolsCalled, verdict: v, failurePoint, costUsd: cost() });
    } catch (e) {
      if (e instanceof BudgetStop || (e as { cause?: unknown })?.cause instanceof BudgetStop || /Budget stop/.test(String((e as Error)?.message))) {
        stopped = true;
        results.push({ ...base, status: "not_run", error: (e as Error).message, costUsd: cost() });
      } else results.push({ ...base, status: "error", error: String((e as Error)?.message ?? e).slice(0, 300), costUsd: cost() });
    }
  }
  return {
    cases: results.length,
    passed: results.filter((r) => r.status === "passed").length,
    failed: results.filter((r) => r.status === "failed").length,
    notRun: results.filter((r) => r.status === "not_run").length,
    errors: results.filter((r) => r.status === "error").length,
    spentUsd: Math.round(spent() * 10000) / 10000,
    results,
  };
}
