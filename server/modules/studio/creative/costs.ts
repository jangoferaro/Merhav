/**
 * Prices we may quote to the owner. Each line says where it came from and whether we confirmed it.
 * `checked: false` means the number came from a search snippet or a third party and must be re-read on
 * the provider's own price page before money is committed. Estimates are upper bounds, never promises.
 */
export type Price = { id: string; what: string; usd: number; per: string; source: string; checked: boolean; note?: string };

export const PRICES: Price[] = [
  { id: "img2-1024-low", what: "gpt-image-2, 1024x1024, low", usd: 0.006, per: "image", source: "OpenAI pricing, via search snippet 2026-12", checked: false },
  { id: "img2-1024-med", what: "gpt-image-2, 1024x1024, medium", usd: 0.053, per: "image", source: "OpenAI pricing, via search snippet 2026-12", checked: false },
  { id: "img2-1024-high", what: "gpt-image-2, 1024x1024, high", usd: 0.211, per: "image", source: "OpenAI pricing, via search snippet 2026-12", checked: false },
  { id: "img2-tall-low", what: "gpt-image-2, 1024x1536, low", usd: 0.005, per: "image", source: "OpenAI pricing, via search snippet 2026-12", checked: false },
  { id: "img2-tall-med", what: "gpt-image-2, 1024x1536, medium", usd: 0.041, per: "image", source: "OpenAI pricing, via search snippet 2026-12", checked: false },
  { id: "img2-tall-high", what: "gpt-image-2, 1024x1536, high", usd: 0.165, per: "image", source: "OpenAI pricing, via search snippet 2026-12", checked: false },
  { id: "tts-mini", what: "gpt-4o-mini-tts, audio out", usd: 12, per: "1M audio tokens", source: "OpenAI pricing, via search snippet 2026-12", checked: false, note: "Hebrew listed; voices tuned for English" },
  { id: "vision-mini-in", what: "gpt-5.4-mini, input", usd: 0.75, per: "1M tokens", source: "OpenAI pricing, via search snippet 2026-12", checked: false },
  { id: "vision-mini-out", what: "gpt-5.4-mini, output", usd: 4.5, per: "1M tokens", source: "OpenAI pricing, via search snippet 2026-12", checked: false },
  { id: "el-sfx", what: "ElevenLabs sound effects", usd: 0.12, per: "minute", source: "ElevenLabs API pricing page", checked: false, note: "commercial use needs a paid plan" },
  { id: "el-music", what: "ElevenLabs music", usd: 0.15, per: "minute", source: "ElevenLabs API pricing page", checked: false, note: "commercial use needs a paid plan" },
  { id: "local", what: "our engine: WebGL, Canvas, ffmpeg, ONNX models on CPU", usd: 0, per: "render", source: "runs on our server", checked: true, note: "costs server time only" },
];

export const price = (id: string) => {
  const p = PRICES.find((x) => x.id === id);
  if (!p) throw new Error(`unknown price ${id}`);
  return p;
};

export type Line = { price: string; qty: number; why: string };
export type Estimate = { lines: (Line & { usd: number })[]; usd: number; unchecked: string[] };

/** Sum a production plan. Lines whose price we have not confirmed are listed, so the ask says so. */
export function estimate(lines: Line[]): Estimate {
  const out = lines.map((l) => ({ ...l, usd: +(price(l.price).usd * l.qty).toFixed(4) }));
  return {
    lines: out,
    usd: +out.reduce((s, l) => s + l.usd, 0).toFixed(3),
    unchecked: [...new Set(lines.map((l) => l.price).filter((id) => !price(id).checked))],
  };
}
