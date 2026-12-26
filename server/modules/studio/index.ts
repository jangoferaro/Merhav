import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { at } from "../../atWork";
import { ENV } from "../../env";
import { db, newId, now, logActivity } from "../../db";
import { UserError } from "../../errors";
import { writeContent } from "../../writing";
import { workspaceLocale, wsText } from "../../locale";
import { languageName } from "../../../shared/locale";
import { brandFor } from "../../../shared/brand";
import { brandFontCss, getBrandKit, hasBrandKit, logoPicture } from "../brandkit";
import { parseProfile } from "../../../shared/profile";
import { kitSet, onColor, socialSet } from "../../../shared/brandkit";
import { assertMedia, COUNTS_AS_PIECE } from "../../plans";
import { VERSIONS } from "../../../shared/studio";
import { dropKept } from "../small";
import { renderPng, renderPngProbe } from "./render";
import { imageHtml, type Copy, type KeepOpts, type Look } from "./templates";
import { renderReel } from "./video";
import { generateImage, type Aspect } from "./imagegen";
import { addMusic, getTrack, trackFor, trackPath } from "./music";
import { givenLine } from "../given";

export type MediaRow = { id: string; workspace_id: string; kind: "upload" | "image" | "video"; file: string; mime: string; size: number; title: string; caption: string; meta: string; created_at: number };

export const mediaDir = (workspaceId: string) => {
  const dir = path.join(ENV.dataDir, "media", workspaceId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};

export const mediaPath = (m: MediaRow) => path.join(mediaDir(m.workspace_id), m.file);

const ALLOWED = new Map([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]]);

/** Stores a photo the business uploaded (JPEG / PNG / WebP, up to 12 MB). */
export function saveUpload(workspaceId: string, filename: string, base64: string, meta: Record<string, unknown> = {}) {
  const buf = Buffer.from(base64, "base64");
  const mime = sniffImage(buf);
  if (!mime) throw new UserError("err.imageType");
  if (buf.length > 12 * 1024 * 1024) throw new UserError("err.imageTooBig");
  const id = newId();
  const file = `${id}.${ALLOWED.get(mime)}`;
  fs.writeFileSync(path.join(mediaDir(workspaceId), file), buf);
  db()
    .prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(id, workspaceId, "upload", file, mime, buf.length, filename.slice(0, 120), JSON.stringify(meta), now());
  return getMedia(workspaceId, id)!;
}

/** A new photo drawn from a description: kept with the business's photos, ready for posts, videos and the page. */
export async function createImageFromScratch(workspaceId: string, description: string, aspect: Aspect, style: "photo" | "ad" = "photo") {
  assertMedia(workspaceId);
  at("picture");
  // The picture belongs to the brand: its colours lead the grading and the props, quietly.
  const pal = hasBrandKit(workspaceId) ? getBrandKit(workspaceId).palette : null;
  const tint = pal ? `\nColour direction: let the brand colours ${pal.primary} and ${pal.accent} appear naturally in the scene (clothes, walls, objects, light), subtle, never as a filter.` : "";
  // 7D.14 T1B: metered for this business also when the owner asks from the studio screen (no agent turn around it).
  const { withMeter } = await import("../economy/metering");
  const png = await withMeter({ workspaceId }, () => generateImage(description + tint, aspect, style));
  const m = saveUpload(workspaceId, description.replace(/\s+/g, " ").slice(0, 80), png.toString("base64"), { generated: true, aspect, prompt: description.slice(0, 2000) });
  logActivity(workspaceId, "studio", wsText(workspaceId, "activity.photoGenerated", { title: m.title.slice(0, 60) }), { id: m.id });
  return m;
}

/** Width and height from the image header, or null when they can't be read. */
export function imageSize(b: Buffer): { w: number; h: number } | null {
  try {
    if (b[0] === 0x89 && b.length >= 24) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (b[0] === 0xff && b[1] === 0xd8) {
      // The frame header (SOFn) after any number of other segments.
      for (let off = 2, n = 0; off + 9 < b.length && n < 1000; n++) {
        if (b[off] !== 0xff) return null;
        const t = b[off + 1];
        if (t >= 0xc0 && t <= 0xcf && t !== 0xc4 && t !== 0xc8 && t !== 0xcc) return { h: b.readUInt16BE(off + 5), w: b.readUInt16BE(off + 7) };
        off += 2 + b.readUInt16BE(off + 2);
      }
      return null;
    }
    if (b.subarray(12, 16).toString("ascii") === "VP8X") return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
    if (b.subarray(12, 16).toString("ascii") === "VP8L") {
      const v = b.readUInt32LE(21);
      return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) };
    }
    if (b.subarray(12, 16).toString("ascii") === "VP8 ") return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
  } catch {
    /* too short */
  }
  return null;
}

/** Trust the bytes, not the file name. Pictures past 40 megapixels are refused: a few kilobytes can claim
 * an image so large that drawing it (pages, videos, brand files) uses up the server's memory. */
export function sniffImage(b: Buffer): string | null {
  const mime =
    b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
      ? "image/jpeg"
      : b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
        ? "image/png"
        : b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP"
          ? "image/webp"
          : null;
  if (!mime) return null;
  const size = imageSize(b);
  if (size && (size.w * size.h > 40e6 || size.w > 20000 || size.h > 20000)) return null;
  return mime;
}

export function getMedia(workspaceId: string, id: string) {
  return (db().prepare("SELECT * FROM media WHERE id = ? AND workspace_id = ?").get(id, workspaceId) as MediaRow | undefined) ?? null;
}

export function listMedia(workspaceId: string, kind?: MediaRow["kind"]) {
  const rows = kind
    ? db().prepare("SELECT * FROM media WHERE workspace_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 200").all(workspaceId, kind)
    : db().prepare("SELECT * FROM media WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 200").all(workspaceId);
  return (rows as MediaRow[]).map(({ file: _f, workspace_id: _w, ...m }) => ({ ...m, meta: JSON.parse(m.meta) }));
}

export function deleteMedia(workspaceId: string, id: string, opts: { replaced?: boolean } = {}) {
  const m = getMedia(workspaceId, id);
  if (!m) return;
  // What was made this month still counts after it is deleted (a version replaced by a new one doesn't
  // count twice): deleting can't buy more of the month's allowance.
  if (!opts.replaced) db().prepare(`INSERT INTO media_deleted (workspace_id, counted, created_at) SELECT workspace_id, 1, created_at FROM media WHERE id = ? AND ${COUNTS_AS_PIECE}`).run(id);
  fs.rmSync(mediaPath(m), { force: true });
  dropKept(workspaceId, `${id}.`);
  db().prepare("DELETE FROM media WHERE id = ?").run(id);
  letGo(workspaceId, id);
}

/** Nothing goes on showing what is not there any more: a page would have an empty frame in it, a planned post would fail when its time comes. */
function letGo(workspaceId: string, id: string) {
  db().prepare("DELETE FROM social_posts WHERE workspace_id = ? AND media_id = ? AND status IN ('scheduled','ready')").run(workspaceId, id);
  db().prepare("DELETE FROM site_photos WHERE workspace_id = ? AND media_id = ?").run(workspaceId, id);
  db().prepare("UPDATE posts SET cover_id = '' WHERE workspace_id = ? AND cover_id = ?").run(workspaceId, id);
  const w = db().prepare("SELECT site_content, brand_kit FROM workspaces WHERE id = ?").get(workspaceId) as { site_content: string | null; brand_kit: string | null } | undefined;
  const page = JSON.parse(w?.site_content || "{}") as { heroId?: string; gallery?: string[] }, kit = JSON.parse(w?.brand_kit || "{}") as { logoMediaId?: string; iconMediaId?: string };
  if (page.heroId === id || page.gallery?.includes(id))
    db().prepare("UPDATE workspaces SET site_content = ? WHERE id = ?").run(JSON.stringify({ ...page, heroId: page.heroId === id ? "" : page.heroId, gallery: page.gallery?.filter((x) => x !== id) }), workspaceId);
  if (kit.logoMediaId === id || kit.iconMediaId === id)
    db().prepare("UPDATE workspaces SET brand_kit = ? WHERE id = ?").run(JSON.stringify({ ...kit, logoMediaId: kit.logoMediaId === id ? "" : kit.logoMediaId, iconMediaId: kit.iconMediaId === id ? "" : kit.iconMediaId }), workspaceId);
}

const photoDataUrl = (workspaceId: string, id: string | undefined) => {
  if (!id) return null;
  const m = getMedia(workspaceId, id);
  if (!m || m.kind !== "upload") throw new UserError("err.notFound", undefined, 404);
  return `data:${m.mime};base64,${fs.readFileSync(mediaPath(m)).toString("base64")}`;
};

// ---- What the post says: written by the AI from the profile, or typed by the owner --------

export const CopySchema = z.object({
  setup: z
    .string()
    .describe("a short lead-in above the headline, at most 6 words: the situation or question the customer recognises (\"Answering customers at midnight?\"); the headline is the answer"),
  headline: z.string().describe("the answer: short and strong, at most 6 words"),
  sub: z.string().describe("one supporting line, at most 14 words; may be empty; *asterisks* around the 2-3 words that matter most"),
  cta: z.string().describe("call to action button text, 2-3 words"),
  caption: z.string().describe("the social post caption: 2-4 short lines, friendly, with the offer and how to book or contact"),
  hashtags: z.array(z.string()).describe("5-10 relevant hashtags without #, local and niche"),
  scenes: z
    .array(z.object({ headline: z.string(), sub: z.string() }))
    .describe("for a video: 3-4 scenes telling a mini story (hook, value, proof or detail, offer); short text each"),
  music: z
    .string()
    .describe("in English: the background music for a video of this piece, in a few words: mood, instruments, tempo, fitting the business and its customers. Instrumental. Never name an artist, band, song or film."),
  imagePrompt: z
    .string()
    .describe(
      "in English, for an image generator: ONE striking visual metaphor for the message, as a top advertising campaign would shoot it - a single clear subject that says the idea without words " +
        "(a parcel waiting at the door for 'sell online', a vintage race car for 'paid fast', a calm person on a sofa while the phone answers itself). Real people and places of the business's country. No text in the image."
    ),
});
export type StudioCopy = z.infer<typeof CopySchema>;

export async function writeCopy(workspaceId: string, topic: string, format: "post" | "story" | "reel") {
  const locale = workspaceLocale(workspaceId);
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(workspaceId) as { name: string; business_description: string; profile: string };
  const p = parseProfile(w.profile);
  return writeContent({
    workspaceId,
    feature: "studio",
    schema: CopySchema,
    maxEmoji: 1,
    textOf: (c) => [c.setup, c.headline, c.sub, c.cta, c.caption, ...c.scenes.flatMap((x) => [x.headline, x.sub])].join("\n"),
    system: `You write social media content for a small business: Instagram / Facebook / TikTok posts, stories and short videos. Write in ${languageName(locale)}, in the business's tone, concrete and local, no clichés, no false claims, no prices or offers that are not in the business information. Text on images must be very short.`,
    prompt: `Business: ${w.name}\n${w.business_description}${givenLine(workspaceId)}\nServices: ${p.services.map((s) => `${s.name} ${s.price}`).join("; ")}\nTone: ${p.tone} ${p.toneNotes}\nFormat: ${format}\nWhat to promote: ${topic}`,
  });
}

// ---- Making the image or the video ------------------------------------------------------

export type CreateInput = {
  format: "post" | "story" | "reel";
  layout: Look["layout"];
  color?: string;
  accent?: string;
  /** contact: the business's contact line on the image (direct route only, pieceCopy.ts); absent elsewhere. */
  copy: { setup?: string; headline: string; sub: string; cta: string; contact?: string; caption: string; hashtags: string[]; scenes: { headline: string; sub: string }[]; music?: string };
  /** Original background music under a video (on by default when it can be made). */
  music?: boolean;
  /** The track of the video this one corrects: other words are no reason for other music. */
  track?: { id: string; reused: boolean };
  photoIds: string[];
  title?: string;
  /** Extra facts kept in the media's meta (e.g. that this is a marked alternative to the brief). */
  notes?: Record<string, unknown>;
  /**
   * Round 3 (CREATIVE_FREEDOM only; never set when it is off): a still whose words are kept. The words (`copy`), the
   * photos and the measured text layers are stored in the media's meta, so a later price-only revision can keep them.
   * base: the approved words to lay the page out with, before `swaps` put the new price into its own element.
   */
  keep?: { base?: CreateInput["copy"]; swaps?: KeepOpts["swaps"] };
};

function defaultLook(workspaceId: string, input: CreateInput): Look {
  const market = workspaceLocale(workspaceId) === "it" ? "it" : "he";
  const brand = brandFor(market);
  const hex = (v: string | undefined, d: string) => (v && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);
  // The business's own colours and fonts once it has a brand kit; the platform's until then.
  const kit = hasBrandKit(workspaceId) ? getBrandKit(workspaceId) : null;
  const pal = kit?.palette;
  return {
    market,
    layout: input.layout,
    // A brand kit wins over a colour the model picked: every post looks like the business.
    color: pal?.primary ?? hex(input.color, brand.primary),
    accent: pal?.accent ?? hex(input.accent, market === "it" ? "#F5C65D" : "#facc15"),
    fonts: kit ? brandFontCss(socialSet(kitSet(kit, market)), true, { display: "Display", body: "Body" }) : undefined,
    paper: pal?.paper,
    ink: pal?.ink,
    logo: kit ? logoPicture(workspaceId, kit) : null,
    onColor: pal ? onColor(pal.primary, pal.ink, pal.paper) : undefined,
  };
}

export async function createContent(workspaceId: string, input: CreateInput) {
  // A corrected version of a piece that counted already needs no more room.
  const again = Number(input.notes?.again ?? 0);
  assertMedia(workspaceId, again > 1 && again <= VERSIONS ? 0 : 1);
  at(input.format === "reel" ? "film" : "page");
  const look = defaultLook(workspaceId, input);
  const business = (hasBrandKit(workspaceId) && getBrandKit(workspaceId).name) || (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(workspaceId) as { name: string }).name;
  const id = newId();
  const dir = mediaDir(workspaceId);
  let file: string;
  let mime: string;
  let music: string | null = null;
  let musicReused = false;
  let kept: Record<string, unknown> | null = null;
  if (input.format === "reel") {
    const scenes = (input.copy.scenes.length ? input.copy.scenes : [{ headline: input.copy.headline, sub: input.copy.sub }]).slice(0, 5);
    const photos = input.photoIds.map((pid) => photoDataUrl(workspaceId, pid));
    file = `${id}.mp4`;
    mime = "video/mp4";
    const silent = path.join(dir, `${id}.silent.mp4`);
    await renderReel(
      scenes.map((s, i) => ({ headline: s.headline, sub: s.sub, photo: photos.length ? photos[i % photos.length] : null })),
      look,
      { cta: input.copy.cta, business, ...(input.copy.contact ? { contact: input.copy.contact } : {}) },
      silent
    );
    const tr = input.music === false ? null : await withMusicDetailed(workspaceId, silent, path.join(dir, file), reelSeconds(scenes.length), input.copy.music ?? "", { track: input.track });
    music = tr?.id ?? null;
    musicReused = !!tr?.reused;
    if (!music) fs.renameSync(silent, path.join(dir, file));
    fs.rmSync(silent, { force: true });
  } else if (input.keep) {
    const shown = input.keep.base ?? input.copy;
    const copy: Copy = { setup: shown.setup ?? "", headline: shown.headline, sub: shown.sub, cta: shown.cta, business, ...(shown.contact ? { contact: shown.contact } : {}) };
    const r = await renderPngProbe(imageHtml(input.format, copy, look, photoDataUrl(workspaceId, input.photoIds[0]), { layers: true, ...(input.keep.swaps?.length ? { swaps: input.keep.swaps } : {}) }), 1080, input.format === "post" ? 1350 : 1920);
    kept = { copy: input.copy, photoIds: input.photoIds, ...((r.probe ?? {}) as object) };
    file = `${id}.png`;
    mime = "image/png";
    fs.writeFileSync(path.join(dir, file), r.png);
  } else {
    const copy: Copy = { setup: input.copy.setup ?? "", headline: input.copy.headline, sub: input.copy.sub, cta: input.copy.cta, business, ...(input.copy.contact ? { contact: input.copy.contact } : {}) };
    const png = await renderPng(imageHtml(input.format, copy, look, photoDataUrl(workspaceId, input.photoIds[0])), 1080, input.format === "post" ? 1350 : 1920);
    file = `${id}.png`;
    mime = "image/png";
    fs.writeFileSync(path.join(dir, file), png);
  }
  const caption = [input.copy.caption.trim(), input.copy.hashtags.length ? input.copy.hashtags.map((h) => `#${h.replace(/^#/, "").replace(/\s+/g, "")}`).join(" ") : ""]
    .filter(Boolean)
    .join("\n\n");
  const size = fs.statSync(path.join(dir, file)).size;
  db()
    .prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(id, workspaceId, input.format === "reel" ? "video" : "image", file, mime, size, (input.title || input.copy.headline).slice(0, 120), caption, JSON.stringify({ format: input.format, layout: input.layout, ...(music ? { music, musicBrief: (input.copy.music ?? "").slice(0, 400), ...(musicReused ? { musicReused: true } : {}) } : {}), ...(input.notes ?? {}), ...(kept ? { kept } : {}) }), now());
  logActivity(workspaceId, "studio", wsText(workspaceId, input.format === "reel" ? "activity.videoCreated" : "activity.imageCreated", { title: input.copy.headline.slice(0, 60) }), { id });
  return getMedia(workspaceId, id)!;
}

// ---- Music under the videos (modules/studio/music.ts) --------------------------------------

/** Length of a generated reel: scenes of 3.2 s joined by half-second cross-fades (video.ts). */
export const reelSeconds = (scenes: number) => 3.2 * scenes - 0.5 * Math.max(0, scenes - 1);

/** Writes `out` with a track under `silent`; the track's id, or null when there is no music (then nothing is written). */
export async function withMusic(ws: string, silent: string, out: string, seconds: number, brief: string, opts: { fresh?: boolean } = {}) {
  return (await withMusicDetailed(ws, silent, out, seconds, brief, opts))?.id ?? null;
}

/** As withMusic, and whether the track is an earlier one of the business (not made for this video). */
export async function withMusicDetailed(ws: string, silent: string, out: string, seconds: number, brief: string, opts: { fresh?: boolean; track?: CreateInput["track"] } = {}) {
  try {
    // The one it had goes on under it, unless the video has outgrown it.
    const had = opts.track ? getTrack(ws, opts.track.id) : null, keeps = !!had && had.seconds >= seconds && fs.existsSync(trackPath(had));
    const t = keeps ? { ...had!, ...(opts.track!.reused && { reused: true as const }) } : await trackFor(ws, brief, seconds, opts);
    if (!t) return null;
    await addMusic(silent, trackPath(t), out, seconds);
    return { id: t.id, reused: !!t.reused };
  } catch (e) {
    console.error("studio music:", (e as Error).message);
    fs.rmSync(out, { force: true });
    return null;
  }
}

/**
 * Other music for a generated video ("something else", "calmer", or none at all). The result is a
 * new draft with a new id (files are cached for good under their id), and the old one is removed.
 */
export async function changeMusic(ws: string, mediaId: string, opts: { brief?: string; none?: boolean } = {}) {
  const m = getMedia(ws, mediaId);
  if (!m || m.kind !== "video") throw new UserError("err.notFound", undefined, 404);
  const meta = JSON.parse(m.meta) as { format?: string; music?: string; musicBrief?: string; seconds?: number };
  if (meta.format !== "reel") throw new UserError("studio.musicReelOnly", undefined, 400);
  const dir = mediaDir(ws);
  const id = newId();
  const file = `${id}.mp4`;
  const seconds = await videoSeconds(mediaPath(m));
  let music: string | null = null;
  let reused = false;
  if (opts.none) {
    await stripAudio(mediaPath(m), path.join(dir, file));
  } else {
    const brief = opts.brief?.trim() || meta.musicBrief || "";
    const tr = await withMusicDetailed(ws, mediaPath(m), path.join(dir, file), seconds, brief, { fresh: true });
    music = tr?.id ?? null;
    reused = !!tr?.reused;
    if (!music) throw new UserError("studio.musicFailed", undefined, 503);
  }
  const { music: _old, musicBrief: _b, musicReused: _r, ...rest } = meta as typeof meta & { musicReused?: boolean };
  const size = fs.statSync(path.join(dir, file)).size;
  db()
    .prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(id, ws, "video", file, "video/mp4", size, m.title, m.caption, JSON.stringify({ ...rest, ...(music ? { music, musicBrief: (opts.brief?.trim() || meta.musicBrief || "").slice(0, 400), ...(reused ? { musicReused: true } : {}) } : {}) }), m.created_at);
  // A later version of it now follows this one.
  db().prepare("UPDATE media SET meta = json_set(meta, '$.replaces', ?) WHERE workspace_id = ? AND json_extract(meta, '$.replaces') = ?").run(id, ws, m.id);
  // What was to go up goes up with the new music.
  db().prepare("UPDATE social_posts SET media_id = ? WHERE workspace_id = ? AND media_id = ? AND status IN ('scheduled','ready')").run(id, ws, m.id);
  deleteMedia(ws, m.id, { replaced: true });
  return getMedia(ws, id)!;
}

async function ffmpegRun(args: string[], capture = false) {
  const { spawn } = await import("node:child_process");
  const { createRequire } = await import("node:module");
  const bin = process.env.FFMPEG_PATH || (createRequire(import.meta.url)("ffmpeg-static") as string);
  return new Promise<string>((resolve, reject) => {
    const p = spawn(bin, args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err = (err + d).slice(-8000)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 || capture ? resolve(err) : reject(new Error(`ffmpeg failed (${code})`))));
  });
}

async function videoSeconds(file: string) {
  const out = await ffmpegRun(["-hide_banner", "-i", file], true);
  const m = out.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 10;
}

async function stripAudio(file: string, out: string) {
  await ffmpegRun(["-y", "-i", file, "-map", "0:v", "-c:v", "copy", "-an", "-movflags", "+faststart", out]);
}
