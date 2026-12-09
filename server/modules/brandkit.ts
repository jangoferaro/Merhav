import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { z } from "zod";
import { db } from "../db";
import { generateStructured } from "../llm";
import { workspaceLocale } from "../locale";
import {
  BrandKitSchema,
  HEBREW_RANGE,
  PaletteSchema,
  VOICE_IDS,
  initialsOf,
  logoHtml,
  onColor,
  paletteOf,
  parseBrandKit,
  voiceSet,
  family,
  kitSet,
  setFiles,
  FONTS,
  type BrandKit,
  type FontId,
  type FontSet,
  type VoiceId,
} from "../../shared/brandkit";
import { getMedia, mediaPath } from "./studio";
import { renderPng } from "./studio/render";

/** The business's brand kit: logo, colours and fonts, used by its page, its posts and its files. */

const market = (ws: string) => (workspaceLocale(ws) === "it" ? "it" : "he") as "he" | "it";

export function getBrandKit(ws: string): BrandKit {
  const r = db().prepare("SELECT brand_kit, name FROM workspaces WHERE id = ?").get(ws) as { brand_kit: string; name: string } | undefined;
  const k = parseBrandKit(r?.brand_kit);
  if (!k.name && r) k.name = shortName(r.name);
  return k;
}

/** "העסק של טל" until the owner names it; a logo wants the short, real name. */
const shortName = (n: string) => n.replace(/^(העסק של|L'attività di)\s+/i, "").trim().slice(0, 40);

export function saveBrandKit(ws: string, patch: Partial<BrandKit>) {
  const next = BrandKitSchema.parse({ ...getBrandKit(ws), ...patch });
  if (next.logoMediaId && !getMedia(ws, next.logoMediaId)) next.logoMediaId = "";
  db().prepare("UPDATE workspaces SET brand_kit = ? WHERE id = ?").run(JSON.stringify(next), ws);
  return next;
}

export const hasBrandKit = (ws: string) => {
  const r = db().prepare("SELECT brand_kit FROM workspaces WHERE id = ?").get(ws) as { brand_kit: string } | undefined;
  return !!r && r.brand_kit !== "{}" && !!parseBrandKit(r.brand_kit).palette;
};

const Ideas = z.object({
  names: z.array(z.string()).describe("2-3 short names for the logo: the business's real name first, shortened if long. Never invent a new brand name unless there is none."),
  taglines: z.array(z.string()).describe("3 short taglines, 2-5 words each, concrete and plain, in the business's language. No clichés, no 'excellence', no 'passion'."),
  voices: z.array(z.enum(VOICE_IDS as [VoiceId, ...VoiceId[]])).describe("4 type voices that fit this business, best first"),
  palettes: z
    .array(PaletteSchema.extend({ label: z.string().describe("2-3 words, in the business's language") }))
    .describe(
      "3 palettes that fit this business and its place, each different in mood. primary: the brand colour (strong enough for white text); secondary: a companion; accent: a small pop for details; ink: near-black text tinted toward the brand; paper: an off-white or very light background. Real-world, tasteful, not neon, not the default blue."
    ),
});

/** Ideas for the kit from what we know about the business; the first of each becomes the starting kit. */
export async function suggestBrand(ws: string, opts: { apply?: boolean } = {}) {
  const w = db().prepare("SELECT name, business_description FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string };
  const m = market(ws);
  const voices = VOICE_IDS.map((v) => `${v}: ${family(voiceSet(v, m).display)}`).join(", ");
  const ideas = await generateStructured({
    workspaceId: ws,
    feature: "brand",
    schema: Ideas,
    system:
      `You are a senior brand designer for small businesses${m === "he" ? " in Israel. Write names and taglines in Hebrew" : " in Italy. Write names and taglines in Italian"}. ` +
      `Taste: honest, warm, local, never generic or "AI-looking". Type voices available: ${voices}.`,
    prompt: `Business name: ${w.name}\nAbout: ${w.business_description || "(not written yet)"}`,
  });
  const clean = {
    names: ideas.names.map((s) => s.trim().slice(0, 40)).filter(Boolean).slice(0, 3),
    taglines: ideas.taglines.map((s) => s.trim().slice(0, 60)).filter(Boolean).slice(0, 3),
    voices: [...new Set(ideas.voices)].slice(0, 4),
    palettes: ideas.palettes.slice(0, 3).map((p) => ({ ...p, label: p.label.slice(0, 30) })),
  };
  const k = getBrandKit(ws);
  const patch: Partial<BrandKit> = { ideas: clean };
  if (opts.apply || !k.palette) {
    const name = clean.names[0] || k.name;
    Object.assign(patch, {
      name,
      initials: initialsOf(name),
      tagline: k.tagline || clean.taglines[0] || "",
      voice: clean.voices[0] ?? k.voice,
      layout: k.palette ? k.layout : "monogram",
      palette: clean.palettes[0] ? { primary: clean.palettes[0].primary, secondary: clean.palettes[0].secondary, accent: clean.palettes[0].accent, ink: clean.palettes[0].ink, paper: clean.palettes[0].paper } : k.palette,
    });
  }
  return saveBrandKit(ws, patch);
}

// ---- Fonts: served to pages, and embedded in the images we render. ----

const require = createRequire(import.meta.url);
const fontCache = new Map<string, Buffer>();
/** Our own Hebrew fonts (open licences), beside this module's folder. */
const EXTRA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "fonts", "extra");
/** A font file, only one of the catalog's own (never an arbitrary path). */
export function brandFontFile(pkgId: string, file: string): Buffer | null {
  const face = (FONTS as Record<string, (typeof FONTS)[FontId] & { local?: true }>)[pkgId];
  if (face?.local) {
    const w = /^([a-z0-9-]+)-(\d{3})\.woff2$/.exec(file);
    if (!w || w[1] !== pkgId || !(face.weights as readonly number[]).includes(Number(w[2]))) return null;
    const key = `local/${file}`;
    if (!fontCache.has(key)) fontCache.set(key, fs.readFileSync(path.join(EXTRA_DIR, pkgId, file)));
    return fontCache.get(key)!;
  }
  const m = /^([a-z0-9-]+)-(hebrew|latin)-(\d{3})-normal\.woff2$/.exec(file);
  if (!face || !m || m[1] !== pkgId || !(face.subsets as readonly string[]).includes(m[2]) || !(face.weights as readonly number[]).includes(Number(m[3]))) return null;
  const key = `${pkgId}/${file}`;
  if (!fontCache.has(key)) {
    const dir = path.dirname(require.resolve(`@fontsource/${pkgId}/package.json`));
    fontCache.set(key, fs.readFileSync(path.join(dir, "files", file)));
  }
  return fontCache.get(key)!;
}

/** @font-face rules for a set of fonts: links for pages, or the files inline for the renderer. */
export function brandFontCss(set: FontSet, inline = false, alias?: { display: string; body: string }) {
  return setFiles(set)
    .flatMap((f) => {
      // The studio's designs ask for "Display" and "Body": the same files under those names too.
      const names = [f.family];
      if (alias && f.family === family(set.display)) names.push(alias.display);
      if (alias && f.family === family(set.body)) names.push(alias.body);
      return names.map((name) => ({ ...f, family: name }));
    })
    .map((f) => {
      const src = inline
        ? `data:font/woff2;base64,${brandFontFile(f.pkg.replace("@fontsource/", ""), f.file)!.toString("base64")}`
        : `/brand-fonts/${f.pkg.replace("@fontsource/", "")}/${f.file}`;
      return `@font-face{font-family:'${f.family}';font-weight:${f.weight};font-display:swap;src:url(${src}) format("woff2");${f.subset === "hebrew" && !f.whole ? `unicode-range:${HEBREW_RANGE};` : ""}}`;
    })
    .join("\n");
}

// ---- Files: the logo and what a business needs it on. ----

export const ASSETS = {
  logo: { w: 1600, h: 800, transparent: true },
  "logo-light": { w: 1600, h: 800, transparent: true },
  "logo-dark": { w: 1600, h: 800 },
  profile: { w: 1080, h: 1080 },
  cover: { w: 1640, h: 624 },
  card: { w: 1050, h: 600 },
  post: { w: 1080, h: 1080 },
} as const;
export type AssetKind = keyof typeof ASSETS;

function logoImg(ws: string, k: BrandKit) {
  const m = k.logoMediaId ? getMedia(ws, k.logoMediaId) : null;
  if (!m) return null;
  return `data:${m.mime};base64,${fs.readFileSync(mediaPath(m)).toString("base64")}`;
}

export async function renderBrandAsset(ws: string, kind: AssetKind) {
  const k = getBrandKit(ws);
  const m = market(ws);
  const p = paletteOf(k);
  const { w, h } = ASSETS[kind];
  const transparent = "transparent" in ASSETS[kind];
  const upload = logoImg(ws, k);
  const set = kitSet(k, m);
  const logo = (tone: "color" | "light" | "dark", size: number, layout?: BrandKit["layout"]) =>
    upload ? `<img src="${upload}" style="max-width:100%;max-height:100%;object-fit:contain">` : logoHtml(k, m, { tone, size, layout });
  const box = (inner: string, bg: string, pad = 0.12) =>
    `<div style="position:absolute;inset:0;background:${bg};display:flex;align-items:center;justify-content:center;padding:${Math.round(Math.min(w, h) * pad)}px"><div class="fitbox" style="max-width:100%;max-height:100%;display:flex;align-items:center;justify-content:center">${inner}</div></div>`;
  let body = "";
  switch (kind) {
    case "logo":
      body = box(logo("color", 160), "transparent", 0.06);
      break;
    case "logo-light":
      body = box(logo("light", 160), "transparent", 0.06);
      break;
    case "logo-dark":
      body = box(logo("light", 160), p.ink);
      break;
    case "profile": {
      // Round crops (WhatsApp, Instagram): the monogram, big, on the brand colour; an uploaded logo on paper.
      const ini = (k.initials || initialsOf(k.name)).replace(/[<>&"]/g, "");
      body = upload
        ? box(logo("color", 0), p.paper, 0.2)
        : `<div style="position:absolute;inset:0;background:${p.primary};display:flex;align-items:center;justify-content:center;color:${onColor(p.primary, p.ink, p.paper)};font-family:'${family(set.display)}';font-weight:${set.weight};font-size:${ini.length > 1 ? 380 : 520}px;line-height:1">${ini}</div>`;
      break;
    }
    case "cover":
      body = `<div style="position:absolute;inset:0;background:${p.primary}"></div><div style="position:absolute;inset:auto 0 0 0;height:10px;background:${p.accent}"></div>${box(logo("light", 120), "transparent", 0.18)}`;
      break;
    case "card":
      body = `<div style="position:absolute;inset:0;background:${p.paper}"></div><div style="position:absolute;inset:0 auto 0 0;width:18px;background:${p.primary}"></div>${box(logo("color", 96), "transparent", 0.16)}`;
      break;
    case "post":
      body = `<div style="position:absolute;inset:0;background:${p.paper}"></div><div style="position:absolute;inset:40px;border:3px solid ${p.primary}"></div>${box(logo("color", 120), "transparent", 0.2)}`;
      break;
  }
  const html = `<!doctype html><html dir="${m === "he" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>
${brandFontCss(set, true)}
*{box-sizing:border-box;margin:0;padding:0}html,body{width:${w}px;height:${h}px;overflow:hidden;background:transparent}
</style></head><body>${body}
<script>
// Scale the logo down until it fits its box, whatever the name's length.
for (const b of document.querySelectorAll(".fitbox")) {
  const el = b.firstElementChild; if (!el) continue;
  const pw = b.parentElement.clientWidth - parseFloat(getComputedStyle(b.parentElement).paddingLeft) * 2;
  const ph = b.parentElement.clientHeight - parseFloat(getComputedStyle(b.parentElement).paddingTop) * 2;
  const s = Math.min(1, pw / el.scrollWidth, ph / el.scrollHeight);
  if (s < 1) el.style.transform = "scale(" + s + ")";
}
</script></body></html>`;
  return renderPng(html, w, h, { transparent });
}

/** What the public page needs: the logo (ours as markup, or the uploaded image), colours and fonts. */
export function publicBrand(ws: string, slug: string) {
  if (!hasBrandKit(ws)) return null;
  const k = getBrandKit(ws);
  const m = market(ws);
  const set = kitSet(k, m);
  return {
    voice: k.voice,
    display: family(set.display),
    displayWeight: set.weight,
    body: family(set.body),
    palette: paletteOf(k),
    logoHtml: k.logoMediaId ? null : logoHtml(k, m, { size: 30 }),
    logoHtmlLight: k.logoMediaId ? null : logoHtml(k, m, { size: 30, tone: "light" }),
    logoUrl: k.logoMediaId ? `/api/public/site/${slug}/media/${k.logoMediaId}` : null,
    fontCss: setCssUrl(set),
  };
}

/** A stylesheet address for a set of fonts: the route rebuilds the set from it, and checks every part. */
export const setCssUrl = (set: FontSet) => `/brand-fonts/set/${set.display}/${set.weight}/${set.body}.css`;
