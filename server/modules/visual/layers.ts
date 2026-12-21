/**
 * 7D.4 compositing engine: a design is a LayerDoc (checked JSON), compiled by us into an offline HTML page
 * and drawn by Chromium. The agent never writes HTML or SVG here: every value is a number, an enum, a
 * checked colour or path, or a picture from the business's own asset store, so nothing can reach the
 * network or run code. The same document always gives the same picture, and every layer stays separate
 * (for editing, for the critic, and for the animation hand-off).
 */
import { isolateLtr, unitSpans } from "./bidi";
import { z } from "zod";
import { getAsset, putAsset, dataUri, lineage, type AssetMeta } from "./assets";
import { renderProbed } from "../studio/render";
import { fontsFor, FAMILIES } from "../design/fonts";
import { variableFaces, VARIABLE } from "./type";
import { checkDoc, type PreserveReport } from "./preserve";

// ---- checked primitives ------------------------------------------------------------------------

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.]+%?\s*,\s*[\d.]+%?\s*,\s*[\d.]+%?\s*(,\s*[\d.]+%?\s*)?\)|hsla?\(\s*[\d.]+(deg)?\s*,\s*[\d.]+%\s*,\s*[\d.]+%\s*(,\s*[\d.]+%?\s*)?\)|transparent|currentColor)$/i;
export const Color = z.string().max(64).regex(COLOR, "a colour: #hex, rgb(), rgba(), hsl() or transparent");
const PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]{1,20000}$/;
export const PathD = z.string().regex(PATH, "an SVG path (commands and numbers only)");
const AssetId = z.string().regex(/^[a-f0-9]{24}$/);
const n = (min: number, max: number) => z.number().min(min).max(max);

export const BLEND = ["normal", "multiply", "screen", "overlay", "soft-light", "hard-light", "color-burn", "color-dodge", "difference", "exclusion", "luminosity", "color", "saturation", "hue", "darken", "lighten"] as const;

const Stop = z.object({ color: Color, at: n(0, 100) });
export const Gradient = z.object({ type: z.enum(["linear", "radial", "conic"]).default("linear"), angle: n(-360, 360).default(180), at: z.object({ x: n(-50, 150), y: n(-50, 150) }).default({ x: 50, y: 50 }), stops: z.array(Stop).min(2).max(12) });
export type GradientT = z.infer<typeof Gradient>;
const Paint = z.union([Color, Gradient]);

/** Where a layer is cut: a shape (clip-path) or a picture's alpha / luminance (mask). */
export const Mask = z.object({
  shape: z.enum(["rect", "ellipse", "path"]).optional(),
  inset: z.tuple([n(-50, 100), n(-50, 100), n(-50, 100), n(-50, 100)]).optional(), // % top right bottom left
  radius: n(0, 2000).optional(),
  d: PathD.optional(), // in the layer's own px
  assetId: AssetId.optional(), // a picture of this business; alpha (cut-out) or luminance
  mode: z.enum(["alpha", "luminance"]).default("alpha"),
  fade: z.object({ angle: n(-360, 360), from: n(0, 100), to: n(0, 100) }).optional(), // gradient fade-out
  invert: z.boolean().default(false),
});

// ---- effects -----------------------------------------------------------------------------------

export const Effect = z.discriminatedUnion("type", [
  /** Soft dark ellipse where the object meets the floor. */
  z.object({ type: z.literal("contact_shadow"), opacity: n(0, 1).default(0.55), width: n(0.2, 2).default(0.9), height: n(2, 400).default(28), blur: n(0, 80).default(14), offsetY: n(-200, 200).default(0), color: Color.default("#000000") }),
  /** The object's silhouette thrown on the floor by a light (needs a cut-out). */
  z.object({ type: z.literal("cast_shadow"), angle: n(-80, 80).default(35), length: n(0.1, 2).default(0.6), opacity: n(0, 1).default(0.35), blur: n(0, 60).default(10), color: Color.default("#000000") }),
  z.object({ type: z.literal("drop_shadow"), dx: n(-300, 300).default(0), dy: n(-300, 300).default(18), blur: n(0, 150).default(30), color: Color.default("rgba(0,0,0,0.45)") }),
  /** Mirror below on a shiny floor, fading out. */
  z.object({ type: z.literal("reflection"), opacity: n(0, 1).default(0.3), height: n(5, 100).default(40), gap: n(0, 100).default(0), blur: n(0, 20).default(1) }),
  /** Light from one side over the object only (masked by its own shape). */
  z.object({ type: z.literal("directional_light"), angle: n(-360, 360).default(120), color: Color.default("#fff3d6"), intensity: n(0, 1).default(0.45), blend: z.enum(["soft-light", "overlay", "screen", "color-dodge"]).default("soft-light") }),
  /** Light bouncing up from a coloured surface onto the object's lower part. */
  z.object({ type: z.literal("light_bounce"), color: Color, intensity: n(0, 1).default(0.35), size: n(5, 100).default(40) }),
  /** Depth of field: out-of-focus blur. */
  z.object({ type: z.literal("dof"), blur: n(0, 40) }),
  z.object({ type: z.literal("glow"), color: Color, blur: n(1, 120).default(30), strength: n(0, 1).default(0.6) }),
  /** Film/analog noise over the layer only. Deterministic (seed). */
  z.object({ type: z.literal("grain"), amount: n(0, 1).default(0.25), scale: n(0.3, 4).default(1), seed: z.number().int().min(0).max(9999).default(3) }),
  /** Paper fibres lit from above, multiplied in. */
  z.object({ type: z.literal("paper"), amount: n(0, 1).default(0.35), scale: n(0.3, 4).default(1), seed: z.number().int().min(0).max(9999).default(5) }),
  /** Print: halftone dots, or ink misregistration (offset colour copies). */
  z.object({ type: z.literal("print"), style: z.enum(["halftone", "misregister"]), amount: n(0, 1).default(0.4), size: n(2, 30).default(6), colors: z.tuple([Color, Color]).default(["#00a0e9", "#e4007f"]) }),
  /** Frosted glass panel: blurs what is behind it, with an edge highlight. */
  z.object({ type: z.literal("glass"), blur: n(0, 60).default(18), tint: Color.default("rgba(255,255,255,0.14)"), edge: n(0, 1).default(0.5) }),
  /** Metal finish: a polished gradient with highlights (text and shapes). */
  z.object({ type: z.literal("metallic"), tone: z.enum(["gold", "silver", "copper", "chrome", "bronze"]).default("silver"), angle: n(-360, 360).default(160) }),
  /** Colour grading of this layer only (CSS filters; for pixel-exact grading use the ops recipe). */
  z.object({ type: z.literal("adjust"), brightness: n(0, 3).default(1), contrast: n(0, 3).default(1), saturate: n(0, 3).default(1), hue: n(-180, 180).default(0), grayscale: n(0, 1).default(0), sepia: n(0, 1).default(0) }),
]);
export type EffectT = z.infer<typeof Effect>;

/** Motion hints for the animation hand-off: what this layer may do in a film. */
export const Motion = z.object({
  role: z.enum(["background", "subject", "product", "text", "decor", "light", "texture", "foreground"]).optional(),
  depth: n(0, 1).optional(), // 0 = far, 1 = nearest (parallax)
  options: z.array(z.enum(["parallax", "push_in", "pull_out", "pan", "float", "reveal_mask", "wipe", "type_on", "word_by_word", "light_sweep", "fade", "scale_in", "rotate", "hold"])).max(6).default([]),
});

// ---- layers ------------------------------------------------------------------------------------

const Base = {
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/i),
  name: z.string().max(80).optional(),
  x: n(-10000, 10000).default(0),
  y: n(-10000, 10000).default(0),
  w: n(1, 10000),
  h: n(1, 10000),
  rotate: n(-360, 360).default(0),
  anchor: z.object({ x: n(0, 1), y: n(0, 1) }).default({ x: 0.5, y: 0.5 }), // rotate/scale origin
  scale: n(0.01, 20).default(1),
  flip: z.enum(["none", "x", "y", "xy"]).default("none"),
  opacity: n(0, 1).default(1),
  blend: z.enum(BLEND).default("normal"),
  mask: Mask.optional(),
  effects: z.array(Effect).max(10).default([]),
  /** A protected layer (the real product, its logo, its label) is never redrawn, recoloured or filtered. */
  protected: z.boolean().default(false),
  hidden: z.boolean().default(false),
  motion: Motion.optional(),
};

const Glyph = z.object({ i: z.number().int().min(0).max(400), dx: n(-500, 500).default(0), dy: n(-500, 500).default(0), rotate: n(-180, 180).default(0), scale: n(0.1, 5).default(1), color: Color.optional() });
const Run = z.object({
  text: z.string().min(1).max(400),
  family: z.string().max(60).optional(),
  weight: n(1, 1000).optional(),
  size: n(4, 2000).optional(),
  italic: z.boolean().optional(),
  color: Color.optional(),
  tracking: n(-0.3, 1).optional(),
  axes: z.record(z.string().regex(/^[a-zA-Z]{4}$/), z.number()).optional(),
  case: z.enum(["none", "upper", "lower", "small-caps"]).optional(),
  baseline: n(-1, 1).optional(), // em
});

export const TextLayer = z.object({
  ...Base,
  kind: z.literal("text"),
  /** Plain text; "\n" is a line break the designer chose. Or runs, for mixed families, weights and colours. */
  text: z.string().max(2000).optional(),
  runs: z.array(Run).max(40).optional(),
  lang: z.enum(["he", "it", "en"]),
  /**
   * T5: what this text is, declared by the designer (structured, never guessed from the words). price, terms, brand
   * and cta can never be exempted from the readability gate; decorative exempts text that is none of those.
   */
  role: z.enum(["headline", "message", "price", "terms", "brand", "cta", "contact", "decorative"]).optional(),
  dir: z.enum(["rtl", "ltr", "auto"]).optional(),
  family: z.string().max(60),
  size: n(4, 2000),
  weight: n(1, 1000).default(400),
  italic: z.boolean().default(false),
  axes: z.record(z.string().regex(/^[a-zA-Z]{4}$/), z.number()).optional(), // variable axes: opsz, wdth, SOFT, WONK, ...
  opticalSizing: z.enum(["auto", "none"]).default("auto"),
  kerning: z.enum(["normal", "none"]).default("normal"),
  ligatures: z.enum(["normal", "none", "discretionary"]).default("normal"),
  tracking: n(-0.3, 1).default(0), // em
  leading: n(0.6, 3).default(1.1),
  align: z.enum(["start", "center", "end", "justify"]).default("start"),
  valign: z.enum(["top", "middle", "bottom"]).default("top"),
  case: z.enum(["none", "upper", "lower", "small-caps"]).default("none"),
  /** balance/pretty: the browser's balanced breaks; manual: only at "\n" (no other wrapping). */
  wrap: z.enum(["balance", "pretty", "manual", "normal"]).default("balance"),
  /** width: make the longest line exactly fill the box (measured after the font has loaded); box: fit width and height. */
  fit: z.enum(["none", "width", "box"]).default("none"),
  hanging: z.boolean().default(false), // hanging punctuation (optical margin)
  fill: z.union([Color, Gradient, z.object({ assetId: AssetId, fit: z.enum(["cover", "contain"]).default("cover"), focal: z.object({ x: n(0, 100), y: n(0, 100) }).default({ x: 50, y: 50 }) })]).default("#111111"),
  stroke: z.object({ color: Color, width: n(0.25, 40) }).optional(),
  /** Text along a path (in the layer's px). */
  path: z.object({ d: PathD, startOffset: n(0, 100).default(0), side: z.enum(["left", "right"]).default("left") }).optional(),
  /** Per-letter lettering: move, turn, scale or recolour single characters (index in the text). */
  glyphs: z.array(Glyph).max(200).optional(),
});

export const ImageLayer = z.object({
  ...Base,
  kind: z.literal("image"),
  assetId: AssetId,
  fit: z.enum(["cover", "contain", "fill", "none"]).default("cover"),
  focal: z.object({ x: n(0, 100), y: n(0, 100) }).default({ x: 50, y: 50 }),
});

export const ShapeLayer = z.object({
  ...Base,
  kind: z.literal("shape"),
  shape: z.enum(["rect", "ellipse", "path", "line"]),
  d: PathD.optional(),
  fill: Paint.optional(),
  stroke: z.object({ color: Color, width: n(0.25, 200), dash: z.array(n(0, 500)).max(8).optional(), cap: z.enum(["butt", "round", "square"]).default("butt") }).optional(),
  radius: n(0, 5000).default(0),
});

export const VectorLayer = z.object({
  ...Base,
  kind: z.literal("vector"),
  viewBox: z.tuple([z.number(), z.number(), n(0.01, 100000), n(0.01, 100000)]),
  paths: z.array(z.object({ d: PathD, fill: Color.optional(), stroke: Color.optional(), strokeWidth: n(0, 500).optional(), opacity: n(0, 1).optional(), cap: z.enum(["butt", "round", "square"]).optional(), join: z.enum(["miter", "round", "bevel"]).optional() })).min(1).max(400),
  preserve: z.enum(["meet", "slice", "none"]).default("meet"),
});

export const GradientLayer = z.object({ ...Base, kind: z.literal("gradient"), gradient: Gradient });

export const TextureLayer = z.object({
  ...Base,
  kind: z.literal("texture"),
  texture: z.enum(["noise", "paper", "halftone", "grid", "lines", "risograph", "canvas"]),
  color: Color.default("#000000"),
  amount: n(0, 1).default(0.3),
  scale: n(0.2, 6).default(1),
  seed: z.number().int().min(0).max(9999).default(1),
});

export type LayerT =
  | z.infer<typeof TextLayer>
  | z.infer<typeof ImageLayer>
  | z.infer<typeof ShapeLayer>
  | z.infer<typeof VectorLayer>
  | z.infer<typeof GradientLayer>
  | z.infer<typeof TextureLayer>
  | (z.infer<z.ZodObject<typeof Base>> & { kind: "group"; clip: boolean; isolate: boolean; children: LayerT[] });

export const GroupLayer: z.ZodType<Extract<LayerT, { kind: "group" }>> = z.lazy(() =>
  z.object({ ...Base, kind: z.literal("group"), clip: z.boolean().default(false), isolate: z.boolean().default(true), children: z.array(Layer).max(60) }),
) as never;

export const Layer: z.ZodType<LayerT> = z.lazy(() => z.union([TextLayer, ImageLayer, ShapeLayer, VectorLayer, GradientLayer, TextureLayer, GroupLayer])) as never;

/** Choices the designer made on purpose, so the technical critic tells them apart from faults. */
export const Intent = z.object({
  noHeadline: z.boolean().default(false),
  noCta: z.boolean().default(false), // the action lives in the caption
  oneWord: z.boolean().default(false),
  typeOnly: z.boolean().default(false),
  fullBleed: z.boolean().default(false),
  breaksFrame: z.array(z.string()).default([]), // layer ids meant to leave the canvas
  textBehind: z.array(z.string()).default([]), // text layer ids meant to be partly hidden by an object
  lowContrast: z.array(z.string()).default([]), // decorative text not meant to be read
  /** 7D.11: text layer ids set tight on purpose as one typographic unit (a stacked lockup): not a spacing fault. */
  lockups: z.array(z.array(z.string().max(40)).min(2).max(8)).max(8).default([]),
  dense: z.boolean().default(false),
  note: z.string().max(400).optional(),
  /**
   * 7D.5-D: a layer meant to cover part of a protected product (a sticker on a blank label, a price tag on the
   * box), with why. Covering is not redrawing: it is checked apart, and an undeclared cover is refused.
   */
  covers: z.array(z.object({ layer: z.string().max(40), product: z.string().max(40), why: z.string().min(10).max(200) })).max(10).default([]),
});

/**
 * 7D.4 shorthand, so the model writes fewer words for the same picture: box [x,y,w,h] for the four
 * numbers, and defaults{text:{...}, shape:{...}, image:{...}} applied to every layer of that kind that
 * does not set the field itself. Expanded before checking: the engine sees the full document.
 */
export function expandShorthand(input: unknown): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const { defaults, ...doc } = input as Record<string, unknown> & { defaults?: Record<string, Record<string, unknown>> };
  const one = (l: unknown): unknown => {
    if (!l || typeof l !== "object" || Array.isArray(l)) return l;
    let o = { ...(l as Record<string, unknown>) };
    if (Array.isArray(o.box) && o.box.length === 4 && o.box.every((n) => typeof n === "number")) {
      const [x, y, w, h] = o.box as number[];
      const { box: _box, ...rest } = o;
      void _box;
      // 7D.10: a box written is the newest word on where the layer goes. A fix (revise_layers) merges {box} into a
      // layer the engine already holds as x,y,w,h; the old numbers used to win here, so every move and resize in
      // the 7D.9 fix was silently dropped (the band asked at 900 stayed at 820). The box now wins.
      o = { ...rest, x, y, w, h };
    }
    const d = defaults && typeof o.kind === "string" ? defaults[o.kind] : undefined;
    if (d && typeof d === "object") o = { ...d, ...o };
    // 7D.5-D: plain synonyms with one meaning are read as meant, not refused (a refusal made the designer
    // re-send the whole document: 2,371 output tokens in the 7D.5 run, for "center" instead of "middle").
    if (o.valign === "center") o.valign = "middle";
    const g = o.gradient as Record<string, unknown> | undefined;
    if (g && typeof g === "object" && Array.isArray(g.at) && g.at.length === 2 && g.at.every((n) => typeof n === "number")) o.gradient = { ...g, at: { x: g.at[0], y: g.at[1] } };
    if (Array.isArray(o.children)) o.children = o.children.map(one);
    return o;
  };
  if (Array.isArray(doc.layers)) doc.layers = doc.layers.map(one);
  return doc;
}

const LayerDocBase = z.object({
  version: z.literal(1).default(1),
  width: z.number().int().min(16).max(4096),
  height: z.number().int().min(16).max(4096),
  background: Paint.default("#ffffff"),
  layers: z.array(Layer).min(1).max(80),
  intent: Intent.prefault({}),
  /** Commercial details that are not on the picture but in the post's text. */
  caption: z.string().max(2200).optional(),
});
export const LayerDoc = z.preprocess(expandShorthand, LayerDocBase);
export type LayerDocT = z.infer<typeof LayerDoc>;

/** T5: the declared role of every text layer (at any depth), for the readability gate. */
export function textRolesOf(doc: LayerDocT): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (ls: LayerT[]) => { for (const l of ls) { if (l.kind === "text" && l.role) out[l.id] = l.role; if (l.kind === "group") walk(l.children); } };
  walk(doc.layers);
  return out;
}
/** T5: the intent the technical check reads, with the declared text roles. */
export const checkIntent = (doc: LayerDocT) => ({ ...doc.intent, roles: textRolesOf(doc) });

// ---- compiler ----------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const fam = (f: string) => {
  if (!FAMILIES[f] && !VARIABLE[f]) throw new Error(`unknown font family "${f}"`);
  return `'${f}'`;
};

/** A colour that draws nothing (alpha 0). */
export function clearColour(c: string) {
  const t = c.trim().toLowerCase();
  if (t === "transparent") return true;
  if (/^#([0-9a-f]{4}|[0-9a-f]{8})$/.test(t)) return /^#(...0|......00)$/.test(t);
  const m = /^(?:rgba?|hsla?)\((.*)\)$/.exec(t);
  if (!m) return false;
  const parts = m[1].split(/[\s,/]+/).filter(Boolean);
  return parts.length === 4 && parseFloat(parts[3]) === 0 && !parts[3].endsWith("%") ? true : parts.length === 4 && parts[3] === "0%";
}

export function gradientCss(g: GradientT) {
  const stops = g.stops.map((s) => `${s.color} ${s.at}%`).join(",");
  // 7D.10: a radial glow that fades to nothing must vanish inside its own box. Drawn as a circle to the farthest
  // corner, it was still visible at the box's sides, so the box showed as a rectangle (the 7D.9 "lift" layer).
  // When the last stop is clear, the glow is the ellipse that fits the box.
  if (g.type === "radial") return clearColour(g.stops.at(-1)!.color) ? `radial-gradient(ellipse closest-side at ${g.at.x}% ${g.at.y}%,${stops})` : `radial-gradient(circle at ${g.at.x}% ${g.at.y}%,${stops})`;
  if (g.type === "conic") return `conic-gradient(from ${g.angle}deg at ${g.at.x}% ${g.at.y}%,${stops})`;
  return `linear-gradient(${g.angle}deg,${stops})`;
}
const paintCss = (p: z.infer<typeof Paint>) => (typeof p === "string" ? p : gradientCss(p));

const METAL: Record<string, string[]> = {
  gold: ["#5c3d0e", "#c9972f", "#fff0b8", "#b8862a", "#6b4a12", "#e6c26a", "#fff6d1", "#8a6118"],
  silver: ["#3a3d42", "#9aa0a8", "#f4f6f8", "#8d939b", "#40444a", "#c8ccd2", "#ffffff", "#6d727a"],
  copper: ["#4a1f0f", "#b8683c", "#ffd2b0", "#a5582f", "#552612", "#d9895a", "#ffe3cc", "#7a3a1c"],
  chrome: ["#0c0d10", "#7d8590", "#ffffff", "#30353c", "#0b0c0f", "#a9b1bb", "#ffffff", "#4a5058"],
  bronze: ["#3b2610", "#8c6233", "#e8c48f", "#7c5528", "#3f2a12", "#a97d45", "#f2d6a8", "#5e401c"],
};
const metalCss = (tone: string, angle: number) => `linear-gradient(${angle}deg,${METAL[tone].map((c, i) => `${c} ${Math.round((i / 7) * 100)}%`).join(",")})`;

/** Deterministic SVG noise as a data: URL (feTurbulence; no network, no randomness). */
function noiseUrl(kind: "noise" | "paper" | "canvas", seed: number, scale: number, color = "#000") {
  const freq = (kind === "paper" ? 0.04 : kind === "canvas" ? 0.6 : 0.85) / scale;
  const body =
    kind === "paper"
      ? `<filter id="f"><feTurbulence type="fractalNoise" baseFrequency="${freq.toFixed(4)}" numOctaves="5" seed="${seed}"/><feDiffuseLighting lighting-color="#fff" surfaceScale="2"><feDistantLight azimuth="45" elevation="60"/></feDiffuseLighting></filter><rect width="100%" height="100%" filter="url(#f)"/>`
      : kind === "canvas"
        ? `<filter id="f"><feTurbulence type="turbulence" baseFrequency="${freq.toFixed(4)} ${(freq / 6).toFixed(4)}" numOctaves="2" seed="${seed}"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#f)"/>`
        : `<filter id="f"><feTurbulence type="fractalNoise" baseFrequency="${freq.toFixed(4)}" numOctaves="3" stitchTiles="stitch" seed="${seed}"/><feColorMatrix type="saturate" values="0"/></filter><rect width="100%" height="100%" filter="url(#f)"/>`;
  void color;
  return `url('data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">${body}</svg>`).toString("base64")}')`;
}

type Ctx = { ws: string; defs: string[]; used: Set<string>; assets: Map<string, string>; texts: string[]; notes: string[] };

function asset(ctx: Ctx, id: string) {
  if (!ctx.assets.has(id)) {
    const a = getAsset(ctx.ws, id);
    if (!a) throw new Error(`picture ${id} not found in this business's store`);
    ctx.assets.set(id, dataUri(a));
    ctx.used.add(id);
  }
  return ctx.assets.get(id)!;
}

function maskCss(ctx: Ctx, m: z.infer<typeof Mask>, w: number, h: number) {
  const out: string[] = [];
  if (m.shape === "ellipse") out.push(`clip-path:ellipse(50% 50% at 50% 50%)`);
  else if (m.shape === "rect") out.push(`clip-path:inset(${(m.inset ?? [0, 0, 0, 0]).map((v) => `${v}%`).join(" ")} round ${m.radius ?? 0}px)`);
  else if (m.shape === "path" && m.d) out.push(`clip-path:path('${m.d}')`);
  const imgs: string[] = [];
  if (m.assetId) imgs.push(`url('${asset(ctx, m.assetId)}')`);
  if (m.fade) imgs.push(`linear-gradient(${m.fade.angle}deg,#000 ${m.fade.from}%,transparent ${m.fade.to}%)`);
  if (imgs.length) {
    const list = m.invert ? imgs.map((i) => `${i},linear-gradient(#000,#000)`) : imgs;
    out.push(`-webkit-mask-image:${list.join(",")}`, `mask-image:${list.join(",")}`, `mask-size:${w}px ${h}px`, `-webkit-mask-size:${w}px ${h}px`, `mask-repeat:no-repeat`, `-webkit-mask-repeat:no-repeat`, `mask-mode:${m.mode}`);
    if (m.invert) out.push(`mask-composite:exclude`, `-webkit-mask-composite:xor`);
  }
  return out.join(";");
}

/** Bidi: Latin words, numbers, prices, times and percentages are whole LTR units inside Hebrew (7D.5: "MP4," stays "MP4,"). */
export function isolateNumbers(text: string, lang: string) {
  return text.split(/(\n)/).map((p) => (p === "\n" ? "<br>" : isolateLtr(p, lang))).join("");
}

function axesCss(axes?: Record<string, number>) {
  if (!axes || !Object.keys(axes).length) return "";
  return `font-variation-settings:${Object.entries(axes).map(([k, v]) => `'${k}' ${Number(v)}`).join(",")};`;
}

function runHtml(l: z.infer<typeof TextLayer>): string {
  // 7D.5: a price set as several runs ("420" big, " ₪" small) is still one unit: those runs are kept
  // together on one line, in reading order (the חרסית run: the ₪ fell to the next line, under the note).
  const unitOf: number[] = [];
  const unitRuns: number[] = [];
  if (l.runs?.length) {
    const spans = unitSpans(l.runs.map((r) => r.text).join(""), l.lang);
    let at = 0, u = -1, inUnit = -1;
    for (const r of l.runs) {
      const s0 = at, s1 = at + r.text.length;
      at = s1;
      const hit = spans.findIndex(([a, b]) => a < s1 && b > s0);
      if (hit >= 0 && hit === inUnit) { unitOf.push(u); unitRuns[u]++; continue; }
      u++;
      unitOf.push(u);
      unitRuns[u] = 1;
      inUnit = hit;
    }
  }
  const base = l.runs?.length
    ? l.runs
        .map((r) => {
          const s = [
            r.family ? `font-family:${fam(r.family)}` : "",
            r.weight ? `font-weight:${r.weight}` : "",
            r.size ? `font-size:${r.size}px` : "",
            r.italic ? "font-style:italic" : "",
            r.color ? `color:${r.color};-webkit-text-fill-color:${r.color}` : "",
            r.tracking != null ? `letter-spacing:${r.tracking}em` : "",
            r.case === "upper" ? "text-transform:uppercase" : r.case === "lower" ? "text-transform:lowercase" : r.case === "small-caps" ? "font-variant-caps:all-small-caps" : "",
            r.baseline ? `vertical-align:${r.baseline}em` : "",
            axesCss(r.axes),
          ]
            .filter(Boolean)
            .join(";");
          return `<span style="${s}">${isolateNumbers(r.text, l.lang)}</span>`;
        })
        .reduce((acc, html, i) => { acc[unitOf[i]] = (acc[unitOf[i]] ?? "") + html; return acc; }, [] as string[])
        .map((html, u) => (unitRuns[u] > 1 ? `<span style="white-space:nowrap">${html}</span>` : html))
        .join("")
    : isolateNumbers(l.text ?? "", l.lang);
  if (!l.glyphs?.length || l.runs?.length) return base;
  // Lettering: every character its own box so single letters can be moved and turned.
  const g = new Map(l.glyphs.map((x) => [x.i, x]));
  return [...(l.text ?? "")]
    .map((ch, i) => {
      if (ch === "\n") return "<br>";
      const x = g.get(i);
      const s = x ? `display:inline-block;transform:translate(${x.dx}px,${x.dy}px) rotate(${x.rotate}deg) scale(${x.scale});${x.color ? `color:${x.color};-webkit-text-fill-color:${x.color};` : ""}` : "";
      return s ? `<span style="${s}">${esc(ch)}</span>` : esc(ch);
    })
    .join("");
}

function textInner(ctx: Ctx, l: z.infer<typeof TextLayer>, paintOverride?: string) {
  ctx.texts.push(l.family, l.lang === "he" ? "Heebo" : "Inter", ...(l.runs ?? []).map((r) => r.family ?? ""));
  const dir = l.dir ?? (l.lang === "he" ? "rtl" : "ltr");
  const fill = l.fill;
  const metal = l.effects.find((e) => e.type === "metallic") as Extract<EffectT, { type: "metallic" }> | undefined;
  let paint = "";
  if (paintOverride) paint = paintOverride;
  else if (metal) paint = `background:${metalCss(metal.tone, metal.angle)};-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;`;
  else if (typeof fill === "string") paint = `color:${fill};`;
  else if ("stops" in fill) paint = `background:${gradientCss(fill)};-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;`;
  else paint = `background:url('${asset(ctx, fill.assetId)}') ${fill.focal.x}% ${fill.focal.y}%/${fill.fit};-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;`;
  const style = [
    `font-family:${fam(l.family)},${l.lang === "he" ? "'Heebo'" : "'Inter'"}`,
    `font-size:${l.size}px`,
    `font-weight:${l.weight}`,
    l.italic ? "font-style:italic" : "",
    `font-optical-sizing:${l.opticalSizing}`,
    `font-kerning:${l.kerning}`,
    l.ligatures === "none" ? "font-variant-ligatures:none" : l.ligatures === "discretionary" ? "font-variant-ligatures:discretionary-ligatures" : "",
    `letter-spacing:${l.tracking}em`,
    `line-height:${l.leading}`,
    `text-align:${l.align}`,
    l.case === "upper" ? "text-transform:uppercase" : l.case === "lower" ? "text-transform:lowercase" : l.case === "small-caps" ? "font-variant-caps:all-small-caps" : "",
    l.wrap === "manual" ? "white-space:nowrap" : `text-wrap:${l.wrap === "normal" ? "wrap" : l.wrap}`,
    l.hanging ? "hanging-punctuation:first last" : "",
    l.stroke ? `-webkit-text-stroke:${l.stroke.width}px ${l.stroke.color};paint-order:stroke fill` : "",
    axesCss(l.axes),
    paint,
  ]
    .filter(Boolean)
    .join(";");
  if (l.path) {
    const id = `p_${l.id}`;
    const pathFill = typeof fill === "string" ? fill : "#111";
    return `<svg width="${l.w}" height="${l.h}" viewBox="0 0 ${l.w} ${l.h}" style="overflow:visible;display:block"><defs><path id="${id}" d="${l.path.d}"/></defs><text direction="${dir}" style="font-family:${fam(l.family)};font-size:${l.size}px;font-weight:${l.weight};letter-spacing:${l.tracking}em;${axesCss(l.axes)}" fill="${pathFill}"${l.stroke ? ` stroke="${l.stroke.color}" stroke-width="${l.stroke.width}" paint-order="stroke"` : ""}><textPath href="#${id}" startOffset="${l.path.startOffset}%" side="${l.path.side}">${esc(l.text ?? l.runs?.map((r) => r.text).join("") ?? "")}</textPath></text></svg>`;
  }
  const jc = l.valign === "middle" ? "center" : l.valign === "bottom" ? "flex-end" : "flex-start";
  const inner = `<div class="t" data-text="${l.id}" data-fit="${l.fit}" lang="${l.lang}" dir="${dir}" style="${style}">${runHtml(l)}</div>`;
  return `<div style="position:absolute;inset:0;display:flex;flex-direction:column;justify-content:${jc}">${inner}</div>`;
}

function vectorInner(l: z.infer<typeof VectorLayer>, forMask = false) {
  const ps = l.paths
    .map((p) => `<path d="${p.d}" fill="${p.fill ?? "none"}"${p.stroke ? ` stroke="${p.stroke}" stroke-width="${p.strokeWidth ?? 1}"` : ""}${p.opacity != null ? ` opacity="${p.opacity}"` : ""}${p.cap ? ` stroke-linecap="${p.cap}"` : ""}${p.join ? ` stroke-linejoin="${p.join}"` : ""}/>`)
    .join("");
  const par = l.preserve === "none" ? "none" : `xMidYMid ${l.preserve}`;
  if (forMask) return `<svg xmlns="http://www.w3.org/2000/svg" width="${l.w}" height="${l.h}" viewBox="${l.viewBox.join(" ")}" preserveAspectRatio="${par}">${ps}</svg>`;
  return `<svg width="100%" height="100%" viewBox="${l.viewBox.join(" ")}" preserveAspectRatio="${par}" style="display:block;overflow:visible">${ps}</svg>`;
}

/**
 * 7D.10: a CSS mask made of the layer's own drawing (an SVG as a data: URL), so an effect meant for the drawing
 * lands on the drawing's pixels only. Before, a vector layer had no mask: grain on two outlined cups painted two
 * translucent rectangles (the 7D.9 fix).
 */
function svgMaskCss(svg: string) {
  // single quotes: this lands inside a style="..." attribute
  const url = `url('data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg).replace(/'/g, "%27")}')`;
  return `-webkit-mask-image:${url};mask-image:${url};-webkit-mask-size:100% 100%;mask-size:100% 100%;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;`;
}

/** The layer's own shape as a mask, for every kind whose shape is not simply its box (null: the box is its shape). */
function shapeMask(l: LayerT): string | null {
  if (l.kind === "vector") return svgMaskCss(vectorInner(l, true));
  if (l.kind === "shape") {
    if (l.shape === "path" || l.shape === "line") return svgMaskCss(shapeInner(l).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" '));
    if (!l.fill && l.stroke) {
      const sw = l.stroke.width;
      const body = l.shape === "ellipse" ? `<ellipse cx="${l.w / 2}" cy="${l.h / 2}" rx="${Math.max(0, l.w / 2 - sw / 2)}" ry="${Math.max(0, l.h / 2 - sw / 2)}"` : `<rect x="${sw / 2}" y="${sw / 2}" width="${Math.max(0, l.w - sw)}" height="${Math.max(0, l.h - sw)}" rx="${l.radius}"`;
      return svgMaskCss(`<svg xmlns="http://www.w3.org/2000/svg" width="${l.w}" height="${l.h}">${body} fill="none" stroke="#000" stroke-width="${sw}"/></svg>`);
    }
    return null;
  }
  if (l.kind === "gradient") return `-webkit-mask-image:${gradientCss(l.gradient)};mask-image:${gradientCss(l.gradient)};`;
  return null;
}

function shapeInner(l: z.infer<typeof ShapeLayer>) {
  if (l.shape === "path" || l.shape === "line") {
    const d = l.shape === "line" ? `M0 ${l.h / 2} L${l.w} ${l.h / 2}` : l.d ?? "";
    const fillPaint = l.fill == null ? "none" : typeof l.fill === "string" ? l.fill : "url(#g)";
    const grad = l.fill && typeof l.fill !== "string" ? svgGradient(l.fill) : "";
    return `<svg width="${l.w}" height="${l.h}" viewBox="0 0 ${l.w} ${l.h}" style="display:block;overflow:visible">${grad}<path d="${d}" fill="${l.shape === "line" ? "none" : fillPaint}"${l.stroke ? ` stroke="${l.stroke.color}" stroke-width="${l.stroke.width}" stroke-linecap="${l.stroke.cap}"${l.stroke.dash ? ` stroke-dasharray="${l.stroke.dash.join(" ")}"` : ""}` : ""}/></svg>`;
  }
  const s = [
    l.fill ? `background:${paintCss(l.fill)}` : "",
    l.shape === "ellipse" ? "border-radius:50%" : `border-radius:${l.radius}px`,
    l.stroke ? `border:${l.stroke.width}px ${l.stroke.dash ? "dashed" : "solid"} ${l.stroke.color}` : "",
  ]
    .filter(Boolean)
    .join(";");
  return `<div style="position:absolute;inset:0;box-sizing:border-box;${s}"></div>`;
}

function svgGradient(g: GradientT) {
  const stops = g.stops.map((s) => `<stop offset="${s.at}%" stop-color="${s.color}"/>`).join("");
  if (g.type === "radial") return `<defs><radialGradient id="g" cx="${g.at.x}%" cy="${g.at.y}%" r="70%">${stops}</radialGradient></defs>`;
  const a = ((g.angle - 90) * Math.PI) / 180;
  return `<defs><linearGradient id="g" x1="${50 - Math.cos(a) * 50}%" y1="${50 - Math.sin(a) * 50}%" x2="${50 + Math.cos(a) * 50}%" y2="${50 + Math.sin(a) * 50}%">${stops}</linearGradient></defs>`;
}

function textureInner(l: z.infer<typeof TextureLayer>) {
  const a = l.amount;
  switch (l.texture) {
    case "noise":
    case "paper":
    case "canvas":
      return `<div style="position:absolute;inset:0;background:${noiseUrl(l.texture, l.seed, l.scale)};background-size:${Math.round(512 * l.scale)}px;opacity:${a}"></div>`;
    case "halftone":
      return `<div style="position:absolute;inset:0;background:radial-gradient(circle,${l.color} 32%,transparent 34%) 0 0/${(8 * l.scale).toFixed(1)}px ${(8 * l.scale).toFixed(1)}px;opacity:${a}"></div>`;
    case "grid":
      return `<div style="position:absolute;inset:0;background:linear-gradient(${l.color} 1px,transparent 1px) 0 0/${(40 * l.scale).toFixed(0)}px ${(40 * l.scale).toFixed(0)}px,linear-gradient(90deg,${l.color} 1px,transparent 1px) 0 0/${(40 * l.scale).toFixed(0)}px ${(40 * l.scale).toFixed(0)}px;opacity:${a}"></div>`;
    case "lines":
      return `<div style="position:absolute;inset:0;background:repeating-linear-gradient(0deg,${l.color} 0 1px,transparent 1px ${(6 * l.scale).toFixed(1)}px);opacity:${a}"></div>`;
    case "risograph":
      return `<div style="position:absolute;inset:0;background:${noiseUrl("noise", l.seed, l.scale * 0.6)};background-size:${Math.round(300 * l.scale)}px;mix-blend-mode:multiply;opacity:${a}"></div><div style="position:absolute;inset:0;background:radial-gradient(circle,${l.color} 30%,transparent 33%) 0 0/${(4 * l.scale).toFixed(1)}px ${(4 * l.scale).toFixed(1)}px;opacity:${a * 0.5}"></div>`;
  }
}

/** Effects painted over the layer's pixels (they must never paint outside them). */
export const OVERLAY_FX = new Set(["directional_light", "light_bounce", "grain", "paper", "print", "metallic"]);

/**
 * Overlays that sit on the layer and are cut to its own pixels: an image by its alpha, a drawing (vector, path,
 * outline) by its own SVG, a gradient by its own alpha, text by its glyphs (a copy of the text painted with the
 * effect, clipped to the letters), a filled rect/ellipse by its box shape. 7D.10: vector, path, outline, gradient
 * and text used to get the whole box.
 */
function overlayEffects(ctx: Ctx, l: LayerT, selfMask: string) {
  const out: string[] = [];
  const specs: { fx: string; blend: string; opacity: number; bg: string }[] = [];
  for (const e of l.effects) {
    if (e.type === "directional_light") specs.push({ fx: "light", blend: e.blend, opacity: e.intensity, bg: `background:linear-gradient(${e.angle}deg,${e.color} 0%,transparent 70%);` });
    else if (e.type === "light_bounce") specs.push({ fx: "bounce", blend: "screen", opacity: e.intensity, bg: `background:radial-gradient(ellipse 70% ${e.size}% at 50% 100%,${e.color},transparent);` });
    else if (e.type === "grain") specs.push({ fx: "grain", blend: "overlay", opacity: e.amount, bg: `background:${noiseUrl("noise", e.seed, e.scale)};background-size:${Math.round(256 * e.scale)}px;` });
    else if (e.type === "paper") specs.push({ fx: "paper", blend: "multiply", opacity: e.amount, bg: `background:${noiseUrl("paper", e.seed, e.scale)};background-size:${Math.round(512 * e.scale)}px;` });
    else if (e.type === "print" && e.style === "halftone") specs.push({ fx: "halftone", blend: "multiply", opacity: e.amount, bg: `background:radial-gradient(circle,rgba(0,0,0,0.9) 30%,transparent 33%) 0 0/${e.size}px ${e.size}px;` });
    else if (e.type === "glass")
      out.push(`<div data-fx="glass-edge" style="position:absolute;inset:0;pointer-events:none;border-radius:inherit;box-shadow:inset 0 1px 0 rgba(255,255,255,${e.edge}),inset 0 0 0 1px rgba(255,255,255,${e.edge * 0.35});background:linear-gradient(160deg,rgba(255,255,255,${e.edge * 0.35}),transparent 40%)"></div>`);
    else if (e.type === "metallic" && l.kind !== "text") specs.push({ fx: "metal", blend: l.kind === "image" ? "overlay" : "normal", opacity: 1, bg: `background:${metalCss(e.tone, e.angle)};` });
  }
  if (!specs.length) return out.join("");
  if (l.kind === "text") {
    if (l.path) {
      ctx.notes.push(`${l.id}: ${specs.map((x) => x.fx).join(", ")} not drawn: text on a path cannot carry an overlay effect yet`);
      return out.join("");
    }
    for (const x of specs)
      out.push(`<div data-fx="${x.fx}" class="fxclip" style="position:absolute;inset:0;pointer-events:none;mix-blend-mode:${x.blend};opacity:${x.opacity}">${textInner(ctx, l, `${x.bg}-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;-webkit-text-stroke-color:transparent;text-shadow:none;`)}</div>`);
    return out.join("");
  }
  const cut = shapeMask(l) ?? selfMask;
  for (const x of specs) out.push(`<div data-fx="${x.fx}" style="position:absolute;inset:0;pointer-events:none;mix-blend-mode:${x.blend};opacity:${x.opacity};${x.bg}${cut}"></div>`);
  return out.join("");
}

/** Shadows and reflections drawn under/around the layer (siblings in its box, before it). */
function underEffects(ctx: Ctx, l: LayerT, imgUrl: string | null, inner = "") {
  const out: string[] = [];
  for (const e of l.effects) {
    if (e.type === "contact_shadow") {
      const w = l.w * e.width;
      out.push(`<div data-fx="contact" style="position:absolute;left:${(l.w - w) / 2}px;top:${l.h - e.height / 2 + e.offsetY}px;width:${w}px;height:${e.height}px;border-radius:50%;background:radial-gradient(closest-side,${e.color},transparent);opacity:${e.opacity};filter:blur(${e.blur}px)"></div>`);
    } else if (e.type === "cast_shadow") {
      // The silhouette (the picture's own alpha, placed the way the picture is) flattened onto the floor and slanted away from the light.
      const fit = (l as { fit?: string }).fit ?? "contain";
      const fitMask = fit === "cover" ? "cover" : fit === "fill" ? "100% 100%" : "contain";
      const sil = imgUrl ? `-webkit-mask-image:url('${imgUrl}');mask-image:url('${imgUrl}');-webkit-mask-size:${fitMask};mask-size:${fitMask};-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;-webkit-mask-position:center;mask-position:center;` : (shapeMask(l) ?? "");
      // 7D.10: text throws the shadow of its letters (a copy painted in the shadow colour), not of its box.
      const body = l.kind === "text" && !l.path ? textInner(ctx, l, `color:${e.color};-webkit-text-fill-color:${e.color};-webkit-text-stroke-color:${e.color};text-shadow:none;`) : "";
      out.push(`<div data-fx="cast" class="${body ? "fxclip-solid" : ""}" style="position:absolute;left:0;top:0;width:${l.w}px;height:${l.h}px;transform-origin:50% 100%;transform:scaleY(${e.length}) skewX(${-e.angle}deg);${body ? "" : `background:${e.color};`}opacity:${e.opacity};filter:blur(${e.blur}px);${sil}">${body}</div>`);
    } else if (e.type === "reflection") {
      const fade = `linear-gradient(180deg,rgba(0,0,0,${e.opacity}) 0%,transparent ${e.height}%)`;
      // 7D.10: every kind mirrors its own drawing (before, only pictures did; the effect did nothing on the rest).
      const body = imgUrl ? `<img src="${imgUrl}" style="width:100%;height:100%;object-fit:${(l as { fit?: string }).fit ?? "contain"}">` : inner ? `<div style="position:absolute;inset:0">${inner}</div>` : "";
      if (body) out.push(`<div data-fx="reflection" style="position:absolute;left:0;top:${l.h + e.gap}px;width:${l.w}px;height:${l.h}px;transform:scaleY(-1);transform-origin:50% 50%;filter:blur(${e.blur}px);-webkit-mask-image:${fade.replace("180deg", "0deg")};mask-image:${fade.replace("180deg", "0deg")};pointer-events:none">${body}</div>`);
    }
  }
  void ctx;
  return out.join("");
}

function filterCss(l: LayerT) {
  const f: string[] = [];
  for (const e of l.effects) {
    if (e.type === "drop_shadow") f.push(`drop-shadow(${e.dx}px ${e.dy}px ${e.blur}px ${e.color})`);
    else if (e.type === "dof") f.push(`blur(${e.blur}px)`);
    else if (e.type === "glow") f.push(`drop-shadow(0 0 ${e.blur}px ${e.color})`.repeat(1) + (e.strength > 0.5 ? ` drop-shadow(0 0 ${e.blur / 2}px ${e.color})` : ""));
    else if (e.type === "adjust") f.push(`brightness(${e.brightness}) contrast(${e.contrast}) saturate(${e.saturate}) hue-rotate(${e.hue}deg) grayscale(${e.grayscale}) sepia(${e.sepia})`);
  }
  return f.length ? `filter:${f.join(" ")};` : "";
}

/** What a protected layer may not have: anything that changes its pixels. Placement and shadows are fine. */
const PIXEL_FX = new Set(["directional_light", "light_bounce", "dof", "grain", "paper", "print", "metallic", "adjust", "glow"]);
export function protectedProblems(layers: LayerT[], out: string[] = []): string[] {
  for (const l of layers) {
    if (l.protected) {
      for (const e of l.effects) if (PIXEL_FX.has(e.type)) out.push(`${l.id}: "${e.type}" would change the protected product's pixels`);
      if (l.blend !== "normal") out.push(`${l.id}: blend "${l.blend}" would change the protected product's colours`);
      if (l.opacity < 1) out.push(`${l.id}: a protected layer must stay fully opaque`);
      if (l.kind === "image" && l.fit === "fill") out.push(`${l.id}: fit "fill" would distort the protected product's shape`);
      if (l.mask?.shape || l.mask?.fade) out.push(`${l.id}: a protected layer may not be cut (only by its own cut-out)`);
    }
    if (l.kind === "group") protectedProblems(l.children, out);
  }
  return out;
}

function layerHtml(ctx: Ctx, l: LayerT, z: number): string {
  if (l.hidden) return "";
  const fl = l.flip === "x" ? " scaleX(-1)" : l.flip === "y" ? " scaleY(-1)" : l.flip === "xy" ? " scale(-1,-1)" : "";
  const transform = `transform-origin:${l.anchor.x * 100}% ${l.anchor.y * 100}%;transform:rotate(${l.rotate}deg) scale(${l.scale})${fl};`;
  const box = `position:absolute;left:${l.x}px;top:${l.y}px;width:${l.w}px;height:${l.h}px;z-index:${z};${transform}opacity:${l.opacity};mix-blend-mode:${l.blend};`;
  const mask = l.mask ? maskCss(ctx, l.mask, l.w, l.h) + ";" : "";
  let imgUrl: string | null = null;
  let inner = "";
  let selfMask = "";
  switch (l.kind) {
    case "image": {
      imgUrl = asset(ctx, l.assetId);
      inner = `<img data-role="${l.protected ? "product" : "art"}" src="${imgUrl}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:${l.fit};object-position:${l.focal.x}% ${l.focal.y}%">`;
      const fitMask = l.fit === "fill" ? "100% 100%" : l.fit;
      selfMask = `-webkit-mask-image:url('${imgUrl}');mask-image:url('${imgUrl}');-webkit-mask-size:${fitMask};mask-size:${fitMask};-webkit-mask-position:${l.focal.x}% ${l.focal.y}%;mask-position:${l.focal.x}% ${l.focal.y}%;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;`;
      break;
    }
    case "text":
      inner = textInner(ctx, l);
      break;
    case "shape":
      inner = shapeInner(l);
      if (l.shape === "ellipse") selfMask = "border-radius:50%;";
      else if (l.shape === "rect") selfMask = `border-radius:${l.radius}px;overflow:hidden;`;
      break;
    case "vector":
      inner = vectorInner(l);
      break;
    case "gradient":
      inner = `<div style="position:absolute;inset:0;background:${gradientCss(l.gradient)}"></div>`;
      break;
    case "texture":
      inner = textureInner(l);
      break;
    case "group": {
      // 7D.10: a group's overlay effects go to each child, cut to that child's own pixels (a group has no shape).
      const pass = l.effects.filter((e) => OVERLAY_FX.has(e.type) && !(e.type === "print" && e.style !== "halftone"));
      inner = l.children.map((c, i) => layerHtml(ctx, pass.length ? ({ ...c, effects: [...c.effects, ...pass] } as LayerT) : c, i + 1)).join("");
      break;
    }
  }
  const glass = l.effects.find((e) => e.type === "glass") as Extract<EffectT, { type: "glass" }> | undefined;
  const glassCss = glass ? `backdrop-filter:blur(${glass.blur}px) saturate(1.2);-webkit-backdrop-filter:blur(${glass.blur}px) saturate(1.2);background:${glass.tint};${l.kind === "shape" ? (l.shape === "ellipse" ? "border-radius:50%;" : `border-radius:${l.radius}px;`) : ""}` : "";
  const misreg = l.effects.find((e) => e.type === "print" && e.style === "misregister") as Extract<EffectT, { type: "print" }> | undefined;
  const misCss = misreg && l.kind === "text" ? `text-shadow:${(misreg.amount * 6).toFixed(1)}px 0 ${misreg.colors[0]},${(-misreg.amount * 6).toFixed(1)}px ${(misreg.amount * 3).toFixed(1)}px ${misreg.colors[1]};` : "";
  const group = l.kind === "group" ? `${l.clip ? "overflow:hidden;" : ""}${l.isolate ? "isolation:isolate;" : ""}` : "";
  const content = `<div data-content="${l.id}" style="position:absolute;inset:0;${filterCss(l)}${mask}${glassCss}${misCss}${group}">${inner}${l.kind === "group" ? overlayEffects(ctx, { ...l, effects: l.effects.filter((e) => !OVERLAY_FX.has(e.type)) } as LayerT, selfMask) : overlayEffects(ctx, l, selfMask)}</div>`;
  return `<div data-layer="${l.id}" data-kind="${l.kind}"${l.protected ? ' data-protected="1"' : ""} style="${box}">${underEffects(ctx, l, imgUrl, l.kind === "group" ? "" : inner)}${content}</div>`;
}

/** T5: exported so the readability check measures text at its fitted size (inspectPage prepare). */
export const FIT_AND_PROBE = `(async () => {
  await document.fonts.ready;
  // Fit text after the real font has loaded: binary search on the size until the longest line fills the box.
  for (const t of document.querySelectorAll("[data-text]")) {
    const mode = t.dataset.fit; if (mode === "none") continue;
    const box = t.closest("[data-layer]"); const W = box.clientWidth, H = box.clientHeight;
    t.style.width = "max-content"; t.style.maxWidth = "none";
    let lo = 4, hi = 2000;
    for (let k = 0; k < 26; k++) { const mid = (lo + hi) / 2; t.style.fontSize = mid + "px"; const ok = t.scrollWidth <= W && (mode !== "box" || t.scrollHeight <= H); if (ok) lo = mid; else hi = mid; }
    t.style.fontSize = lo + "px";
  }
  const layers = [...document.querySelectorAll("[data-layer]")].map((e) => {
    const r = e.getBoundingClientRect();
    const t = e.querySelector(":scope > [data-content] [data-text]");
    let text = null;
    if (t && e.dataset.kind === "text") {
      const cs = getComputedStyle(t); const fam = cs.fontFamily.split(",")[0].trim();
      const rng = document.createRange(); rng.selectNodeContents(t); const rr = rng.getBoundingClientRect();
      // A new line starts where a box no longer overlaps the line above (moved glyphs and mixed sizes still overlap their own line).
      const rs = [...rng.getClientRects()].filter((c) => c.height > 0).sort((a, b) => a.top - b.top); let lines = 0, bottom = -1e9;
      for (const c of rs) { if (c.top >= bottom - 2) { lines++; bottom = c.bottom; } else bottom = Math.max(bottom, c.bottom); }
      lines = Math.max(1, lines, (t.innerText || "").trimEnd().split(String.fromCharCode(10)).length); // very mixed sizes overlap; hard breaks still count
      // 7D.6: each piece of text is checked in the font it is drawn in. A text of runs (Rubik for "420 ₪", Heebo for
      // the rest) was checked as a whole in the layer's own font: Heebo's digits face was never needed, so never
      // loaded, and the check said "Heebo did not load" for a picture drawn correctly (the 02 replay).
      const own = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("");
      const parts = [t, ...t.querySelectorAll("*")].map((el) => [el, own(el)]).filter(([, s]) => s.trim());
      const ok = (el, s) => { const c = getComputedStyle(el); const f = c.fontFamily.split(",")[0].trim(); return document.fonts.check(c.fontStyle + " " + c.fontWeight + " " + c.fontSize + " " + f, s); };
      const bad = parts.find(([el, s]) => !ok(el, s));
      const badFam = bad ? getComputedStyle(bad[0]).fontFamily.split(",")[0].trim() : fam;
      text = { family: badFam.replace(/^["']|["']$/g, ""), loaded: parts.length ? !bad : document.fonts.check(cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + fam, "a"), size: parseFloat(cs.fontSize), lines,
        overflow: t.scrollWidth > e.clientWidth + 1 || t.scrollHeight > e.clientHeight + 1, ink: { x0: rr.left, x1: rr.right, y0: rr.top, y1: rr.bottom } };
      // 7D.11: the letters themselves, top and bottom (the line box above carries the font's ascent and descent,
      // which the eye does not see): what the room between two text blocks is measured on.
      try {
        const cv = document.createElement("canvas").getContext("2d"); cv.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
        const words = (t.innerText || "").split(String.fromCharCode(10)).filter((x) => x.trim());
        const m0 = cv.measureText(words[0] || "a"), m1 = cv.measureText(words[words.length - 1] || "a");
        const lead = Math.max(0, (rr.height / Math.max(1, lines) - (m0.fontBoundingBoxAscent + m0.fontBoundingBoxDescent)) / 2);
        const top = m0.fontBoundingBoxAscent - m0.actualBoundingBoxAscent, bot = m1.fontBoundingBoxDescent - m1.actualBoundingBoxDescent;
        if (isFinite(top) && isFinite(bot)) text.glyph = { x0: rr.left, x1: rr.right, y0: rr.top + Math.max(0, top + lead), y1: rr.bottom - Math.max(0, bot + lead) };
      } catch (err) {}
    }
    return { id: e.dataset.layer, kind: e.dataset.kind, protected: e.dataset.protected === "1", box: { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }, text };
  });
  return { layers, width: innerWidth, height: innerHeight };
})()`;

export type Probe = { layers: { id: string; kind: string; protected: boolean; box: { x0: number; x1: number; y0: number; y1: number }; text: null | { family: string; loaded: boolean; size: number; lines: number; overflow: boolean; ink: { x0: number; x1: number; y0: number; y1: number }; glyph?: { x0: number; x1: number; y0: number; y1: number } } }[]; width: number; height: number };

/** The page for a document (and the asset ids it used). Throws on a missing picture or an unknown font. */
export function compile(ws: string, doc: LayerDocT, only?: string, opts: { transparent?: boolean } = {}): { html: string; used: string[]; notes: string[] } {
  const ctx: Ctx = { ws, defs: [], used: new Set(), assets: new Map(), texts: [], notes: [] };
  const pick = only ? doc.layers.filter((l) => l.id === only) : doc.layers;
  const body = pick.map((l, i) => layerHtml(ctx, l, i + 1)).join("");
  const bg = only ? "transparent" : paintCss(doc.background);
  const fams = [...new Set(ctx.texts.filter(Boolean))];
  const fontCss = fontsFor(fams.map((f) => `"${f}"`).join(";") + ";") + variableFaces(fams);
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${fontCss}html,body{margin:0;padding:0;width:${doc.width}px;height:${doc.height}px;overflow:hidden;background:${only || opts.transparent ? "transparent" : "#fff"}}#c{position:relative;width:${doc.width}px;height:${doc.height}px;overflow:hidden;isolation:isolate;background:${bg}}#c *{box-sizing:border-box}.t{width:100%;margin:0}bdi{unicode-bidi:isolate}.fxclip [data-text] *{color:transparent!important;-webkit-text-fill-color:transparent!important;-webkit-text-stroke-color:transparent!important;text-shadow:none!important}.fxclip-solid [data-text] *{color:inherit!important;-webkit-text-fill-color:inherit!important;-webkit-text-stroke-color:inherit!important;background:none!important}</style></head><body><div id="c">${body}</div></body></html>`;
  return { html, used: [...ctx.used], notes: [...new Set(ctx.notes)] };
}

export type Composed = { asset: AssetMeta; probe: Probe; ms: number; problems: string[]; preserved: PreserveReport[]; /** effects that draw nothing on this kind of layer (7D.10: said, not silent) */ notes: string[] };

/**
 * Draw a document and save the picture as a new asset whose parents are every picture it used and whose
 * step is the whole document: the picture can always be drawn again from it.
 */
export async function compose(ws: string, input: unknown, note?: string): Promise<Composed> {
  const doc = LayerDoc.parse(input);
  const problems = protectedProblems(doc.layers);
  if (problems.length) throw new Error(`protected product: ${problems.join("; ")}`);
  const t0 = performance.now();
  const { html, used, notes } = compile(ws, doc);
  const { image, probe } = await renderProbed<Probe>(html, doc.width, doc.height, FIT_AND_PROBE);
  const out: string[] = [];
  for (const l of probe.layers) if (l.text && !l.text.loaded) out.push(`${l.id}: font ${l.text.family} did not load`);
  const preserved = await checkDoc(ws, image, doc);
  for (const p of preserved) if (p.verdict === "changed") out.push(`${p.layer}: protected product changed (${p.change === "light_colour" ? "light/colour" : "structure"}, ${p.changedPct}% of its pixels): ${p.note}`);
  // 7D.5-D: a cover nobody declared is refused (declare it with why, or move the layer); a declared one is reported, not refused.
  for (const p of preserved) if (p.cover?.kind === "undeclared") out.push(`${p.layer}: protected product covered without a declared reason: ${p.cover.note}`);
  const asset = await putAsset(ws, image, { origin: "composed", parents: used, op: { name: "compose", params: doc as unknown as Record<string, unknown> }, note });
  return { asset, probe, ms: Math.round(performance.now() - t0), problems: out, preserved, notes };
}

/** Each layer drawn alone on transparency, in place (the plates an animation moves separately). */
export async function plates(ws: string, input: unknown): Promise<{ id: string; asset: AssetMeta }[]> {
  const doc = LayerDoc.parse(input);
  const out: { id: string; asset: AssetMeta }[] = [];
  for (const l of doc.layers) {
    if (l.hidden) continue;
    const { html, used } = compile(ws, doc, l.id);
    const { image } = await renderProbed<Probe>(html, doc.width, doc.height, FIT_AND_PROBE, { transparent: true });
    out.push({ id: l.id, asset: await putAsset(ws, image, { origin: "rendered", parents: used, op: { name: "plate", params: { layer: l.id } } }) });
  }
  return out;
}

/** A layer sheet: the final picture and every layer on its own, on a checkerboard, labelled. */
export async function layerSheet(ws: string, input: unknown, finalId: string, plateList: { id: string; asset: AssetMeta }[]): Promise<Buffer> {
  const doc = LayerDoc.parse(input);
  const cell = 300;
  const s = cell / Math.max(doc.width, doc.height);
  const items = [{ id: "final", uri: dataUri(getAsset(ws, finalId)!) }, ...plateList.map((p) => ({ id: p.id, uri: dataUri(getAsset(ws, p.asset.id)!) }))];
  const cols = 4;
  const rows = Math.ceil(items.length / cols);
  const W = cols * (cell + 20) + 20, H = rows * (cell * (doc.height / Math.max(doc.width, doc.height)) + 60) + 20;
  const kinds = new Map<string, string>();
  const walk = (ls: LayerT[]) => ls.forEach((l) => { kinds.set(l.id, `${l.kind}${l.blend !== "normal" ? " · " + l.blend : ""}${l.protected ? " · protected" : ""}${l.effects.length ? " · " + l.effects.map((e) => e.type).join("+") : ""}`); if (l.kind === "group") walk(l.children); });
  walk(doc.layers);
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${fontsFor('"Inter";')}body{margin:0;background:#1b1b1d;font-family:"Inter",sans-serif;color:#ddd}.g{display:grid;grid-template-columns:repeat(${cols},${cell}px);gap:20px;padding:20px}.c img{width:${doc.width * s}px;height:${doc.height * s}px;display:block;background:repeating-conic-gradient(#3a3a3d 0 25%,#2a2a2d 0 50%) 0 0/16px 16px}.c b{display:block;font-size:13px;margin-top:6px}.c i{display:block;font-size:11px;color:#999;font-style:normal}</style></head><body><div class="g">${items
    .map((it, i) => `<div class="c"><img src="${it.uri}"><b>${i === 0 ? "final" : `${i}. ${esc(it.id)}`}</b><i>${esc(kinds.get(it.id) ?? "")}</i></div>`)
    .join("")}</div></body></html>`;
  const { image } = await renderProbed<null>(html, W, Math.ceil(H), "null");
  return image;
}

/** Everything an animation needs, without drawing anything new. */
export function handoff(ws: string, input: unknown, probe: Probe, plateList: { id: string; asset: AssetMeta }[]) {
  const doc = LayerDoc.parse(input);
  const plateOf = new Map(plateList.map((p) => [p.id, p.asset.id]));
  const flat: LayerT[] = [];
  const walk = (ls: LayerT[]) => ls.forEach((l) => { flat.push(l); if (l.kind === "group") walk(l.children); });
  walk(doc.layers);
  const boxes = new Map(probe.layers.map((p) => [p.id, p]));
  return {
    version: 1,
    canvas: { width: doc.width, height: doc.height, background: doc.background },
    layers: flat.map((l, i) => {
      const src = l.kind === "image" ? l.assetId : l.kind === "text" && typeof l.fill === "object" && "assetId" in l.fill ? l.fill.assetId : null;
      return {
        id: l.id,
        kind: l.kind,
        order: i,
        plate: plateOf.get(l.id) ?? null,
        box: { x: l.x, y: l.y, w: l.w, h: l.h },
        drawn: boxes.get(l.id)?.box ?? null,
        anchor: l.anchor,
        rotate: l.rotate,
        scale: l.scale,
        opacity: l.opacity,
        blend: l.blend,
        depth: l.motion?.depth ?? (l.kind === "gradient" || l.kind === "texture" ? 0 : l.kind === "text" ? 0.7 : 0.5),
        role: l.motion?.role ?? null,
        motion: l.motion?.options ?? [],
        mask: l.mask ?? null,
        protected: l.protected,
        lighting: l.effects.filter((e) => ["directional_light", "light_bounce", "cast_shadow", "contact_shadow", "reflection"].includes(e.type)),
        text: l.kind === "text" ? { text: l.text ?? l.runs?.map((r) => r.text).join("") ?? "", lang: l.lang, family: l.family, size: boxes.get(l.id)?.text?.size ?? l.size } : null,
        provenance: src ? lineage(ws, src).map((m) => ({ id: m.id, origin: m.origin, op: m.op?.name ?? null, provider: m.provider ?? null })) : [],
      };
    }),
  };
}


// ---- 7D.4: a fix is a small patch, not the whole document written again ----------------------

export const LayerChange = z.union([
  z.object({ set: z.object({ id: z.string() }).catchall(z.unknown()) }),
  z.object({ remove: z.string() }),
  z.object({ add: z.object({ id: z.string() }).catchall(z.unknown()), after: z.string().nullable().optional() }),
  z.object({ move: z.string(), after: z.string().nullable() }),
  z.object({ doc: z.object({ background: z.string().optional(), intent: z.record(z.string(), z.unknown()).optional(), caption: z.string().optional() }) }),
]);
export type LayerChangeT = z.infer<typeof LayerChange>;

type Raw = Record<string, unknown> & { layers?: Raw[]; children?: Raw[]; id?: string };
function findList(list: Raw[], id: string): { list: Raw[]; i: number } | null {
  const i = list.findIndex((l) => l.id === id);
  if (i >= 0) return { list, i };
  for (const l of list) if (Array.isArray(l.children)) { const f = findList(l.children, id); if (f) return f; }
  return null;
}

/** Apply changes to a copy of a document. Unknown ids are reported, never guessed. */
export function applyChanges(docIn: Record<string, unknown>, changes: LayerChangeT[]): { doc: Record<string, unknown>; problems: string[] } {
  const doc = structuredClone(docIn) as Raw;
  const layers = (doc.layers ??= []) as Raw[];
  const problems: string[] = [];
  for (const c of changes) {
    if ("set" in c) {
      const f = findList(layers, c.set.id);
      if (!f) problems.push(`no layer "${c.set.id}"`);
      else f.list[f.i] = { ...f.list[f.i], ...c.set };
    } else if ("remove" in c) {
      const f = findList(layers, c.remove);
      if (!f) problems.push(`no layer "${c.remove}"`);
      else f.list.splice(f.i, 1);
    } else if ("add" in c) {
      if (findList(layers, c.add.id)) { problems.push(`layer "${c.add.id}" exists: use set`); continue; }
      if (c.after) {
        const f = findList(layers, c.after);
        if (!f) problems.push(`no layer "${c.after}" to add after`);
        else f.list.splice(f.i + 1, 0, c.add);
      } else if (c.after === null) layers.unshift(c.add);
      else layers.push(c.add);
    } else if ("move" in c) {
      const f = findList(layers, c.move);
      if (!f) { problems.push(`no layer "${c.move}"`); continue; }
      const [l] = f.list.splice(f.i, 1);
      if (c.after === null) f.list.unshift(l);
      else {
        const g = findList(layers, c.after);
        if (!g) { f.list.splice(f.i, 0, l); problems.push(`no layer "${c.after}" to move after`); }
        else g.list.splice(g.i + 1, 0, l);
      }
    } else if ("doc" in c) Object.assign(doc, c.doc);
  }
  return { doc, problems };
}
