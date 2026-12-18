/**
 * 7D.12: model prices and billing rules for the routing experiment, each number with the page it was read from
 * (read 2026-12-15). "official" = stated on the page; "derived" = computed from official rules here.
 * Replaces the 7D.11 router's price notes (it is frozen; its numbers were right, its cache, image and long-prompt
 * rules were not: see docs/agents-audit/7d12/routing/PRICES.md).
 */
const A_PRICING = "https://platform.claude.com/docs/en/about-claude/pricing";
const A_VISION = "https://platform.claude.com/docs/en/build-with-claude/vision";
const O = (m: string) => `https://developers.openai.com/api/docs/models/${m}`;
const O_PRICING = "https://developers.openai.com/api/docs/pricing";
const O_VISION = "https://developers.openai.com/api/docs/guides/images-vision";

export type Price = {
  id: string;
  provider: "anthropic" | "openai";
  model: string;
  /** USD per 1M tokens, standard tier, short prompts. */
  inUsd: number;
  outUsd: number;
  /** Cache hit price per 1M. Anthropic: 0.05x on Opus 5.5 / Sonnet 5.5, 0.1x on Haiku 5.5. OpenAI: the cached-input column. */
  cachedInUsd: number;
  /** Anthropic 5-minute cache write per 1M (1.25x input). OpenAI: no write charge (caching is automatic). */
  cacheWriteUsd: number;
  /** A prompt longer than this (all its input tokens) pays the long rates. */
  longOver?: number;
  long?: { inUsd: number; outUsd: number; cachedInUsd: number; cacheWriteUsd: number };
  contextIn: number;
  maxOut: number;
  /** Effort values the model takes (Claude output_config.effort; OpenAI reasoning_effort) and the default. */
  efforts: string[];
  defaultEffort: string;
  sources: string[];
};

export const PRICES: Price[] = [
  { id: "opus", provider: "anthropic", model: "claude-opus-5-5", inUsd: 4, outUsd: 20, cachedInUsd: 0.2, cacheWriteUsd: 5, contextIn: 1_000_000, maxOut: 128_000, efforts: ["low", "medium", "high", "xhigh", "max"], defaultEffort: "medium", sources: [A_PRICING] },
  { id: "sonnet", provider: "anthropic", model: "claude-sonnet-5-5", inUsd: 2, outUsd: 10, cachedInUsd: 0.1, cacheWriteUsd: 2.5, contextIn: 1_000_000, maxOut: 128_000, efforts: ["low", "medium", "high", "xhigh", "max"], defaultEffort: "high", sources: [A_PRICING] },
  { id: "haiku", provider: "anthropic", model: "claude-haiku-5-5", inUsd: 0.1, outUsd: 0.5, cachedInUsd: 0.01, cacheWriteUsd: 0.125, longOver: 100_000, long: { inUsd: 0.5, outUsd: 2.5, cachedInUsd: 0.05, cacheWriteUsd: 0.625 }, contextIn: 1_000_000, maxOut: 128_000, efforts: ["low", "medium", "high", "xhigh", "max"], defaultEffort: "medium", sources: [A_PRICING] },
  { id: "luna", provider: "openai", model: "gpt-6-luna", inUsd: 0.1, outUsd: 0.5, cachedInUsd: 0.01, cacheWriteUsd: 0, longOver: 272_000, long: { inUsd: 0.2, outUsd: 0.75, cachedInUsd: 0.02, cacheWriteUsd: 0 }, contextIn: 922_000, maxOut: 128_000, efforts: ["none", "low", "medium", "high", "xhigh", "max"], defaultEffort: "medium", sources: [O("gpt-6-luna"), O_PRICING] },
  { id: "sol", provider: "openai", model: "gpt-6-sol", inUsd: 2, outUsd: 10, cachedInUsd: 0.2, cacheWriteUsd: 0, longOver: 272_000, long: { inUsd: 4, outUsd: 15, cachedInUsd: 0.4, cacheWriteUsd: 0 }, contextIn: 272_000, maxOut: 128_000, efforts: ["none", "low", "medium", "high", "xhigh"], defaultEffort: "medium", sources: [O_PRICING] },
  { id: "mini", provider: "openai", model: "gpt-5.4-mini", inUsd: 0.75, outUsd: 4.5, cachedInUsd: 0.075, cacheWriteUsd: 0, contextIn: 272_000, maxOut: 128_000, efforts: ["none", "low", "medium", "high", "xhigh"], defaultEffort: "none", sources: [O("gpt-5.4-mini"), O_PRICING] },
];
export const priceOf = (id: string) => {
  const p = PRICES.find((x) => x.id === id || x.model === id);
  if (!p) throw new Error(`no price for ${id}`);
  return p;
};

/** Usage in the Anthropic shape. For OpenAI, input_tokens is the UNCACHED part (prompt_tokens - cached_tokens). */
export type Usage = { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };
/** Dollars of one call (derived: official rates x tokens; the long rates when the whole prompt passes the threshold). */
export function usdOf(id: string, u: Usage) {
  const p = priceOf(id);
  const prompt = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  const r = p.longOver && p.long && prompt > p.longOver ? p.long : p;
  return ((u.input_tokens ?? 0) * r.inUsd + (u.output_tokens ?? 0) * r.outUsd + (u.cache_read_input_tokens ?? 0) * r.cachedInUsd + (u.cache_creation_input_tokens ?? 0) * r.cacheWriteUsd) / 1e6;
}

/**
 * Image input tokens (derived from the official formulas).
 *  Claude 4.7 and later (high-resolution tier): ceil(w/28) x ceil(h/28), after an aspect-kept resize to fit 2576 px
 *  on the long side and 4,784 tokens ({A_VISION}).
 *  OpenAI patch models at detail "high": fit 2048 x 2048, then 32 px patches, budget 2,500 patches, x1.2 ({O_VISION};
 *  gpt-5.4-mini listed; gpt-6-luna is not on the page, so the gpt-5.6-luna row is used: same budget and 1.2).
 *  The router asks OpenAI for detail "high": on the GPT-5.6 line "auto" means "original" (up to 30,000 patches).
 */
export function imageTokens(provider: "anthropic" | "openai", w: number, h: number) {
  if (provider === "anthropic") {
    let s = Math.min(1, 2576 / Math.max(w, h));
    const t = (k: number) => Math.ceil((w * k) / 28) * Math.ceil((h * k) / 28);
    while (t(s) > 4784) s *= 0.99;
    return t(s);
  }
  let s = Math.min(1, 2048 / Math.max(w, h));
  const n = (k: number) => Math.ceil((w * k) / 32) * Math.ceil((h * k) / 32);
  while (n(s) > 2500) s *= 0.99;
  return Math.ceil(n(s) * 1.2);
}
export const IMAGE_SOURCES = { anthropic: A_VISION, openai: O_VISION };

/** Width and height from a PNG or JPEG in base64 (no decoder; null when the header is not found). */
export function imageSize(b64: string): { w: number; h: number } | null {
  const buf = Buffer.from(b64.slice(0, 200_000), "base64");
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return null;
      const m = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}
