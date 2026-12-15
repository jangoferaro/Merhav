/**
 * 7D.4 E1: the hard money cap for the experiment, by model.
 *
 * Same rules as the 7D.2 guard (server/evals/spendGuard.ts), with three changes for a test that mixes models:
 *   - every call is priced at the list price of the model it asks for (an unknown model: the most expensive);
 *   - every call is written to the ledger with its arm, its role, the model asked for, the model that answered,
 *     its tokens and its time;
 *   - an arm may move one role to another model (arm A: only the designer's own turn, the turn that holds the
 *     render_still tool). Her colleagues and the critic stay as they were.
 * Before a call, its worst case (input estimate + whole output allowance) is added to everything the ledger holds
 * and everything in flight; if that could pass the cap, the call is not made. The SDK's own retries are off.
 */
import fs from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";

export const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  // US$ per million tokens, Anthropic list prices (cached 2026-11-03).
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};
const WORST = { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 };
const price = (m: string) => PRICES[m] ?? WORST;

export class BudgetStop extends Error {
  constructor(public spent: number, public wouldBe: number, public cap: number, public scope: string) {
    super(`Budget stop (${scope}): spent $${spent.toFixed(4)}, the next call could reach $${wouldBe.toFixed(4)}, cap $${cap}.`);
  }
}

type Usage = { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
export const costOf = (u: Usage, model: string) => {
  const p = price(model);
  return ((u.input_tokens ?? 0) * p.input + (u.output_tokens ?? 0) * p.output + (u.cache_read_input_tokens ?? 0) * p.cacheRead + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) / 1e6;
};

export type Row = { at: string; arm: string; unit: string; role: string; asked: string; served: string; in: number; out: number; cacheRead: number; cacheWrite: number; usd: number; ms: number; kind: string };
export const readLedger = (file: string): Row[] => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row) : []);
const sum = (rows: Row[], f: (r: Row) => boolean = () => true) => rows.filter(f).reduce((s, r) => s + r.usd, 0);

/** What is running now: set by the runner. role is only used when the call itself does not say (see roleOf). */
export const ctx = { arm: "", unit: "", role: "", designerModel: "" as string };

/** The designer's own turn is the one offered render_still; a colleague's turn has other tools; a call with a picture and no tools is the critic. */
function roleOf(params: Record<string, unknown>) {
  const tools = (params.tools as { name?: string }[] | undefined) ?? [];
  if (tools.some((t) => t.name === "render_still")) return "designer";
  if (tools.length) return "colleague";
  if (ctx.role) return ctx.role;
  return JSON.stringify(params.messages ?? "").includes('"type":"image"') ? "critic" : "other";
}

export function installGuard(client: Anthropic, o: { capUsd: number; ledgerFile: string; maxOutputTokens: number; armCapUsd?: Record<string, number>; unitCapUsd?: Record<string, number> }) {
  (client as unknown as { maxRetries: number }).maxRetries = 0;
  let inFlight = 0;
  let unitInFlight = 0;
  const before = (params: Record<string, unknown> & { max_tokens?: number; model?: string }) => {
    const role = roleOf(params);
    if (role === "designer" && ctx.designerModel) params.model = ctx.designerModel;
    params.max_tokens = Math.min(params.max_tokens ?? o.maxOutputTokens, o.maxOutputTokens);
    let pictures = 0;
    const text = JSON.stringify(params, (k, v) => (k === "data" && typeof v === "string" && v.length > 2000 ? (pictures++, "") : v));
    const inTok = Math.ceil(text.length / 3) + pictures * 2500;
    const p = price(String(params.model));
    // Input may be written to the cache: count it at the cache-write price, the highest input price.
    const worst = (inTok * Math.max(p.input, p.cacheWrite) + params.max_tokens * p.output) / 1e6;
    const rows = readLedger(o.ledgerFile);
    const spent = sum(rows) + inFlight;
    if (spent + worst > o.capUsd) throw new BudgetStop(spent, spent + worst, o.capUsd, "experiment");
    const armCap = o.armCapUsd?.[ctx.arm];
    if (armCap != null) {
      const a = sum(rows, (r) => r.arm === ctx.arm) + unitInFlight;
      if (a + worst > armCap) throw new BudgetStop(a, a + worst, armCap, `arm ${ctx.arm}`);
    }
    const unitCap = o.unitCapUsd?.[ctx.arm];
    if (unitCap != null) {
      const u = sum(rows, (r) => r.arm === ctx.arm && r.unit === ctx.unit) + unitInFlight;
      if (u + worst > unitCap) throw new BudgetStop(u, u + worst, unitCap, `${ctx.arm}/${ctx.unit}`);
    }
    inFlight += worst;
    unitInFlight += worst;
    return { worst, role, asked: String(params.model), t0: Date.now(), arm: ctx.arm, unit: ctx.unit };
  };
  const after = (u: Usage | undefined, served: string | undefined, kind: string, b: ReturnType<typeof before>) => {
    inFlight = Math.max(0, inFlight - b.worst);
    unitInFlight = Math.max(0, unitInFlight - b.worst);
    const model = served && PRICES[served] ? served : b.asked; // a fallback answer is billed at the model that answered
    const row: Row = { at: new Date().toISOString(), arm: b.arm, unit: b.unit, role: b.role, asked: b.asked, served: served ?? "", in: u?.input_tokens ?? 0, out: u?.output_tokens ?? 0, cacheRead: u?.cache_read_input_tokens ?? 0, cacheWrite: u?.cache_creation_input_tokens ?? 0, usd: costOf(u ?? {}, model), ms: Date.now() - b.t0, kind };
    fs.appendFileSync(o.ledgerFile, JSON.stringify(row) + "\n");
  };
  const ORIG = Symbol.for("e1guard.original");
  const original = (target: Record<string | symbol, unknown>, name: string) => {
    const store = ((target as { [k: symbol]: Record<string, unknown> })[ORIG] ??= {});
    store[name] ??= target[name];
    return store[name];
  };
  const wrapCall = (target: Record<string, unknown>, name: string) => {
    const orig = (original(target, name) as (...a: unknown[]) => Promise<{ usage?: Usage; model?: string }>).bind(target);
    target[name] = (params: Record<string, unknown>, ...rest: unknown[]) => {
      if (params?.stream) return orig(params, ...rest);
      const b = before(params);
      let p: Promise<{ usage?: Usage; model?: string }>;
      try {
        p = orig(params, ...rest);
      } catch (e) {
        inFlight = Math.max(0, inFlight - b.worst);
        unitInFlight = Math.max(0, unitInFlight - b.worst);
        throw e;
      }
      p.then(
        (res) => after(res?.usage, res?.model, name, b),
        () => after({}, "", `${name}:refused`, b)
      );
      return p;
    };
  };
  const wrapStream = (target: Record<string, unknown>, name: string) => {
    const orig = (original(target, name) as (...a: unknown[]) => { finalMessage: () => Promise<{ usage?: Usage; model?: string }>; on?: (ev: string, fn: (e: { type?: string }) => void) => unknown }).bind(target);
    target[name] = (params: Record<string, unknown>, ...rest: unknown[]) => {
      const b = before(params);
      const s = orig(params, ...rest);
      let started = false;
      s.on?.("streamEvent", (e) => {
        if (e?.type === "message_start") started = true;
      });
      s.finalMessage().then(
        (m) => after(m.usage, m.model, name, b),
        () => (started ? after({ input_tokens: Math.ceil(JSON.stringify(params).length / 3), output_tokens: params.max_tokens as number }, b.asked, `${name}:failed`, b) : after({}, "", `${name}:refused`, b))
      );
      return s;
    };
  };
  const m = client.messages as unknown as Record<string, unknown>;
  const bm = client.beta.messages as unknown as Record<string, unknown>;
  wrapCall(m, "create");
  wrapStream(m, "stream");
  wrapCall(bm, "create");
  wrapStream(bm, "stream");
  return { spent: () => sum(readLedger(o.ledgerFile)), rows: () => readLedger(o.ledgerFile) };
}
