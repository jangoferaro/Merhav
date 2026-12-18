/**
 * 7D.15-K3: cost measured INSIDE the professional test.
 *
 * Wraps the product's own Anthropic client (llm()) so every call the product or the judge makes is recorded from the
 * API response itself: model, input, output, cache write and cache read tokens, and the wall-clock latency of the call.
 * Each record is attributed to the (case, arm, phase) running at that moment (the run is sequential). Dollars are
 * computed with the product's own price table (llm.ts costOf), the same one the budget ledger uses.
 * Nothing here changes a request: the wrapper only times the call and reads `usage` from the response.
 */
export type Phase = "agent" | "judge" | "preflight";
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
};
type Usage = { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
type Params = Record<string, unknown>;
type Price = (u: { model?: string | null; input: number; output: number; cacheRead: number; cacheWrite: number; searches: number }) => number;

export type Ctx = { case: string; arm: string; phase: Phase };
export class Meter {
  calls: CallRec[] = [];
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
  record(params: Params, usage: Usage | undefined, t0: number, ok: boolean) {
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
  _rec(params: Params, usage: Usage | undefined, t0: number, ok: boolean) {
    this.record(params, usage, t0, ok);
  }
}

let active: Meter | null = null;
export const uninstallMeter = () => {
  active = null;
};
type Fn = ((...a: unknown[]) => unknown) & { __k3?: boolean };
function wrapAwait(obj: Record<string, unknown>, name: string) {
  const orig = obj[name] as Fn | undefined;
  if (!orig || orig.__k3) return;
  const w: Fn = (p: unknown, ...rest: unknown[]) => {
    const t0 = performance.now();
    const m = active;
    const pr = orig.call(obj, p, ...rest) as Promise<{ usage?: Usage }>;
    // keep the SDK's own promise object (it has helpers); only observe its outcome
    Promise.resolve(pr).then(
      (r) => m?._rec(p as Params, r?.usage, t0, true),
      () => m?._rec(p as Params, undefined, t0, false)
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
    const t0 = performance.now();
    const m = active;
    const s = orig.call(obj, p, ...rest) as { finalMessage: () => Promise<{ usage?: Usage }> };
    const fin = s.finalMessage.bind(s);
    let done = false;
    s.finalMessage = async () => {
      try {
        const r = await fin();
        if (!done) m?._rec(p as Params, r?.usage, t0, true);
        done = true;
        return r;
      } catch (e) {
        if (!done) m?._rec(p as Params, undefined, t0, false);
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
