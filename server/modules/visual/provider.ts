/**
 * 7D.4 AI pictures as raw material: one interface for making a new picture or editing one, whatever the
 * provider. The agent describes a SHOT (what, where, camera, light, palette, material, mood, free areas for
 * type); we turn it into the provider's request, ask for money first (spend.ts), store the result with its
 * prompt, model and cost, and never let the model write text or logos (those are set by our compositor).
 *
 * OpenAI facts used here are from its official SDK and docs (docs/agents-audit/7d4/openai-image-api.md, checked
 * again on developers.openai.com on 2026-12-15): edits take up to 16 images and a same-size PNG mask (transparent =
 * may change; the mask is guidance, not exact); gpt-image-2.5 and 2.6 (Sunburst, Flare) take custom sizes in
 * multiples of 16, 1:3..3:1, 655,360..8,294,400 pixels; input_fidelity exists only for the gpt-image-1 family;
 * 2.5/2.6 take `complexity` (low|medium|high, default high; low suits focused edits such as a background).
 * gpt-image-2 retires on 2027-02-10 (replacements: gpt-image-2.6-sunburst / -flare). Prices (standard, per 1M
 * tokens, verified for 2.6): image in $8, image out $30, text in $5. Output tokens per image come from OpenAI's
 * own calculator formula (it reproduces the 5,488 tokens measured in 6C for gpt-image-2 high 1024x1536 exactly).
 * Equal token prices do NOT mean equal price per image: 2.6 uses different token counts per quality.
 */
import * as B from "../economy/budget";
import { classifyFetchError, type SendOutcome } from "../economy/sendState";
import { z } from "zod";
import { getAsset, listAssets, putAsset, type AssetMeta } from "./assets";
import { reserve, settle } from "./spend";
import { continuityImageProvider } from "../continuity/images";

// ---- what can be asked for ---------------------------------------------------------------------

/** The 18 kinds of picture, each with how a professional would brief it. */
export const KINDS = {
  product: "Commercial product photograph: the product is the hero, true to its real shape, material and colour, styled set, controlled studio or location light, crisp detail.",
  food: "Food photograph for a top restaurant or magazine: appetising texture, steam or gloss where real, natural props, directional window or controlled light, shallow focus.",
  lifestyle: "Lifestyle photograph: real people in a real moment, unposed, believable place, natural light, documentary feeling.",
  architecture: "Architectural / interior photograph: straight verticals, considered perspective, true materials, balanced daylight and practical lights.",
  fashion: "Fashion editorial photograph: strong styling and pose, intentional light, editorial cropping.",
  conceptual: "Conceptual photograph: one clear visual idea or metaphor, staged, surprising but readable at a glance.",
  still_life: "Still-life photograph: a small arrangement of objects, careful composition and negative space, painterly light.",
  macro: "Macro photograph: extreme close-up revealing texture and detail invisible to the eye, very shallow focus.",
  cinematic: "Cinematic still: a frame from a film, anamorphic feeling, motivated light, colour graded, a story implied.",
  art_illustration: "Fine-art illustration: a distinctive hand, considered palette, texture of the medium visible.",
  editorial_illustration: "Editorial illustration for a magazine: a clever visual idea, flat or textured shapes, limited palette.",
  hand_illustration: "Hand-made illustration: pencil, ink, gouache or crayon, with the marks and paper of the medium.",
  texture: "Material texture filling the whole frame edge to edge, like a swatch: no object, no horizon, rich surface detail.",
  background: "Background / environment plate: an empty set or place with depth and light, room left for a subject to be placed later.",
  collage: "Collage material: cut-paper, photographic fragments and print textures arranged with intent.",
  isolated_object: "One object alone on a plain seamless backdrop of one flat colour, evenly lit, crisp edges, soft natural shadow, for cutting out.",
  concept_art: "Concept art: a world, a mood and a scale, painterly, atmospheric perspective.",
  surreal: "Surreal image: an impossible but photographic scene, one rule of reality broken on purpose, everything else believable.",
} as const;
export type Kind = keyof typeof KINDS;

export const FORMATS = { post: [1080, 1080], portrait: [1080, 1350], story: [1080, 1920], landscape: [1600, 900], square_hd: [2048, 2048] } as const;

export const ShotSpec = z.object({
  kind: z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]),
  subject: z.string().min(3).max(600),
  environment: z.string().max(400).optional(),
  angle: z.enum(["eye_level", "low", "high", "overhead", "dutch", "worm", "three_quarter", "profile"]).optional(),
  distance: z.enum(["extreme_close", "close", "medium", "wide", "extreme_wide"]).optional(),
  lens: z.string().max(60).optional(), // "85mm f/1.8", "24mm tilt-shift", "macro 100mm"
  lighting: z.string().max(300).optional(),
  palette: z.array(z.string().max(40)).max(6).optional(),
  materiality: z.string().max(200).optional(),
  depthOfField: z.enum(["deep", "medium", "shallow", "very_shallow"]).optional(),
  mood: z.string().max(200).optional(),
  composition: z.string().max(300).optional(),
  /** Where our type will go: kept calm and empty. */
  textFree: z.array(z.object({ zone: z.enum(["top", "bottom", "left", "right", "center", "top_left", "top_right", "bottom_left", "bottom_right"]), share: z.number().min(5).max(70) })).max(3).optional(),
  format: z.enum(Object.keys(FORMATS) as [keyof typeof FORMATS, ...(keyof typeof FORMATS)[]]).default("portrait"),
  brand: z.object({ colors: z.array(z.string().max(20)).max(6).optional(), avoid: z.array(z.string().max(80)).max(10).optional(), notes: z.string().max(300).optional() }).optional(),
  transparent: z.boolean().default(false),
  quality: z.enum(["low", "medium", "high"]).default("high"),
});
export type ShotSpecT = z.infer<typeof ShotSpec>;

const ANGLE: Record<string, string> = { eye_level: "eye-level camera", low: "low angle looking up", high: "high angle looking down", overhead: "straight overhead (flat lay)", dutch: "tilted dutch angle", worm: "worm's-eye view from the ground", three_quarter: "three-quarter view", profile: "side profile" };
const DIST: Record<string, string> = { extreme_close: "extreme close-up", close: "close-up", medium: "medium shot", wide: "wide shot", extreme_wide: "extreme wide establishing shot" };
const DOF: Record<string, string> = { deep: "everything in focus", medium: "moderate depth of field", shallow: "shallow depth of field, background softly out of focus", very_shallow: "very shallow depth of field, only a sliver in focus" };

export function buildPrompt(s: ShotSpecT): string {
  const parts = [
    KINDS[s.kind],
    `Subject: ${s.subject}.`,
    s.environment && `Setting: ${s.environment}.`,
    [s.angle && ANGLE[s.angle], s.distance && DIST[s.distance], s.lens && `shot on ${s.lens}`].filter(Boolean).join(", ") && `Camera: ${[s.angle && ANGLE[s.angle], s.distance && DIST[s.distance], s.lens && `shot on ${s.lens}`].filter(Boolean).join(", ")}.`,
    s.lighting && `Light: ${s.lighting}.`,
    s.depthOfField && `Focus: ${DOF[s.depthOfField]}.`,
    s.palette?.length && `Palette: ${s.palette.join(", ")}.`,
    s.materiality && `Materials: ${s.materiality}.`,
    s.mood && `Mood: ${s.mood}.`,
    s.composition && `Composition: ${s.composition}.`,
    s.textFree?.length && `Leave ${s.textFree.map((z) => `the ${z.zone.replace("_", " ")} ${z.share}% of the frame`).join(" and ")} calm and uncluttered (type will be placed there later); nothing important there.`,
    s.brand?.colors?.length && `Let the brand colours ${s.brand.colors.join(", ")} appear naturally in the scene, never as a filter.`,
    s.brand?.notes && `Brand: ${s.brand.notes}.`,
    s.brand?.avoid?.length && `Avoid: ${s.brand.avoid.join(", ")}.`,
    s.transparent && "Transparent background around the subject.",
    "No text, no letters, no numbers, no logos, no watermarks, no signage, no frames.",
  ];
  return parts.filter(Boolean).join("\n");
}

// ---- sizes and money ---------------------------------------------------------------------------

const CUSTOM_SIZES = /^gpt-image-2\.[56]-/; // documented custom sizes (multiples of 16, 1:3..3:1, 655,360..8,294,400 px)
/** The image models this code knows. The customer default stays gpt-image-2 until it is changed on purpose (OPENAI_IMAGE_MODEL). */
export const IMAGE_MODELS = ["gpt-image-2", "gpt-image-2.5-sunburst", "gpt-image-2.5-flare", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"] as const;
const family = (model: string): "gpt-image-2" | "gpt-image-2.5" | "gpt-image-2.6" => (/^gpt-image-2\.6-/.test(model) ? "gpt-image-2.6" : /^gpt-image-2\.5-/.test(model) ? "gpt-image-2.5" : "gpt-image-2");
export const takesComplexity = (model: string) => /^gpt-image-2\.[56]-/.test(model);

/** A documented custom size near w x h: multiples of 16, long side <= 2560, at least 655,360 pixels. */
export function customSize(w: number, h: number) {
  let k = Math.min(1, 2560 / Math.max(w, h));
  if (w * k * h * k < 655_360) k = Math.sqrt(655_360 / (w * h)) * 1.02;
  const r16 = (v: number) => Math.max(16, Math.round(v / 16) * 16);
  return `${r16(w * k)}x${r16(h * k)}`;
}

/** The size to ask the model for, and the final size we resize/crop to. */
export function sizeFor(format: keyof typeof FORMATS, model: string) {
  const [W, H] = FORMATS[format];
  if (CUSTOM_SIZES.test(model)) {
    // The exact ratio in sides that are both multiples of 16, as close to the final size as allowed.
    const gcd = (x: number, y: number): number => (y ? gcd(y, x % y) : x);
    const g = gcd(W, H), a = W / g, b = H / g;
    const unit = (16 / gcd(a, 16)) * (16 / gcd(b, 16)) / gcd(16 / gcd(a, 16), 16 / gcd(b, 16));
    let k = Math.max(1, Math.round(W / (a * unit)));
    while (Math.max(a, b) * unit * k > 2560 && k > 1) k--;
    let w = a * unit * k, h = b * unit * k;
    if (w % 16 || h % 16 || Math.max(w, h) > 2560 || Math.max(w / h, h / w) > 3) {
      const r16 = (v: number) => Math.max(16, Math.round(v / 16) * 16);
      const s2 = Math.min(1, 2560 / Math.max(W, H));
      w = r16(W * s2);
      h = r16(H * s2);
    }
    return { request: `${w}x${h}`, final: { w: W, h: H } };
  }
  const ratio = W / H;
  return { request: ratio > 1.2 ? "1536x1024" : ratio < 0.83 ? "1024x1536" : "1024x1024", final: { w: W, h: H } };
}

/**
 * Output tokens for one picture: OpenAI's published calculator (developers.openai.com image-generation guide,
 * GptImageTokenCalculator, read 2026-12-15). Checked: gpt-image-2 high 1024x1536 gives 5,488, as measured in 6C.
 */
const BASE = { "gpt-image-2": { low: 16, medium: 48, high: 96 }, "gpt-image-2.5": { low: 16, medium: 24, high: 48 }, "gpt-image-2.6": { low: 16, medium: 24, high: 48 } } as const;
const SIX_FACTOR = { low: 4.2, medium: 3.3, high: 1 } as const;
export function outputTokens(model: string, w: number, h: number, quality: "low" | "medium" | "high") {
  const fam = family(model);
  const o = BASE[fam][quality];
  const s = o / (Math.max(w, h) / Math.min(w, h));
  const c = Math.floor(s);
  const d = s - c === 0.5 ? c + (c % 2) : Math.round(s);
  const f = (w >= h ? o : d) * (w >= h ? d : o);
  const p = Math.ceil((f * (2e6 + w * h)) / 4e6);
  return fam === "gpt-image-2.6" ? Math.ceil(p * SIX_FACTOR[quality]) : p;
}
/** Image input tokens per input picture: 1,536 measured for gpt-image-2 (high fidelity) in 6C; not yet measured for 2.5/2.6, so a wider guess. */
const IN_PER_IMAGE = { "gpt-image-2": 1600, "gpt-image-2.5": 2500, "gpt-image-2.6": 2500 } as const;
type Prices = { textIn: number; imageIn: number; out: number };
const prices = (): Prices => {
  try {
    const o = JSON.parse(process.env.OPENAI_IMAGE_PRICES ?? "null");
    if (o && o.out > 0) return o;
  } catch {
    /* fall through */
  }
  return { textIn: 5, imageIn: 8, out: 30 }; // USD per million tokens, standard tier: verified for gpt-image-2.6 on 2026-12-15
};

/** Worst-case cost of one call (what must be approved), and how it was worked out. */
export function estimate(s: { quality: "low" | "medium" | "high"; size: string; inputImages?: number; promptChars?: number; model?: string }) {
  const [w, h] = s.size.split("x").map(Number);
  const model = s.model ?? imageModel();
  const out = Math.ceil(outputTokens(model, w, h, s.quality) * 1.25); // +25% margin
  const imgIn = (s.inputImages ?? 0) * IN_PER_IMAGE[family(model)];
  const textIn = Math.ceil((s.promptChars ?? 2000) / 3);
  const p = prices();
  const usd = (out * p.out + imgIn * p.imageIn + textIn * p.textIn) / 1e6;
  return { usd: Math.round(usd * 10000) / 10000, outTokens: out, inTokens: imgIn + textIn, basis: `${model}: OpenAI's token calculator +25%, input pictures ${family(model) === "gpt-image-2" ? "as measured" : "estimated"}, prices $${p.imageIn}/$${p.out}/$${p.textIn} per 1M` };
}

/** Free check (no picture is made): does this account have the model? GET /v1/models/{id}. */
export async function modelAvailable(model: string): Promise<{ ok: boolean; status: number; detail: string }> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return { ok: false, status: 0, detail: "OPENAI_API_KEY is not set on this server" };
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  try {
    const res = await fetch(`${base}/models/${encodeURIComponent(model)}`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
    const j = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
    return { ok: res.ok && j.id === model, status: res.status, detail: res.ok ? `available (${j.id})` : (j.error?.message ?? `HTTP ${res.status}`).slice(0, 200) };
  } catch (e) {
    return { ok: false, status: 0, detail: (e as Error).message.slice(0, 200) };
  }
}

// ---- providers ---------------------------------------------------------------------------------

export type GenRequest = { prompt: string; size: string; quality: string; transparent: boolean; model: string; complexity?: "low" | "medium" | "high" };
export type EditRequest = GenRequest & { images: { data: Buffer; mime: string }[]; mask?: Buffer; fidelity?: "high" | "low" };
export type ProviderResult = { png: Buffer; usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { image_tokens?: number; text_tokens?: number } } };
export interface ImageProvider {
  name: string;
  generate(r: GenRequest): Promise<ProviderResult>;
  edit(r: EditRequest): Promise<ProviderResult>;
}

/**
 * 7D.16 M1: `sent` says what happened to the request (economy/sendState.ts): not_sent (no key, never connected),
 * rejected (answered with an HTTP error: nothing generated, not billed), unknown (sent, outcome unknown).
 */
export class ProviderError extends Error {
  constructor(
    public kind: "no_key" | "no_access" | "refused" | "bad_request" | "failed",
    message: string,
    public sent: SendOutcome = kind === "no_key" ? "not_sent" : kind === "failed" ? "unknown" : "rejected"
  ) {
    super(message);
  }
}

export const openAI: ImageProvider = {
  name: "openai",
  async generate(r) {
    return call("/images/generations", JSON.stringify({ model: r.model, prompt: r.prompt, size: r.size, quality: r.quality, n: 1, ...(r.transparent ? { background: "transparent", output_format: "png" } : {}), ...(r.complexity && takesComplexity(r.model) ? { complexity: r.complexity } : {}) }), { "content-type": "application/json" });
  },
  async edit(r) {
    const f = new FormData();
    f.set("model", r.model);
    f.set("prompt", r.prompt);
    f.set("size", r.size);
    f.set("quality", r.quality);
    f.set("n", "1");
    if (r.transparent) {
      f.set("background", "transparent");
      f.set("output_format", "png");
    }
    if (r.fidelity && /^gpt-image-1/.test(r.model)) f.set("input_fidelity", r.fidelity); // documented only for the gpt-image-1 family
    if (r.complexity && takesComplexity(r.model)) f.set("complexity", r.complexity);
    r.images.slice(0, 16).forEach((im, i) => f.append("image[]", new Blob([new Uint8Array(im.data)], { type: im.mime }), `image${i}.${im.mime.split("/")[1]}`));
    if (r.mask) f.set("mask", new Blob([new Uint8Array(r.mask)], { type: "image/png" }), "mask.png");
    return call("/images/edits", f, {});
  },
};

async function call(route: string, body: string | FormData, headers: Record<string, string>): Promise<ProviderResult> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new ProviderError("no_key", "OPENAI_API_KEY is not set on this server");
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  let res: Response;
  try {
    res = await fetch(`${base}${route}`, { method: "POST", headers: { authorization: `Bearer ${key}`, ...headers }, body, signal: AbortSignal.timeout(240_000) });
  } catch (e) {
    throw new ProviderError("failed", `request failed: ${(e as Error).message}`.slice(0, 300), classifyFetchError(e));
  }
  const data = (await res.json().catch(() => ({}))) as { data?: { b64_json?: string }[]; usage?: ProviderResult["usage"]; error?: { message?: string; code?: string } };
  if (!res.ok || !data.data?.[0]?.b64_json) {
    const msg = (data.error?.message ?? `HTTP ${res.status}`).slice(0, 300);
    if (res.status === 403 || data.error?.code === "model_not_found") throw new ProviderError("no_access", `this account has no access to the model: ${msg}`);
    if (data.error?.code === "moderation_blocked" || data.error?.code === "content_policy_violation") throw new ProviderError("refused", msg);
    if (res.status === 400) throw new ProviderError("bad_request", msg);
    // An HTTP error status: the service refused, nothing was made. A 200 without a picture may have been billed.
    throw new ProviderError("failed", msg, res.ok ? "unknown" : "rejected");
  }
  return { png: Buffer.from(data.data[0].b64_json, "base64"), usage: data.usage };
}

// Service continuity: from gpt-image-2's shutdown date (2027-02-10) a request for it goes out with
// OPENAI_IMAGE_SUCCESSOR_MODEL, or is refused as "no_access" (nothing spent) when none is set.
// (Wrapped on first use, not at load: continuity/images.ts imports this module.)
let chosen: ImageProvider | null = null;
const provider = (): ImageProvider => (chosen ??= continuityImageProvider(openAI));
/** Tests use a fake provider; production always uses OpenAI (behind the continuity guard). */
export const setProvider = (p: ImageProvider) => (chosen = p);
export const imageModel = () => process.env.OPENAI_IMAGE_MODEL?.trim() || "gpt-image-2.6-flare"; // release 2026-12-21: gpt-image-2 shuts down 10.02.2027

function actualCost(u: ProviderResult["usage"], fallback: number) {
  if (!u?.output_tokens) return fallback;
  const p = prices();
  const d = u.input_tokens_details;
  const inUsd = d ? (d.text_tokens ?? 0) * p.textIn + (d.image_tokens ?? 0) * p.imageIn : (u.input_tokens ?? 0) * p.imageIn;
  return (inUsd + u.output_tokens * p.out) / 1e6;
}

async function finalSize(png: Buffer, final: { w: number; h: number }, transparent: boolean) {
  const sharp = (await import("sharp")).default;
  const img = sharp(png, { failOn: "error" });
  const m = await img.metadata();
  if (m.width === final.w && m.height === final.h) return png;
  return img.resize(final.w, final.h, { fit: "cover", position: sharp.strategy.attention, kernel: "lanczos3" }).png({ compressionLevel: 9 }).toBuffer().then((b) => (transparent ? b : b));
}

/**
 * 7D.16 M1: a failed picture call. Never sent, or refused by the service with an HTTP error: $0, released. Sent with an
 * unknown outcome (or an error from a provider that does not say): the worst case is kept, labelled.
 */
function closeFailed(ws: string, spendId: string, hold: string, estUsd: number, e: unknown) {
  const sent: SendOutcome = e instanceof ProviderError ? e.sent : "unknown";
  const why = String((e as Error)?.message ?? e).slice(0, 120);
  settle(ws, spendId, sent === "unknown" ? estUsd : 0);
  if (sent === "unknown") B.holdUnknown(hold, why);
  else B.release(hold, why, sent);
}

/** 7D.4 budget levels (call, task, piece, campaign, business, system): held before the owner-approved spend goes out. */
function holdBudget(ws: string, spendId: string, usd: number, what: string, model: string) {
  const r = B.reserve({ ws, kind: "image", what, model, estUsd: usd, key: `image:${spendId}` });
  if (!r.ok) throw new B.BudgetDenied(r);
  return r.id;
}

/** Make a new picture from a shot spec. Needs an approved spend request. */
export async function generate(ws: string, specIn: unknown, spendId: string): Promise<{ raw: AssetMeta; final: AssetMeta; costUsd: number; prompt: string; reused?: boolean }> {
  const spec = ShotSpec.parse(specIn);
  const had = findGenerated(ws, spec);
  if (had) return { ...had, costUsd: 0, prompt: had.raw.provider?.prompt ?? "", reused: true }; // made before: never paid twice
  const model = imageModel();
  const size = sizeFor(spec.format, model);
  const prompt = buildPrompt(spec);
  const est = estimate({ quality: spec.quality, size: size.request, promptChars: prompt.length, model });
  const hold = holdBudget(ws, spendId, est.usd, "ai-image", model);
  try {
    reserve(ws, spendId, est.usd, spec);
  } catch (e) {
    B.release(hold, "not approved");
    throw e;
  }
  let r: ProviderResult;
  try {
    r = await provider().generate({ prompt, size: size.request, quality: spec.quality, transparent: spec.transparent, model });
  } catch (e) {
    closeFailed(ws, spendId, hold, est.usd, e); // an unclear failure is counted at worst case
    throw e;
  }
  const cost = actualCost(r.usage, est.usd);
  settle(ws, spendId, cost);
  B.settle(hold, cost, "", { measured: Boolean(r.usage?.output_tokens), sent: "completed" });
  const prov = { name: provider().name, model, prompt, costUsd: Math.round(cost * 1e6) / 1e6 };
  const raw = await putAsset(ws, r.png, { origin: "generated", parents: [], provider: prov, op: { name: "generate", params: { spec, size: size.request } }, note: "AI raw material (original, kept apart from the final)" });
  const sized = await finalSize(r.png, size.final, spec.transparent);
  const final = sized === r.png ? raw : await putAsset(ws, sized, { origin: "processed", parents: [raw.id], op: { name: "resize", params: { w: size.final.w, h: size.final.h, fit: "cover" } } });
  return { raw, final, costUsd: cost, prompt };
}

export type Brief = { prompt: string; size: string; quality: "low" | "medium" | "high"; images: { data: Buffer; mime: string }[] };
/** What a picture after a free brief may cost at most. */
export const briefEstimate = (r: Pick<Brief, "prompt" | "size" | "quality"> & { images: unknown[] }, model = imageModel()) => estimate({ quality: r.quality, size: r.size, inputImages: r.images.length, promptChars: r.prompt.length, model });
/**
 * A picture after a free brief, for the page workshop (atelier/draw.ts): the same approval, the same budget and the same
 * counting as generate(). It is not kept here: the workshop keeps its own pictures.
 */
export async function pictureFor(ws: string, r: Brief, spendId: string, model = imageModel()): Promise<{ png: Buffer; costUsd: number }> {
  const est = briefEstimate(r, model);
  const hold = holdBudget(ws, spendId, est.usd, r.images.length ? "ai-edit" : "ai-image", model);
  try {
    reserve(ws, spendId, est.usd);
  } catch (e) {
    B.release(hold, "not approved");
    throw e;
  }
  let made: ProviderResult;
  try {
    const q: GenRequest = { prompt: r.prompt, size: r.size, quality: r.quality, transparent: false, model };
    made = r.images.length ? await provider().edit({ ...q, images: r.images }) : await provider().generate(q);
  } catch (e) {
    closeFailed(ws, spendId, hold, est.usd, e);
    throw e;
  }
  const cost = actualCost(made.usage, est.usd);
  settle(ws, spendId, cost);
  B.settle(hold, cost, "", { measured: Boolean(made.usage?.output_tokens), sent: "completed" });
  return { png: made.png, costUsd: cost };
}

/** 7D.4 reuse: the same brief, model, size and quality were already made for this business: use that one ($0). */
export function findGenerated(ws: string, specIn: unknown): { raw: AssetMeta; final: AssetMeta } | null {
  const spec = ShotSpec.parse(specIn);
  const model = imageModel();
  const size = sizeFor(spec.format, model);
  const prompt = buildPrompt(spec);
  const all = listAssets(ws);
  const raw = all.find((a) => a.origin === "generated" && a.provider?.prompt === prompt && a.provider?.model === model && JSON.stringify((a.op?.params as { size?: string })?.size) === JSON.stringify(size.request) && ((a.op?.params as { spec?: { quality?: string } })?.spec?.quality ?? "") === spec.quality);
  if (!raw) return null;
  const final = all.find((a) => a.parents.length === 1 && a.parents[0] === raw.id && a.op?.name === "resize") ?? raw;
  return { raw, final };
}

/** One picture, every format: smart crops of the same original (no new generation). */
export const DERIVE_FORMATS = { post: [1080, 1080], portrait: [1080, 1350], story: [1080, 1920], landscape: [1920, 1080], carousel: [1080, 1350] } as const;
export async function deriveFormats(ws: string, assetId: string, formats: (keyof typeof DERIVE_FORMATS)[]) {
  const src = getAsset(ws, assetId);
  if (!src) throw new Error("asset not found");
  const { runRecipe } = await import("./ops");
  const out: { format: string; id: string; keptPct: number; upscaled: boolean; note: string }[] = [];
  for (const f of formats) {
    const [w, h] = DERIVE_FORMATS[f];
    const r = w / h, sr = src.meta.width / src.meta.height;
    const keptPct = Math.round((r > sr ? sr / r : r / sr) * 100); // share of the original's area the crop keeps
    const cropW = r > sr ? src.meta.width : src.meta.height * r;
    const upscaled = cropW < w * 0.98;
    const [a] = (await runRecipe(ws, assetId, [{ op: "smart_crop", params: { w, h, strategy: "attention" } }] as never)).slice(-1);
    out.push({ format: f, id: a.id, keptPct, upscaled, note: keptPct < 70 ? "much of the picture is cut: consider a layout that places the whole picture (free) or an AI extension (paid)" : upscaled ? "enlarged beyond the original's pixels: check sharpness" : "ok" });
  }
  return out;
}

// ---- AI edits ----------------------------------------------------------------------------------

/** What an AI edit may do, and how its mask is built (transparent in the mask = may change). */
export const EDITS = {
  replace_environment: "Keep the product exactly; replace everything around it with the new setting. Mask: the product (from its cut-out) is kept, the rest may change.",
  remove_element: "Remove one thing (a mark, a cable, a person in the back) and fill the place naturally. Mask: only the given box may change.",
  fill_background: "Fill empty or transparent areas so the picture is complete. Mask: the transparent pixels may change.",
  outpaint: "Extend the picture beyond its edges (a wider or taller frame). The canvas is grown first; the new margin may change.",
  set_for_product: "Build a set around a product shot from a phone: new surface, props and light, the product untouched. Same mask as replace_environment.",
  relight: "Change the light of the scene (time of day, direction, colour). The whole picture may change, so a protected product is laid back on top afterwards and checked.",
} as const;
export type EditKind = keyof typeof EDITS;

export const EditSpec = z.object({
  kind: z.enum(Object.keys(EDITS) as [EditKind, ...EditKind[]]),
  sourceId: z.string().regex(/^[a-f0-9]{24}$/),
  /** For product edits: the cut-out that must not change (its alpha builds the mask). */
  productId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
  box: z.object({ x: z.number().int().min(0), y: z.number().int().min(0), w: z.number().int().min(1), h: z.number().int().min(1) }).optional(),
  grow: z.object({ top: z.number().int().min(0).max(1024).default(0), bottom: z.number().int().min(0).max(1024).default(0), left: z.number().int().min(0).max(1024).default(0), right: z.number().int().min(0).max(1024).default(0) }).optional(),
  instruction: z.string().min(3).max(800),
  references: z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(4).default([]),
  quality: z.enum(["low", "medium", "high"]).default("high"),
  /** gpt-image-2.5/2.6 only: how much the model plans. Low suits a focused edit (a background); ignored by other models. */
  complexity: z.enum(["low", "medium", "high"]).optional(),
});

/** The mask an edit needs, same size as the source: alpha 0 where the model may paint. */
export async function buildMask(ws: string, e: z.infer<typeof EditSpec>, src: Buffer): Promise<{ image: Buffer; mask: Buffer | undefined }> {
  const sharp = (await import("sharp")).default;
  const m = await sharp(src).metadata();
  const W = m.width!, H = m.height!;
  const rgba = (a: (x: number, y: number) => number) => {
    const b = Buffer.alloc(W * H * 4, 255);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) b[(y * W + x) * 4 + 3] = a(x, y);
    return sharp(b, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
  };
  switch (e.kind) {
    case "replace_environment":
    case "set_for_product": {
      if (!e.productId) throw new Error("this edit needs the product's cut-out");
      const p = getAsset(ws, e.productId);
      if (!p) throw new Error("cut-out not found");
      const box = (p.meta.op?.params as { box?: { x: number; y: number; w: number; h: number } } | undefined)?.box;
      if (!box) throw new Error("the cut-out does not say where it sits in the source");
      const a = await sharp(p.data).ensureAlpha().extractChannel(3).raw().toBuffer();
      // Keep (alpha 255) where the product is solid, slightly grown so its edge stays its own.
      return { image: src, mask: await rgba((x, y) => { const lx = x - box.x, ly = y - box.y; if (lx < 0 || ly < 0 || lx >= box.w || ly >= box.h) return 0; return a[ly * box.w + lx] > 8 ? 255 : 0; }) };
    }
    case "remove_element": {
      if (!e.box) throw new Error("say which area to clean (box)");
      const b = e.box;
      return { image: src, mask: await rgba((x, y) => (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h ? 0 : 255)) };
    }
    case "fill_background": {
      const a = await sharp(src).ensureAlpha().extractChannel(3).raw().toBuffer();
      return { image: src, mask: await rgba((x, y) => (a[y * W + x] < 250 ? 0 : 255)) };
    }
    case "outpaint": {
      const g = e.grow ?? { top: 0, bottom: 0, left: 0, right: 0 };
      if (!g.top && !g.bottom && !g.left && !g.right) throw new Error("say how far to extend (grow)");
      const grown = await sharp(src).extend({ ...g, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
      const a = await sharp(grown).ensureAlpha().extractChannel(3).raw().toBuffer();
      const gm = await sharp(grown).metadata();
      const GW = gm.width!, GH = gm.height!;
      const b = Buffer.alloc(GW * GH * 4, 255);
      for (let i = 0; i < GW * GH; i++) b[i * 4 + 3] = a[i] < 250 ? 0 : 255;
      return { image: grown, mask: await sharp(b, { raw: { width: GW, height: GH, channels: 4 } }).png().toBuffer() };
    }
    case "relight":
      return { image: src, mask: undefined };
  }
}

/** Run an AI edit. A product edit lays the original product back on top and checks it. */
/**
 * The same size, prompt and estimate the edit will use (7D.4 part 6): an edit is planned and approved for
 * what it will really cost (its input pictures included), not for a new picture's price.
 */
export async function planEdit(ws: string, specIn: unknown) {
  const e = EditSpec.parse(specIn);
  const src = getAsset(ws, e.sourceId);
  if (!src) throw new Error("source not found in this business");
  const sharp = (await import("sharp")).default;
  const { image, mask } = await buildMask(ws, e, src.data);
  const im = await sharp(image).metadata();
  const model = imageModel();
  // The edit is asked at the nearest allowed size for the source's ratio, then brought back to it.
  const ratio = im.width! / im.height!;
  const size = CUSTOM_SIZES.test(model) ? customSize(im.width!, im.height!) : ratio > 1.2 ? "1536x1024" : ratio < 0.83 ? "1024x1536" : "1024x1024";
  const refs = e.references.map((id) => getAsset(ws, id)).filter((x): x is NonNullable<typeof x> => !!x);
  const prompt = `${EDITS[e.kind]}\n${e.instruction}\nNo text, no letters, no logos, no watermarks.`;
  const est = estimate({ quality: e.quality, size, inputImages: 1 + refs.length, promptChars: prompt.length, model });
  return { e, image, mask, im, model, size, refs, prompt, est };
}

export async function edit(ws: string, specIn: unknown, spendId: string) {
  const { e, image, mask, im, model, size, refs, prompt, est } = await planEdit(ws, specIn);
  const sharp = (await import("sharp")).default;
  const [rw, rh] = size.split("x").map(Number);
  const fit = async (b: Buffer) => sharp(b).resize(rw, rh, { fit: "fill" }).png().toBuffer();
  const hold = holdBudget(ws, spendId, est.usd, "ai-edit", model);
  try {
    reserve(ws, spendId, est.usd, e);
  } catch (e) {
    B.release(hold, "not approved");
    throw e;
  }
  let r: ProviderResult;
  // 7D.16 M1: the inputs are prepared before the request: a failure here was never sent.
  let inputs: { images: { data: Buffer; mime: string }[]; mask?: Buffer };
  try {
    inputs = { images: [{ data: await fit(image), mime: "image/png" }, ...refs.map((x) => ({ data: x.data, mime: x.meta.mime }))], mask: mask ? await fit(mask) : undefined };
  } catch (err) {
    closeFailed(ws, spendId, hold, est.usd, new ProviderError("failed", `inputs not prepared: ${(err as Error).message}`, "not_sent"));
    throw err;
  }
  try {
    r = await provider().edit({ prompt, size, quality: e.quality, transparent: false, model, complexity: e.complexity, images: inputs.images, mask: inputs.mask, fidelity: "high" });
  } catch (err) {
    closeFailed(ws, spendId, hold, est.usd, err);
    throw err;
  }
  const cost = actualCost(r.usage, est.usd);
  settle(ws, spendId, cost);
  B.settle(hold, cost, "", { measured: Boolean(r.usage?.output_tokens), sent: "completed" });
  const back = await sharp(r.png).resize(im.width!, im.height!, { fit: "fill", kernel: "lanczos3" }).png().toBuffer();
  const prov = { name: provider().name, model, prompt, costUsd: Math.round(cost * 1e6) / 1e6 };
  const raw = await putAsset(ws, back, { origin: "edit_ai", parents: [e.sourceId, ...e.references, ...(e.productId ? [e.productId] : [])], provider: prov, op: { name: "ai_edit", params: e }, note: `AI edit: ${e.kind}` });
  if (!e.productId) return { raw, final: raw, costUsd: cost, preserved: null };
  // The real product goes back on top, pixel for pixel, where it was photographed.
  const p = getAsset(ws, e.productId)!;
  const box = (p.meta.op?.params as { box: { x: number; y: number } }).box;
  const restored = await sharp(back).composite([{ input: p.data, left: box.x, top: box.y }]).png().toBuffer();
  const final = await putAsset(ws, restored, { origin: "processed", parents: [raw.id, e.productId], op: { name: "restore_product", params: { productId: e.productId, at: box } }, note: "AI environment with the original product laid back on top" });
  const { checkLayer } = await import("./preserve");
  const preserved = await checkLayer(ws, restored, { id: "product", kind: "image", assetId: e.productId, x: box.x, y: box.y, w: p.meta.width, h: p.meta.height, fit: "fill", focal: { x: 50, y: 50 }, rotate: 0, anchor: { x: 0.5, y: 0.5 }, scale: 1, flip: "none", opacity: 1, blend: "normal", effects: [], protected: true, hidden: false } as never, { w: im.width!, h: im.height! });
  return { raw, final, costUsd: cost, preserved };
}
