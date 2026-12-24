import type { Asked, Words } from "../../../shared/studio";
import { db } from "../../db";
import { UserError } from "../../errors";
import { assertMedia } from "../../plans";
import { createContent, createImageFromScratch, getMedia, writeCopy, type StudioCopy } from "./index";

/**
 * A piece in one press, the way the owner asks for it on the studio's screen: what it is, what it is about and which
 * picture. The team writes the words, draws a picture when a new one is wanted, and puts the piece together. What it was
 * made of is kept with it, so its words can be corrected later without asking anybody.
 */
export async function makePiece(ws: string, ask: Asked, stage: (s: string) => void) {
  const { format, topic, picture } = ask;
  // Room for everything it takes, and the photos themselves, before anything is paid for.
  assertMedia(ws, picture === "new" ? 2 : 1);
  if (picture === "mine" && ask.photoIds.some((id) => getMedia(ws, id)?.kind !== "upload")) throw new UserError("err.notFound", undefined, 404);
  stage("studio.stage.words");
  const c: StudioCopy = await writeCopy(ws, topic, format);
  let photoIds = picture === "mine" ? ask.photoIds : [], without = false;
  if (picture === "new") {
    stage("studio.stage.picture");
    try {
      photoIds = [(await createImageFromScratch(ws, ask.wish?.trim() || c.imagePrompt || topic, format === "post" ? "square" : "portrait")).id];
    } catch (e) {
      // The words are written: a piece without the picture is worth more than none, and the screen says so.
      console.error("studio picture:", (e as Error).message);
      without = true;
    }
  }
  stage(format === "reel" ? "studio.stage.film" : "studio.stage.page");
  const words: Words = { setup: c.setup, headline: c.headline, sub: c.sub, cta: c.cta, caption: c.caption, hashtags: c.hashtags, scenes: format === "reel" ? c.scenes.slice(0, 5) : [], music: c.music };
  const piece = await composed(ws, { format, layout: photoIds.length ? "photo" : "bold", words, photoIds });
  return { piece, without };
}

type Compose = { format: Asked["format"]; layout: "photo" | "split" | "bold" | "ad"; color?: string; accent?: string; words: Words; photoIds: string[]; music?: boolean; track?: { id: string; reused: boolean }; title?: string; /** The piece this one corrects, and which version of it this is. */ replaces?: string; again?: number };
/** The piece out of its parts, which stay with it (meta.parts) for the next correction. */
export const composed = (ws: string, { words, replaces, again, ...x }: Compose) =>
  createContent(ws, { ...x, copy: words, notes: { parts: { ...words, photoIds: x.photoIds, ...(x.color ? { color: x.color } : {}), ...(x.accent ? { accent: x.accent } : {}) }, ...(replaces ? { replaces, again } : {}) } });

/** The same piece with other words, another picture or another look: a new version of it. What was to go up goes up corrected. */
export async function correctPiece(ws: string, id: string, x: Compose) {
  const was = getMedia(ws, id);
  if (!was || was.kind === "upload") throw new UserError("err.notFound", undefined, 404);
  const m = JSON.parse(was.meta) as { again?: number; format?: string; music?: string; musicBrief?: string; musicReused?: boolean };
  // A video keeps its music, or its silence: that is changed with a button of its own.
  const sound = m.format === "reel" && x.format === "reel" ? { music: !!m.music, ...(m.music ? { track: { id: m.music, reused: !!m.musicReused }, words: { ...x.words, music: m.musicBrief ?? x.words.music } } : {}) } : {};
  const piece = await composed(ws, { ...x, ...sound, replaces: id, again: (m.again ?? 1) + 1 });
  db()
    .prepare("UPDATE social_posts SET media_id = ?, caption = CASE WHEN caption = ? THEN ? ELSE caption END WHERE workspace_id = ? AND media_id = ? AND status = 'scheduled'")
    .run(piece.id, was.caption, piece.caption, ws, id);
  return piece;
}
