import { z } from "zod";

/**
 * The business's brand kit: its logo (uploaded, or set in type by us when there is none), its colours
 * and its "voice" (a display font with a body font). One kit feeds everything: the business page, the
 * studio's posts and videos, the profile picture, the covers. Logos we make are typographic, the way a
 * good designer starts: the name, set well, in the right letters and colours. No clip art.
 */

type Face = { pkg: string; id: string; weights: number[]; subsets: ("hebrew" | "latin")[] };
const f = (id: string, weights: number[], subsets: Face["subsets"] = ["hebrew", "latin"]): Face => ({ pkg: `@fontsource/${id}`, id, weights, subsets });

export const FONTS = {
  "frank-ruhl-libre": f("frank-ruhl-libre", [400, 500, 700]),
  bellefair: f("bellefair", [400]),
  karantina: f("karantina", [400, 700]),
  rubik: f("rubik", [400, 500, 700]),
  heebo: f("heebo", [400, 500, 700, 800]),
  "varela-round": f("varela-round", [400]),
  fredoka: f("fredoka", [400, 600]),
  "secular-one": f("secular-one", [400]),
  "suez-one": f("suez-one", [400]),
  "amatic-sc": f("amatic-sc", [400, 700]),
  "david-libre": f("david-libre", [400, 700]),
  "ibm-plex-sans-hebrew": f("ibm-plex-sans-hebrew", [400, 600]),
  "bona-nova": f("bona-nova", [400, 700]),
  assistant: f("assistant", [400, 600, 700]),
  "miriam-libre": f("miriam-libre", [400, 700]),
  fraunces: f("fraunces", [400, 600], ["latin"]),
  "cormorant-garamond": f("cormorant-garamond", [400, 500, 600], ["latin"]),
  anton: f("anton", [400], ["latin"]),
  manrope: f("manrope", [400, 700, 800], ["latin"]),
  inter: f("inter", [400, 600], ["latin"]),
  "playfair-display": f("playfair-display", [400, 700], ["latin"]),
  "dm-serif-display": f("dm-serif-display", [400], ["latin"]),
  "bebas-neue": f("bebas-neue", [400], ["latin"]),
  "dm-sans": f("dm-sans", [400, 500, 700], ["latin"]),
} as const;
export type FontId = keyof typeof FONTS;

/** Family name as CSS knows it. */
export const family = (id: FontId) => id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");

type Set = { display: FontId; weight: number; body: FontId; upper?: boolean; tracking?: string };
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
} as const satisfies Record<string, { he: Set; it: Set }>;
export type VoiceId = keyof typeof VOICES;
export const VOICE_IDS = Object.keys(VOICES) as VoiceId[];
export const voiceSet = (v: VoiceId, market: "he" | "it"): Set => VOICES[v]?.[market] ?? VOICES.classic[market];

export const LAYOUTS = ["wordmark", "dot", "monogram", "stacked", "line", "badge"] as const;
export type LogoLayout = (typeof LAYOUTS)[number];

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const PaletteSchema = z.object({ primary: hex, secondary: hex, accent: hex, ink: hex, paper: hex });
export type Palette = z.infer<typeof PaletteSchema>;

export const BrandKitSchema = z.object({
  /** The name as it appears in the logo (often shorter than the legal name). */
  name: z.string().max(40).default(""),
  initials: z.string().max(3).default(""),
  tagline: z.string().max(60).default(""),
  voice: z.enum(VOICE_IDS as [VoiceId, ...VoiceId[]]).catch("classic").default("classic"),
  layout: z.enum(LAYOUTS).catch("wordmark").default("wordmark"),
  palette: PaletteSchema.nullable().catch(null).default(null),
  /** A logo the owner uploaded (studio media id); when set it is the logo, and ours is not used. */
  logoMediaId: z.string().max(64).default(""),
  /** What we proposed: names, taglines, voices and palettes that fit this business. */
  ideas: z
    .object({
      names: z.array(z.string().max(40)).max(4).default([]),
      taglines: z.array(z.string().max(60)).max(4).default([]),
      voices: z.array(z.enum(VOICE_IDS as [VoiceId, ...VoiceId[]])).max(6).default([]),
      palettes: z.array(PaletteSchema.extend({ label: z.string().max(30).default("") })).max(4).default([]),
    })
    .default({ names: [], taglines: [], voices: [], palettes: [] }),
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

/**
 * The logo in one of its layouts. `size` is the name's font size in px. "light" is for dark
 * backgrounds, "dark" a one-colour version. Fonts come from brandFontCss / the brand font stylesheet.
 */
export function logoHtml(k: BrandKit, market: "he" | "it", opts: { size?: number; tone?: LogoTone; layout?: LogoLayout; voice?: VoiceId; palette?: Palette; name?: string; tagline?: string } = {}) {
  const size = opts.size ?? 48;
  const p = opts.palette ?? paletteOf(k);
  const set = voiceSet(opts.voice ?? k.voice, market);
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
  const tag = (s: number, c: string) => (tagline ? `<div style="${body};font-size:${s}px;letter-spacing:.18em;color:${c};opacity:.85;margin-top:${s * 0.7}px;white-space:nowrap">${tagline}</div>` : "");
  const mono = (d: number, bg: string, fg: string, round = true) =>
    `<div style="width:${d}px;height:${d}px;border-radius:${round ? "50%" : `${d * 0.22}px`};background:${bg};color:${fg};display:flex;align-items:center;justify-content:center;flex:none"><span style="${disp};font-size:${d * (initials.length > 1 ? 0.42 : 0.56)}px;${set.upper ? "" : ""}">${initials}</span></div>`;
  const monoBg = tone === "light" ? p.paper : main;
  const monoFg = tone === "light" ? p.primary : tone === "dark" ? p.paper : onColor(p.primary, p.ink, p.paper);
  const wrap = (inner: string, col = false) =>
    `<div dir="${dir}" style="display:inline-flex;${col ? "flex-direction:column;" : ""}align-items:center;gap:${size * 0.35}px">${inner}</div>`;
  switch (layout) {
    case "dot":
      return wrap(`<div><span style="${disp};font-size:${size}px;color:${main}">${name}</span><span style="${disp};font-size:${size}px;color:${pop}">.</span>${tag(size * 0.24, second)}</div>`);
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
        `<div style="border:${Math.max(2, size * 0.05)}px solid ${main};border-radius:${size * 0.18}px;padding:${size * 0.35}px ${size * 0.6}px;text-align:center"><div style="${disp};font-size:${size}px;color:${main};white-space:nowrap">${name}</div>${tag(size * 0.22, second)}</div>`
      );
    default:
      return wrap(`<div><div style="${disp};font-size:${size}px;color:${main};white-space:nowrap">${name}</div>${tag(size * 0.24, second)}</div>`);
  }
}

/** The fonts a voice needs, as files: the server serves them and embeds them in rendered images. */
export function voiceFiles(v: VoiceId, market: "he" | "it") {
  const set = voiceSet(v, market);
  const out: { family: string; pkg: string; file: string; weight: number; subset: "hebrew" | "latin" }[] = [];
  for (const id of new Set([set.display, set.body])) {
    const face = FONTS[id];
    const weights = id === set.display ? [set.weight] : face.weights.filter((w) => w === 400 || w === 700 || w === 600).slice(0, 2);
    for (const w of weights.length ? weights : [face.weights[0]])
      for (const subset of face.subsets) out.push({ family: family(id), pkg: face.pkg, file: `${face.id}-${subset}-${w}-normal.woff2`, weight: w, subset });
  }
  return out;
}

export const HEBREW_RANGE = "U+0590-05FF,U+20AA,U+25CC,U+FB1D-FB4F";
