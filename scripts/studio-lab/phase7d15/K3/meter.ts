/**
 * 7D.15-K3: cost measured INSIDE the professional test.
 *
 * Wraps the product's own Anthropic client (llm()) so every call the product or the judge makes is recorded from the
 * API response itself: model, input, output, cache write and cache read tokens, and the wall-clock latency of the call.
 * Each record is attributed to the (case, arm, phase) running at that moment (the run is sequential). Dollars are
 * computed with the product's own price table (llm.ts costOf), the same one the budget ledger uses.
 * Nothing here changes a request: the wrapper only times the call and reads `usage` from the response.
 */
import { AsyncLocalStorage } from "node:async_hooks";

export type Phase = "agent" | "judge" | "preflight" | "calibration";
export type CallRec = {
  case: string;
  arm: string;
  phase: Phase;
  model: string;
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
  latencyMs: number;
  usd: number;
  /** sha256 of the request (system + messages + tools + model): proves which arm sent what, without storing content. */
  requestHash: string;
  /** characters of the request's system text and messages (for the guidance overhead) */
  systemChars: number;
  messageChars: number;
  toolNames: string[];
  ok: boolean;
  /** 7D.16: sha256 prefix of the system text alone (a change between two calls of one turn = the prompt cache is rewritten). */
  systemHash?: string;
  /** 7D.16: order of the call in the run (tool events are placed between calls by it). */
  seq?: number;
  /**
   * 7D.16, the owner's separation of call states:
   *  - measured: the API answered; usd is priced from its own usage numbers;
   *  - not_billed: the API answered with an error status: not billed (error responses are not billed);
   *  - unknown: the call left and its outcome is not known (a broken connection or stream): the worst case is held
   *    (heldUsd) until it is clarified, conservatively.
   * A call refused by the cap guard never leaves the process and is not a call: it is listed in Meter.refused.
   */
  state?: "measured" | "not_billed" | "unknown";
  /** the worst case of the call, computed before it was sent (what the cap guard reserved) */
  worstUsd?: number;
  /** what stays held for an unknown outcome (= worstUsd), 0 otherwise */
  heldUsd?: number;
  /** 7D.17: the API answered but the response carried no usage (tokens then read 0: never a real zero, flagged) */
  usageMissing?: boolean;
  /** 7D.17: set by the fixed meter (one record per API request). Records without it come from the 7D.16 meter. */
  oneRecordPerRequest?: boolean;
};
/**
 * 7D.17: one tool call as the model made it and as the product answered it: name, the full arguments, the full result
 * (as the model received it), error flag. Read from the API traffic itself (the model's tool_use blocks in a response,
 * the tool_result blocks in the next request), so nothing in the product has to change. Stored raw only in memory;
 * what is sealed or shown goes through redact() (contact details and secrets masked consistently).
 */
export type ToolCallRec = {
  case: string;
  arm: string;
  phase: Phase;
  id: string;
  name: string;
  input: unknown;
  /** the full result text the model received; null when the turn ended before a result was sent back */
  result: string | null;
  isError: boolean;
  /** sha256 prefix of the system text of the call that asked for it (the lead agent vs a delegated specialist) */
  systemHash: string;
  /** seq of the call whose response asked for the tool */
  askedAt?: number;
};
type Usage = { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
type Params = Record<string, unknown>;
type Price = (u: { model?: string | null; input: number; output: number; cacheRead: number; cacheWrite: number; searches: number }) => number;

export type Ctx = { case: string; arm: string; phase: Phase };
/**
 * 7D.16: the experiment's own hard cap, enforced by the meter before EVERY call (agent, judge, every retry), on top of
 * the product's budget: committed (measured + held for unknown outcomes) + calls in flight + this call's worst case
 * must fit the cap, or the call is refused before it leaves the process.
 */
export type Guard = { capUsd: number; worst: (params: Params) => number; stop: (why: string) => Error };
export type Mark = { seq: number; case: string; arm: string; phase: Phase; tool: string };
export class Meter {
  calls: CallRec[] = [];
  guard: Guard | null = null;
  /** worst cases of the calls sent and not yet answered */
  inflight = new Map<number, number>();
  /** tool events between calls (state changes are read from them) */
  marks: Mark[] = [];
  refused: { ctx: Ctx; worstUsd: number; committedUsd: number; why: string }[] = [];
  /** 7D.17: every tool call of the run, full arguments and full results (raw, in memory) */
  toolCalls: ToolCallRec[] = [];
  private toolById = new Map<string, ToolCallRec>();
  private nextSeq = 0;
  /** Requests seen, kept in full only when keepRequests is on (preflight / dry run): dummy data only. */
  requests: { ctx: Ctx; params: Params }[] = [];
  ctx: Ctx = { case: "", arm: "", phase: "agent" };
  constructor(
    private price: Price,
    private hash: (s: string) => string,
    public keepRequests = false
  ) {}
  with<T>(ctx: Ctx, f: () => Promise<T>): Promise<T> {
    const prev = this.ctx;
    this.ctx = ctx;
    return f().finally(() => {
      this.ctx = prev;
    });
  }
  /** measured + held for unknown outcomes (never less than what may have been billed) */
  committedUsd() {
    return this.calls.reduce((a, c) => a + (c.state === "unknown" ? (c.heldUsd ?? 0) : c.usd), 0);
  }
  inflightUsd() {
    let s = 0;
    for (const v of this.inflight.values()) s += v;
    return s;
  }
  /** Before a call leaves: reserve its worst case, or refuse it (nothing is sent). */
  precheck(params: Params): { seq: number; worst: number } {
    const seq = this.nextSeq++;
    if (!this.guard) return { seq, worst: 0 };
    const worst = this.guard.worst(params);
    const committed = this.committedUsd() + this.inflightUsd();
    if (committed + worst > this.guard.capUsd + 1e-9) {
      const why = `K3 cap guard: $${committed.toFixed(4)} committed + $${worst.toFixed(4)} worst case of this call > cap $${this.guard.capUsd}`;
      this.refused.push({ ctx: { ...this.ctx }, worstUsd: worst, committedUsd: committed, why });
      throw this.guard.stop(why);
    }
    this.inflight.set(seq, worst);
    return { seq, worst };
  }
  note(tool: string) {
    this.marks.push({ seq: this.nextSeq, ...this.ctx, tool });
  }
  record(params: Params, usage: Usage | undefined, t0: number, ok: boolean, res?: { seq: number; worst: number }, err?: unknown, response?: unknown) {
    if (res) this.inflight.delete(res.seq);
    this.captureTools(params, response, res?.seq);
    const model = String(params.model ?? "");
    const u = usage ?? {};
    const rec = {
      input: u.input_tokens ?? 0,
      output: u.output_tokens ?? 0,
      cacheRead: u.cache_read_input_tokens ?? 0,
      cacheWrite: u.cache_creation_input_tokens ?? 0,
    };
    const sys = typeof params.system === "string" ? params.system : JSON.stringify(params.system ?? "");
    const msgs = JSON.stringify(params.messages ?? []);
    const tools = ((params.tools as { name?: string }[] | undefined) ?? []).map((t) => String(t.name ?? ""));
    const status = (err as { status?: unknown } | undefined)?.status;
    const state: CallRec["state"] = ok ? "measured" : typeof status === "number" ? "not_billed" : "unknown";
    const worst = res?.worst ?? 0;
    this.calls.push({
      ...this.ctx,
      model,
      ...rec,
      latencyMs: Math.round(performance.now() - t0),
      usd: this.price({ model, ...rec, searches: 0 }),
      requestHash: this.hash(JSON.stringify([model, params.system ?? null, params.messages ?? null, tools])),
      systemChars: sys.length,
      messageChars: msgs.length,
      toolNames: tools,
      ok,
      systemHash: this.hash(sys).slice(0, 16),
      seq: res?.seq,
      state,
      worstUsd: Math.round(worst * 1e6) / 1e6,
      heldUsd: state === "unknown" ? Math.round(worst * 1e6) / 1e6 : 0,
      ...(ok && !usage ? { usageMissing: true } : {}),
      oneRecordPerRequest: true,
    });
    if (this.keepRequests) this.requests.push({ ctx: { ...this.ctx }, params });
  }
  /** Install on the product's client: every later call is recorded by this meter (the latest installed one). */
  install(client: unknown) {
    active = this;
    const c = client as { messages: Record<string, unknown>; beta: { messages: Record<string, unknown> } };
    wrapAwait(c.messages, "create");
    wrapAwait(c.messages, "parse");
    wrapStream(c.messages, "stream");
    wrapAwait(c.beta.messages, "create");
    wrapStream(c.beta.messages, "stream");
  }
  /** internal: called by the wrappers */
  _rec(params: Params, usage: Usage | undefined, t0: number, ok: boolean, res?: { seq: number; worst: number }, err?: unknown, response?: unknown) {
    this.record(params, usage, t0, ok, res, err, response);
  }
  /**
   * 7D.17: tool calls from the traffic. A request carries the whole conversation so far: every assistant tool_use
   * (name + full input) and every user tool_result (full content) already exchanged; a response carries the tool_use
   * blocks the model asks for now. Each tool call is kept once (by its tool_use id), with the first full result seen.
   */
  private captureTools(params: Params, response: unknown, seq?: number) {
    const sys = typeof params.system === "string" ? params.system : JSON.stringify(params.system ?? "");
    const sh = this.hash(sys).slice(0, 16);
    const use = (b: { id?: unknown; name?: unknown; input?: unknown }, at?: number) => {
      const id = String(b.id ?? "");
      if (!id || this.toolById.has(id)) return;
      const r: ToolCallRec = { ...this.ctx, id, name: String(b.name ?? ""), input: b.input ?? null, result: null, isError: false, systemHash: sh, ...(at !== undefined ? { askedAt: at } : {}) };
      this.toolById.set(id, r);
      this.toolCalls.push(r);
    };
    const msgs = (params.messages as { role?: string; content?: unknown }[] | undefined) ?? [];
    for (const m of msgs) {
      if (!Array.isArray(m.content)) continue;
      for (const b of m.content as Record<string, unknown>[]) {
        if (m.role === "assistant" && b.type === "tool_use") use(b);
        if (m.role === "user" && b.type === "tool_result") {
          const r = this.toolById.get(String(b.tool_use_id ?? ""));
          if (r && r.result === null) {
            r.result = contentText(b.content);
            r.isError = b.is_error === true;
          }
        }
      }
    }
    const content = (response as { content?: Record<string, unknown>[] } | undefined)?.content;
    if (Array.isArray(content)) for (const b of content) if (b.type === "tool_use") use(b, seq);
  }
}

function contentText(c: unknown): string {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((x) => (x && typeof x === "object" && (x as { type?: string }).type === "text" ? String((x as { text?: unknown }).text ?? "") : JSON.stringify(x))).join("\n");
  return c == null ? "" : JSON.stringify(c);
}

let active: Meter | null = null;
export const uninstallMeter = () => {
  active = null;
};
/**
 * 7D.17 fix of the double record: the SDK's own helpers call other wrapped methods of the same client
 * (messages.stream -> messages.create({stream:true}); messages.parse -> messages.create). Each of those inner calls is
 * the SAME HTTP request as the outer one. The 7D.16 meter recorded both: a streamed agent call twice (the inner record
 * with no usage: 0 tokens, $0, and it landed first, so the "first call" overhead read +0), and a judge call twice with
 * identical usage (the judge's cost doubled; the cap guard also reserved every call's worst case twice).
 * Now a call made while a wrapped call is already running in the same async context is passed through untouched:
 * one API request = one precheck = one record.
 */
const inside = new AsyncLocalStorage<boolean>();
type Fn = ((...a: unknown[]) => unknown) & { __k3?: boolean };
function wrapAwait(obj: Record<string, unknown>, name: string) {
  const orig = obj[name] as Fn | undefined;
  if (!orig || orig.__k3) return;
  const w: Fn = (p: unknown, ...rest: unknown[]) => {
    if (inside.getStore()) return orig.call(obj, p, ...rest);
    const m = active;
    // 7D.16: the cap guard runs BEFORE the call leaves (a refused call is not sent: nothing billed, nothing held)
    const res = m?.precheck(p as Params);
    const t0 = performance.now();
    let pr: Promise<{ usage?: Usage }>;
    try {
      pr = inside.run(true, () => orig.call(obj, p, ...rest)) as Promise<{ usage?: Usage }>;
    } catch (e) {
      m?._rec(p as Params, undefined, t0, false, res, e);
      throw e;
    }
    // keep the SDK's own promise object (it has helpers); only observe its outcome
    Promise.resolve(pr).then(
      (r) => m?._rec(p as Params, r?.usage, t0, true, res, undefined, r),
      (e) => m?._rec(p as Params, undefined, t0, false, res, e)
    );
    return pr;
  };
  w.__k3 = true;
  obj[name] = w;
}
function wrapStream(obj: Record<string, unknown>, name: string) {
  const orig = obj[name] as Fn | undefined;
  if (!orig || orig.__k3) return;
  const w: Fn = (p: unknown, ...rest: unknown[]) => {
    if (inside.getStore()) return orig.call(obj, p, ...rest);
    const m = active;
    const res = m?.precheck(p as Params);
    const t0 = performance.now();
    let s: { finalMessage: () => Promise<{ usage?: Usage }> };
    try {
      s = inside.run(true, () => orig.call(obj, p, ...rest)) as typeof s;
    } catch (e) {
      m?._rec(p as Params, undefined, t0, false, res, e);
      throw e;
    }
    const fin = s.finalMessage.bind(s);
    let done = false;
    s.finalMessage = async () => {
      try {
        const r = await fin();
        if (!done) m?._rec(p as Params, r?.usage, t0, true, res, undefined, r);
        done = true;
        return r;
      } catch (e) {
        if (!done) m?._rec(p as Params, undefined, t0, false, res, e);
        done = true;
        throw e;
      }
    };
    return s;
  };
  w.__k3 = true;
  obj[name] = w;
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;
export type Sum = { calls: number; input: number; output: number; cacheWrite: number; cacheRead: number; usd: number; latencyMs: number };
export function sum(cs: CallRec[]): Sum {
  return {
    calls: cs.length,
    input: cs.reduce((s, c) => s + c.input, 0),
    output: cs.reduce((s, c) => s + c.output, 0),
    cacheWrite: cs.reduce((s, c) => s + c.cacheWrite, 0),
    cacheRead: cs.reduce((s, c) => s + c.cacheRead, 0),
    usd: r6(cs.reduce((s, c) => s + c.usd, 0)),
    latencyMs: cs.reduce((s, c) => s + c.latencyMs, 0),
  };
}

/**
 * Per arm: cost per reply (every agent turn, failed ones included) and cost per COMPLETED task (all agent spend of the
 * arm, failures and retries included, divided by the turns that completed). No completions -> null, said so.
 */
export function armCosts(calls: CallRec[], turns: { case: string; arm: string; completed: boolean; wallMs: number }[], arm: string) {
  const mine = turns.filter((t) => t.arm === arm);
  const agent = calls.filter((c) => c.arm === arm && c.phase === "agent");
  const s = sum(agent);
  const completed = mine.filter((t) => t.completed).length;
  const lat = mine.map((t) => t.wallMs).sort((a, b) => a - b);
  const totalIn = s.input + s.cacheRead + s.cacheWrite;
  return {
    replies: mine.length,
    completed,
    agent: s,
    usdPerReply: mine.length ? r6(s.usd / mine.length) : null,
    usdPerCompletedTask: completed ? r6(s.usd / completed) : null,
    noCompletions: completed === 0,
    cacheReadShare: totalIn ? Math.round((s.cacheRead / totalIn) * 1000) / 1000 : 0,
    responseMs: { median: lat.length ? lat[Math.floor((lat.length - 1) / 2)] : null, max: lat.length ? lat[lat.length - 1] : null },
  };
}

// ---------------------------------------------------------------- 7D.16: what serving a customer really costs
/** Dollars of each token kind of a set of calls, priced by the product's own table (llm.ts costOf), per model. */
export function usdParts(cs: CallRec[], price: Price) {
  const part = (k: "input" | "output" | "cacheWrite" | "cacheRead") =>
    r6(cs.reduce((s, c) => s + price({ model: c.model, input: k === "input" ? c.input : 0, output: k === "output" ? c.output : 0, cacheWrite: k === "cacheWrite" ? c.cacheWrite : 0, cacheRead: k === "cacheRead" ? c.cacheRead : 0, searches: 0 }), 0));
  return { inputUsd: part("input"), outputUsd: part("output"), cacheWriteUsd: part("cacheWrite"), cacheReadUsd: part("cacheRead") };
}
export type TurnLite = { case: string; arm: string; completed: boolean; wallMs: number; failed?: boolean };
/**
 * One (case, arm) turn: the four token kinds in tokens and dollars, calls, call states, latency, response time,
 * completed or not, and the state change measured inside the turn (a call whose system text differs from the call
 * before it rewrote the prompt cache: its cache-write tokens and dollars are the cost of that change).
 */
export function turnCost(calls: CallRec[], marks: Mark[], t: TurnLite, price: Price) {
  const mine = calls.filter((c) => c.case === t.case && c.arm === t.arm && c.phase === "agent").sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
  const s = sum(mine);
  const toolsBetween = (from: number, to: number) => marks.filter((m) => m.case === t.case && m.arm === t.arm && m.seq > from && m.seq <= to).map((m) => m.tool);
  const changes = mine.slice(1).flatMap((c, i) => {
    const prev = mine[i];
    if (!c.systemHash || c.systemHash === prev.systemHash) return [];
    return [{ atCall: i + 1, afterTools: toolsBetween(prev.seq ?? 0, c.seq ?? 0), cacheWriteTokens: c.cacheWrite, cacheWriteUsd: usdParts([c], price).cacheWriteUsd, callUsd: c.usd }];
  });
  return {
    case: t.case,
    arm: t.arm,
    completed: t.completed,
    calls: s.calls,
    states: { measured: mine.filter((c) => (c.state ?? "measured") === "measured").length, not_billed: mine.filter((c) => c.state === "not_billed").length, unknown: mine.filter((c) => c.state === "unknown").length },
    tokens: { input: s.input, output: s.output, cacheWrite: s.cacheWrite, cacheRead: s.cacheRead },
    ...usdParts(mine, price),
    usd: s.usd,
    heldUsd: r6(mine.reduce((a, c) => a + (c.heldUsd ?? 0), 0)),
    callLatencyMs: s.latencyMs,
    responseMs: t.wallMs,
    toolsCalled: marks.filter((m) => m.case === t.case && m.arm === t.arm).map((m) => m.tool),
    stateChanges: changes,
    stateChangeUsd: r6(changes.reduce((a, c) => a + c.cacheWriteUsd, 0)),
  };
}
/** Per arm, for the owner's question "what does serving a customer really cost": agent work only (the judge apart). */
export function serviceCost(calls: CallRec[], marks: Mark[], turns: TurnLite[], arm: string, price: Price) {
  const rows = turns.filter((t) => t.arm === arm).map((t) => turnCost(calls, marks, t, price));
  const total = r6(rows.reduce((a, r) => a + r.usd, 0));
  const done = rows.filter((r) => r.completed);
  const failed = rows.filter((r) => !r.completed);
  return {
    turns: rows.length,
    completed: done.length,
    totalUsd: total,
    ...usdParts(calls.filter((c) => c.arm === arm && c.phase === "agent"), price),
    perTurnUsd: rows.length ? r6(total / rows.length) : null,
    perCompletedTaskUsd: done.length ? r6(total / done.length) : null,
    /** what the turns that did not complete cost (failed, disqualified or a failed code check): money with no result */
    failuresUsd: r6(failed.reduce((a, r) => a + r.usd, 0)),
    heldForUnknownUsd: r6(rows.reduce((a, r) => a + r.heldUsd, 0)),
    stateChangeUsd: r6(rows.reduce((a, r) => a + r.stateChangeUsd, 0)),
    calls: rows.reduce((a, r) => a + r.calls, 0),
    rows,
  };
}

// ---------------------------------------------------------------- 7D.17: reading records made by the 7D.16 meter
export type RecKind = "unique" | "zero_shadow" | "priced_duplicate";
/**
 * Classifies the records of a sealed run made before the 7D.17 fix, so the pilot can be reconstructed from its saved
 * data (and a new run's records pass through untouched: every record "unique").
 *  - zero_shadow: the inner messages.create({stream:true}) of a streamed call: same request hash as a priced record,
 *    its seq is the outer call's seq + 1, and it carries no usage (0 tokens, $0);
 *  - priced_duplicate: the inner messages.create of messages.parse: same request hash, seq = outer + 1, the very same
 *    usage numbers (one HTTP request, recorded twice).
 * Anything else is a unique API request. Nothing is dropped silently: the caller gets the kind of every record.
 */
export function classifyRecords(calls: CallRec[]): { rec: CallRec; kind: RecKind; twinSeq: number | null }[] {
  const bySeq = new Map<number, CallRec>();
  for (const c of calls) if (c.seq !== undefined) bySeq.set(c.seq, c);
  const zero = (c: CallRec) => c.input + c.output + c.cacheRead + c.cacheWrite === 0;
  const same = (a: CallRec, b: CallRec) => a.input === b.input && a.output === b.output && a.cacheRead === b.cacheRead && a.cacheWrite === b.cacheWrite;
  return calls.map((c) => {
    // a record of the fixed meter is one request by construction (two identical requests in a row stay two)
    if (c.oneRecordPerRequest) return { rec: c, kind: "unique" as const, twinSeq: null };
    const outer = c.seq !== undefined ? bySeq.get(c.seq - 1) : undefined;
    if (outer && outer !== c && outer.requestHash === c.requestHash && outer.case === c.case && outer.arm === c.arm && outer.phase === c.phase) {
      if (zero(c) && !zero(outer)) return { rec: c, kind: "zero_shadow" as const, twinSeq: outer.seq ?? null };
      if (same(c, outer) && !zero(c)) return { rec: c, kind: "priced_duplicate" as const, twinSeq: outer.seq ?? null };
    }
    return { rec: c, kind: "unique" as const, twinSeq: null };
  });
}
/** The API requests of a run, one record each (7D.16 double records removed, see classifyRecords), in seq order. */
export function uniqueCalls(calls: CallRec[]): CallRec[] {
  return classifyRecords(calls)
    .filter((x) => x.kind === "unique")
    .map((x) => x.rec)
    .sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0));
}
