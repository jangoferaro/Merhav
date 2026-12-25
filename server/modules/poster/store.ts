/**
 * Where the posts and stories our designer makes are kept: what the owner asked for, the words, the plan, the drawing as
 * code, and how far it is, so a restart goes on from there and a wish of the owner's goes on from what stands. Their
 * pictures lie with those of the pages (atelier/store.ts), under the poster's own id. What comes out is a piece like any
 * other (media).
 */
import { db, newId, now } from "../../db";
import type { Fault } from "../atelier/browser";
import { dropPicture, keepPicture, pictureData, picturesOf } from "../atelier/store";

export type PosterStage = "waiting" | "words" | "idea" | "pictures" | "building" | "looking" | "trying" | "eyes" | "again" | "";
export type PosterFormat = "post" | "story";
export type Drawing = { body: string; css: string; js: string };
export type Poster = Drawing & {
  id: string; ws: string; status: "making" | "ready" | "failed"; stage: PosterStage; format: PosterFormat;
  /** What it is about, or what is to be changed, in the owner's words; and the photos they picked for it. */
  ask: string; photos: string[];
  /** New pictures may be made for it. */
  draw: boolean;
  /** The one this is a change of. */
  from: string;
  /** What the copywriter gave (words.ts), as JSON. */
  words: string;
  plan: string; caption: string;
  /** The version that worked before the round now going on. */
  stood: Drawing | null;
  eyes: string; faults: Fault[]; media: string; tries: number; created: number; updated: number;
};
type Row = Drawing & { id: string; workspace_id: string; status: Poster["status"]; stage: PosterStage; format: PosterFormat; ask: string; photos: string; draw: number; from_id: string; words: string; plan: string; caption: string; stood: string; eyes: string; faults: string; media_id: string; tries: number; created_at: number; updated_at: number };
const posterOf = (r: Row): Poster => ({
  id: r.id, ws: r.workspace_id, status: r.status, stage: r.stage, format: r.format, ask: r.ask, photos: JSON.parse(r.photos) as string[], draw: !!r.draw, from: r.from_id, words: r.words, plan: r.plan, body: r.body, css: r.css, js: r.js, caption: r.caption, eyes: r.eyes, media: r.media_id, tries: r.tries, created: r.created_at, updated: r.updated_at,
  stood: r.stood ? (JSON.parse(r.stood) as Drawing) : null,
  faults: JSON.parse(r.faults) as Fault[],
});
export const getPoster = (ws: string, id: string) => {
  const r = db().prepare("SELECT * FROM posters WHERE id = ? AND workspace_id = ?").get(id, ws) as Row | undefined;
  return r ? posterOf(r) : null;
};
/** Newest first. */
export const postersOf = (ws: string) => (db().prepare("SELECT * FROM posters WHERE workspace_id = ? ORDER BY created_at DESC, rowid DESC").all(ws) as Row[]).map(posterOf);
export const postersBeingMade = () => (db().prepare("SELECT * FROM posters WHERE status = 'making' ORDER BY created_at").all() as Row[]).map(posterOf);

export function newPoster(ws: string, o: { format: PosterFormat; ask: string; photos: string[]; draw: boolean; from?: Poster }): Poster {
  const id = newId(), at = now(), f = o.from;
  db().prepare("INSERT INTO posters (id, workspace_id, status, stage, format, ask, photos, draw, from_id, words, plan, body, css, js, caption, created_at, updated_at) VALUES (?,?,'making','waiting',?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, ws, o.format, o.ask, JSON.stringify(o.photos), o.draw ? 1 : 0, f?.id ?? "", f?.words ?? "", f?.plan ?? "", f?.body ?? "", f?.css ?? "", f?.js ?? "", f?.caption ?? "", at, at);
  // A change begins with what the piece was made of.
  for (const p of f ? picturesOf(f.id) : []) {
    const d = pictureData(ws, p.file);
    if (d) keepPicture({ id, ws }, p, d, p.media);
  }
  return getPoster(ws, id)!;
}
const COLUMNS = { status: String, stage: String, words: String, plan: String, body: String, css: String, js: String, caption: String, eyes: String, media: String, tries: Number, stood: (v: Poster["stood"]) => (v ? JSON.stringify(v) : ""), faults: (v: Fault[]) => JSON.stringify(v.slice(0, 40)) } as const;
export function savePoster(id: string, set: Partial<Pick<Poster, keyof typeof COLUMNS>>) {
  const keys = Object.keys(set) as (keyof typeof COLUMNS)[];
  if (keys.length) db().prepare(`UPDATE posters SET ${keys.map((k) => `${k === "media" ? "media_id" : k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => (COLUMNS[k] as (v: unknown) => string | number)(set[k])), now(), id);
}
export const MONTH = 30 * 86_400_000;
/** After a month a piece is only what it looks like: what it was made of goes. */
export function forgetPosters(ws: string) {
  for (const p of postersOf(ws)) {
    if (p.status === "making" || p.created >= now() - MONTH) continue;
    for (const x of picturesOf(p.id)) dropPicture(p, x.name);
    db().prepare("DELETE FROM posters WHERE id = ?").run(p.id);
  }
}
export const planOf = (plan: string): { idea: string; colours: string[] } => {
  try {
    const p = JSON.parse(plan) as { idea?: string; colours?: string[] };
    return { idea: String(p.idea ?? "").trim(), colours: Array.isArray(p.colours) ? p.colours.map(String) : [] };
  } catch {
    return { idea: "", colours: [] };
  }
};
/** One line each: what this business's last ones were made of, so the next is of the same house and not the same picture; and what others have. */
export function ideasBefore(ws: string, locale: string, but: string): { mine: string[]; others: string[] } {
  const rows = db().prepare("SELECT p.plan, p.workspace_id AS ws FROM posters p JOIN workspaces w ON w.id = p.workspace_id WHERE p.status = 'ready' AND p.plan != '' AND w.locale = ? AND p.id != ? ORDER BY p.workspace_id = ? DESC, p.created_at DESC LIMIT 14").all(locale, but, ws) as { plan: string; ws: string }[];
  const say = (mine: boolean) => rows.filter((r) => (r.ws === ws) === mine).slice(0, 7).map((r) => planOf(r.plan)).filter((p) => p.idea).map((p) => `${p.idea}${mine && p.colours.length ? ` (${p.colours.join(", ")})` : ""}`);
  return { mine: say(true), others: say(false) };
}
