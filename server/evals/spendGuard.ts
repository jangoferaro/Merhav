/**
 * 7D.2: a hard dollar cap for a paid eval run, retries included.
 *
 * Every model call of the process goes through the guard. Before a call, the guard adds the worst case of
 * that call (its input estimate plus its whole output allowance, which the guard itself lowers) to what
 * the ledger already holds. If the sum would pass the cap, the call is not made. After the call, the real
 * cost is appended to the ledger file at once, so a crash or a second run still counts what was spent.
 * The SDK's own retries are turned off: a retry is a new call and passes the guard like any other.
 */
import fs from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";

const ORIG = Symbol("spendGuard.original");

export class BudgetStop extends Error {
  constructor(public spent: number, public wouldBe: number, public cap: number) {
    super(`Budget stop: spent $${spent.toFixed(4)}, the next call could reach $${wouldBe.toFixed(4)}, cap $${cap}.`);
  }
}

type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };
type Usage = { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null; server_tool_use?: { web_search_requests?: number | null } | null };
export type GuardOpts = {
  capUsd: number;
  ledgerFile: string;
  price: Price;
  maxOutputTokens: number;
  minOutputTokens?: number;
  label?: string;
  /** 7D.5-D: characters per token of the input estimate (default 3; the measured Hebrew + tools figure is about 2.05). */
  charsPerToken?: number;
  /** 7D.5-D: price the input at the cache-write rate (the dearest way it can be billed) instead of the plain input rate. */
  inputAtCacheWrite?: boolean;
  /** 7D.5-D: money spent outside the model calls that counts inside the same cap (AI pictures). */
  otherSpent?: () => number;
};

export const costOf = (u: Usage, p: Price) =>
  ((u.input_tokens ?? 0) * p.input + (u.output_tokens ?? 0) * p.output + (u.cache_read_input_tokens ?? 0) * p.cacheRead + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) / 1e6 +
  (u.server_tool_use?.web_search_requests ?? 0) * 0.01;

export function ledgerSpent(file: string) {
  if (!fs.existsSync(file)) return 0;
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .reduce((s, l) => s + (JSON.parse(l) as { usd: number }).usd, 0);
}

/** Wraps the client's call methods in place. Returns a reader of the spend so far. */
export function installSpendGuard(client: Anthropic, o: GuardOpts) {
  (client as unknown as { maxRetries: number }).maxRetries = 0;
  // 7D.3: calls already on their way count at their worst case too, so parallel calls cannot pass the cap together.
  let inFlight = 0;
  const before = (params: { max_tokens?: number; [k: string]: unknown }) => {
    const asked = Math.min(params.max_tokens ?? o.maxOutputTokens, o.maxOutputTokens);
    // About 3 characters a token for the whole request (system, tools, messages): on the high side.
    // An image or a PDF is billed by its pixels/pages, not by the length of its base64 text: count each picture as
    // 2,500 tokens (a full story frame is about 1,850) and leave its bytes out of the text estimate.
    let pictures = 0;
    const text = JSON.stringify(params, (k, v) => (k === "data" && typeof v === "string" && v.length > 2000 ? (pictures++, "") : v));
    const inTok = Math.ceil(text.length / (o.charsPerToken ?? 3)) + pictures * 2500;
    const spent = ledgerSpent(o.ledgerFile) + inFlight + (o.otherSpent?.() ?? 0);
    // 7D.5: the allowance is no longer fixed. The product already sized it for the task (outputBudget); here it is
    // lowered to what the run's remaining money pays after the input, never below a useful floor.
    const inUsd = (inTok * (o.inputAtCacheWrite ? o.price.cacheWrite : o.price.input)) / 1e6;
    const affordable = Math.floor(((o.capUsd - spent - inUsd) * 1e6) / o.price.output);
    params.max_tokens = Math.min(asked, affordable);
    const worst = inUsd + (params.max_tokens * o.price.output) / 1e6;
    if (params.max_tokens < Math.min(asked, o.minOutputTokens ?? 1500)) throw new BudgetStop(spent, spent + inUsd + ((o.minOutputTokens ?? 1500) * o.price.output) / 1e6, o.capUsd);
    inFlight += worst;
    return worst;
  };
  const after = (u: Usage | undefined, kind: string, worst = 0, maxTok = 0) => {
    inFlight = Math.max(0, inFlight - worst);
    const usd = costOf(u ?? {}, o.price);
    // 7D.5: cache tokens too, and the allowance the call had, so the cost of each part can be read from the ledger.
    fs.appendFileSync(
      o.ledgerFile,
      JSON.stringify({ at: new Date().toISOString(), kind, label: o.label ?? "", usd, in: u?.input_tokens ?? 0, out: u?.output_tokens ?? 0, cacheRead: u?.cache_read_input_tokens ?? 0, cacheWrite: u?.cache_creation_input_tokens ?? 0, allowed: maxTok }) + "\n"
    );
  };
  // Installing again replaces the earlier guard (it wraps the original methods, never a wrapper).
  const original = (target: Record<string, unknown>, name: string) => {
    const store = ((target as { [ORIG]?: Record<string, unknown> })[ORIG] ??= {});
    store[name] ??= target[name];
    return store[name];
  };
  // create() keeps returning the SDK's own promise object (the SDK's stream and parse helpers call
  // create(...).withResponse() and create(...).then() on it). A streaming create is the inside of stream(): it is
  // counted there, once. parse() is not wrapped: it goes through create().
  const wrapCall = (target: Record<string, unknown>, name: string) => {
    const orig = (original(target, name) as (...a: unknown[]) => Promise<{ usage?: Usage }>).bind(target);
    target[name] = (params: Record<string, unknown>, ...rest: unknown[]) => {
      if (params?.stream) return orig(params, ...rest);
      const worst = before(params);
      let p: Promise<{ usage?: Usage }>;
      try {
        p = orig(params, ...rest);
      } catch (e) {
        inFlight = Math.max(0, inFlight - worst);
        throw e;
      }
      p.then(
        (res) => after(res?.usage, name, worst, params.max_tokens as number),
        () => (inFlight = Math.max(0, inFlight - worst)) // a refused or failed request is not billed
      );
      return p;
    };
  };
  const wrapStream = (target: Record<string, unknown>, name: string) => {
    const orig = (original(target, name) as (...a: unknown[]) => { finalMessage: () => Promise<{ usage?: Usage }>; on?: (ev: string, fn: (e: { type?: string }) => void) => unknown }).bind(target);
    target[name] = (params: Record<string, unknown>, ...rest: unknown[]) => {
      const worst = before(params);
      const s = orig(params, ...rest);
      // A stream that fails after the model started is recorded at the worst case of what it could have cost;
      // one refused before it started (no key, a 4xx, an overload) was not billed and is recorded at zero.
      let started = false;
      s.on?.("streamEvent", (e) => {
        if (e?.type === "message_start") started = true;
      });
      s.finalMessage().then(
        (m) => after(m.usage, name, worst, params.max_tokens as number),
        () =>
          started
            ? after({ input_tokens: Math.ceil(JSON.stringify(params).length / 3), output_tokens: params.max_tokens as number }, `${name}:failed`, worst, params.max_tokens as number)
            : after({}, `${name}:refused`, worst, params.max_tokens as number)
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
  return { spent: () => ledgerSpent(o.ledgerFile) };
}
