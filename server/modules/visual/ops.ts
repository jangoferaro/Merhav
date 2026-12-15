/**
 * 7D.4 image processing: one operation = a name and checked parameters. A recipe is a list of operations;
 * each step is saved as its own asset (parent = the step before), so nothing is overwritten and any result
 * can be made again from its source. Everything runs locally with sharp (libvips); no network, no cost.
 * Deterministic: the same source and recipe give the same bytes (grain uses a seed).
 */
import { z } from "zod";
import type { Sharp } from "sharp";
import { getAsset, putAsset, type AssetMeta } from "./assets";

const sharpLib = async () => (await import("sharp")).default;
const num = (min: number, max: number) => z.number().min(min).max(max);

export const OPS = {
  crop: z.object({ x: z.number().int().min(0), y: z.number().int().min(0), w: z.number().int().min(1), h: z.number().int().min(1) }),
  /** Crop to a size, keeping the most important part (attention: faces, contrast, colour; entropy: detail). */
  smart_crop: z.object({ w: z.number().int().min(16).max(8000), h: z.number().int().min(16).max(8000), strategy: z.enum(["attention", "entropy", "center"]).default("attention") }),
  /** Change the aspect ratio (e.g. "4:5") by cropping the least important part. */
  aspect: z.object({ ratio: z.string().regex(/^\d+(\.\d+)?:\d+(\.\d+)?$/), strategy: z.enum(["attention", "entropy", "center"]).default("attention") }),
  resize: z.object({ w: z.number().int().min(1).max(8000).optional(), h: z.number().int().min(1).max(8000).optional(), fit: z.enum(["cover", "contain", "inside", "fill"]).default("inside") }),
  /** Add empty canvas around the picture (to place it, or before an AI outpaint). */
  extend: z.object({ top: z.number().int().min(0).max(4000).default(0), bottom: z.number().int().min(0).max(4000).default(0), left: z.number().int().min(0).max(4000).default(0), right: z.number().int().min(0).max(4000).default(0), color: z.string().default("#00000000") }),
  exposure: z.object({ ev: num(-3, 3) }),
  brightness: z.object({ amount: num(0.2, 3) }),
  contrast: z.object({ amount: num(-0.9, 2) }),
  saturation: z.object({ amount: num(0, 3) }),
  hue: z.object({ degrees: num(-180, 180) }),
  /** Per-channel gain (colour balance). 1 = unchanged. */
  color_balance: z.object({ r: num(0.5, 1.5).default(1), g: num(0.5, 1.5).default(1), b: num(0.5, 1.5).default(1) }),
  /** Warm (+) or cool (-). */
  temperature: z.object({ amount: num(-1, 1) }),
  sharpen: z.object({ sigma: num(0.3, 5).default(1) }),
  blur: z.object({ sigma: num(0.3, 80) }),
  grain: z.object({ amount: num(0, 1), size: num(1, 4).default(1), seed: z.number().int().default(7) }),
  vignette: z.object({ strength: num(0, 1), radius: num(0.3, 1.2).default(0.75) }),
  opacity: z.object({ value: num(0, 1) }),
  /** Keep only where the mask (a picture of this business, white = keep) is light. */
  mask: z.object({ maskId: z.string(), invert: z.boolean().default(false), feather: num(0, 40).default(0) }),
  /** Change one colour range only (hue degrees from..to), e.g. make the reds deeper. */
  selective_color: z.object({ hueFrom: num(0, 360), hueTo: num(0, 360), saturation: num(0, 3).default(1), lightness: num(-0.5, 0.5).default(0), hueShift: num(-60, 60).default(0) }),
  /** A shadow from the picture's own shape (it needs transparency: a cut-out). The canvas grows to hold it. */
  drop_shadow: z.object({ dx: num(-400, 400).default(0), dy: num(-400, 400).default(24), blur: num(0, 120).default(30), opacity: num(0, 1).default(0.45), color: z.string().default("#000000") }),
  /** A floor reflection under a cut-out: mirrored, fading out. The canvas grows downwards. */
  reflection: z.object({ height: num(0.05, 1).default(0.35), opacity: num(0, 1).default(0.35), gap: num(0, 80).default(2), blur: num(0, 20).default(1.5) }),
  format: z.object({ type: z.enum(["png", "jpeg", "webp", "avif"]), quality: z.number().int().min(30).max(100).default(90) }),
} as const;
export type OpName = keyof typeof OPS;
export type Step = { [K in OpName]: { op: K; params: z.input<(typeof OPS)[K]> } }[OpName];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const parseHex = (c: string) => {
  const m = c.replace("#", "");
  const n = m.length === 3 || m.length === 4 ? m.split("").map((x) => x + x).join("") : m;
  return { r: parseInt(n.slice(0, 2), 16), g: parseInt(n.slice(2, 4), 16), b: parseInt(n.slice(4, 6), 16), alpha: n.length >= 8 ? parseInt(n.slice(6, 8), 16) / 255 : 1 };
};

function rgbToHsl(r: number, g: number, b: number) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToRgb(h: number, s: number, l: number) {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

/** Apply one operation to picture bytes. Returns PNG unless the step is "format". */
export async function applyOp(input: Buffer, step: Step, ws?: string): Promise<Buffer> {
  const sharp = await sharpLib();
  const p = OPS[step.op].parse(step.params) as never as Record<string, unknown> & Record<string, never>;
  const img = (): Sharp => sharp(input, { failOn: "error" });
  const meta = await img().metadata();
  const W = meta.width ?? 0, H = meta.height ?? 0;
  const png = (s: Sharp) => s.png().toBuffer();
  switch (step.op) {
    case "crop": {
      const q = p as unknown as z.infer<typeof OPS.crop>;
      if (q.x + q.w > W || q.y + q.h > H) throw new Error(`crop is outside the picture (${W}x${H})`);
      return png(img().extract({ left: q.x, top: q.y, width: q.w, height: q.h }));
    }
    case "smart_crop": {
      const q = p as unknown as z.infer<typeof OPS.smart_crop>;
      return png(img().resize(q.w, q.h, { fit: "cover", position: q.strategy === "center" ? "centre" : sharp.strategy[q.strategy], kernel: "lanczos3" }));
    }
    case "aspect": {
      const q = p as unknown as z.infer<typeof OPS.aspect>;
      const [a, b] = q.ratio.split(":").map(Number);
      const target = a / b;
      const w = W / H > target ? Math.round(H * target) : W;
      const h = W / H > target ? H : Math.round(W / target);
      return png(img().resize(w, h, { fit: "cover", position: q.strategy === "center" ? "centre" : sharp.strategy[q.strategy] }));
    }
    case "resize": {
      const q = p as unknown as z.infer<typeof OPS.resize>;
      if (!q.w && !q.h) throw new Error("resize needs w or h");
      return png(img().resize(q.w, q.h, { fit: q.fit, kernel: "lanczos3", withoutEnlargement: false }));
    }
    case "extend": {
      const q = p as unknown as z.infer<typeof OPS.extend>;
      return png(img().ensureAlpha().extend({ top: q.top, bottom: q.bottom, left: q.left, right: q.right, background: parseHex(q.color) }));
    }
    case "exposure":
      return png(img().linear(2 ** (p as unknown as { ev: number }).ev, 0));
    case "brightness":
      return png(img().modulate({ brightness: (p as unknown as { amount: number }).amount }));
    case "contrast": {
      const a = 1 + (p as unknown as { amount: number }).amount;
      return png(img().linear(a, 128 * (1 - a)));
    }
    case "saturation":
      return png(img().modulate({ saturation: (p as unknown as { amount: number }).amount }));
    case "hue":
      return png(img().modulate({ hue: Math.round((p as unknown as { degrees: number }).degrees) }));
    case "color_balance": {
      const q = p as unknown as { r: number; g: number; b: number };
      return png(img().linear(meta.hasAlpha ? [q.r, q.g, q.b, 1] : [q.r, q.g, q.b], meta.hasAlpha ? [0, 0, 0, 0] : [0, 0, 0]));
    }
    case "temperature": {
      const t = (p as unknown as { amount: number }).amount;
      const g = [1 + 0.18 * t, 1 + 0.03 * t, 1 - 0.18 * t];
      return png(img().linear(meta.hasAlpha ? [...g, 1] : g, meta.hasAlpha ? [0, 0, 0, 0] : [0, 0, 0]));
    }
    case "sharpen":
      return png(img().sharpen({ sigma: (p as unknown as { sigma: number }).sigma }));
    case "blur":
      return png(img().blur((p as unknown as { sigma: number }).sigma));
    case "grain": {
      const q = p as unknown as z.infer<typeof OPS.grain>;
      const sw = Math.ceil(W / q.size), sh = Math.ceil(H / q.size);
      const rnd = mulberry32(q.seed);
      const raw = Buffer.alloc(sw * sh);
      for (let i = 0; i < raw.length; i++) raw[i] = Math.round(128 + (rnd() + rnd() - 1) * 127 * q.amount);
      const noise = await sharp(raw, { raw: { width: sw, height: sh, channels: 1 } }).resize(W, H, { kernel: "nearest" }).toColourspace("b-w").png().toBuffer();
      return png(img().composite([{ input: noise, blend: "overlay" }]));
    }
    case "vignette": {
      const q = p as unknown as z.infer<typeof OPS.vignette>;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><radialGradient id="v" cx="50%" cy="50%" r="${(q.radius * 71).toFixed(1)}%"><stop offset="45%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity="${q.strength}"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#v)"/></svg>`;
      return png(img().composite([{ input: Buffer.from(svg), blend: "multiply" }]));
    }
    case "opacity": {
      const v = (p as unknown as { value: number }).value;
      const { data, info } = await img().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * v);
      return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
    }
    case "mask": {
      const q = p as unknown as z.infer<typeof OPS.mask>;
      if (!ws) throw new Error("mask needs the business");
      const m = getAsset(ws, q.maskId);
      if (!m) throw new Error(`mask ${q.maskId} not found in this business`);
      let ms = sharp(m.data).resize(W, H, { fit: "fill" }).toColourspace("b-w");
      if (q.invert) ms = ms.negate();
      if (q.feather) ms = ms.blur(q.feather);
      const alpha = await ms.raw().toBuffer();
      const { data, info } = await img().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let i = 0, j = 0; i < data.length; i += 4, j++) data[i + 3] = Math.round((data[i + 3] * alpha[j]) / 255);
      return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
    }
    case "selective_color": {
      const q = p as unknown as z.infer<typeof OPS.selective_color>;
      const { data, info } = await img().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const inRange = (h: number) => (q.hueFrom <= q.hueTo ? h >= q.hueFrom && h <= q.hueTo : h >= q.hueFrom || h <= q.hueTo);
      for (let i = 0; i < data.length; i += 4) {
        const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
        if (s < 0.08 || !inRange(h)) continue;
        const [r, g, b] = hslToRgb((h + q.hueShift + 360) % 360, Math.min(1, s * q.saturation), Math.max(0, Math.min(1, l + q.lightness)));
        data[i] = r; data[i + 1] = g; data[i + 2] = b;
      }
      return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
    }
    case "drop_shadow": {
      const q = p as unknown as z.infer<typeof OPS.drop_shadow>;
      if (!meta.hasAlpha || (await img().stats()).isOpaque) throw new Error("a shadow from the shape needs a cut-out (a picture with transparency)");
      const pad = Math.ceil(q.blur * 2 + Math.max(Math.abs(q.dx), Math.abs(q.dy)));
      const c = parseHex(q.color);
      const alpha = await img().ensureAlpha().extractChannel(3).raw().toBuffer();
      const sh = Buffer.alloc(W * H * 4);
      for (let i = 0, j = 0; j < alpha.length; i += 4, j++) { sh[i] = c.r; sh[i + 1] = c.g; sh[i + 2] = c.b; sh[i + 3] = Math.round(alpha[j] * q.opacity); }
      const shadow = await sharp(sh, { raw: { width: W, height: H, channels: 4 } }).extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: 0, g: 0, b: 0, alpha: 0 } }).blur(Math.max(0.3, q.blur / 2)).png().toBuffer();
      return png(sharp(shadow).composite([{ input, left: pad - Math.round(q.dx), top: pad - Math.round(q.dy) }]));
    }
    case "reflection": {
      const q = p as unknown as z.infer<typeof OPS.reflection>;
      const rh = Math.max(1, Math.round(H * q.height));
      const flipped = await img().ensureAlpha().flip().extract({ left: 0, top: 0, width: W, height: rh }).blur(Math.max(0.3, q.blur)).raw().toBuffer();
      for (let y = 0; y < rh; y++) {
        const f = q.opacity * (1 - y / rh) ** 1.6;
        for (let x = 0; x < W; x++) flipped[(y * W + x) * 4 + 3] = Math.round(flipped[(y * W + x) * 4 + 3] * f);
      }
      const refl = await sharp(flipped, { raw: { width: W, height: rh, channels: 4 } }).png().toBuffer();
      return sharp({ create: { width: W, height: H + q.gap + rh, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite([{ input, left: 0, top: 0 }, { input: refl, left: 0, top: H + Math.round(q.gap) }])
        .png()
        .toBuffer();
    }
    case "format": {
      const q = p as unknown as z.infer<typeof OPS.format>;
      const s = img();
      return q.type === "png" ? s.png().toBuffer() : q.type === "jpeg" ? s.flatten({ background: "#ffffff" }).jpeg({ quality: q.quality, mozjpeg: true }).toBuffer() : q.type === "webp" ? s.webp({ quality: q.quality }).toBuffer() : s.avif({ quality: q.quality }).toBuffer();
    }
  }
}

/** Run a recipe on a business's picture. Each step is saved (parent = the previous step); the source is untouched. */
export async function runRecipe(ws: string, sourceId: string, steps: Step[]): Promise<AssetMeta[]> {
  if (steps.length > 24) throw new Error("at most 24 steps in one recipe");
  const src = getAsset(ws, sourceId);
  if (!src) throw new Error(`picture ${sourceId} not found in this business`);
  let cur = src.data;
  let parent = sourceId;
  const out: AssetMeta[] = [];
  for (const s of steps) {
    cur = await applyOp(cur, s, ws);
    const mime = s.op === "format" ? `image/${s.params.type === "jpeg" ? "jpeg" : s.params.type}` : "image/png";
    const m = await putAsset(ws, cur, { origin: "processed", parents: [parent], op: { name: s.op, params: OPS[s.op].parse(s.params) }, mime });
    out.push(m);
    parent = m.id;
  }
  return out;
}

/** Make an asset again from its recorded lineage (to prove a result is reproducible). */
export async function replay(ws: string, id: string): Promise<Buffer> {
  const { lineage } = await import("./assets");
  const chain = lineage(ws, id);
  const root = chain[0];
  if (!root) throw new Error("not found");
  let cur = getAsset(ws, root.id)!.data;
  for (const m of chain.slice(1)) {
    if (m.origin !== "processed" || !m.op) throw new Error(`step ${m.id} (${m.origin}) cannot be replayed locally`);
    cur = await applyOp(cur, { op: m.op.name as OpName, params: m.op.params } as Step, ws);
  }
  return cur;
}
