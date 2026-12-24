import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import zlib from "node:zlib";
import { at, through } from "./atWork";
import { ENV } from "./env";
import { assertAi, countAiReply } from "./plans";
import { db, now, newId } from "./db";
import { UserError } from "./errors";
import { wsText } from "./locale";
import { translate, type MessageKey, type Vars } from "../shared/i18n";
import { DEFAULT_LOCALE, type Locale } from "../shared/locale";
import { reserve, settle, release, holdUnknown, currentScope, withBudgetScope, headroom } from "./modules/economy/budget";
import { classifySend, markClient, probedFetch, withSendProbe } from "./modules/economy/sendState";
import { OUTPUT_CAPS, aheadUsd, closeInCode, fitOutput, noteConversation, stepOf, type OutputTask } from "./modules/economy/outputBudget";
import { BudgetStop } from "./evals/spendGuard";
import { route } from "./modules/economy/routing";
import { meterRow } from "./modules/economy/metering";
import { draftStore, fixHint, pictureMemory, REPEATED_NOTE } from "./modules/economy/loopSavings";

let client: Anthropic | null = null;
export function llm(): Anthropic {
  // Credentials come from ANTHROPIC_API_KEY (or an `ant auth login` profile).
  // 7D.16 M1: the same requests, through a fetch that records each attempt, so a failed call is known to have been
  // sent or not (economy/sendState.ts). Nothing in a request changes.
  if (!client) client = new Anthropic({ fetch: probedFetch });
  markClient((client as unknown as { fetch?: unknown }).fetch === probedFetch);
  return client;
}

export type MessageParam = Anthropic.Beta.BetaMessageParam;

/** Models that accept the server-side refusal fallback ("default" routing). */
const FALLBACK_MODELS = new Set(["claude-opus-5-6", "claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1", "claude-sonnet-5-5"]);

type Usage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
  /** Per attempt (API): with a refusal fallback, the declined attempt and the fallback attempt, each with its model. */
  iterations?: ({ type: string; model?: string | null } & Omit<Usage, "iterations" | "server_tool_use">)[] | null;
};

/**
 * 7D.14 T1B: the attempts a response was billed for. With a refusal fallback the API bills the declined attempt and the
 * fallback attempt, each at its own model's price; the top-level usage covers only the attempt that produced the message.
 * Without a fallback, the top-level usage is the whole call (server tool-loop iterations are already summed into it).
 */
function attempts(model: string, u: Usage): { model: string; usage: Usage }[] {
  const it = u.iterations ?? [];
  if (!it.some((e) => e.type === "fallback_message")) return [{ model, usage: u }];
  const billed = it.filter((e) => e.type === "message" || e.type === "fallback_message");
  // Web searches are reported once, at the top level: counted with the attempt that produced the message.
  return billed.map((e, i) => ({ model: e.model || model, usage: { ...e, server_tool_use: i === billed.length - 1 ? u.server_tool_use : null } }));
}

export function recordUsage(workspaceId: string, feature: string, usage: Usage, model: string = ENV.model) {
  // 7D.14 T1B: one row per billed attempt (a refusal fallback has two); otherwise one row, as before.
  for (const a of attempts(model, usage)) recordAttempt(workspaceId, feature, a.usage, a.model);
}

function recordAttempt(workspaceId: string, feature: string, usage: Usage, model: string) {
  // 7D.13 E: the same row, plus who it worked for (metering scope), its route, its cost and the cost's basis.
  const m = meterRow(feature, currentScope().task ?? "");
  db()
    .prepare(
      "INSERT INTO usage (workspace_id, feature, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches, created_at, agent_id, agent_key, channel, task, task_type, route, cost_usd, basis) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
    )
    .run(
      workspaceId,
      feature,
      model,
      usage.input_tokens ?? 0,
      usage.output_tokens ?? 0,
      usage.cache_read_input_tokens ?? 0,
      usage.cache_creation_input_tokens ?? 0,
      usage.server_tool_use?.web_search_requests ?? 0,
      now(),
      m.agent_id,
      m.agent_key,
      m.channel,
      m.task,
      m.task_type,
      m.route,
      usageCost(model, usage),
      MODEL_PRICES[model] ? "measured" : "estimated_price"
    );
}

/**
 * Approximate list price of the main model in US dollars per million tokens, for the platform's own
 * cost view (claude-opus-5-5: $4 input, $20 output, $0.20 cache read, cache write 1.25x input;
 * web search about $10 per 1,000). Change here if the model or prices change.
 */
export const PRICE = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, perSearch: 0.01, perImage: 0.05 };
/** List prices per million tokens of the models we may run (cache write about 1.25x input). */
const MODEL_PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, // the web page's designer (atelier/brain.ts)
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  // 7D.14 T1B: the refusal-fallback targets (never requested by us; billed when the API falls back to them).
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
};

export const costOf = (u: { model?: string | null; input: number; output: number; cacheRead: number; cacheWrite: number; searches: number }) => {
  const p = MODEL_PRICES[u.model ?? ""] ?? PRICE;
  return (u.input * p.input + u.output * p.output + u.cacheRead * p.cacheRead + u.cacheWrite * p.cacheWrite) / 1e6 + u.searches * PRICE.perSearch;
};

/** The list prices of a model (per million tokens), as the budget prices its calls. */
export const pricesOf = (model: string) => MODEL_PRICES[model] ?? PRICE;
/** Worst case of one call before it is made: input at the cache-write price, the whole output allowance. */
export function worstCase(model: string, inputChars: number, images: number, maxTokens: number) {
  const p = MODEL_PRICES[model] ?? PRICE;
  const inTok = Math.ceil(inputChars / 2.5) + images * 1600; // Hebrew is token-heavy: 2.5 characters a token is on the safe side
  return (inTok * p.cacheWrite + maxTokens * p.output) / 1e6;
}
const usageCost = (model: string, u: Usage): number =>
  u.iterations?.some((e) => e.type === "fallback_message") ? attempts(model, u).reduce((sum, a) => sum + attemptCost(a.model, a.usage), 0) : attemptCost(model, u);
const attemptCost = (model: string, u: Usage) =>
  costOf({ model, input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, searches: u.server_tool_use?.web_search_requests ?? 0 });

/** Characters of a conversation as the model reads them (pictures and files counted apart, not as base64). */
function walk(x: unknown, f: (b: Record<string, unknown>) => void) {
  if (Array.isArray(x)) x.forEach((y) => walk(y, f));
  else if (x && typeof x === "object") {
    f(x as Record<string, unknown>);
    for (const [k, v] of Object.entries(x)) if (k !== "source" && typeof v === "object") walk(v, f);
  }
}
export function messagesChars(m: unknown): number {
  let n = 0;
  walk(m, (b) => {
    for (const k of ["text", "content", "input", "thinking"] as const) {
      const v = b[k];
      if (typeof v === "string") n += v.length;
      else if (k === "input" && v && typeof v === "object") n += JSON.stringify(v).length;
    }
  });
  return n;
}
export function messagesImages(m: unknown): number {
  let n = 0;
  walk(m, (b) => {
    if (b.type === "image" || b.type === "document") n++;
  });
  return n;
}

/**
 * 7D.5: the output allowance of one call (see outputBudget): the task's cap, lowered to what the remaining
 * budget pays after this call's input and after what is kept for the critique and the final answer of an open
 * job. Refused (the same budget error as a refused reservation) when not even the floor fits.
 */
export function allowance(ws: string, model: string, inputChars: number, images: number, asked: number, task?: OutputTask) {
  const step = stepOf(ws);
  const t = task ?? step.task;
  const p = MODEL_PRICES[model] ?? PRICE;
  const inputUsd = worstCase(model, inputChars, images, 0);
  // 7D.5 fix: what is kept ahead is priced as it will be billed (the finish reads this conversation from the
  // cache; the critique at its measured size). This call's own worst case is still reserved in full.
  const critic = route("design_critic_judge").model;
  const ahead =
    t === "critique" || t === "final"
      ? 0
      : aheadUsd({ keep: step.reserveAhead, conversationTokens: Math.ceil(inputChars / 2.5) + images * 1600, model: MODEL_PRICES[model] ?? PRICE, critic: MODEL_PRICES[critic] ?? PRICE }).total;
  const room = headroom(ws);
  const fit = fitOutput({ task: t, askedTokens: asked, remainingUsd: room?.usd ?? null, inputUsd, outUsdPerToken: p.output / 1e6, reserveAheadUsd: ahead });
  if (!fit.ok) {
    console.warn(`budget: ${ws} ${t}: ${fit.why}`);
    throw new UserError("err.budgetLimit", undefined, 402);
  }
  return fit;
}

/**
 * A refusal of the budget (a reservation or an allowance that does not fit): never a fault of the system.
 * Spot2-1 (G1 and K1 turn 2): the hard cap of a paid run (evals/spendGuard.ts) refuses a call before it is sent with
 * its own BudgetStop. Only the product's own refusal was recognised here, so the loop took the guard's refusal for a
 * broken stream (tried again twice, refused again) and then rethrew it: no summary from the records, no status line,
 * nothing for the owner although a ready post existed. A refusal by the cap is the same thing as the product's own:
 * the money cannot pay the next step. It now ends the turn the same way (the closing written by code, no model call).
 */
export const isBudgetStop = (e: unknown) => (e instanceof UserError && e.key === "err.budgetLimit") || e instanceof BudgetStop;
const CLOSE_NOTE =
  "Budget note from the system: the money left for this task cannot pay another working step. No tool will run now. Write your closing answer to the owner: what is ready, what is a draft and what still needs doing. Never say something was done that was not.";

/**
 * Reserve the worst case, run the call, settle at the real cost (7D.4 budget control).
 * 7D.16 M1: a failed call is closed by what happened to it (economy/sendState.ts): never sent or rejected by the
 * provider: released ($0); sent with an unknown outcome: the worst case stays held (with the usage seen before the
 * break, a lower bound, when `partial` gives one) until resolved. The request must be made inside `run`, so a refused
 * reservation never lets it out.
 */
export async function budgeted<T>(ws: string, feature: string, model: string, estUsd: number, run: () => Promise<T>, usageOf: (t: T) => Usage, partial?: () => Usage | null | undefined): Promise<T> {
  const r = reserve({ ws, kind: "llm", what: feature, model, estUsd });
  if (!r.ok) {
    console.warn(`budget: ${ws} ${feature}: ${r.message}`);
    throw new UserError("err.budgetLimit", undefined, 402);
  }
  const sent = withSendProbe(run);
  let out: T;
  try {
    out = await sent.run;
  } catch (e) {
    const c = classifySend(e, sent.probe);
    if (c.outcome === "unknown") {
      let seen: number | undefined;
      try {
        const u = partial?.();
        if (u) seen = usageCost(model, u);
      } catch {
        seen = undefined;
      }
      holdUnknown(r.id, c.why, seen);
    } else release(r.id, c.why, c.outcome);
    throw e;
  }
  settle(r.id, usageCost(model, usageOf(out)), "", { measured: Boolean(MODEL_PRICES[model]), sent: "completed" });
  return out;
}

/** What the AI cost one business, by feature, over the last days. */
export function usageReport(workspaceId: string, days = 30) {
  const rows = db()
    .prepare(
      `SELECT feature, model, count(*) AS calls, sum(input_tokens) AS input, sum(output_tokens) AS output,
              sum(cache_read_tokens) AS cacheRead, sum(cache_write_tokens) AS cacheWrite, sum(web_searches) AS searches
       FROM usage WHERE workspace_id = ? AND created_at > ? GROUP BY feature, model ORDER BY feature`
    )
    .all(workspaceId, now() - days * 864e5) as { feature: string; model: string; calls: number; input: number; output: number; cacheRead: number; cacheWrite: number; searches: number }[];
  const byFeature = rows.map((r) => ({ ...r, usd: Math.round(costOf(r) * 1000) / 1000 }));
  // Images drawn from scratch (OpenAI, roughly $0.05 each at medium quality).
  const images = (
    db().prepare("SELECT count(*) AS n FROM media WHERE workspace_id = ? AND json_extract(meta, '$.generated') = 1 AND created_at > ?").get(workspaceId, now() - days * 864e5) as { n: number }
  ).n;
  const imagesUsd = Math.round(images * PRICE.perImage * 100) / 100;
  return { days, byFeature, images, imagesUsd, totalUsd: Math.round((byFeature.reduce((s, r) => s + r.usd, 0) + imagesUsd) * 100) / 100 };
}

/** Turns SDK errors into a short message that is safe to show to end users. */
export function friendlyError(err: unknown, locale: Locale = DEFAULT_LOCALE): string {
  const t = (key: MessageKey, vars?: Vars) => translate(locale, key, vars);
  if (err instanceof UserError) return t(err.key, err.vars);
  if (err instanceof Anthropic.AuthenticationError) return t("err.aiKey");
  if (err instanceof Anthropic.RateLimitError) return t("err.aiRateLimit");
  if (err instanceof Anthropic.BadRequestError) return t("err.aiRejected", { detail: err.message });
  if (err instanceof Anthropic.APIError) return t("err.aiService", { status: err.status ?? "?" });
  if (err instanceof Error && /credentials|apiKey|authToken/i.test(err.message)) return t("err.aiKey");
  return err instanceof Error ? err.message : t("err.unexpected");
}
/** The same for a person's screen or phone: a message we wrote for people, or a generic one. Never the inside text of
 * an unexpected error (database constraints, file paths, a provider's reply): that belongs in the log. */
export function errorForPerson(err: unknown, locale: Locale = DEFAULT_LOCALE): string {
  const msg = friendlyError(err, locale);
  return err instanceof Error && !(err instanceof UserError) && msg === err.message ? translate(locale, "err.unexpected") : msg;
}

/** One structured-output call: returns an object that matches the zod schema. */
export async function generateStructured<T extends z.ZodType>(opts: {
  workspaceId: string;
  feature: string;
  schema: T;
  system: string;
  prompt: string;
  /** Pictures to look at with the prompt (a critic watching frames of a film, say). */
  images?: { mime: "image/jpeg" | "image/png"; data: string }[];
  /** How hard the model thinks (default high), and its whole output allowance, thinking included (default 16000). */
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  /** Another model than the feature's own route. */
  model?: string;
  /** 7D.8: which budgeted task this call is (its output cap), when it is not the agent step's own. */
  task?: OutputTask;
  /**
   * 7D.8: the least output this call can be useful with. When the money left would cut the answer below it, the
   * call is refused as a budget stop before it is paid for (a cut structured answer is money spent on nothing).
   */
  minTokens?: number;
}): Promise<z.infer<T>> {
  assertAi(opts.workspaceId);
  at(opts.feature);
  const content = opts.images?.length
    ? [...opts.images.map((i) => ({ type: "image" as const, source: { type: "base64" as const, media_type: i.mime, data: i.data } })), { type: "text" as const, text: opts.prompt }]
    : opts.prompt;
  const r = route(opts.feature);
  const model = opts.model ?? r.model;
  const maxTokens = allowance(opts.workspaceId, model, opts.system.length + opts.prompt.length, opts.images?.length ?? 0, opts.maxTokens ?? 16000, opts.task ?? (opts.feature.startsWith("design_critic") ? "critique" : undefined)).maxTokens;
  if (opts.minTokens && maxTokens < Math.min(opts.minTokens, opts.maxTokens ?? 16000)) {
    console.warn(`budget: ${opts.workspaceId} ${opts.feature}: the money left allows ${maxTokens} output tokens, below the ${opts.minTokens} this answer needs`);
    throw new UserError("err.budgetLimit", undefined, 402);
  }
  const worst = worstCase(model, opts.system.length + opts.prompt.length, opts.images?.length ?? 0, maxTokens);
  const effort = opts.effort ?? r.effort;
  // V2 run 3: a schema the API will not compile ("grammar too large" / "too complex", a 400 that is not billed) made
  // every art critique fail. Such a schema is sent once; after that the same answer is asked for as plain JSON and
  // checked here against the same zod schema, so the caller gets exactly what it asked for or an error.
  if (!plainJson.has(opts.feature)) {
    try {
      const res = await budgeted(
        opts.workspaceId,
        opts.feature,
        model,
        worst,
        () =>
          llm().messages.parse({
            model,
            max_tokens: maxTokens,
            system: opts.system,
            messages: [{ role: "user", content }],
            output_config: { format: { ...zodOutputFormat(opts.schema), parse: (text: string) => read<T>(opts.schema, text) }, effort },
          }),
        (m) => m.usage
      );
      recordUsage(opts.workspaceId, opts.feature, res.usage, model);
      if (res.stop_reason === "refusal") throw new UserError("err.aiRefused", undefined, 422);
      if ((res.parsed_output as unknown) instanceof Unfit) {
        console.warn(`structured: ${opts.feature}: the answer did not match the schema: ${(res.parsed_output as unknown as Unfit).why}`);
        throw new UserError("err.aiInvalid", undefined, 502);
      }
      if (!res.parsed_output) throw new UserError("err.aiInvalid", undefined, 502);
      countAiReply(opts.workspaceId, opts.feature);
      return res.parsed_output as z.infer<T>;
    } catch (e) {
      if (!schemaTooComplex(e)) throw e;
      console.warn(`structured: ${opts.feature}: the API would not compile its schema; asking for plain JSON checked in code`);
      plainJson.add(opts.feature);
    }
  }
  const schemaText = JSON.stringify(z.toJSONSchema(opts.schema, { io: "input", unrepresentable: "any" }));
  const res = await budgeted(
    opts.workspaceId,
    opts.feature,
    model,
    worst + worstCase(model, schemaText.length, 0, 0),
    () =>
      llm().messages.create({
        model,
        max_tokens: maxTokens,
        system: `${opts.system}\n\nAnswer with one JSON object and nothing else (no prose, no code fence). It must match this JSON Schema exactly:\n${schemaText}`,
        messages: [{ role: "user", content }],
        output_config: { effort },
      }),
    (m) => m.usage
  );
  recordUsage(opts.workspaceId, opts.feature, res.usage, model);
  if (res.stop_reason === "refusal") throw new UserError("err.aiRefused", undefined, 422);
  const parsed = parsePlainJson(opts.schema, res.content.map((b) => (b.type === "text" ? b.text : "")).join(""));
  if (!parsed.ok) {
    console.warn(`structured: ${opts.feature}: plain JSON answer did not match the schema: ${parsed.why}`);
    throw new UserError("err.aiInvalid", undefined, 502);
  }
  countAiReply(opts.workspaceId, opts.feature);
  return parsed.value as z.infer<T>;
}

/**
 * The API holds an answer to its shape, not to our limits (a title of 40 letters, at most four ideas): those the model
 * only reads. An answer that is one letter too long used to end as "unexpected error" after a minute of waiting, with
 * what it cost not written down. What is only too much is cut to the limit, a text at the end of a word.
 */
function mend(data: unknown, issues: z.core.$ZodIssue[]) {
  let done = false;
  for (const i of issues) {
    if (i.code !== "too_big" || !i.path.length) continue;
    const at = i.path.slice(0, -1).reduce<unknown>((o, k) => (o as Record<PropertyKey, unknown> | undefined)?.[k], data) as Record<PropertyKey, unknown> | undefined;
    const key = i.path[i.path.length - 1], v = at?.[key], max = Number(i.maximum);
    if (!at || !Number.isFinite(max)) continue;
    if (typeof v === "string") at[key] = v.slice(0, max).replace(v[max] && !/\s/.test(v[max]) ? /\s+\S*$/ : /\s+$/, "");
    else if (Array.isArray(v)) at[key] = v.slice(0, max);
    else continue;
    done = true;
  }
  return done;
}
/** An answer that is not what was asked for, and why: told after what it cost has been written down. */
class Unfit {
  constructor(readonly why: string) {}
}
const read = <T extends z.ZodType>(schema: T, text: string) => {
  const r = parsePlainJson(schema, text);
  return (r.ok ? r.value : new Unfit(r.why)) as z.infer<T>;
};

/** Features whose schema the API refused to compile in this process (asked for as plain JSON from then on). */
const plainJson = new Set<string>();
export function schemaTooComplex(e: unknown): boolean {
  const status = (e as { status?: number })?.status;
  const msg = String((e as { message?: string })?.message ?? e);
  return status === 400 && /grammar is too large|too complex for compilation|simplify your tool schemas/i.test(msg);
}
/** The one JSON object in a plain answer, checked against the zod schema (a code fence or a line around it is tolerated). */
export function parsePlainJson<T extends z.ZodType>(schema: T, text: string): { ok: true; value: z.infer<T> } | { ok: false; why: string } {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return { ok: false, why: "no JSON object" };
  let data: unknown;
  try {
    data = JSON.parse(text.slice(a, b + 1));
  } catch (e) {
    return { ok: false, why: `not JSON: ${(e as Error).message}` };
  }
  let r = schema.safeParse(data);
  // A limit inside a list shows only once the list itself fits: a few rounds, each one with something to cut.
  for (let i = 0; i < 5 && !r.success && mend(data, r.error.issues); i++) r = schema.safeParse(data);
  return r.success ? { ok: true, value: r.data } : { ok: false, why: r.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
}

/**
 * RC check E01: the most a PDF can add to a request, in tokens. The provider reads each page as an image (at most about
 * 1,600 tokens) plus its text (1,500-3,000 tokens on a dense page): PDF_PAGE_TOKENS is twice that. Pages are counted
 * from the page objects, also those packed in compressed object streams; when they cannot be counted (none found, a
 * stream that does not inflate) the old bound, one token per 20 bytes, is used. Never more than that old bound.
 */
export const PDF_PAGE_TOKENS = 8000;
export function pdfPages(buf: Buffer): number | null {
  const PAGE = /\/Type\s*\/Page(?![a-zA-Z])/g;
  const raw = buf.toString("latin1");
  let pages = (raw.match(PAGE) ?? []).length;
  const objStm = /\/Type\s*\/ObjStm/g;
  let m: RegExpExecArray | null;
  while ((m = objStm.exec(raw))) {
    const start = raw.indexOf("stream", m.index);
    if (start < 0) return null;
    const body = start + 6 + (raw[start + 6] === "\r" ? 2 : 1);
    const end = raw.indexOf("endstream", body);
    if (end < 0) return null;
    try {
      pages += (zlib.inflateSync(buf.subarray(body, end)).toString("latin1").match(PAGE) ?? []).length;
    } catch {
      try {
        pages += (zlib.inflateSync(buf.subarray(body, end - 1)).toString("latin1").match(PAGE) ?? []).length;
      } catch {
        return null;
      }
    }
  }
  return pages > 0 ? pages : null;
}
export function pdfInputTokens(buf: Buffer): number {
  const byBytes = buf.length / 20;
  const pages = pdfPages(buf);
  return pages === null ? byBytes : Math.min(byBytes, pages * PDF_PAGE_TOKENS);
}

/** Extracts the plain text of a PDF so it can be stored in the business brain. */
export async function pdfToText(workspaceId: string, base64: string): Promise<string> {
  at("pdf");
  const model = route("pdf").model;
  // 7D.16 M1: the stream (which sends at once) is made inside the reservation, never before it.
  let stream: ReturnType<Anthropic["messages"]["stream"]> | undefined;
  const send = () => {
    const s = llm().messages.stream({
    model,
    max_tokens: 64000,
    output_config: { effort: "low" },
    messages: [
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } },
          {
            type: "text",
            text: "Transcribe the full text of this document as plain text, in its original language. Keep headings and table rows on their own lines. Output only the text.",
          },
        ],
      },
    ],
  });
    stream = s;
    s.on("error", () => {});
    return s.finalMessage();
  };
  // A PDF is read as page images plus text: about one token per 20 bytes of file is on the safe side. RC check E01: for
  // a large file of pictures (a 7-15 MB scanned price list or brochure) that alone passed the $3 call cap, so the file
  // was refused although it reads for well under $1. When the pages can be counted, the bound per page is used instead.
  const est = worstCase(model, 0, 0, 64000) + pdfInputTokens(Buffer.from(base64, "base64")) * pricesOf(model).cacheWrite / 1e6;
  const msg = await budgeted(workspaceId, "pdf", model, est, send, (m) => m.usage, () => stream?.currentMessage?.usage);
  recordUsage(workspaceId, "pdf", msg.usage, model);
  return msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
}

// ---------------------------------------------------------------------------
// Agent loop with client-side tools (Messages API, manual loop)
// ---------------------------------------------------------------------------

export type ToolImpl<S extends z.ZodType = z.ZodType> = {
  name: string;
  description: string;
  schema: S;
  /** JSON schema sent to the API (kept in sync with `schema`). */
  inputSchema: Anthropic.Beta.BetaTool.InputSchema;
  run: (input: z.infer<S>) => Promise<string>;
};

export type LoopEvent =
  | { type: "text"; delta: string }
  | { type: "tool"; name: string; input: unknown }
  | { type: "tool_result"; name: string; ok: boolean; preview: string }
  // The team at work, for the live view: who got a task from whom, what they are using, what they returned.
  | { type: "agent_start"; agentId: string; parentId: string; name: string; task: string }
  | { type: "agent_tool"; agentId: string; tool: string }
  | { type: "agent_done"; agentId: string; ok: boolean; preview: string };

/** Each agent turn is a budget task (a turn started inside another one, a delegation, counts in the outer). */
export async function runToolLoop(opts: Parameters<typeof runToolLoopInner>[0]): ReturnType<typeof runToolLoopInner> {
  if (currentScope().task) return runToolLoopInner(opts);
  return withBudgetScope({ task: `t_${newId()}` }, () => runToolLoopInner(opts));
}

/**
 * 7D.14 T3: the system prompt in two blocks, so its stable part is cached on its own. With CACHE_SPLIT=1 and a
 * systemTail given, the request's system is [stable part + cache breakpoint, tail]: tools and the stable part form a
 * prefix every conversation of this agent on this channel shares (render order tools → system → messages), while what
 * changes (today's date, the customer's details, the owner's open items) comes after the breakpoint. The top-level
 * automatic breakpoint still caches the growing conversation (2 of the 4 breakpoints). Without the flag the request is
 * byte-identical to before (the two parts joined as one string). CACHE_SPLIT_TTL=1h asks the 1-hour cache for the
 * stable part (2x write instead of 1.25x; pays off only for quiet agents, see docs/agents-audit/7d14/T3).
 */
export const cacheSplitOn = () => process.env.CACHE_SPLIT === "1";
export function systemParam(system: string, tail?: string): string | Anthropic.Beta.BetaTextBlockParam[] {
  if (tail === undefined) return system;
  if (!cacheSplitOn()) return [system, tail].filter(Boolean).join("\n\n");
  const ttl = process.env.CACHE_SPLIT_TTL === "1h" ? ({ type: "ephemeral", ttl: "1h" } as const) : ({ type: "ephemeral" } as const);
  return [{ type: "text", text: system, cache_control: ttl }, ...(tail ? [{ type: "text" as const, text: tail }] : [])];
}

async function runToolLoopInner(opts: {
  workspaceId: string;
  feature: string;
  system: string;
  /** 7D.14 T3: the part of the system prompt that changes between requests (see systemParam). */
  systemTail?: string;
  history: MessageParam[];
  tools: ToolImpl[];
  webSearch?: boolean;
  maxIterations?: number;
  /** Override the main model (e.g. a cheaper one for customer replies). */
  model?: string;
  /**
   * Send only the final answer's text, not what the model writes between tool calls ("let me check..."),
   * which a customer should never see. The text arrives as one delta when the turn ends.
   */
  finalTextOnly?: boolean;
  /** How much one step of this loop may write (default: what the current step of the business is, usually a chat). */
  outputTask?: OutputTask;
  /** Thinking effort for this loop (default ENV.chatEffort); live phone calls use "low" for speed. */
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  onEvent?: (e: LoopEvent) => void;
  /** Read after every step: true ends the conversation there, with nothing to sum up (what was done is on record elsewhere). */
  enough?: (/** How long the conversation is by now, as it was billed last. */ tokens?: number) => boolean;
  /** After every answer, before what it asks for is done: how long it was, and how much of that was thought (tokens). */
  onAnswer?: (said: { all: number; thought: number }) => void;
  /** Said to the model after what its tools answered, at every step: when everything it asked for is done and paid. */
  note?: () => string;
  /**
   * Work that must not end with one answer that grew too long: what it had asked for to the end is done, the piece it broke
   * off in is not kept, and the conversation goes on with these words (`done`: how much was done). Twice at most.
   */
  onCut?: (done: number) => string;
  /** The tools and the system prompt are kept in the cache on their own, for a conversation that starts again (stages). */
  keepSystem?: boolean;
  /** Called before any tool of a reply runs when that reply holds web search results (text from strangers). */
  onWebResults?: () => void;
  /**
   * 7D.5-D: short conversations with a shared work state. After each step key() is read; when it changes, the
   * conversation starts again from the history and the request, with card() added to the request, and only the
   * tools tools(key) names are offered (null: every tool). The whole transcript is still returned in appended.
   */
  stages?: {
    /** `tokens`: how large the conversation is by now, as the last answer measured it. */
    key: (tokens?: number) => string;
    card: () => Promise<string>;
    tools: (key: string) => string[] | null;
    drafts?: () => import("./modules/economy/loopSavings").Draft[];
    /** Close-out: when the turn stops before the model summed up (step cap, cut, money), the owner's summary written by code from the records ("" when there is nothing to say). */
    summary?: (stopped: "cap" | "cut" | "budget") => string | Promise<string>;
  };
}): Promise<{ appended: MessageParam[]; text: string; restarts?: { stage: string; atStep: number; cardChars: number; tools: number }[]; /** what stopped it, when it was not the end of an answer: its money, its number of steps, or an answer cut off before it did anything */ stopped?: "cut" | "cap" | "budget"; /** the stop note is a summary from the records (the caller adds no second status line) */ summarized?: boolean }> {
  const messages = [...opts.history];
  const appended: MessageParam[] = [];
  const push = (m: MessageParam) => {
    messages.push(m);
    appended.push(m);
  };
  const defsOf = (ts: ToolImpl[]) => {
    const d: Anthropic.Beta.BetaToolUnion[] = ts.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema,
      eager_input_streaming: true,
    }));
    if (opts.webSearch) d.push({ type: "web_search_20260318", name: "web_search", max_uses: 5 });
    return d;
  };
  let tools = opts.tools;
  const toolDefs = defsOf(tools);

  // 7D.5 fix: the input a call reads, for its worst case. Characters alone missed the tool definitions and the
  // thinking carried in the history (the first call of the stopped run read 19,952 tokens, estimated at 3,873),
  // so a reservation could be below what a cache miss would bill. Now the tool definitions are counted, and once a
  // call was billed its measured input and output are the floor of the next one, plus what was added since.
  const toolChars = JSON.stringify(toolDefs).length;
  const system = opts.keepSystem ? [{ type: "text" as const, text: opts.system, cache_control: { type: "ephemeral" as const } }] : systemParam(opts.system, opts.systemTail);
  const systemChars = opts.system.length + (opts.systemTail ? opts.systemTail.length + 2 : 0);
  let stageKey = opts.stages?.key() ?? "";
  const restarts: { stage: string; atStep: number; cardChars: number; tools: number }[] = [];
  // 7D.5-D: refused inputs are kept as drafts (a fix re-sends only the failing fields); a picture already shown is not sent again.
  let drafts = draftStore();
  for (const d of opts.stages?.drafts?.() ?? []) drafts.put(d);
  // 7D.6: a turn that starts inside a job already in production or fixing (the owner resumes after a stop) gets
  // the job card and the stage's tools, as a restart does; before, it started with neither and the saved work
  // (concept, method, pieces, the refused layer document) was not in front of the designer.
  if (opts.stages && stageKey) {
    const names = opts.stages.tools(stageKey);
    if (names) {
      tools = opts.tools.filter((t) => names.includes(t.name));
      const card = await opts.stages.card();
      const req = messages.at(-1);
      if (card && req && req.role === "user") {
        const reqContent = typeof req.content === "string" ? [{ type: "text" as const, text: req.content }] : [...((req.content as unknown[]) ?? [])];
        // T11: a card with see marks (TAMAR_GUIDANCE=apply only) has them resolved here too; a card without is sent as before.
        const seenCard = /⟦see:/.test(card) ? await cardPictures(opts.workspaceId, card, messages) : null;
        messages[messages.length - 1] = { role: "user", content: [...reqContent, { type: "text", text: seenCard ? seenCard.text : card }, ...(seenCard?.images ?? [])] as Exclude<MessageParam["content"], undefined> } as MessageParam;
        restarts.push({ stage: stageKey, atStep: 0, cardChars: card.length, tools: tools.length });
      }
    }
  }
  let pictures = pictureMemory();
  pictures.learn(messages);
  let seen: { tokens: number; chars: number; images: number } | null = null;
  let finalText = "";
  let retries = 0;
  const max = opts.maxIterations ?? 12;
  // 7B F24: how the turn ended, so a turn that stopped before its action is never left looking done.
  let ended: "answer" | "cut" | "cap" | "budget" = "cap";
  // 7D.5 fix: when the money left cannot pay another working step, the turn does not die with an error: it asks
  // the model for its closing answer (a final step, nothing kept ahead, no tool runs); if even that cannot be
  // paid, it ends with a written note. A refusal is never retried as if it were a broken stream.
  let closing = false;
  // 7D.8: the closing message written by code from the job's records, when the work's module has one.
  let codeClose: string | null = null;
  const onBudgetStop = async (e: unknown, i: number): Promise<"close" | "end"> => {
    if (!isBudgetStop(e) || i === 0) throw e;
    if (closing) return "end";
    codeClose = await closeInCode(opts.workspaceId).catch((err) => {
      console.error("code close:", (err as Error).message);
      return null;
    });
    if (codeClose) return "end";
    // Spot2-1: a turn whose work has records (a design turn) ends with the summary written by code from them, never with
    // one more model call that the money left may not pay either.
    if (opts.stages?.summary && (await Promise.resolve(opts.stages.summary("budget")).catch(() => ""))) return "end";
    closing = true;
    const last = messages.at(-1);
    if (last?.role === "user" && Array.isArray(last.content)) (last.content as unknown[]).push({ type: "text", text: CLOSE_NOTE });
    return "close";
  };
  let summarized = false;
  // RC check E01: one step of this turn made again with the larger allowance after it was cut at the chat cap.
  let widened = false;
  let widen = false;
  let cuts = 0;
  const endNote = async (key: "ai.cutNote" | "ai.capNote" | "ai.budgetNote", status: "FAILED" | "PARTIAL_SUCCESS", reason: string) => {
    // Close-out (final acceptance, he r-11877e51 turn 2): a design turn that stopped gets the whole summary from the
    // records (made, delivered and in which state, missing, what to do now), not "I could not sum up, see the activity
    // list". Written by code, no model call. Any other turn keeps its note.
    const stop = key === "ai.capNote" ? "cap" : key === "ai.cutNote" ? "cut" : "budget";
    const fromRecords = opts.stages?.summary ? await Promise.resolve(opts.stages.summary(stop)).catch((e) => (console.error("stop summary:", (e as Error).message), "")) : "";
    if (fromRecords) summarized = true;
    // A customer (finalTextOnly) gets the short version: no talk of activity lists.
    const note = fromRecords ? `\n\n${fromRecords}` : `\n\n${wsText(opts.workspaceId, opts.finalTextOnly && key === "ai.capNote" ? "ai.capNoteCustomer" : key)}`;
    opts.onEvent?.({ type: "text", delta: note });
    // Spot2-1: the closing of a stopped turn is the code's, from the records: the model's last words were written in the
    // middle of the work ("Now the story."), not as an answer, and are not the owner's closing message.
    finalText = fromRecords ? fromRecords : finalText + note;
    try {
      const { recordAction } = await import("./actionResults");
      recordAction({ workspaceId: opts.workspaceId, kind: "agent.turn", status, failure: status === "FAILED" ? "temporary" : "partial", reason, recovery: "the owner can ask again or say 'continue'", needsHuman: true });
    } catch (e) {
      console.error("turn record:", (e as Error).message);
    }
  };
  // 7D.5: a turn that stops on an error still hands back what it did (the error carries the messages so far), so
  // the transcript and its cost are kept, not lost with the turn.
  try {
    for (let i = 0; i < max; i++) {
      const model = opts.model ?? route(opts.feature).model;
      const rawChars = systemChars + toolChars + messagesChars(messages);
      const rawImages = messagesImages(messages);
      const byChars = Math.ceil(rawChars / 2.5) + rawImages * 1600;
      const byUsage = seen ? seen.tokens + Math.ceil(Math.max(0, rawChars - seen.chars) / 2.5) + Math.max(0, rawImages - seen.images) * 1600 : 0;
      // In token terms (2.5 characters a token, as worstCase reads them); pictures are already inside.
      const inChars = Math.max(byChars, byUsage) * 2.5;
      const inImages = 0;
      let maxTokens: number;
      // RC check E01: which allowance this step got, so a step cut off at the chat cap can be made once more (below).
      let cutAtChatCap = false;
      try {
        const fit = allowance(opts.workspaceId, model, inChars, inImages, opts.outputTask === "page" ? OUTPUT_CAPS.page : 32000, closing ? "final" : widen ? "long" : opts.outputTask);
        maxTokens = fit.maxTokens;
        cutAtChatCap = !closing && !widen && fit.ok && fit.limitedBy === "task" && (opts.outputTask ?? stepOf(opts.workspaceId).task) === "chat";
      } catch (e) {
        if ((await onBudgetStop(e, i)) === "end") {
          ended = "budget";
          break;
        }
        i--;
        continue;
      }
      // 7D.16 M1: the stream sends as soon as it is made: it is made inside the reservation (budgeted), never before.
      // The request is the same object, built the same way.
      let stream: ReturnType<Anthropic["beta"]["messages"]["stream"]> | undefined;
      const send = () => {
        const s = llm().beta.messages.stream({
          model,
          max_tokens: maxTokens,
          system,
          messages,
          tools: toolDefs.length ? toolDefs : undefined,
          output_config: { effort: opts.effort ?? ENV.chatEffort },
          cache_control: { type: "ephemeral" },
          ...(FALLBACK_MODELS.has(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
        });
        stream = s;
        if (!opts.finalTextOnly) s.on("text", (delta) => opts.onEvent?.({ type: "text", delta }));
        // The web is searched inside the answer itself, for as long as that takes: told when it begins, like every other tool.
        if (opts.webSearch) s.on("streamEvent", (e) => void (e.type === "content_block_start" && e.content_block.type === "server_tool_use" && opts.onEvent?.({ type: "tool", name: "web_search", input: {} })));
        // finalMessage() below rejects with the same error; this listener only stops an unhandled 'error' event.
        s.on("error", () => {});
        return s.finalMessage();
      };

      let message: Anthropic.Beta.BetaMessage;
      try {
        message = await budgeted(opts.workspaceId, opts.feature, model, worstCase(model, inChars, inImages, maxTokens), send, (m) => m.usage, () => stream?.currentMessage?.usage);
        retries = 0;
      } catch (err) {
        if (isBudgetStop(err)) {
          if ((await onBudgetStop(err, i)) === "end") {
            ended = "budget";
            break;
          }
          i--;
          continue;
        }
        // Unparseable streamed tool input: re-issue the turn. SDK errors (API, auth, connection) are rethrown.
        if (err instanceof Anthropic.AnthropicError || retries++ >= 2) throw err;
        i--;
        continue;
      }
      recordUsage(opts.workspaceId, opts.feature, message.usage, model);
      opts.onAnswer?.({ all: message.usage.output_tokens ?? 0, thought: message.usage.output_tokens_details?.thinking_tokens ?? 0 });
      // RC check E01: an answer cut off at the chat cap (16,000 tokens, thinking included; production allowed 32,000) is
      // not kept: a long document written in the owner's chat ended mid-text with no note. The same step is made once
      // more with the larger allowance (still lowered to what the money left pays). Once a turn; the cut try is paid.
      if (message.stop_reason === "max_tokens" && cutAtChatCap && !widened) {
        widened = widen = true;
        i--;
        continue;
      }
      widen = false;
      {
        const u = message.usage;
        const read = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
        const next = [...messages, { role: "assistant" as const, content: message.content }];
        seen = { tokens: read + (u.output_tokens ?? 0), chars: systemChars + toolChars + messagesChars(next), images: messagesImages(next) };
        noteConversation(opts.workspaceId, seen.tokens);
      }
      if (message.content.some((b) => b.type === "web_search_tool_result")) opts.onWebResults?.();

      const text = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      if (text) finalText = text;
      const isLast =
        message.stop_reason === "end_turn" || message.stop_reason === "max_tokens" || message.stop_reason === "refusal" || !message.content.some((b) => b.type === "tool_use");
      // The answer is usually in the last message; when the model answered first and then used a tool
      // (e.g. to record the request), the answer is the latest text it wrote.
      if (opts.finalTextOnly && isLast && finalText) opts.onEvent?.({ type: "text", delta: finalText });

      if (message.stop_reason === "refusal") {
        push({ role: "assistant", content: message.content });
        const note = `\n\n${wsText(opts.workspaceId, "ai.refusalNote")}`;
        opts.onEvent?.({ type: "text", delta: note });
        finalText += note;
        ended = "answer";
        break;
      }
      if (message.stop_reason === "pause_turn") {
        push({ role: "assistant", content: message.content });
        continue;
      }
      const cut = message.stop_reason === "max_tokens" && !closing && !!opts.onCut && cuts++ < 2;
      const content = cut ? message.content.slice(0, -1) : message.content;
      const toolUses = content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (closing) {
        // The closing step: whatever tool it still asked for is not run (and not left unanswered in the history).
        push({ role: "assistant", content: message.content.filter((b) => b.type !== "tool_use") });
        if (opts.finalTextOnly && !isLast && finalText) opts.onEvent?.({ type: "text", delta: finalText });
        ended = text ? "answer" : "budget";
        break;
      }
      if (cut && !toolUses.length) {
        if (opts.enough?.(seen?.tokens)) {
          ended = "answer";
          break;
        }
        const asked = messages.at(-1)!;
        messages[messages.length - 1] = { role: "user", content: [...(typeof asked.content === "string" ? [{ type: "text" as const, text: asked.content }] : (asked.content as unknown[])), { type: "text", text: opts.onCut!(0) }] } as MessageParam;
        seen = null;
        continue;
      }
      if (toolUses.length === 0 || message.stop_reason === "end_turn") {
        push({ role: "assistant", content: message.content });
        ended = "answer";
        break;
      }
      if (message.stop_reason === "max_tokens" && !cut) {
        // A tool input cut off by max_tokens must not run.
        push({ role: "assistant", content: message.content.filter((b) => b.type !== "tool_use") });
        ended = "cut";
        break;
      }

      push({ role: "assistant", content });
      const results: Anthropic.Beta.BetaContentBlockParam[] = await Promise.all(
        toolUses.map(async (use) => {
          const impl = tools.find((t) => t.name === use.name);
          opts.onEvent?.({ type: "tool", name: use.name, input: use.input });
          if (!impl) {
            const known = opts.tools.some((t) => t.name === use.name);
            return { type: "tool_result" as const, tool_use_id: use.id, is_error: true, content: known ? `Not available at this stage (${stageKey}). Tools here: ${tools.map((t) => t.name).join(", ")}.` : "Unknown tool" };
          }
          const fixed = drafts.resolve(use.name, use.input);
          if ("error" in fixed) return { type: "tool_result" as const, tool_use_id: use.id, is_error: true, content: fixed.error };
          const parsed = impl.schema.safeParse(fixed.input);
          if (!parsed.success) {
            const id = drafts.keep(use.name, fixed.input);
            return {
              type: "tool_result" as const,
              tool_use_id: use.id,
              is_error: true,
              content: `Invalid input: ${parsed.error.message}${id ? fixHint(use.name, id) : ""}`,
            };
          }
          try {
            const raw = await impl.run(parsed.data);
            // A tool may mark pictures for the model to SEE (its own render, the owner's photo): real image blocks.
            const { resolveSeen } = await import("./modules/visual/see");
            const seenNow = await resolveSeen(opts.workspaceId, raw);
            const { send: images, repeated } = pictures.filter(seenNow.images, seenNow.keys);
            let out = repeated ? `${seenNow.text}\n${REPEATED_NOTE(repeated)}` : seenNow.text;
            // A tool that checked the input and refused it ("Not accepted", "Not rendered ... not valid") keeps it as a draft too.
            if (/^Not (accepted|rendered \(no round used\): the document is not valid)/.test(out)) {
              const id = drafts.keep(use.name, fixed.input);
              if (id) out += fixHint(use.name, id);
            }
            if ("notes" in fixed && fixed.notes?.length) out += `\n(Read as a fix: ${fixed.notes.join("; ")}.)`;
            opts.onEvent?.({ type: "tool_result", name: use.name, ok: true, preview: out.slice(0, 200) });
            if (images.length) return { type: "tool_result" as const, tool_use_id: use.id, content: [{ type: "text" as const, text: out.slice(0, 60000) || "(picture)" }, ...images] };
            return { type: "tool_result" as const, tool_use_id: use.id, content: out.slice(0, 60000) };
          } catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            opts.onEvent?.({ type: "tool_result", name: use.name, ok: false, preview: msg });
            return { type: "tool_result" as const, tool_use_id: use.id, is_error: true, content: msg };
          } finally {
            through();
          }
        })
      );
      if (cut) results.push({ type: "text", text: opts.onCut!(toolUses.length) });
      const note = opts.note?.();
      if (note) results.push({ type: "text", text: note });
      push({ role: "user", content: results });
      if (opts.enough?.(seen?.tokens)) {
        ended = "answer";
        break;
      }
      if (opts.stages) {
        const k = opts.stages.key(seen?.tokens);
        if (k !== stageKey) {
          stageKey = k;
          // The tool definitions stay as they were: they open the cached prefix (tools → system → messages), and
          // rewriting them would re-bill the whole prefix ($0.06-0.08, measured sizes) to save cents of reads.
          // The stage limits which tools RUN; a tool outside it answers with the stage's list.
          const names = opts.stages.tools(k);
          tools = names ? opts.tools.filter((t) => names.includes(t.name)) : opts.tools;
          // Close-out: a stage with no tool list of its own ("open": the job was delivered and none is open) gives every
          // tool back WITHOUT starting the conversation again: there is no job card to start from, and what was just
          // delivered (finish_ad_job's answer) must stay in front of the model for the rest of the owner's request.
          if (!names) continue;
          const card = await opts.stages.card();
          const req = opts.history.at(-1);
          const reqContent = typeof req?.content === "string" ? [{ type: "text" as const, text: req.content }] : [...((req?.content as unknown[]) ?? [])];
          messages.length = 0;
          // A card may mark a picture to SEE (the design profession's fix card, behind TAMAR_GUIDANCE): resolved like
          // a tool's marks; a card without marks is sent exactly as before.
          // T11: a picture already in the request (the owner's photo in a direct chat) is not sent again.
          const seenCard = /⟦see:/.test(card) ? await cardPictures(opts.workspaceId, card, [...opts.history.slice(0, -1), { role: "user", content: reqContent }]) : null;
          messages.push(...opts.history.slice(0, -1), { role: "user", content: [...reqContent, { type: "text", text: seenCard ? seenCard.text : card }, ...(seenCard?.images ?? [])] as Exclude<MessageParam["content"], undefined> } as MessageParam);
          // A new conversation: its measured size, its pictures and its drafts start again.
          seen = null;
          pictures = pictureMemory();
          pictures.learn(messages);
          drafts = draftStore();
          for (const d of opts.stages.drafts?.() ?? []) drafts.put(d);
          restarts.push({ stage: k, atStep: i + 1, cardChars: card.length, tools: tools.length });
        }
      }
    }
  } catch (e) {
    if (e && typeof e === "object") (e as { appended?: MessageParam[] }).appended = appended;
    throw e;
  }
  if (ended === "cut") await endNote("ai.cutNote", "FAILED", "the answer was cut off before its action ran; the action was not done");
  else if (ended === "budget" && codeClose) {
    // Spot2-1: with the turn's records (a design turn), the closing is the whole request's summary from them (every
    // format asked: made, critiqued, delivered, where the file is), not only the job the money stopped.
    const fromRecords = opts.stages?.summary ? await Promise.resolve(opts.stages.summary("budget")).catch((e) => (console.error("stop summary:", (e as Error).message), "")) : "";
    if (fromRecords) summarized = true;
    const note = `\n\n${fromRecords || codeClose}`;
    opts.onEvent?.({ type: "text", delta: note });
    finalText = fromRecords ? fromRecords : finalText + note;
    try {
      const { recordAction } = await import("./actionResults");
      recordAction({ workspaceId: opts.workspaceId, kind: "agent.turn", status: "PARTIAL_SUCCESS", failure: "partial", reason: "the job's money ran out; the system closed the job from its records (no model call)", recovery: "the owner can approve, reject or ask for a fix", needsHuman: true });
    } catch (e) {
      console.error("turn record:", (e as Error).message);
    }
  } else if (ended === "budget") await endNote("ai.budgetNote", "PARTIAL_SUCCESS", "the money left for the turn could not pay another step; it closed with what was done");
  else if (ended === "cap") await endNote("ai.capNote", "PARTIAL_SUCCESS", "the turn stopped at its step limit after actions ran, before they were summed up");
  return { appended, text: finalText, ...(restarts.length ? { restarts } : {}), ...(closing ? { stopped: "budget" as const } : ended === "answer" ? {} : { stopped: ended }), ...(summarized ? { summarized } : {}) };
}

/**
 * T11: the pictures a job card marks (design profession, TAMAR_GUIDANCE=apply only), minus any file already in the
 * messages the card joins (the same file is never sent twice in a conversation; pictureMemory decides by its bytes).
 */
async function cardPictures(ws: string | undefined, card: string, before: unknown) {
  const r = await (await import("./modules/visual/see")).resolveSeen(ws, card);
  const mem = pictureMemory();
  mem.learn(before);
  const { send } = mem.filter(r.images, r.keys);
  return { text: r.text, images: send };
}
