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
export type GuardOpts = { capUsd: number; ledgerFile: string; price: Price; maxOutputTokens: number; label?: string };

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
    params.max_tokens = Math.min(params.max_tokens ?? o.maxOutputTokens, o.maxOutputTokens);
    // About 3 characters a token for the whole request (system, tools, messages): on the high side.
    const inTok = Math.ceil(JSON.stringify(params).length / 3);
    const worst = (inTok * o.price.input + params.max_tokens * o.price.output) / 1e6;
    const spent = ledgerSpent(o.ledgerFile) + inFlight;
    if (spent + worst > o.capUsd) throw new BudgetStop(spent, spent + worst, o.capUsd);
    inFlight += worst;
    return worst;
  };
  const after = (u: Usage | undefined, kind: string, worst = 0) => {
    inFlight = Math.max(0, inFlight - worst);
    const usd = costOf(u ?? {}, o.price);
    fs.appendFileSync(o.ledgerFile, JSON.stringify({ at: new Date().toISOString(), kind, label: o.label ?? "", usd, in: u?.input_tokens ?? 0, out: u?.output_tokens ?? 0 }) + "\n");
  };
  // Installing again replaces the earlier guard (it wraps the original methods, never a wrapper).
  const original = (target: Record<string, unknown>, name: string) => {
    const store = ((target as { [ORIG]?: Record<string, unknown> })[ORIG] ??= {});
    store[name] ??= target[name];
    return store[name];
  };
  const wrapCall = (target: Record<string, unknown>, name: string) => {
    const orig = (original(target, name) as (...a: unknown[]) => Promise<{ usage?: Usage }>).bind(target);
    target[name] = async (params: Record<string, unknown>, ...rest: unknown[]) => {
      const worst = before(params);
      let res: { usage?: Usage };
      try {
        res = await orig(params, ...rest);
      } catch (e) {
        inFlight = Math.max(0, inFlight - worst); // a refused or failed request is not billed
        throw e;
      }
      after(res?.usage, name, worst);
      return res;
    };
  };
  const wrapStream = (target: Record<string, unknown>, name: string) => {
    const orig = (original(target, name) as (...a: unknown[]) => { finalMessage: () => Promise<{ usage?: Usage }> }).bind(target);
    target[name] = (params: Record<string, unknown>, ...rest: unknown[]) => {
      const worst = before(params);
      const s = orig(params, ...rest);
      // A stream that fails mid-way is recorded at the worst case of what it could have cost.
      s.finalMessage().then(
        (m) => after(m.usage, name, worst),
        () => after({ input_tokens: Math.ceil(JSON.stringify(params).length / 3), output_tokens: params.max_tokens as number }, `${name}:failed`, worst)
      );
      return s;
    };
  };
  const m = client.messages as unknown as Record<string, unknown>;
  const bm = client.beta.messages as unknown as Record<string, unknown>;
  wrapCall(m, "create");
  wrapCall(m, "parse");
  wrapStream(m, "stream");
  wrapCall(bm, "create");
  wrapStream(bm, "stream");
  return { spent: () => ledgerSpent(o.ledgerFile) };
}
