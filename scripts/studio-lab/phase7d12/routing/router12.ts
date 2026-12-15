/**
 * 7D.12: the routing switch of 7D.11 (phase7d11/routing/router.ts, frozen and left untouched) with the billing rules
 * corrected against the official pages (prices.ts):
 *  - cache: Opus 5.5 / Sonnet 5.5 hits at 0.05x (was 0.1x); OpenAI cached tokens are part of prompt_tokens and billed at
 *    the cached column (were billed in full); Anthropic 5-minute writes 1.25x.
 *  - long prompts: Haiku 5.5 over 100K and OpenAI over 272K pay the long rates.
 *  - pictures: tokens from each picture's real size and each provider's formula (was a flat 1,600); OpenAI is asked for
 *    detail "high" (on the GPT-5.6 line "auto" means "original", up to 30,000 patches, unbounded cost).
 *  - fairness of the OpenAI translation: the product's effort is sent as reasoning_effort (gpt-5.4-mini defaults to
 *    "none", i.e. no reasoning, while every Claude call thinks); json_schema strict when the schema allows it (Claude's
 *    structured output is constrained; strict:false is only best effort).
 *  - worst case at 2.5 characters a token (the product's own rule for Hebrew), not 3.5.
 *  - dry runs can count simulated spend (simulateSpend), so the hard cap is proven without money.
 * Same contract as the 7D.11 router: same inputs for every candidate, routed per kind, hard cap checked before a call.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { kindOf, toOpenAI, type Kind } from "../../phase7d11/routing/router";
import { priceOf, usdOf, imageTokens, imageSize, type Usage } from "./prices";

export { kindOf, type Kind };
export class CapExceeded extends Error {}
type Sch = Record<string, unknown> & { properties?: Record<string, unknown> };
type Block = { type: string; text?: string; source?: { type: string; media_type: string; data: string } };
export type Params = { model: string; max_tokens: number; system?: string | { text: string }[]; messages: { role: string; content: string | Block[] }[]; output_config?: { effort?: string; format?: { schema?: Sch } } };

/** OpenAI strict json_schema needs every object closed (additionalProperties false) with every property required. */
export function strictOk(s: unknown): boolean {
  if (!s || typeof s !== "object") return true;
  const o = s as Record<string, unknown>;
  if (o.type === "object" || o.properties) {
    const props = Object.keys((o.properties as object) ?? {});
    const req = new Set((o.required as string[]) ?? []);
    if (o.additionalProperties !== false || props.some((p) => !req.has(p))) return false;
  }
  return Object.values(o).every((v) => (Array.isArray(v) ? v.every(strictOk) : v && typeof v === "object" ? strictOk(v) : true));
}

/** The 7D.11 translation plus detail "high", strict schema when allowed, and the product's effort as reasoning_effort. */
export function toOpenAI12(p: Params, id: string) {
  const c = priceOf(id);
  const body = toOpenAI(p as never, c.model) as ReturnType<typeof toOpenAI> & { reasoning_effort?: string };
  for (const m of body.messages)
    if (Array.isArray(m.content))
      for (const b of m.content as { type: string; image_url?: { url: string; detail?: string } }[]) if (b.type === "image_url" && b.image_url) b.image_url.detail = "high";
  const schema = p.output_config?.format?.schema;
  if (schema && "response_format" in body) (body.response_format as { json_schema: { strict: boolean } }).json_schema.strict = strictOk(schema);
  const want = p.output_config?.effort ?? "medium"; // Opus 5.5's own default when the product sets none
  body.reasoning_effort = c.efforts.includes(want) ? want : "medium";
  return body;
}

/** Tokens a request will read, on the safe side: 2.5 characters a token, pictures by their real size. */
export function inputTokens12(p: Params, provider: "anthropic" | "openai") {
  let chars = typeof p.system === "string" ? p.system.length : JSON.stringify(p.system ?? "").length;
  let img = 0;
  for (const m of p.messages) {
    if (typeof m.content === "string") chars += m.content.length;
    else
      for (const b of m.content) {
        if (b.type === "image" && b.source) {
          const s = imageSize(b.source.data);
          img += s ? imageTokens(provider, s.w, s.h) : provider === "anthropic" ? 4784 : 3000; // unknown size: the provider's maximum
        } else chars += (b.text ?? "").length;
      }
  }
  chars += JSON.stringify(p.output_config?.format?.schema ?? "").length;
  return Math.ceil(chars / 2.5) + img;
}

export type LedgerLine = { kind: Kind; candidate: string; model: string; in: number; out: number; cached: number; usd: number; worst: number; dry: boolean; tag?: string };
export type RouterCfg = {
  assign: Partial<Record<Kind, string>>;
  fallback: string;
  capUsd: number;
  dry: boolean;
  /** Dry runs only: put the priced simulated usage in the ledger, so the cap acts as it would with money. */
  simulateSpend?: boolean;
  ledger: LedgerLine[];
  tag?: string;
  requests?: { kind: string; candidate: string; body: unknown }[];
  answers?: { kind: string; candidate: string; text: string }[];
  /** Another reading of the call's kind (the non-studio harness routes by task, not by schema). */
  kindOf?: (p: Params) => Kind;
};

/** Installed once per client; switch candidates by changing cfg.assign / cfg.fallback / cfg.tag. */
export function installRouter12(client: Anthropic, o: RouterCfg) {
  const t = client.messages as unknown as { create: (p: Params) => Promise<{ content: { type: string; text: string }[]; usage: Record<string, number>; model?: string }> };
  const inner = t.create.bind(client.messages);
  const spent = () => o.ledger.reduce((s, l) => s + l.usd, 0);
  t.create = async (p: Params) => {
    const kind = (o.kindOf ?? ((x: Params) => kindOf(x.output_config?.format?.schema)))(p);
    const id = o.assign[kind] ?? o.fallback;
    const c = priceOf(id);
    const inTok = inputTokens12(p, c.provider);
    // Worst case: every input token at the dearest input rate (an Anthropic cache write), the whole output allowance.
    const worst = usdOf(id, c.provider === "anthropic" ? { cache_creation_input_tokens: inTok, output_tokens: Math.min(p.max_tokens, c.maxOut) } : { input_tokens: inTok, output_tokens: Math.min(p.max_tokens, c.maxOut) });
    if (spent() + worst > o.capUsd) throw new CapExceeded(`cap $${o.capUsd}: spent $${spent().toFixed(4)}, this ${kind} call by ${id} could cost up to $${worst.toFixed(4)}`);
    let res: Awaited<ReturnType<typeof inner>>;
    if (c.provider === "openai") {
      const body = toOpenAI12(p, id);
      o.requests?.push({
        kind,
        candidate: id,
        body: { ...body, messages: body.messages.map((m) => ({ ...m, content: typeof m.content === "string" ? `${m.content.length} chars` : (m.content as { type: string; image_url?: { detail?: string } }[]).map((x) => (x.image_url ? `image_url(${x.image_url.detail})` : x.type)) })) },
      });
      if (o.dry) res = await inner({ ...p, model: c.model });
      else {
        const key = process.env.OPENAI_API_KEY;
        if (!key) throw new Error("OPENAI_API_KEY is not set: OpenAI candidates cannot run");
        const r = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
        const j = (await r.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens: number; completion_tokens: number; prompt_tokens_details?: { cached_tokens?: number } }; error?: { message: string } };
        if (!r.ok || !j.choices?.[0]?.message?.content) throw new Error(`OpenAI ${c.model}: ${r.status} ${j.error?.message ?? "no answer"}`);
        const cached = j.usage?.prompt_tokens_details?.cached_tokens ?? 0;
        res = { content: [{ type: "text", text: j.choices[0].message.content }], usage: { input_tokens: (j.usage?.prompt_tokens ?? 0) - cached, output_tokens: j.usage?.completion_tokens ?? 0, cache_read_input_tokens: cached, cache_creation_input_tokens: 0 }, model: c.model };
        Object.assign(res, { id: "openai", type: "message", role: "assistant", stop_reason: "end_turn" });
      }
    } else res = await inner({ ...p, model: c.model });
    const u = res.usage as Usage;
    const usd = usdOf(id, u);
    o.answers?.push({ kind, candidate: id, text: res.content.map((b) => b.text ?? "").join("") });
    o.ledger.push({ kind, candidate: id, model: c.model, in: u.input_tokens ?? 0, out: u.output_tokens ?? 0, cached: u.cache_read_input_tokens ?? 0, usd: o.dry && !o.simulateSpend ? 0 : usd, worst, dry: o.dry, tag: o.tag });
    return res;
  };
}
