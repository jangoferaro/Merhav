import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { z } from "zod";
import { db } from "../db";
import { generateStructured } from "../llm";
import { workspaceLocale } from "../locale";
import {
  LAYOUTS,
  BrandKitSchema,
  ConceptSchema,
  HEBREW_RANGE,
  contrast,
  fontCat,
  luminance,
  marketFonts,
  mix,
  type Concept,
  type Palette,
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
import { lookInks, shapeSvg, tileSvg } from "../../shared/logo";
import { LATIN_FACES } from "../../shared/extraFonts";
import { OwnDesign, joinedSince, offerFor, ownConcepts, ownSystem } from "./brandStart";
import { dropKept, kept, smaller } from "./small";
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

/**
 * Our designer. It decides: three complete logo designs, the first applied, each with one plain
 * sentence on why it works (so the owner learns a little while choosing). The principles are those of
 * senior identity designers (distilled from open logo-design guides): a logo identifies, it doesn't
 * explain; start from type; one signature colour on ink and paper; two font families at most;
 * avoid the category's clichés; it must still read small and in one colour.
 */
const Design = z.object({
  names: z.array(z.string()).describe("1-3 short names for the logo: the business's real name first, shortened only if long. Never invent a new brand name."),
  taglines: z.array(z.string()).describe("3 short taglines, 2-5 words, concrete and plain, in the business's language. No clichés, no 'excellence', no 'passion', no 'the best'."),
  concepts: z
    .array(
      z.object({
        title: z.string().describe("2-3 words naming the direction, in the business's language (e.g. 'קלאסי וחם')"),
        why: z.string().describe("ONE plain sentence, max 20 words, in the business's language, that teaches what this design tells customers and why it fits this business. Addressed in plural in Hebrew, with tu in Italian. No jargon, no flattery."),
        font: z.string().describe("font id for the name, from the catalog"),
        bodyFont: z.string().describe("font id for text, from the catalog: a calm, readable sans or serif"),
        layout: z.enum(LAYOUTS),
        palette: PaletteSchema,
        tagline: z.string().describe("the tagline for this design, or empty"),
      })
    )
    .describe("exactly 3 designs, genuinely different from each other: different type register (e.g. classic serif / clean modern sans / expressive display or hand), different layouts, different colours. Best first."),
});

const RULES = `Principles:
- A logo identifies, it doesn't explain. Simple, distinctive, relevant; it must read at 16px, in one colour and reversed.
- Start from type. The name set well in the right typeface is most of the logo. Type voices: old-style or humanist serif = heritage, warmth, trust; high-contrast serif = luxury, fashion (fragile small); geometric sans = modern, clean; humanist sans = friendly, readable; rounded = gentle, playful, children; slab or heavy display = strong, sturdy; script or handwritten = personal, crafted (use only for short names).
- Long names (over ~14 letters) need plainer, wider type; short names can be expressive, and suit a monogram.
- Avoid the category's clichés (coffee beans, teeth, scissors, house roofs, generic blue for tech, finance or health).
- Colour: one signature colour on ink and paper. primary = the signature colour, deep enough to carry white text; secondary = a companion from the same family; accent = a small pop for one detail; ink = near-black tinted toward the brand, never #000; paper = an off-white tuned warm or cool, never #FFF. Real-world, tasteful, not neon. Colour should feel ownable in this category.
- Two families at most: a characterful font for the name, a calm readable font for text.
- Layouts: wordmark = name alone; dot = name with an accent full stop (modern); monogram = initial in a circle + name (great for profile pictures); stacked = initial above name (square uses); line = name over a fine rule with the tagline (crafts, heritage); badge = name in a frame (traditional trades, food).`;

/** Keeps a design inside the rules, whatever the model said: real fonts, readable text, colours that read. */
export function guardConcept(c: { title: string; why: string; font: string; bodyFont: string; layout: BrandKit["layout"]; palette: Palette; tagline: string }, m: "he" | "it", name: string): Concept | null {
  const fonts = marketFonts(m);
  if (!fonts.includes(c.font as FontId)) return null;
  const textFonts = fonts.filter((id) => fontCat(id) === "sans" || fontCat(id) === "serif");
  const body = (textFonts.includes(c.bodyFont as FontId) ? c.bodyFont : m === "he" ? "assistant" : "dm-sans") as FontId;
  const p = { ...c.palette };
  // The brand colour must carry white text; ink must read on paper.
  for (let i = 0; i < 8 && contrast(p.primary, "#FFFFFF") < 4.5; i++) p.primary = mix(p.primary, "#000000", 0.15);
  if (luminance(p.paper) < 0.8) p.paper = mix("#FBF8F3", p.primary, 0.04);
  if (contrast(p.ink, p.paper) < 10) p.ink = mix("#141414", p.primary, 0.1);
  const layout = c.layout === "monogram" || c.layout === "stacked" ? (initialsOf(name) ? c.layout : "wordmark") : c.layout;
  return ConceptSchema.parse({ title: c.title.slice(0, 40), why: c.why.slice(0, 220), font: c.font, bodyFont: body, layout, palette: p, tagline: c.tagline.slice(0, 60) });
}

/** Three designs for this business; with `apply` (or no kit yet) the first becomes the kit. */
export async function suggestBrand(ws: string, opts: { apply?: boolean } = {}) {
  const w = db().prepare("SELECT name, business_description FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string };
  const m = market(ws);
  const k = getBrandKit(ws);
  const about = `Business name: ${w.name}\nLogo name now: ${k.name}\nAbout: ${w.business_description || "(not written yet)"}`;
  // A business that joined since: colours and letters of its own, from a short list drawn for it (brandStart.ts).
  if (joinedSince(ws)) {
    const offer = offerFor(ws, m, { about: w.business_description, before: k.ideas.concepts });
    const own = await generateStructured({ workspaceId: ws, feature: "brand", schema: OwnDesign, system: ownSystem(m, offer, family), prompt: about });
    return keepIdeas(ws, k, own.names, own.taglines, (name) => ownConcepts(own.concepts, offer, m, name), opts.apply);
  }
  // The Latin faces came with the new way: here the list stays what it was.
  const catalog = marketFonts(m).filter((id) => !(id in LATIN_FACES)).map((id) => `${id} (${family(id)}, ${fontCat(id)})`).join("; ");
  const d = await generateStructured({
    workspaceId: ws,
    feature: "brand",
    schema: Design,
    system:
      `You are a senior identity designer for small businesses${m === "he" ? " in Israel. Write in Hebrew" : " in Italy. Write in Italian"}. ` +
      `Taste: honest, warm, local, never generic or "AI-looking". You decide; the owner only picks.\n${RULES}\n\nFont catalog (id, family, kind): ${catalog}`,
    prompt: about,
  });
  const seen = new Set<string>();
  return keepIdeas(ws, k, d.names, d.taglines, (name) =>
    d.concepts
      .map((c) => guardConcept(c, m, name))
      .filter((c): c is Concept => !!c && !seen.has(c.font) && !!seen.add(c.font))
      .slice(0, 3), opts.apply);
}

/** Keeps what was proposed; when asked to (or when there is no kit yet) the first design becomes the kit. */
function keepIdeas(ws: string, k: BrandKit, said: string[], lines: string[], designs: (name: string) => Concept[], apply = false) {
  const names = said.map((x) => x.trim().slice(0, 40)).filter(Boolean).slice(0, 3);
  const name = (apply || !k.palette ? names[0] : k.name) || k.name;
  const concepts = designs(name);
  const ideas = { ...k.ideas, names, taglines: lines.map((x) => x.trim().slice(0, 60)).filter(Boolean).slice(0, 3), concepts };
  const patch: Partial<BrandKit> = { ideas };
  // The logo the owner chose from our designer keeps its colours and its letters.
  if ((apply || !k.palette) && !k.drawn && concepts[0]) Object.assign(patch, { name, initials: initialsOf(name) }, conceptPatch(concepts[0], k));
  return saveBrandKit(ws, patch);
}

/** A design, as a change to the kit. */
export const conceptPatch = (c: Concept, k: BrandKit): Partial<BrandKit> => ({ font: c.font, weight: c.weight, bodyFont: c.bodyFont, layout: c.layout, palette: c.palette, tagline: k.tagline || c.tagline });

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

export function logoImg(ws: string, k: BrandKit) {
  const m = k.logoMediaId ? getMedia(ws, k.logoMediaId) : null;
  if (!m) return null;
  return `data:${m.mime};base64,${fs.readFileSync(mediaPath(m)).toString("base64")}`;
}

/** The same, or the one our designer drew, in its colours for a light ground: for posts, carousels and films of a conversation. */
export const logoPicture = (ws: string, k: BrandKit) => logoImg(ws, k) ?? (k.drawn ? `data:image/svg+xml;base64,${Buffer.from(shapeSvg(k.drawn.name, lookInks(k.drawn.colours, "paper"), { height: 400 })).toString("base64")}` : null);

/** This run of the program: another one may draw the same brand differently. */
const RUN = process.env.RAILWAY_GIT_COMMIT_SHA || String(Date.now());
/** Names what the brand looks like now: the same until something of it changes. */
export function brandMark(ws: string) {
  const { ideas: _i, ...k } = getBrandKit(ws);
  return crypto.createHash("sha1").update(JSON.stringify([k, market(ws), RUN])).digest("hex").slice(0, 12);
}
/** The file of a brand asset, drawn once for each look of the brand (`small`: a small copy of it). */
export async function brandFile(ws: string, kind: AssetKind, small = false): Promise<string> {
  const mark = `brand-${brandMark(ws)}-`;
  const whole = await kept(ws, `${mark}${kind}.png`, async () => {
    const png = await renderBrandAsset(ws, kind);
    dropKept(ws, "brand-", mark);
    return png;
  });
  return small ? kept(ws, `${mark}${kind}.webp`, () => smaller(whole)) : whole;
}

export async function renderBrandAsset(ws: string, kind: AssetKind) {
  const k = getBrandKit(ws);
  const m = market(ws);
  const p = paletteOf(k);
  const { w, h } = ASSETS[kind];
  const transparent = "transparent" in ASSETS[kind];
  const upload = logoImg(ws, k);
  const set = kitSet(k, m);
  const drawn = upload ? null : k.drawn, ground = drawn?.colours.ground;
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
      const icon = k.iconMediaId ? getMedia(ws, k.iconMediaId) : null;
      body = icon
        ? `<img src="data:${icon.mime};base64,${fs.readFileSync(mediaPath(icon)).toString("base64")}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">`
        : upload
        ? box(logo("color", 0), p.paper, 0.1)
        : drawn
        ? tileSvg(drawn, w)
        : `<div style="position:absolute;inset:0;background:${p.primary};display:flex;align-items:center;justify-content:center;color:${onColor(p.primary, p.ink, p.paper)};font-family:'${family(set.display)}';font-weight:${set.weight};font-size:${ini.length > 1 ? 380 : 520}px;line-height:1">${ini}</div>`;
      break;
    }
    case "cover":
      body = drawn ? box(shapeSvg(drawn.name, lookInks(drawn.colours, "room"), { height: 300 }), ground!, 0.18) : `<div style="position:absolute;inset:0;background:${p.primary}"></div><div style="position:absolute;inset:auto 0 0 0;height:10px;background:${p.accent}"></div>${box(logo("light", 120), "transparent", 0.18)}`;
      break;
    case "card":
      body = drawn ? box(logo("color", 96), "#FFFFFF", 0.2) : `<div style="position:absolute;inset:0;background:${p.paper}"></div><div style="position:absolute;inset:0 auto 0 0;width:18px;background:${p.primary}"></div>${box(logo("color", 96), "transparent", 0.16)}`;
      break;
    case "post":
      body = drawn ? box(shapeSvg(drawn.name, lookInks(drawn.colours, "room"), { width: 860 }), ground!, 0.1) : `<div style="position:absolute;inset:0;background:${p.paper}"></div><div style="position:absolute;inset:40px;border:3px solid ${p.primary}"></div>${box(logo("color", 120), "transparent", 0.2)}`;
      break;
  }
  const html = `<!doctype html><html dir="${m === "he" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>
${brandFontCss(set, true)}
*{box-sizing:border-box;margin:0;padding:0}html,body{width:${w}px;height:${h}px;overflow:hidden;background:transparent}
</style></head><body>${body}
<script>
// Scale the logo down until it fits its box, whatever the name's length.
const fit = () => {
  for (const b of document.querySelectorAll(".fitbox")) {
    const el = b.firstElementChild; if (!el) continue;
    const pw = b.parentElement.clientWidth - parseFloat(getComputedStyle(b.parentElement).paddingLeft) * 2;
    const ph = b.parentElement.clientHeight - parseFloat(getComputedStyle(b.parentElement).paddingTop) * 2;
    const s = Math.min(1, pw / el.scrollWidth, ph / el.scrollHeight);
    el.style.transform = s < 1 ? "scale(" + s + ")" : "";
  }
};
fit();
// Measured above in the letters that stand in until its own have loaded: wider or narrower than these.
document.fonts.ready.then(fit);
</script></body></html>`;
  return renderPng(html, w, h, { transparent });
}

/** What the public page needs: the logo (ours as markup, or the uploaded image), colours and fonts. */
/** `bare`: the logo without its tagline, which at the size of a page's header is too small to read. */
export function publicBrand(ws: string, slug: string, bare = false) {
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
    logoHtml: k.logoMediaId ? null : logoHtml(k, m, { size: 30, ...(bare ? { tagline: "" } : {}) }),
    logoHtmlLight: k.logoMediaId ? null : logoHtml(k, m, { size: 30, tone: "light", ...(bare ? { tagline: "" } : {}) }),
    logoUrl: k.logoMediaId ? `/api/public/site/${slug}/media/${k.logoMediaId}` : null,
    fontCss: setCssUrl(set),
  };
}

/** A stylesheet address for a set of fonts: the route rebuilds the set from it, and checks every part. */
export const setCssUrl = (set: FontSet) => `/brand-fonts/set/${set.display}/${set.weight}/${set.body}.css`;
