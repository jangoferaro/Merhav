/**
 * 7D.13 E: what the models cost, per business, per agent and per task type, for one calendar month (UTC), with the
 * basis of every dollar (metering.ts):
 *   measured    usage rows: tokens the provider reported x list price
 *   estimated   usage rows priced without a table price; ledger-only money: a failed try counted at its worst case,
 *               a reservation closed after a crash, an open reservation, a picture settled at its estimate
 * An LLM call that succeeded has both a usage row and a settled ledger row: only the usage row is counted, so nothing
 * is counted twice. Reads only.
 */
import { db } from "../../db";
import { ledgerBreakdown } from "./budget";

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** List prices per million tokens (the same as llm.ts MODEL_PRICES; the main model's for unknown ids). */
const P: Record<string, { i: number; o: number; cr: number; cw: number }> = {
  "claude-opus-5-6": { i: 4, o: 20, cr: 0.2, cw: 5 },
  "claude-opus-5-5": { i: 4, o: 20, cr: 0.2, cw: 5 },
  "claude-sonnet-5-5": { i: 2, o: 10, cr: 0.1, cw: 2.5 },
  "claude-haiku-5-5": { i: 0.1, o: 0.5, cr: 0.01, cw: 0.125 },
  "claude-opus-5": { i: 5, o: 25, cr: 0.5, cw: 6.25 },
  "claude-opus-4-8": { i: 5, o: 25, cr: 0.5, cw: 6.25 },
};
const priceRow = (r: { model: string; input_tokens: number; output_tokens: number; cache_read_tokens: number; cache_write_tokens: number; web_searches: number }) => {
  const p = P[r.model] ?? P["claude-opus-5-5"];
  return (r.input_tokens * p.i + r.output_tokens * p.o + r.cache_read_tokens * p.cr + r.cache_write_tokens * p.cw) / 1e6 + r.web_searches * 0.01;
};

export type Line = { key: string; calls: number; measuredUsd: number; estimatedUsd: number; usd: number; input: number; output: number; cacheRead: number; cacheWrite: number };
type Acc = Map<string, Line>;
const add = (m: Acc, key: string, usd: number, measured: boolean, t?: { input: number; output: number; cacheRead: number; cacheWrite: number }) => {
  const l = m.get(key) ?? { key, calls: 0, measuredUsd: 0, estimatedUsd: 0, usd: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  l.calls++;
  l.usd += usd;
  if (measured) l.measuredUsd += usd;
  else l.estimatedUsd += usd;
  if (t) {
    l.input += t.input;
    l.output += t.output;
    l.cacheRead += t.cacheRead;
    l.cacheWrite += t.cacheWrite;
  }
  m.set(key, l);
};
const out = (m: Acc) => [...m.values()].map((l) => ({ ...l, usd: r4(l.usd), measuredUsd: r4(l.measuredUsd), estimatedUsd: r4(l.estimatedUsd) })).sort((a, b) => b.usd - a.usd);

const monthRange = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return { from: Date.UTC(y, m - 1, 1), to: Date.UTC(y, m, 1) };
};

/**
 * Ledger rows that are money without a usage row: their basis (scripts/studio-lab/phase7d13/costBasis.ts rules).
 * 7D.16 M1: the send-state columns first when the row has them (budget.ts header); old rows by their note, as before.
 */
export function ledgerBasis(r: { kind: string; state: string; note: string; est_usd: number; cost_usd: number | null; send_state?: string; measured_usd?: number | null; resolution?: string }): "measured" | "estimated" | "skip" {
  if (r.state === "released") return "skip";
  if (r.state === "reserved") return "estimated";
  // Sent, state unknown: an estimate until usage data or a bill resolves it (an admin's resolution stays an estimate).
  if (r.send_state === "unknown") return r.resolution === "usage" || r.resolution === "provider_bill" ? "measured" : "estimated";
  if (r.kind !== "llm" && r.measured_usd !== undefined && r.measured_usd !== null) return "measured";
  if (/^open after a crash/.test(r.note) || /^failed try/.test(r.note)) return "estimated";
  if (r.kind === "llm") return "skip"; // a settled call: its usage row is the measurement
  if (r.kind === "image" && r.cost_usd !== null && Math.abs(r.cost_usd - r.est_usd) < 1e-9) return "estimated";
  return "measured";
}

/** The month's model cost. ws: one business (the owner's view); none: every business (the admin view). */
export function costReport(o: { month: string; ws?: string }) {
  const { from, to } = monthRange(o.month);
  const names = new Map((db().prepare("SELECT id, name, catalog_key FROM agents").all() as { id: string; name: string; catalog_key: string }[]).map((a) => [a.id, a]));
  const usage = db()
    .prepare(
      `SELECT workspace_id, feature, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches, agent_id, agent_key, channel, task, task_type, route, cost_usd, basis
       FROM usage WHERE created_at >= ? AND created_at < ? ${o.ws ? "AND workspace_id = ?" : ""}`
    )
    .all(...([from, to, ...(o.ws ? [o.ws] : [])] as number[])) as {
    workspace_id: string;
    feature: string;
    model: string;
    input_tokens: number;
    output_tokens: number;
    cache_read_tokens: number;
    cache_write_tokens: number;
    web_searches: number;
    agent_id: string;
    agent_key: string;
    channel: string;
    task: string;
    task_type: string;
    route: string;
    cost_usd: number | null;
    basis: string;
  }[];
  const ledger = db()
    .prepare(`SELECT workspace_id, task, kind, what, model, est_usd, cost_usd, state, note, agent_id, send_state, measured_usd, resolution FROM budget_ledger WHERE month = ? ${o.ws ? "AND workspace_id = ?" : ""}`)
    .all(...(o.ws ? [o.month, o.ws] : [o.month])) as { workspace_id: string; task: string; kind: string; what: string; model: string; est_usd: number; cost_usd: number | null; state: string; note: string; agent_id: string; send_state: string; measured_usd: number | null; resolution: string }[];

  const byBusiness: Acc = new Map();
  const byAgent: Acc = new Map();
  const byTaskType: Acc = new Map();
  const byRoute: Acc = new Map();
  const byModel: Acc = new Map();
  const tasks = new Map<string, number>();
  const agentKey = (ws: string, id: string, key: string) => (id ? `${ws}|${id}|${key || names.get(id)?.catalog_key || ""}|${names.get(id)?.name ?? ""}` : `${ws}|-|(no agent)|`);
  for (const u of usage) {
    // Rows before 7D.13 have no cost: priced now from their tokens (still measured tokens).
    const usd = u.cost_usd ?? priceRow(u);
    const measured = u.basis ? u.basis === "measured" : Boolean(P[u.model]);
    const t = { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_tokens, cacheWrite: u.cache_write_tokens };
    add(byBusiness, u.workspace_id, usd, measured, t);
    add(byAgent, agentKey(u.workspace_id, u.agent_id, u.agent_key), usd, measured, t);
    add(byTaskType, u.task_type || u.route || u.feature, usd, measured, t);
    add(byRoute, u.route || u.feature, usd, measured, t);
    add(byModel, u.model, usd, measured, t);
    if (u.task) tasks.set(u.task, (tasks.get(u.task) ?? 0) + usd);
  }
  for (const l of ledger) {
    const b = ledgerBasis(l);
    if (b === "skip") continue;
    const usd = l.state === "reserved" ? l.est_usd : (l.cost_usd ?? 0);
    const measured = b === "measured";
    add(byBusiness, l.workspace_id, usd, measured);
    add(byAgent, agentKey(l.workspace_id, l.agent_id, ""), usd, measured);
    add(byTaskType, l.kind === "llm" ? l.what : `${l.kind}:${l.what.split(/[\s:]/)[0]}`, usd, measured);
    add(byRoute, l.kind === "llm" ? l.what : l.kind === "image" ? "image-edit" : l.kind, usd, measured);
    add(byModel, l.model || l.kind, usd, measured);
    if (l.task) tasks.set(l.task, (tasks.get(l.task) ?? 0) + usd);
  }
  const total = out(byBusiness).reduce((s, l) => s + l.usd, 0);
  const measuredUsd = out(byBusiness).reduce((s, l) => s + l.measuredUsd, 0);
  const t = [...tasks.values()];
  return {
    month: o.month,
    scope: o.ws ?? "all",
    totalUsd: r4(total),
    measuredUsd: r4(measuredUsd),
    estimatedUsd: r4(total - measuredUsd),
    label: total === 0 ? "nothing billed: $0" : Math.abs(total - measuredUsd) < 1e-9 ? `measured: $${total.toFixed(4)}` : `measured $${measuredUsd.toFixed(4)} + estimated $${(total - measuredUsd).toFixed(4)} = $${total.toFixed(4)}`,
    byBusiness: out(byBusiness),
    byAgent: out(byAgent).map((l) => {
      const [ws, id, key, name] = l.key.split("|");
      return { ...l, workspace: ws, agentId: id === "-" ? "" : id, agentKey: key, name };
    }),
    byTaskType: out(byTaskType),
    byRoute: out(byRoute),
    byModel: out(byModel),
    tasks: { count: t.length, avgUsd: t.length ? r6(t.reduce((s, x) => s + x, 0) / t.length) : 0, maxUsd: t.length ? r6(Math.max(...t)) : 0 },
    /** 7D.16 M1: open holds, expected (worst-case estimates), not sent, rejected, sent-unknown, measured, verified: apart. */
    sendStates: ledgerBreakdown({ month: o.month, ws: o.ws }),
  };
}
