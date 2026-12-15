/**
 * 7D.11 part 6: the model-routing experiment's switch. It sits where the product's model client sends a call, so
 * every candidate gets the product's own prompts, schemas and pictures (same inputs, nothing rewritten): only the
 * model that answers changes. Which candidate answers is chosen per kind of call (plan, concepts, produce, fix,
 * blind, judge), read from the call's own output schema. Claude candidates keep the product's request and change
 * the model id; OpenAI candidates get the same request translated to Chat Completions (system, the same pictures as
 * data URLs, the same JSON schema). Its own ledger, with each candidate's list price, and a hard cap that refuses a
 * call before it is sent when its worst case would pass the cap. Dry: no network; the scripted model answers and
 * the translated request is still built (and kept), so the translation is checked for free.
 */
import type Anthropic from "@anthropic-ai/sdk";

export type Candidate = { id: string; provider: "anthropic" | "openai"; model: string; inUsd: number; outUsd: number; priceSource: string };
/** List prices per million tokens. Claude: the product's price table. OpenAI: OpenAI's pricing page as quoted by price trackers (2026-12), to be checked again on the page itself before a paid run. */
export const CANDIDATES: Candidate[] = [
  { id: "opus", provider: "anthropic", model: "claude-opus-5-5", inUsd: 4, outUsd: 20, priceSource: "product price table" },
  { id: "sonnet", provider: "anthropic", model: "claude-sonnet-5-5", inUsd: 2, outUsd: 10, priceSource: "product price table" },
  { id: "haiku", provider: "anthropic", model: "claude-haiku-5-5", inUsd: 0.1, outUsd: 0.5, priceSource: "product price table (prompts up to 100K tokens)" },
  { id: "luna", provider: "openai", model: "gpt-6-luna", inUsd: 0.1, outUsd: 0.5, priceSource: "trackers quoting OpenAI pricing, 2026-12" },
  { id: "sol", provider: "openai", model: "gpt-6-sol", inUsd: 2, outUsd: 10, priceSource: "trackers quoting OpenAI pricing, 2026-12" },
  { id: "mini", provider: "openai", model: "gpt-5.4-mini", inUsd: 0.75, outUsd: 4.5, priceSource: "search snippet of OpenAI pricing, 2026-12 (unchecked)" },
];
export const byId = (id: string) => {
  const c = CANDIDATES.find((x) => x.id === id);
  if (!c) throw new Error(`unknown candidate ${id}`);
  return c;
};

export type Kind = "plan" | "concepts" | "produce" | "fix" | "judge" | "blind" | "other";
type Sch = { properties?: Record<string, unknown> };
/** The kind of call, from the output schema it asks for (the same reading as the scripted dry-run model). */
export function kindOf(schema: Sch | undefined): Kind {
  const p = schema?.properties ?? {};
  if ("team_question" in p) return "plan";
  if ("concepts" in p) return "concepts";
  if ("doc_json" in p && "decision" in p) return "produce";
  if ("changes_json" in p) return "fix";
  if ("verdict" in p) return "judge";
  if ("firstImpression" in p) return "blind";
  return "other";
}

type Block = { type: string; text?: string; source?: { type: string; media_type: string; data: string } };
type Params = { model: string; max_tokens: number; system?: string | { text: string }[]; messages: { role: string; content: string | Block[] }[]; output_config?: { format?: { schema?: Sch } } };

/** The same request for an OpenAI model: Chat Completions with the same system, pictures, text and JSON schema. */
export function toOpenAI(p: Params, model: string) {
  const system = typeof p.system === "string" ? p.system : (p.system ?? []).map((s) => s.text).join("\n\n");
  const user = p.messages.map((m) =>
    typeof m.content === "string"
      ? { role: m.role, content: m.content }
      : { role: m.role, content: m.content.map((b) => (b.type === "image" && b.source ? { type: "image_url", image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } } : { type: "text", text: b.text ?? "" })) }
  );
  const schema = p.output_config?.format?.schema;
  return {
    model,
    messages: [{ role: "system", content: system }, ...user],
    max_completion_tokens: p.max_tokens,
    ...(schema ? { response_format: { type: "json_schema", json_schema: { name: "answer", schema, strict: false } } } : {}),
  };
}

/** Tokens a request will read, roughly (3.5 characters a token; a picture about 1,600). */
export function inputTokens(p: Params) {
  let chars = typeof p.system === "string" ? p.system.length : JSON.stringify(p.system ?? "").length;
  let images = 0;
  for (const m of p.messages) {
    if (typeof m.content === "string") chars += m.content.length;
    else for (const b of m.content) b.type === "image" ? images++ : (chars += (b.text ?? "").length);
  }
  chars += JSON.stringify(p.output_config?.format?.schema ?? "").length;
  return Math.ceil(chars / 3.5) + images * 1600;
}

export type LedgerLine = { kind: Kind; candidate: string; model: string; in: number; out: number; usd: number; dry: boolean };
export class CapExceeded extends Error {}

export function installRouter(client: Anthropic, o: { assign: Partial<Record<Kind, string>>; fallback: string; capUsd: number; dry: boolean; ledger: LedgerLine[]; requests?: { kind: Kind; candidate: string; body: unknown }[]; answers?: { kind: Kind; candidate: string; text: string }[] }) {
  const t = client.messages as unknown as { create: (p: Params) => Promise<{ content: { type: string; text: string }[]; usage: Record<string, number>; model?: string }> };
  const inner = t.create.bind(client.messages);
  const spent = () => o.ledger.reduce((s, l) => s + l.usd, 0);
  t.create = async (p: Params) => {
    const kind = kindOf(p.output_config?.format?.schema);
    const c = byId(o.assign[kind] ?? o.fallback);
    const worst = (inputTokens(p) * c.inUsd + p.max_tokens * c.outUsd) / 1e6;
    if (spent() + worst > o.capUsd) throw new CapExceeded(`cap $${o.capUsd}: spent $${spent().toFixed(4)}, this ${kind} call by ${c.id} could cost up to $${worst.toFixed(4)}`);
    let res: Awaited<ReturnType<typeof inner>>;
    if (c.provider === "openai") {
      const body = toOpenAI(p, c.model);
      o.requests?.push({ kind, candidate: c.id, body: { ...body, messages: body.messages.map((m) => ({ ...m, content: typeof m.content === "string" ? `${m.content.length} chars` : (m.content as { type: string }[]).map((x) => x.type) })) } });
      if (o.dry) res = await inner({ ...p, model: c.model });
      else {
        const key = process.env.OPENAI_API_KEY;
        if (!key) throw new Error("OPENAI_API_KEY is not set: OpenAI candidates cannot run");
        const r = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
        const j = (await r.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens: number; completion_tokens: number }; error?: { message: string } };
        if (!r.ok || !j.choices?.[0]?.message?.content) throw new Error(`OpenAI ${c.model}: ${r.status} ${j.error?.message ?? "no answer"}`);
        res = { content: [{ type: "text", text: j.choices[0].message.content }], usage: { input_tokens: j.usage?.prompt_tokens ?? 0, output_tokens: j.usage?.completion_tokens ?? 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, model: c.model };
        Object.assign(res, { id: "openai", type: "message", role: "assistant", stop_reason: "end_turn" });
      }
    } else res = await inner({ ...p, model: c.model });
    const u = res.usage;
    const usd = ((u.input_tokens ?? 0) * c.inUsd + (u.output_tokens ?? 0) * c.outUsd + (u.cache_creation_input_tokens ?? 0) * c.inUsd * 1.25 + (u.cache_read_input_tokens ?? 0) * c.inUsd * 0.1) / 1e6;
    o.answers?.push({ kind, candidate: c.id, text: res.content.map((b) => b.text ?? "").join("") });
    o.ledger.push({ kind, candidate: c.id, model: c.model, in: u.input_tokens ?? 0, out: u.output_tokens ?? 0, usd: o.dry ? 0 : usd, dry: o.dry });
    return res;
  };
}
