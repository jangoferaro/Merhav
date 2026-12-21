/**
 * Let the designer SEE pictures (7D.4 diagnosis: she was blind to her own renders and to the owner's photos).
 *
 * A tool result marks a picture with seeAsset(id) / seeMedia(id). The agent loop replaces the marks with real
 * image blocks (this business's pictures only, at most MAX_SEEN per result, downscaled to SEE_PX on the long side).
 * Cost: an image of about 1024 px costs about 1,000-1,400 input tokens (about $0.005 on Opus at $4/M).
 * SEE_DISABLED=1 turns it off: the marks are removed and the text is sent as before.
 */
import fs from "node:fs";
import { getAsset } from "./assets";
import { pictureKey } from "../economy/loopSavings";

export const MAX_SEEN = 2;
export const SEE_PX = 1024;
const MARK = /⟦see:(asset|media):([A-Za-z0-9_-]{1,80})⟧/g;

export const seeAsset = (id: string) => `⟦see:asset:${id}⟧`;
export const seeMedia = (id: string) => `⟦see:media:${id}⟧`;

export type SeenImage = { type: "image"; source: { type: "base64"; media_type: "image/jpeg"; data: string } };

/** Split a tool result into text (marks removed) and the pictures it marked. */
export async function resolveSeen(ws: string | undefined, out: string): Promise<{ text: string; images: SeenImage[]; keys: string[] }> {
  const marks = [...out.matchAll(MARK)];
  if (!marks.length) return { text: out, images: [], keys: [] };
  const text = out.replace(MARK, "").trimEnd();
  if (!ws || process.env.SEE_DISABLED === "1") return { text, images: [], keys: [] };
  const images: SeenImage[] = [];
  const keys: string[] = []; // the sha256 of each picture's source file: the same file is not sent twice in a turn
  const seen = new Set<string>();
  for (const m of marks) {
    if (images.length >= MAX_SEEN) break;
    const key = `${m[1]}:${m[2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let data: Buffer | null = null;
    if (m[1] === "asset") data = getAsset(ws, m[2])?.data ?? null;
    else {
      const { getMedia, mediaPath } = await import("../studio");
      const md = getMedia(ws, m[2]);
      if (md && /^image\//.test(md.mime) && fs.existsSync(mediaPath(md))) data = fs.readFileSync(mediaPath(md));
    }
    if (!data) continue;
    try {
      const sharp = (await import("sharp")).default;
      const jpg = await sharp(data).rotate().resize(SEE_PX, SEE_PX, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#808080" }).jpeg({ quality: 80 }).toBuffer();
      images.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpg.toString("base64") } });
      keys.push(pictureKey(data));
    } catch {
      /* not a picture we can read: the text stands alone */
    }
  }
  return { text, images, keys };
}
