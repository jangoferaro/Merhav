import { createHash } from "node:crypto";
import fs from "node:fs";
import { db, now } from "../../db";
import { contrast, kitSet, marketFonts, onColor, paletteOf } from "../../../shared/brandkit";
import { brandFontCss, getBrandKit } from "../brandkit";
import { getMedia, mediaPath } from "./index";
import type { Kit } from "./motionKit";
import { CATALOG, gateScene, type BriefFacts, type Ctx, type KitFacts, type Proposal, type Route } from "./sceneChoice";
import { vectorReady } from "./vectorFilm";

/**
 * The vector scenes in a business's real identity (phase 5), read from its own brand kit, the same
 * one its page and posts use: its approved logo (an uploaded raster image from its own media), its
 * palette, its fonts (as "Display" and "Body") and the rhythm its films move in. Nothing depends on
 * the business's name. Whatever is missing or does not read stops the drawn route; the studio's
 * usual films go on as before.
 *
 * The service the business really sells (a catalog code such as "custom-folding-carton") is set by
 * the host, never by the agent or the brief: `verifyOffer`. Without it, the drawn route stays closed.
 */

const table = () => db().exec("CREATE TABLE IF NOT EXISTS studio_offers (workspace_id TEXT PRIMARY KEY, offer_id TEXT NOT NULL, verified_at INTEGER NOT NULL)");

const SERVICES = new Set(Object.values(CATALOG).map((c) => c.service));

/** The host records the business's verified service (from its own trusted records). */
export function verifyOffer(ws: string, offerId: string) {
  if (!SERVICES.has(offerId)) throw new Error("unknown service code");
  table();
  db().prepare("INSERT INTO studio_offers (workspace_id, offer_id, verified_at) VALUES (?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET offer_id = excluded.offer_id, verified_at = excluded.verified_at").run(ws, offerId, now());
}
export function verifiedOffer(ws: string): string | null {
  table();
  return (db().prepare("SELECT offer_id FROM studio_offers WHERE workspace_id = ?").get(ws) as { offer_id: string } | undefined)?.offer_id ?? null;
}

/** The font names as the owner saved them (the parsed kit drops a name it does not know). */
function storedFonts(ws: string): { font?: string; bodyFont?: string } {
  const r = db().prepare("SELECT brand_kit FROM workspaces WHERE id = ?").get(ws) as { brand_kit: string | null } | undefined;
  try {
    const j = JSON.parse(r?.brand_kit || "{}");
    return { font: typeof j.font === "string" ? j.font : undefined, bodyFont: typeof j.bodyFont === "string" ? j.bodyFont : undefined };
  } catch {
    return {};
  }
}

const short = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 12);

export type BrandForScene = { ok: true; kit: Kit; css: string; facts: KitFacts; assets: string[] } | { ok: false; reason: "no-palette" | "no-logo" | "font-unavailable" | "low-contrast" };

/** The business's identity for a drawn scene, or why it cannot be used. Read fresh each time (no cache across businesses). */
export function brandFor(ws: string): BrandForScene {
  const k = getBrandKit(ws);
  if (!k.palette) return { ok: false, reason: "no-palette" };
  const media = k.logoMediaId ? getMedia(ws, k.logoMediaId) : null;
  if (!media || !/^image\/(png|jpeg|webp)$/.test(media.mime) || !fs.existsSync(mediaPath(media))) return { ok: false, reason: "no-logo" };
  const set = kitSet(k, "he");
  // The font the owner chose must be one that writes Hebrew and is here: the kit never falls back quietly to another one in a film.
  const raw = storedFonts(ws);
  if ((raw.font && raw.font !== set.display) || (raw.bodyFont && raw.bodyFont !== set.body)) return { ok: false, reason: "font-unavailable" };
  if (!marketFonts("he").includes(set.display) || !marketFonts("he").includes(set.body)) return { ok: false, reason: "font-unavailable" };
  let css: string;
  try {
    css = brandFontCss(set, true, { display: "Display", body: "Body" });
  } catch {
    return { ok: false, reason: "font-unavailable" };
  }
  const p = paletteOf(k);
  // Words must read on the page, the button's words on the button, and the carton must stand out from the page.
  if (contrast(p.ink, p.paper) < 7 || contrast(onColor(p.primary, p.ink, p.paper), p.primary) < 4.5 || contrast(p.primary, p.paper) < 3) return { ok: false, reason: "low-contrast" };
  const bytes = fs.readFileSync(mediaPath(media));
  const logo = `data:${media.mime};base64,${bytes.toString("base64")}`;
  const kit: Kit = { name: k.name, logo, paper: p.paper, primary: p.primary, secondary: p.secondary, accent: p.accent, ink: p.ink, rhythm: k.motion };
  const logoId = `logo:${media.id}:${short(bytes.toString("base64"))}`;
  const fontId = `font:${set.display}+${set.body}`;
  const paletteId = `palette:${short(JSON.stringify(p))}`;
  const version = short(JSON.stringify({ logoId, fontId, paletteId, motion: k.motion, name: k.name }));
  return { ok: true, kit, css, facts: { owner: ws, status: "verified", logoId, fontId, paletteId, version, rhythm: k.motion }, assets: [logoId, fontId, paletteId] };
}

/** The host's context for the gate: local preview only, vector on, synthetic content, never production. */
export function localCtx(owners: Record<string, string[]>, o: { vector?: boolean } = {}): Ctx {
  return { mode: "local-preview", vector: o.vector ?? vectorReady(), synthetic: true, production: false, available: ["coffee", "print", "book", "notebook", "box"], assets: owners };
}

/** From a brief and the agent's proposal to a route: the host fills every fact from its own records. */
export function routeFor(ws: string, text: string, proposal: Partial<Proposal>, o: { vector?: boolean } = {}): { route: Route; brand: BrandForScene } {
  const brand = brandFor(ws);
  const facts: BriefFacts = { text, owner: ws, offerId: verifiedOffer(ws), offerVerified: verifiedOffer(ws) !== null, format: "reel-916", frames: 180, fps: 30, kit: brand.ok ? brand.facts : null };
  const route = gateScene(localCtx(brand.ok ? { [ws]: brand.assets } : {}, o), facts, proposal);
  return { route: !brand.ok && route.route === "original" && route.reason === "kit-unavailable" ? { route: "original", reason: `kit-unavailable:${brand.reason}` } : route, brand };
}

/** The drawing's version per scene: part of the cache key, so a changed scene never reuses an old film. */
export const SCENE_VERSION: Record<string, string> = { coffee: "4", print: "4", book: "4", notebook: "5", box: "5" };

/**
 * The key a cached film would be stored under: the business, its kit's version, the words, the
 * scene's version and the rhythm. (The studio keeps no film cache today; the key goes into the
 * film's record so one can be added without ever serving one business's film to another.)
 */
export const cacheKey = (ws: string, kitVersion: string, copy: { headline: string; service: string; cta: string }, scene: string, rhythm: string) =>
  createHash("sha256").update(JSON.stringify([ws, kitVersion, copy.headline, copy.service, copy.cta, scene, SCENE_VERSION[scene] ?? "?", rhythm])).digest("hex");

/**
 * For an agent: a brief and its proposal (scene, reason, evidence) in, a drawn film in the
 * business's own identity out, or the reason the usual route stays. Only with the flag on.
 */
export async function makeBrandedFilm(ws: string, text: string, proposal: Partial<Proposal>, words: { title?: string; service?: string; cta?: string } = {}) {
  const { route, brand } = routeFor(ws, text, proposal);
  if (route.route !== "preview" || !brand.ok) return { route, film: null };
  const path = await import("node:path");
  const { newId } = await import("../../db");
  const { mediaDir } = await import("./index");
  const { renderVectorFilm, copyOf } = await import("./vectorFilm");
  const o = { ...words, kit: brand.kit, rhythm: brand.kit.rhythm };
  const mid = newId();
  const file = `${mid}.mp4`;
  const r = await renderVectorFilm(route.scene, o, path.join(mediaDir(ws), file), ws, { css: brand.css });
  const c = copyOf(route.scene, o);
  const key = cacheKey(ws, route.version, c, route.scene, brand.kit.rhythm);
  db()
    .prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(mid, ws, "video", file, "video/mp4", r.bytes, c.headline, `${c.headline}\n${c.service}`, JSON.stringify({ format: "vector-film", scene: route.scene, kit: route.version, assets: brand.assets, cacheKey: key, reason: proposal.reason, evidence: proposal.evidence, check: r.check.faults, readable: r.check.readable }), now());
  return { route, film: { id: mid, file: path.join(mediaDir(ws), file), check: r.check, events: r.events, cacheKey: key, assets: brand.assets, marks: r.marks } };
}
