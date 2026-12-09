import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ENV } from "../../env";
import { db, newId, now, logActivity } from "../../db";
import { UserError } from "../../errors";
import { writeContent } from "../../writing";
import { workspaceLocale, wsText } from "../../locale";
import { languageName } from "../../../shared/locale";
import { brandFor } from "../../../shared/brand";
import { brandFontCss, getBrandKit, hasBrandKit } from "../brandkit";
import { parseProfile } from "../../../shared/profile";
import { kitSet } from "../../../shared/brandkit";
import { assertMedia } from "../../plans";
import { renderPng } from "./render";
import { imageHtml, type Copy, type Look } from "./templates";
import { renderReel } from "./video";
import { generateImage, type Aspect } from "./imagegen";

export type MediaRow = { id: string; workspace_id: string; kind: "upload" | "image" | "video"; file: string; mime: string; size: number; title: string; caption: string; meta: string; created_at: number };

const mediaDir = (workspaceId: string) => {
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
export async function createImageFromScratch(workspaceId: string, description: string, aspect: Aspect) {
  assertMedia(workspaceId);
  const png = await generateImage(description, aspect);
  const m = saveUpload(workspaceId, description.replace(/\s+/g, " ").slice(0, 80), png.toString("base64"), { generated: true, aspect, prompt: description.slice(0, 2000) });
  logActivity(workspaceId, "studio", wsText(workspaceId, "activity.photoGenerated", { title: m.title.slice(0, 60) }), { id: m.id });
  return m;
}

/** Trust the bytes, not the file name. */
export function sniffImage(b: Buffer): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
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

export function deleteMedia(workspaceId: string, id: string) {
  const m = getMedia(workspaceId, id);
  if (!m) return;
  fs.rmSync(mediaPath(m), { force: true });
  db().prepare("DELETE FROM media WHERE id = ?").run(id);
}

const photoDataUrl = (workspaceId: string, id: string | undefined) => {
  if (!id) return null;
  const m = getMedia(workspaceId, id);
  if (!m || m.kind !== "upload") throw new UserError("err.notFound", undefined, 404);
  return `data:${m.mime};base64,${fs.readFileSync(mediaPath(m)).toString("base64")}`;
};

// ---- What the post says: written by the AI from the profile, or typed by the owner --------

export const CopySchema = z.object({
  headline: z.string().describe("short, punchy headline, at most 8 words"),
  sub: z.string().describe("one supporting line, at most 14 words; may be empty"),
  cta: z.string().describe("call to action button text, 2-3 words"),
  caption: z.string().describe("the social post caption: 2-4 short lines, friendly, with the offer and how to book or contact"),
  hashtags: z.array(z.string()).describe("5-10 relevant hashtags without #, local and niche"),
  scenes: z
    .array(z.object({ headline: z.string(), sub: z.string() }))
    .describe("for a video: 3-4 scenes telling a mini story (hook, value, proof or detail, offer); short text each"),
  imagePrompt: z
    .string()
    .describe("in English: a description of ONE realistic photo that fits this post, for an image generator. Concrete scene, people, place, light, mood, matching the business and its country. No text in the image."),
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
    textOf: (c) => [c.headline, c.sub, c.cta, c.caption, ...c.scenes.flatMap((x) => [x.headline, x.sub])].join("\n"),
    system: `You write social media content for a small business: Instagram / Facebook / TikTok posts, stories and short videos. Write in ${languageName(locale)}, in the business's tone, concrete and local, no clichés, no false claims, no prices or offers that are not in the business information. Text on images must be very short.`,
    prompt: `Business: ${w.name}\n${w.business_description}\nServices: ${p.services.map((s) => `${s.name} ${s.price}`).join("; ")}\nTone: ${p.tone} ${p.toneNotes}\nFormat: ${format}\nWhat to promote: ${topic}`,
  });
}

// ---- Making the image or the video ------------------------------------------------------

export type CreateInput = {
  format: "post" | "story" | "reel";
  layout: Look["layout"];
  color?: string;
  accent?: string;
  copy: { headline: string; sub: string; cta: string; caption: string; hashtags: string[]; scenes: { headline: string; sub: string }[] };
  photoIds: string[];
  title?: string;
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
    color: hex(input.color, pal?.primary ?? brand.primary),
    accent: hex(input.accent, pal?.accent ?? (market === "it" ? "#F5C65D" : "#facc15")),
    fonts: kit ? brandFontCss(kitSet(kit, market), true, { display: "Display", body: "Body" }) : undefined,
  };
}

export async function createContent(workspaceId: string, input: CreateInput) {
  assertMedia(workspaceId);
  const look = defaultLook(workspaceId, input);
  const business = (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(workspaceId) as { name: string }).name;
  const id = newId();
  const dir = mediaDir(workspaceId);
  let file: string;
  let mime: string;
  if (input.format === "reel") {
    const scenes = (input.copy.scenes.length ? input.copy.scenes : [{ headline: input.copy.headline, sub: input.copy.sub }]).slice(0, 5);
    const photos = input.photoIds.map((pid) => photoDataUrl(workspaceId, pid));
    file = `${id}.mp4`;
    mime = "video/mp4";
    await renderReel(
      scenes.map((s, i) => ({ headline: s.headline, sub: s.sub, photo: photos.length ? photos[i % photos.length] : null })),
      look,
      { cta: input.copy.cta, business },
      path.join(dir, file)
    );
  } else {
    const copy: Copy = { headline: input.copy.headline, sub: input.copy.sub, cta: input.copy.cta, business };
    const png = await renderPng(imageHtml(input.format, copy, look, photoDataUrl(workspaceId, input.photoIds[0])), 1080, input.format === "post" ? 1080 : 1920);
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
    .run(id, workspaceId, input.format === "reel" ? "video" : "image", file, mime, size, (input.title || input.copy.headline).slice(0, 120), caption, JSON.stringify({ format: input.format, layout: input.layout }), now());
  logActivity(workspaceId, "studio", wsText(workspaceId, input.format === "reel" ? "activity.videoCreated" : "activity.imageCreated", { title: input.copy.headline.slice(0, 60) }), { id });
  return getMedia(workspaceId, id)!;
}
