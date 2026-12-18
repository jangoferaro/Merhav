/**
 * 7D.17 N9: the cost-measurement record and its aggregation. Free tooling: later REAL runs fill it; today it is filled
 * from the 7D.16 pilot's sealed calls (and can read the product's own `usage` rows) to prove it works.
 *
 * One record = one billed model attempt. The fields a real run must fill so that cost can be read per role and task:
 *   who      market, role, task kind, task id (one customer reply, one owner request, one routine run, ...)
 *   where    conversation id, turn index (1 = first customer message), call index inside the turn, gap since the
 *            previous turn of the same conversation (decides cold vs warm cache)
 *   chain    parent task id + delegation depth (0 = the agent the person spoke to; 1 = a department it delegated to)
 *   retries  attempt number (1 = first try; > 1 = the loop's re-send or the SDK retry) and why
 *   outcome  completed | failed_call (provider error, nothing generated) | unknown (sent, state unknown, held at worst
 *            case) | refused (cap or allowance, not sent); and for the TASK: done | failed_action | handed_off
 *   tokens   input, output, cache read, cache write (+ basis: measured from usage, or estimated)
 *   time     latency of the call; wall time of the turn (first token is not available in the product today)
 * What the product's `usage` table already has: model, the four token counts, agent_key, channel, task, task_type,
 * route, cost_usd, basis, created_at. It has NO latency, NO conversation / turn index, NO attempt number and NO parent
 * task: those must come from the test runner (as the K3 meter does) until the product records them.
 */
import { costOf } from "../../server/llm";
import { mean, quantile, sum, attribute, dedupe, loadSealed, type Sealed } from "./pilot";

export type TaskKind = "customer_reply" | "owner_request" | "routine" | "delegation" | "design" | "judge" | "other";
export type CallOutcome = "completed" | "failed_call" | "unknown" | "refused";
export type TaskOutcome = "done" | "failed_action" | "handed_off" | "not_attempted" | "unknown";

export type CostRecord = {
  run: string;
  market: "he" | "it";
  role: string;
  taskKind: TaskKind;
  taskId: string;
  conversationId: string;
  turn: number;
  callIndex: number;
  gapSincePrevTurnMs: number | null;
  parentTaskId: string | null;
  delegationDepth: number;
  attempt: number;
  retryReason: string | null;
  callOutcome: CallOutcome;
  taskOutcome: TaskOutcome;
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  usd: number;
  basis: "measured" | "estimated";
  latencyMs: number | null;
  turnWallMs: number | null;
  /** state changes the task made and the runner verified in the database (e.g. "booking", "draft", "service_case") */
  stateChanges?: string[];
};

/** cold: nothing read from the cache; warm: most of the prompt read; partial: in between. */
export function cacheState(r: Pick<CostRecord, "input" | "cacheRead" | "cacheWrite">): "cold" | "warm" | "partial" | "uncached" {
  const prompt = r.input + r.cacheRead + r.cacheWrite;
  if (!prompt) return "uncached";
  if (r.cacheRead === 0) return r.cacheWrite > 0 ? "cold" : "uncached";
  return r.cacheRead / prompt >= 0.8 ? "warm" : "partial";
}

/** Every record's dollars recomputed from its tokens at the product's own prices (server/llm.ts costOf). */
export function priceCheck(rs: CostRecord[], tolerance = 1e-6) {
  return rs
    .filter((r) => r.basis === "measured" && r.callOutcome === "completed")
    .map((r) => ({ r, expect: costOf({ model: r.model, input: r.input, output: r.output, cacheRead: r.cacheRead, cacheWrite: r.cacheWrite, searches: 0 }) }))
    .filter(({ r, expect }) => Math.abs(expect - r.usd) > tolerance);
}

export type Agg = {
  key: string;
  records: number;
  tasks: number;
  tasksDone: number;
  usd: number;
  usdPerTask: number;
  /** total dollars / tasks that reached "done": what one finished task really costs, failures included */
  usdPerDoneTask: number | null;
  callsPerTask: number;
  cold: { calls: number; usdPerCall: number };
  warm: { calls: number; usdPerCall: number };
  delegationUsdShare: number;
  retryUsdShare: number;
  failedUsdShare: number;
  latencyMs: { p50: number; p90: number; max: number } | null;
  turnWallMs: { p50: number; p90: number } | null;
  laterTurnsUsdPerReply: number | null;
  firstTurnUsdPerReply: number | null;
};

/** Aggregate by any key (default: market / role / task kind). Delegated calls count toward the task they serve. */
export function aggregate(rs: CostRecord[], keyOf: (r: CostRecord) => string = (r) => `${r.market}/${r.role}/${r.taskKind}`): Agg[] {
  const rootRole = new Map<string, string>();
  for (const r of rs) if (r.delegationDepth === 0) rootRole.set(r.taskId, keyOf(r));
  const groups = new Map<string, CostRecord[]>();
  for (const r of rs) {
    const k = r.delegationDepth > 0 && r.parentTaskId && rootRole.has(r.parentTaskId) ? rootRole.get(r.parentTaskId)! : keyOf(r);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  return [...groups.entries()].map(([key, g]) => {
    const roots = g.filter((r) => r.delegationDepth === 0);
    const taskIds = [...new Set(roots.map((r) => r.taskId))];
    const done = taskIds.filter((t) => roots.some((r) => r.taskId === t && r.taskOutcome === "done")).length;
    const total = sum(g.map((r) => r.usd));
    const by = (f: (r: CostRecord) => boolean) => g.filter(f);
    const cold = by((r) => cacheState(r) === "cold");
    const warm = by((r) => cacheState(r) === "warm");
    const lat = g.map((r) => r.latencyMs).filter((v): v is number => v !== null);
    const wall = [...new Map(roots.filter((r) => r.turnWallMs !== null).map((r) => [`${r.taskId}|${r.turn}`, r.turnWallMs as number])).values()];
    const replyUsd = (pred: (t: number) => boolean) => {
      const turns = new Map<string, number>();
      for (const r of g.filter((r) => r.taskKind === "customer_reply" && pred(r.turn))) turns.set(`${r.conversationId}|${r.turn}`, (turns.get(`${r.conversationId}|${r.turn}`) ?? 0) + r.usd);
      return turns.size ? mean([...turns.values()]) : null;
    };
    return {
      key,
      records: g.length,
      tasks: taskIds.length,
      tasksDone: done,
      usd: total,
      usdPerTask: taskIds.length ? total / taskIds.length : NaN,
      usdPerDoneTask: done ? total / done : null,
      callsPerTask: taskIds.length ? g.length / taskIds.length : NaN,
      cold: { calls: cold.length, usdPerCall: mean(cold.map((r) => r.usd)) },
      warm: { calls: warm.length, usdPerCall: mean(warm.map((r) => r.usd)) },
      delegationUsdShare: total ? sum(by((r) => r.delegationDepth > 0).map((r) => r.usd)) / total : 0,
      retryUsdShare: total ? sum(by((r) => r.attempt > 1).map((r) => r.usd)) / total : 0,
      failedUsdShare: total ? sum(by((r) => r.callOutcome !== "completed" || r.taskOutcome === "failed_action").map((r) => r.usd)) / total : 0,
      latencyMs: lat.length ? { p50: quantile(lat, 0.5), p90: quantile(lat, 0.9), max: Math.max(...lat) } : null,
      turnWallMs: wall.length ? { p50: quantile(wall, 0.5), p90: quantile(wall, 0.9) } : null,
      firstTurnUsdPerReply: replyUsd((t) => t === 1),
      laterTurnsUsdPerReply: replyUsd((t) => t > 1),
    };
  });
}

/** What a set of records can and cannot say yet: every measurement the economics plan needs, present or missing. */
export const REQUIRED = [
  { id: "cold_first_reply", what: "a customer reply on a cold cache", test: (rs: CostRecord[]) => rs.some((r) => r.taskKind === "customer_reply" && r.turn === 1 && cacheState(r) === "cold") },
  { id: "warm_later_reply", what: "a later reply in the same conversation inside the cache life (warm)", test: (rs: CostRecord[]) => rs.some((r) => r.taskKind === "customer_reply" && r.turn > 1 && r.callIndex === 1 && cacheState(r) === "warm") },
  { id: "cold_later_reply", what: "a later reply after a gap > 5 minutes (cold again)", test: (rs: CostRecord[]) => rs.some((r) => r.taskKind === "customer_reply" && r.turn > 1 && r.callIndex === 1 && cacheState(r) === "cold" && (r.gapSincePrevTurnMs ?? 0) > 300_000) },
  { id: "multi_turn", what: "a conversation of 4+ customer messages", test: (rs: CostRecord[]) => rs.some((r) => r.taskKind === "customer_reply" && r.turn >= 4) },
  { id: "delegation", what: "a delegated sub-task priced inside its parent task", test: (rs: CostRecord[]) => rs.some((r) => r.delegationDepth > 0 && r.parentTaskId !== null) },
  { id: "retry", what: "a retried attempt (loop re-send or SDK retry)", test: (rs: CostRecord[]) => rs.some((r) => r.attempt > 1) },
  { id: "failed_call", what: "a failed or unknown-state call and what it cost", test: (rs: CostRecord[]) => rs.some((r) => r.callOutcome !== "completed") },
  { id: "failed_action", what: "a task whose action failed (cost per finished task includes it)", test: (rs: CostRecord[]) => rs.some((r) => r.taskOutcome === "failed_action") },
  { id: "latency", what: "call latency", test: (rs: CostRecord[]) => rs.some((r) => r.latencyMs !== null) },
  { id: "italian", what: "any Italian agent call", test: (rs: CostRecord[]) => rs.some((r) => r.market === "it") },
  { id: "booking_done", what: "a reply that finished a booking (done)", test: (rs: CostRecord[]) => rs.some((r) => r.taskKind === "customer_reply" && r.taskOutcome === "done" && (r.stateChanges ?? []).includes("booking")) },
] as const;
export const coverage = (rs: CostRecord[]) => REQUIRED.map((q) => ({ id: q.id, what: q.what, present: q.test(rs) }));

/** The 7D.16 pilot as records (agent calls only; the judge is reported apart). Task outcome from the log check (FINDINGS.md). */
export function fromPilot(s: Sealed = loadSealed()): CostRecord[] {
  const calls = attribute(dedupe(s.calls).unique);
  const wall = new Map(s.turns.map((t) => [`${t.case}|${t.arm}`, t.wallMs]));
  const idx = new Map<string, number>();
  const notDone = new Set(["he-collections-routine"]); // no reminder prepared in either arm (taint guard), FINDINGS.md 5b
  const kind = (c: string): TaskKind => (c.startsWith("he-fd") ? "customer_reply" : c.includes("ceo") ? "owner_request" : "routine");
  return calls.map((c) => {
    const task = `${c.case}|${c.arm}`;
    const i = (idx.get(task) ?? 0) + 1;
    idx.set(task, i);
    const delegate = c.role.includes("delegate");
    return {
      run: "7d16-pilot",
      market: "he",
      role: c.role,
      taskKind: delegate ? "delegation" : kind(c.case),
      taskId: delegate ? `${task}|delegate` : task,
      conversationId: task,
      turn: 1,
      callIndex: i,
      gapSincePrevTurnMs: null,
      parentTaskId: delegate ? task : null,
      delegationDepth: delegate ? 1 : 0,
      attempt: 1,
      retryReason: null,
      callOutcome: c.state === "measured" ? "completed" : "unknown",
      taskOutcome: notDone.has(c.case) ? "failed_action" : c.case === "he-fd-angry" ? "handed_off" : "done",
      model: c.model,
      input: c.input,
      output: c.output,
      cacheRead: c.cacheRead,
      cacheWrite: c.cacheWrite,
      usd: c.usd,
      basis: "measured",
      latencyMs: c.latencyMs,
      turnWallMs: delegate ? null : (wall.get(task) ?? null),
      stateChanges: [], // the pilot made no booking, no draft and sent nothing (sealed.json turns[].obs)
    } satisfies CostRecord;
  });
}

/** The product's own metering rows (server/llm.ts recordAttempt) as records: the fields it lacks stay empty. */
export type UsageRow = {
  workspace_id: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  agent_key: string | null;
  channel: string | null;
  task: string | null;
  task_type: string | null;
  cost_usd: number | null;
  basis: string | null;
  created_at: number;
};
export function fromUsageRows(rows: UsageRow[], market: "he" | "it", run = "usage"): CostRecord[] {
  const kindOf = (t: string | null, ch: string | null): TaskKind =>
    t === "agent:routine" ? "routine" : t === "agent:team" ? "delegation" : t === "agent:web" || t === "agent:owner_whatsapp" ? "owner_request" : ch && ch !== "web" ? "customer_reply" : "other";
  const idx = new Map<string, number>();
  return rows.map((u) => {
    const task = u.task || `${u.workspace_id}|${u.created_at}`;
    const i = (idx.get(task) ?? 0) + 1;
    idx.set(task, i);
    return {
      run,
      market,
      role: u.agent_key ?? "?",
      taskKind: kindOf(u.task_type, u.channel),
      taskId: task,
      conversationId: task,
      turn: 1, // not recorded by the product
      callIndex: i,
      gapSincePrevTurnMs: null,
      parentTaskId: null, // not recorded by the product
      delegationDepth: u.task_type === "agent:team" ? 1 : 0,
      attempt: 1, // not recorded by the product
      retryReason: null,
      callOutcome: "completed",
      taskOutcome: "unknown",
      model: u.model,
      input: u.input_tokens,
      output: u.output_tokens,
      cacheRead: u.cache_read_tokens,
      cacheWrite: u.cache_write_tokens,
      usd: u.cost_usd ?? costOf({ model: u.model, input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_tokens, cacheWrite: u.cache_write_tokens, searches: 0 }),
      basis: u.basis === "measured" ? "measured" : "estimated",
      latencyMs: null, // not recorded by the product
      turnWallMs: null,
    };
  });
}
