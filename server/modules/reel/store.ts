/**
 * Where the films our director makes are kept while they are made: what the owner asked for, the plan, the music, the
 * code, and how far it is, so a restart goes on from there. Its pictures lie with those of the pages (atelier/store.ts),
 * under the film's own id. A finished film is a piece like any other (media), in the gallery.
 */
import { db, newId, now } from "../../db";
import type { Fault } from "../atelier/browser";
import type { Track } from "./measure";
import type { Scored } from "./tools";

export type FilmStage = "waiting" | "idea" | "music" | "pictures" | "building" | "looking" | "trying" | "eyes" | "again" | "shooting" | "";
export type FilmStatus = "making" | "ready" | "failed";
export type Film = {
  id: string; ws: string; status: FilmStatus; stage: FilmStage;
  /** What it is about, in the owner's words, and the photos they picked for it. */
  ask: string; photos: string[];
  /** New pictures may be made for it. */
  draw: boolean;
  plan: string; film: string; score: Scored | null; caption: string;
  /** What was written for it, by the id it has in the business's own library. */
  music: Track[];
  /** The version that worked before the round now going on. */
  stood: { film: string; score: Scored | null } | null;
  eyes: string; faults: Fault[]; media: string; tries: number; created: number; updated: number;
};
type Row = { id: string; workspace_id: string; status: FilmStatus; stage: FilmStage; ask: string; photos: string; draw: number; plan: string; film: string; score: string; music: string; caption: string; stood: string; eyes: string; faults: string; media_id: string; tries: number; created_at: number; updated_at: number };
const filmOf = (r: Row): Film => ({
  id: r.id, ws: r.workspace_id, status: r.status, stage: r.stage, ask: r.ask, photos: JSON.parse(r.photos) as string[], draw: !!r.draw, plan: r.plan, film: r.film, caption: r.caption, eyes: r.eyes, media: r.media_id, tries: r.tries, created: r.created_at, updated: r.updated_at,
  music: JSON.parse(r.music) as Track[],
  score: r.score ? (JSON.parse(r.score) as Scored) : null,
  stood: r.stood ? (JSON.parse(r.stood) as Film["stood"]) : null,
  faults: JSON.parse(r.faults) as Fault[],
});
export const getFilm = (ws: string, id: string) => {
  const r = db().prepare("SELECT * FROM films WHERE id = ? AND workspace_id = ?").get(id, ws) as Row | undefined;
  return r ? filmOf(r) : null;
};
/** Newest first. */
export const filmsOf = (ws: string) => (db().prepare("SELECT * FROM films WHERE workspace_id = ? ORDER BY created_at DESC, rowid DESC").all(ws) as Row[]).map(filmOf);
export const filmsBeingMade = () => (db().prepare("SELECT * FROM films WHERE status = 'making' ORDER BY created_at").all() as Row[]).map(filmOf);
export function newFilm(ws: string, o: { ask: string; photos: string[]; draw: boolean }): Film {
  const id = newId(), at = now();
  db().prepare("INSERT INTO films (id, workspace_id, status, stage, ask, photos, draw, created_at, updated_at) VALUES (?,?,'making','waiting',?,?,?,?,?)").run(id, ws, o.ask, JSON.stringify(o.photos), o.draw ? 1 : 0, at, at);
  return getFilm(ws, id)!;
}
const COLUMNS = { status: String, stage: String, plan: String, film: String, caption: String, eyes: String, media: String, tries: Number, music: (v: Track[]) => JSON.stringify(v), score: (v: Film["score"]) => (v ? JSON.stringify(v) : ""), stood: (v: Film["stood"]) => (v ? JSON.stringify(v) : ""), faults: (v: Fault[]) => JSON.stringify(v.slice(0, 40)) } as const;
export function saveFilm(id: string, set: Partial<Pick<Film, keyof typeof COLUMNS>>) {
  const keys = Object.keys(set) as (keyof typeof COLUMNS)[];
  if (keys.length) db().prepare(`UPDATE films SET ${keys.map((k) => `${k === "media" ? "media_id" : k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => (COLUMNS[k] as (v: unknown) => string | number)(set[k])), now(), id);
}
/** What was made for a film that is over is not kept: the film itself is a piece in the gallery. */
export const MONTH = 30 * 86_400_000;
export const forgetFilms = (ws: string) => void db().prepare("DELETE FROM films WHERE workspace_id = ? AND status != 'making' AND created_at < ?").run(ws, now() - MONTH);
/** One line each: what other businesses' films were made of, so that this one is not the same. */
export const ideasElsewhere = (ws: string, locale: string) =>
  (db().prepare("SELECT f.plan FROM films f JOIN workspaces w ON w.id = f.workspace_id WHERE f.status = 'ready' AND f.plan != '' AND w.locale = ? ORDER BY f.workspace_id = ? DESC, f.created_at DESC LIMIT 12").all(locale, ws) as { plan: string }[])
    .map((r) => { try { return String((JSON.parse(r.plan) as { idea?: string }).idea ?? "").trim(); } catch { return ""; } })
    .filter(Boolean);
