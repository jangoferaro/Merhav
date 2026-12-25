import { z } from "zod";
import { EXTRA_FONTS } from "./extraFonts";
import { DrawnSchema, lookInks, shapeSvg } from "./logo";

/**
 * The business's brand kit: its logo (uploaded, or set in type by us when there is none), its colours
 * and its "voice" (a display font with a body font). One kit feeds everything: the business page, the
 * studio's posts and videos, the profile picture, the covers. Logos we make are typographic, the way a
 * good designer starts: the name, set well, in the right letters and colours. No clip art.
 */

export type FontCat = "serif" | "sans" | "display" | "hand" | "mono";
/** `local`: a file of ours (server/fonts/extra), one file per weight with every glyph; else a Fontsource package. */
type Face = { pkg: string; id: string; name: string; cat: FontCat; weights: number[]; subsets: ("hebrew" | "latin")[]; local?: true };
const f = (name: string, cat: FontCat, weights: number[], id: string, subsets: Face["subsets"] = ["hebrew", "latin"]): Face => ({ pkg: `@fontsource/${id}`, id, name, cat, weights, subsets });

/**
 * Every free Google font that writes Hebrew (open licence, OFL), and a few Latin ones for Italy.
 * Left out: coding fonts and Japanese families that only carry a few Hebrew letters.
 */
export const FONTS = {
  "alef": f("Alef", "sans", [400,700], "alef"),
  "amatic-sc": f("Amatic SC", "hand", [400,700], "amatic-sc"),
  "arimo": f("Arimo", "sans", [400,500,600,700], "arimo"),
  "assistant": f("Assistant", "sans", [200,300,400,500,600,700,800], "assistant"),
  "bellefair": f("Bellefair", "serif", [400], "bellefair"),
  "bona-nova": f("Bona Nova", "serif", [400,700], "bona-nova"),
  "bona-nova-sc": f("Bona Nova SC", "serif", [400,700], "bona-nova-sc"),
  "cardo": f("Cardo", "serif", [400,700], "cardo"),
  "cousine": f("Cousine", "mono", [400,700], "cousine"),
  "david-libre": f("David Libre", "serif", [400,500,700], "david-libre"),
  "frank-ruhl-libre": f("Frank Ruhl Libre", "serif", [300,400,500,600,700,800,900], "frank-ruhl-libre"),
  "fredoka": f("Fredoka", "sans", [300,400,500,600,700], "fredoka"),
  "google-sans": f("Google Sans", "sans", [400,500,600,700], "google-sans"),
  "gveret-levin": f("Gveret Levin", "hand", [400], "gveret-levin"),
  "handjet": f("Handjet", "display", [100,200,300,400,500,600,700,800,900], "handjet"),
  "heebo": f("Heebo", "sans", [100,200,300,400,500,600,700,800,900], "heebo"),
  "ibm-plex-sans-hebrew": f("IBM Plex Sans Hebrew", "sans", [100,200,300,400,500,600,700], "ibm-plex-sans-hebrew"),
  "karantina": f("Karantina", "display", [300,400,700], "karantina"),
  "libertinus-serif": f("Libertinus Serif", "serif", [400,600,700], "libertinus-serif"),
  "lunasima": f("Lunasima", "sans", [400,700], "lunasima"),
  "miriam-libre": f("Miriam Libre", "sans", [400,500,600,700], "miriam-libre"),
  "noto-rashi-hebrew": f("Noto Rashi Hebrew", "serif", [100,200,300,400,500,600,700,800,900], "noto-rashi-hebrew"),
  "noto-sans-hebrew": f("Noto Sans Hebrew", "sans", [100,200,300,400,500,600,700,800,900], "noto-sans-hebrew"),
  "noto-serif-hebrew": f("Noto Serif Hebrew", "serif", [100,200,300,400,500,600,700,800,900], "noto-serif-hebrew"),
  "open-sans": f("Open Sans", "sans", [300,400,500,600,700,800], "open-sans"),
  "playpen-sans-hebrew": f("Playpen Sans Hebrew", "hand", [100,200,300,400,500,600,700,800], "playpen-sans-hebrew"),
  "rubik": f("Rubik", "sans", [300,400,500,600,700,800,900], "rubik"),
  "rubik-80s-fade": f("Rubik 80s Fade", "display", [400], "rubik-80s-fade"),
  "rubik-beastly": f("Rubik Beastly", "display", [400], "rubik-beastly"),
  "rubik-broken-fax": f("Rubik Broken Fax", "display", [400], "rubik-broken-fax"),
  "rubik-bubbles": f("Rubik Bubbles", "display", [400], "rubik-bubbles"),
  "rubik-burned": f("Rubik Burned", "display", [400], "rubik-burned"),
  "rubik-dirt": f("Rubik Dirt", "display", [400], "rubik-dirt"),
  "rubik-distressed": f("Rubik Distressed", "display", [400], "rubik-distressed"),
  "rubik-doodle-shadow": f("Rubik Doodle Shadow", "display", [400], "rubik-doodle-shadow"),
  "rubik-doodle-triangles": f("Rubik Doodle Triangles", "display", [400], "rubik-doodle-triangles"),
  "rubik-gemstones": f("Rubik Gemstones", "display", [400], "rubik-gemstones"),
  "rubik-glitch": f("Rubik Glitch", "display", [400], "rubik-glitch"),
  "rubik-glitch-pop": f("Rubik Glitch Pop", "display", [400], "rubik-glitch-pop"),
  "rubik-iso": f("Rubik Iso", "display", [400], "rubik-iso"),
  "rubik-lines": f("Rubik Lines", "display", [400], "rubik-lines"),
  "rubik-maps": f("Rubik Maps", "display", [400], "rubik-maps"),
  "rubik-marker-hatch": f("Rubik Marker Hatch", "display", [400], "rubik-marker-hatch"),
  "rubik-maze": f("Rubik Maze", "display", [400], "rubik-maze"),
  "rubik-microbe": f("Rubik Microbe", "display", [400], "rubik-microbe"),
  "rubik-moonrocks": f("Rubik Moonrocks", "display", [400], "rubik-moonrocks"),
  "rubik-pixels": f("Rubik Pixels", "display", [400], "rubik-pixels"),
  "rubik-puddles": f("Rubik Puddles", "display", [400], "rubik-puddles"),
  "rubik-scribble": f("Rubik Scribble", "display", [400], "rubik-scribble"),
  "rubik-spray-paint": f("Rubik Spray Paint", "display", [400], "rubik-spray-paint"),
  "rubik-storm": f("Rubik Storm", "display", [400], "rubik-storm"),
  "rubik-vinyl": f("Rubik Vinyl", "display", [400], "rubik-vinyl"),
  "rubik-wet-paint": f("Rubik Wet Paint", "display", [400], "rubik-wet-paint"),
  "secular-one": f("Secular One", "sans", [400], "secular-one"),
  "solitreo": f("Solitreo", "hand", [400], "solitreo"),
  "suez-one": f("Suez One", "serif", [400], "suez-one"),
  "tinos": f("Tinos", "serif", [400,700], "tinos"),
  "varela-round": f("Varela Round", "sans", [400], "varela-round"),
  fraunces: f("Fraunces", "serif", [400, 600], "fraunces", ["latin"]),
  "cormorant-garamond": f("Cormorant Garamond", "serif", [400, 500, 600], "cormorant-garamond", ["latin"]),
  anton: f("Anton", "display", [400], "anton", ["latin"]),
  manrope: f("Manrope", "sans", [400, 700, 800], "manrope", ["latin"]),
  inter: f("Inter", "sans", [400, 600], "inter", ["latin"]),
  "playfair-display": f("Playfair Display", "serif", [400, 700], "playfair-display", ["latin"]),
  "dm-serif-display": f("DM Serif Display", "serif", [400], "dm-serif-display", ["latin"]),
  "bebas-neue": f("Bebas Neue", "display", [400], "bebas-neue", ["latin"]),
  "dm-sans": f("DM Sans", "sans", [400, 500, 700], "dm-sans", ["latin"]),
  ...EXTRA_FONTS,
} as const satisfies Record<string, Face>;
export type FontId = keyof typeof FONTS;
export const FONT_IDS = Object.keys(FONTS) as FontId[];
const face = (id: FontId): Face => FONTS[id];
/** The fonts that write this market's language. */
export const marketFonts = (market: "he" | "it") => FONT_IDS.filter((id) => face(id).subsets.includes(market === "he" ? "hebrew" : "latin"));
export const fontCat = (id: FontId) => face(id).cat;

/** Family name as CSS knows it. */
export const family = (id: FontId) => face(id).name;
/** The weight to set a name in: the one asked for if the font has it, else the nearest. */
export const nearestWeight = (id: FontId, want: number) => [...face(id).weights].sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || b - a)[0];

export type FontSet = { display: FontId; weight: number; body: FontId; upper?: boolean; tracking?: string };
/** A voice: how the business's name and headings look. Each has a Hebrew and a Latin set. */
export const VOICES = {
  classic: { he: { display: "frank-ruhl-libre", weight: 500, body: "assistant" }, it: { display: "fraunces", weight: 600, body: "dm-sans" } },
  elegant: { he: { display: "bellefair", weight: 400, body: "assistant" }, it: { display: "cormorant-garamond", weight: 500, body: "dm-sans", tracking: "0.02em" } },
  luxury: { he: { display: "bona-nova", weight: 400, body: "assistant", tracking: "0.04em" }, it: { display: "bona-nova", weight: 400, body: "dm-sans", upper: true, tracking: "0.12em" } },
  literary: { he: { display: "david-libre", weight: 700, body: "assistant" }, it: { display: "playfair-display", weight: 700, body: "dm-sans" } },
  heritage: { he: { display: "suez-one", weight: 400, body: "assistant" }, it: { display: "dm-serif-display", weight: 400, body: "dm-sans" } },
  modern: { he: { display: "rubik", weight: 700, body: "rubik", tracking: "-0.02em" }, it: { display: "rubik", weight: 700, body: "rubik", tracking: "-0.02em" } },
  clean: { he: { display: "heebo", weight: 800, body: "heebo", tracking: "-0.03em" }, it: { display: "manrope", weight: 800, body: "inter", tracking: "-0.03em" } },
  tech: { he: { display: "ibm-plex-sans-hebrew", weight: 600, body: "ibm-plex-sans-hebrew" }, it: { display: "ibm-plex-sans-hebrew", weight: 600, body: "inter" } },
  strong: { he: { display: "secular-one", weight: 400, body: "assistant" }, it: { display: "bebas-neue", weight: 400, body: "dm-sans", tracking: "0.04em" } },
  poster: { he: { display: "karantina", weight: 700, body: "heebo" }, it: { display: "anton", weight: 400, body: "dm-sans", upper: true } },
  soft: { he: { display: "varela-round", weight: 400, body: "assistant" }, it: { display: "varela-round", weight: 400, body: "dm-sans" } },
  playful: { he: { display: "fredoka", weight: 600, body: "fredoka" }, it: { display: "fredoka", weight: 600, body: "dm-sans" } },
  handmade: { he: { display: "amatic-sc", weight: 700, body: "assistant", tracking: "0.02em" }, it: { display: "amatic-sc", weight: 700, body: "dm-sans", tracking: "0.04em" } },
} as const satisfies Record<string, { he: FontSet; it: FontSet }>;
export type VoiceId = keyof typeof VOICES;
export const VOICE_IDS = Object.keys(VOICES) as VoiceId[];
export const voiceSet = (v: VoiceId, market: "he" | "it"): FontSet => VOICES[v]?.[market] ?? VOICES.classic[market];

/**
 * The fonts the kit actually uses: its voice, with the owner's own picks on top. Previews of a voice
 * (opts.voice) show the voice as it is; a preview of a font (opts.font) puts that font on the name.
 */
export function kitSet(k: { voice: VoiceId; font?: FontId | ""; weight?: number; bodyFont?: FontId | "" }, market: "he" | "it", o: { voice?: VoiceId; font?: FontId } = {}): FontSet {
  const base = voiceSet(o.voice ?? k.voice, market);
  const ok = (id: string | undefined): id is FontId => !!id && id in FONTS && marketFonts(market).includes(id as FontId);
  const disp = o.font ?? (o.voice ? "" : k.font);
  const body = o.voice ? "" : k.bodyFont;
  const out: FontSet = { ...base };
  if (ok(disp) && (disp !== base.display || k.weight)) Object.assign(out, { display: disp, weight: nearestWeight(disp, k.weight ?? base.weight), upper: false, tracking: undefined });
  if (ok(body)) out.body = body;
  return out;
}

export const LAYOUTS = ["wordmark", "dot", "monogram", "stacked", "line", "badge"] as const;
export type LogoLayout = (typeof LAYOUTS)[number];

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const PaletteSchema = z.object({ primary: hex, secondary: hex, accent: hex, ink: hex, paper: hex });
export type Palette = z.infer<typeof PaletteSchema>;

/** One complete logo design: the name set in a font, a layout and colours, and a sentence on why. */
export const ConceptSchema = z.object({
  title: z.string().max(40).default(""),
  why: z.string().max(220).default(""),
  font: z.enum(FONT_IDS as [FontId, ...FontId[]]),
  /** The weight the name's face looks right in. Absent: the voice's. */
  weight: z.number().int().min(100).max(900).optional().catch(undefined),
  bodyFont: z.enum(FONT_IDS as [FontId, ...FontId[]]),
  layout: z.enum(LAYOUTS),
  palette: PaletteSchema,
  tagline: z.string().max(60).default(""),
});
export type Concept = z.infer<typeof ConceptSchema>;

export const BrandKitSchema = z.object({
  /** The name as it appears in the logo (often shorter than the legal name). */
  name: z.string().max(40).default(""),
  initials: z.string().max(3).default(""),
  tagline: z.string().max(60).default(""),
  /** What a name of first letters stands for ("ששכ״ז"), as the owner said it. Absent where there is nothing to say. */
  stands: z.string().max(80).optional().catch(undefined),
  voice: z.enum(VOICE_IDS as [VoiceId, ...VoiceId[]]).catch("classic").default("classic"),
  layout: z.enum(LAYOUTS).catch("wordmark").default("wordmark"),
  /** A font the owner picked for the name, in place of the voice's (empty: the voice decides). */
  font: z.enum(FONT_IDS as [FontId, ...FontId[]]).or(z.literal("")).catch("").default(""),
  /** The weight that font is set in. Absent unless our designer chose it (no default), so a kit without one is stored as before. */
  weight: z.number().int().min(100).max(900).optional().catch(undefined),
  /** And for text. */
  bodyFont: z.enum(FONT_IDS as [FontId, ...FontId[]]).or(z.literal("")).catch("").default(""),
  palette: PaletteSchema.nullable().catch(null).default(null),
  /** A logo the owner uploaded (studio media id); when set it is the logo, and ours is not used. */
  logoMediaId: z.string().max(64).default(""),
  /** How the brand's drawn films move: "lyrical" (long, eased) or "snap" (quick, with a small bounce). */
  motion: z.enum(["lyrical", "snap"]).catch("lyrical").default("lyrical"),
  /** A square mark for round crops (profile pictures), when the brand has one (studio media id). */
  iconMediaId: z.string().max(64).default(""),
  /** The logo our designer drew and the owner chose (server/modules/logo). Set by the server alone; an uploaded one still comes before it. */
  drawn: DrawnSchema.optional().catch(undefined),
  /** What we proposed: names, taglines, voices and palettes that fit this business. */
  ideas: z
    .object({
      names: z.array(z.string().max(40)).max(4).default([]),
      taglines: z.array(z.string().max(60)).max(4).default([]),
      voices: z.array(z.enum(VOICE_IDS as [VoiceId, ...VoiceId[]])).max(6).default([]),
      palettes: z.array(PaletteSchema.extend({ label: z.string().max(30).default("") })).max(4).default([]),
      /** Whole designs our designer proposes (the first is the one applied), each with why it works. */
      concepts: z.array(ConceptSchema).max(4).default([]),
    })
    .default({ names: [], taglines: [], voices: [], palettes: [], concepts: [] }),
});
export type BrandKit = z.infer<typeof BrandKitSchema>;

export function parseBrandKit(raw: string | null | undefined): BrandKit {
  try {
    return BrandKitSchema.parse(JSON.parse(raw || "{}"));
  } catch {
    return BrandKitSchema.parse({});
  }
}

export const DEFAULT_PALETTE: Palette = { primary: "#213E32", secondary: "#3E6B57", accent: "#E8A33D", ink: "#1C1A17", paper: "#F6F1E8" };
export const paletteOf = (k: BrandKit) => k.palette ?? DEFAULT_PALETTE;

// ---- Colour arithmetic (shared by the browser, which reads an uploaded logo, and the server). ----

const toRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (rgb: number[]) => "#" + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase();
export const mix = (a: string, b: string, t: number) => {
  const x = toRgb(a), y = toRgb(b);
  return toHex(x.map((v, i) => v + (y[i] - v) * t));
};
/** Relative luminance, 0 (black) to 1 (white). */
export const luminance = (h: string) => {
  const [r, g, b] = toRgb(h).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};
const saturation = (h: string) => {
  const [r, g, b] = toRgb(h).map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
};
/** Text colour that reads on this background. */
export const onColor = (bg: string, ink = "#1C1A17", paper = "#FFFFFF") => (contrast(bg, paper) >= contrast(bg, ink) ? paper : ink);

/**
 * A full palette from a logo's colours (most used first): its strongest colour leads, a second one (or
 * a deeper shade) follows, and ink and paper are tinted toward the brand so nothing looks stock.
 */
export function paletteFromColors(colors: string[]): Palette {
  const valid = colors.filter((c) => /^#[0-9a-fA-F]{6}$/.test(c));
  const chromatic = valid.filter((c) => saturation(c) > 0.18 && luminance(c) > 0.02 && luminance(c) < 0.9);
  const primary = (chromatic[0] ?? valid.find((c) => luminance(c) < 0.5) ?? DEFAULT_PALETTE.primary).toUpperCase();
  const other = chromatic.find((c) => contrast(c, primary) > 1.6);
  const secondary = (other ?? mix(primary, "#000000", 0.35)).toUpperCase();
  const third = chromatic.find((c) => c !== other && contrast(c, primary) > 1.6 && (!other || contrast(c, other) > 1.4));
  const accent = (third ?? (luminance(primary) < 0.25 ? mix(primary, "#FFFFFF", 0.55) : mix(primary, "#000000", 0.55))).toUpperCase();
  const ink = mix("#141414", primary, 0.12);
  const paper = mix("#FBF8F3", primary, 0.05);
  return { primary, secondary, accent, ink, paper };
}

/** The first letter (Hebrew) or two (Latin) of the name, for a monogram. */
export function initialsOf(name: string) {
  const words = name.replace(/["'׳״.]/g, "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  if (/[֐-׿]/.test(words[0])) return words[0][0];
  return (words[0][0] + (words[1]?.[0] ?? "")).toUpperCase();
}

// ---- The logo, as HTML: the same markup in the browser and in the renderer that makes the files. ----

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type LogoTone = "color" | "light" | "dark";

/** Faces whose letters stand high in their line: in a frame or a circle it shows, so there they are set lower (em). */
const HIGH: Partial<Record<FontId, number>> = { carmelit: 0.1 };

/**
 * The logo in one of its layouts. `size` is the name's font size in px. "light" is for dark
 * backgrounds, "dark" a one-colour version. Fonts come from brandFontCss / the brand font stylesheet.
 */
export function logoHtml(k: BrandKit, market: "he" | "it", opts: { size?: number; tone?: LogoTone; layout?: LogoLayout; voice?: VoiceId; font?: FontId; weight?: number; palette?: Palette; name?: string; tagline?: string } = {}) {
  const size = opts.size ?? 48;
  // Drawn by our designer: shapes, in its own colours. Only a proposal that is shown in other letters is still set in type.
  if (k.drawn && !opts.font && !opts.voice && !opts.layout && !opts.palette && opts.name === undefined) {
    const [, , w, h] = k.drawn.name.box, high = size * Math.min(2.8, Math.max(1.1, 3.6 / (w / h) ** 0.6));
    return shapeSvg(k.drawn.name, lookInks(k.drawn.colours, opts.tone === "light" ? "light" : opts.tone === "dark" ? "dark" : "paper"), { height: high, label: k.name });
  }
  const p = opts.palette ?? paletteOf(k);
  const set = kitSet(opts.weight || opts.font ? { ...k, weight: opts.weight } : k, market, { voice: opts.voice, font: opts.font });
  const layout = opts.layout ?? k.layout;
  const name = esc(opts.name ?? k.name);
  const tagline = esc(opts.tagline ?? k.tagline);
  const initials = esc(k.initials || initialsOf(opts.name ?? k.name));
  const tone = opts.tone ?? "color";
  const main = tone === "light" ? p.paper : tone === "dark" ? p.ink : p.primary;
  const second = tone === "light" ? p.paper : tone === "dark" ? p.ink : p.ink;
  const pop = tone === "color" ? p.accent : main;
  const dir = market === "he" ? "rtl" : "ltr";
  const disp = `font-family:'${family(set.display)}',serif;font-weight:${set.weight};letter-spacing:${set.tracking ?? "0"};${set.upper ? "text-transform:uppercase;" : ""}line-height:1`;
  const body = `font-family:'${family(set.body)}',sans-serif`;
  // A kit from before the faces had weights of their own stays as it was drawn.
  const sit = (k.weight ?? opts.weight) && HIGH[set.display] ? `position:relative;top:${HIGH[set.display]}em;` : "";
  const tag = (s: number, c: string) => (tagline ? `<div style="${body};font-size:${s}px;letter-spacing:.18em;color:${c};opacity:.85;margin-top:${s * 0.7}px;white-space:nowrap">${tagline}</div>` : "");
  const mono = (d: number, bg: string, fg: string, round = true) =>
    `<div style="width:${d}px;height:${d}px;border-radius:${round ? "50%" : `${d * 0.22}px`};background:${bg};color:${fg};display:flex;align-items:center;justify-content:center;flex:none"><span style="${disp};${sit}font-size:${d * (initials.length > 1 ? 0.42 : 0.56)}px;${set.upper ? "" : ""}">${initials}</span></div>`;
  const monoBg = tone === "light" ? p.paper : main;
  const monoFg = tone === "light" ? p.primary : tone === "dark" ? p.paper : onColor(p.primary, p.ink, p.paper);
  const wrap = (inner: string, col = false) =>
    `<div dir="${dir}" style="display:inline-flex;${col ? "flex-direction:column;" : ""}align-items:center;gap:${size * 0.35}px">${inner}</div>`;
  switch (layout) {
    case "dot": {
      const words = `<span style="${disp};font-size:${size}px;color:${main}">${name}</span><span style="${disp};font-size:${size}px;color:${pop}">.</span>`;
      // The dot ends the name: a name in Latin letters on a Hebrew page has it on its own right, not in front of it.
      const other = dir === "rtl" && !/[\u0590-\u05FF]/.test(name);
      return wrap(`<div>${other ? `<bdi>${words}</bdi>` : words}${tag(size * 0.24, second)}</div>`);
    }
    case "monogram":
      return wrap(`${mono(size * 1.5, monoBg, monoFg)}<div><div style="${disp};font-size:${size}px;color:${main};white-space:nowrap">${name}</div>${tag(size * 0.24, second)}</div>`);
    case "stacked":
      return wrap(`${mono(size * 1.7, monoBg, monoFg, false)}<div style="text-align:center"><div style="${disp};font-size:${size * 0.9}px;color:${main};white-space:nowrap">${name}</div>${tag(size * 0.22, second)}</div>`, true);
    case "line":
      return wrap(
        `<div style="text-align:center"><div style="${disp};font-size:${size}px;color:${main};white-space:nowrap">${name}</div>${tagline ? `<div style="display:flex;align-items:center;gap:${size * 0.25}px;margin-top:${size * 0.3}px"><span style="height:1px;width:${size * 0.7}px;background:${pop}"></span><span style="${body};font-size:${size * 0.22}px;letter-spacing:.24em;color:${second};white-space:nowrap">${tagline}</span><span style="height:1px;width:${size * 0.7}px;background:${pop}"></span></div>` : `<div style="height:2px;width:${size * 0.9}px;background:${pop};margin:${size * 0.3}px auto 0"></div>`}</div>`,
        true
      );
    case "badge":
      return wrap(
        `<div style="border:${Math.max(2, size * 0.05)}px solid ${main};border-radius:${size * 0.18}px;padding:${size * 0.35}px ${size * 0.6}px;text-align:center"><div style="${disp};${sit}font-size:${size}px;color:${main};white-space:nowrap">${name}</div>${tag(size * 0.22, second)}</div>`
      );
    default:
      return wrap(`<div><div style="${disp};font-size:${size}px;color:${main};white-space:nowrap">${name}</div>${tag(size * 0.24, second)}</div>`);
  }
}

/** The fonts a voice needs, as files: the server serves them and embeds them in rendered images. */
export const voiceFiles = (v: VoiceId, market: "he" | "it") => setFiles(voiceSet(v, market));

/** One font's file name, for a subset and weight. */
export const fontFile = (id: FontId, subset: "hebrew" | "latin", w: number) => (face(id).local ? `${id}-${w}.woff2` : `${id}-${subset}-${w}-normal.woff2`);

/** For posts and slides: the headline in the heaviest cut the display face has (a feed needs weight to stop the thumb). */
export function socialSet(set: FontSet): FontSet {
  const w = FONTS[set.display].weights;
  return { ...set, weight: Math.max(set.weight, ...w.filter((x) => x <= 900)) };
}

export function setFiles(set: FontSet) {
  // `whole`: one file with every glyph (our own fonts), so no unicode-range.
  const out: { family: string; pkg: string; file: string; weight: number; subset: "hebrew" | "latin"; whole: boolean }[] = [];
  // Text needs a light, a regular and a bold cut, even when it shares the family with the headlines
  // (one weight for everything is what makes a design read as a block of text).
  const textWeights = (face: Face) => {
    const w = face.weights;
    const bold = w.includes(600) ? 600 : w.includes(700) ? 700 : null;
    return [w.includes(300) ? 300 : null, w.includes(400) ? 400 : null, bold].filter((x): x is number => x !== null);
  };
  for (const id of new Set([set.display, set.body])) {
    const face: Face = FONTS[id];
    const weights = [...new Set([...(id === set.display ? [set.weight] : []), ...(id === set.body ? textWeights(face) : [])])];
    for (const w of weights.length ? weights : [face.weights[0]])
      for (const subset of face.subsets) out.push({ family: family(id), pkg: face.local ? id : face.pkg, file: fontFile(id, subset, w), weight: w, subset, whole: !!face.local });
  }
  return out;
}

export const HEBREW_RANGE = "U+0590-05FF,U+20AA,U+25CC,U+FB1D-FB4F";
