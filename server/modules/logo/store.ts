/**
 * Where a logo our designer makes is kept: what the owner asked for, the plan, the drawings as they were written, and what
 * was handed in. A row stays: the one the owner chose holds the way back to what they had before.
 */
import { DrawnSchema, type Drawn, type LogoWork } from "../../../shared/logo";
import { parseBrandKit, type BrandKit, type FontId } from "../../../shared/brandkit";
import { db, newId, now } from "../../db";
import type { Fault } from "../atelier/browser";
import type { Draft } from "./tools";

export type LogoStage = "waiting" | "words" | "direction" | "idea" | "search" | "drawing" | "letters" | "colours" | "looking" | "eyes" | "again" | "signing" | "finish" | "telling" | "trying" | "";
/** One direction as the owner sees it. The faces go into the brand kit with it. */
export type Direction = { /** Its place on the desk. */ at: number; title: string; why: string; drawn: Drawn; font: FontId | ""; weight: number };
export type Logo = {
  id: string; ws: string; status: "making" | "ready" | "failed"; stage: LogoStage;
  ask: string;
  /** A change to a direction of an earlier one: that one's id, and which. */
  from: string; fromAt: number;
  plan: string; drafts: Draft[]; made: Direction[];
  /** Which one the designer recommends, and which one the owner chose; -1: none yet, -2: they went back to what they had, or took another. */
  best: number; chosen: number;
  /** The brand as it was before the owner chose. */
  before: Partial<BrandKit> | null;
  /** What the others of the crew said (crew.ts), as it is kept: `words`, `direct`, and the second look, `sign`. */
  crew: string;
  eyes: string; faults: Fault[]; tries: number; created: number; updated: number;
};
type Row = { id: string; workspace_id: string; status: Logo["status"]; stage: LogoStage; ask: string; from_id: string; from_at: number; plan: string; drafts: string; made: string; best: number; chosen: number; had: string; crew: string; eyes: string; faults: string; tries: number; created_at: number; updated_at: number };
const logoOf = (r: Row): Logo => ({
  id: r.id, ws: r.workspace_id, status: r.status, stage: r.stage, ask: r.ask, from: r.from_id, fromAt: r.from_at, plan: r.plan, eyes: r.eyes, crew: r.crew, best: r.best, chosen: r.chosen, tries: r.tries, created: r.created_at, updated: r.updated_at,
  drafts: JSON.parse(r.drafts) as Draft[], faults: JSON.parse(r.faults) as Fault[], before: r.had ? (JSON.parse(r.had) as Logo["before"]) : null,
  made: (JSON.parse(r.made) as Direction[]).filter((d) => DrawnSchema.safeParse(d.drawn).success),
});
export const getLogo = (ws: string, id: string) => {
  const r = db().prepare("SELECT * FROM logos WHERE id = ? AND workspace_id = ?").get(id, ws) as Row | undefined;
  return r ? logoOf(r) : null;
};
/** Newest first. */
export const logosOf = (ws: string) => (db().prepare("SELECT * FROM logos WHERE workspace_id = ? ORDER BY created_at DESC, rowid DESC").all(ws) as Row[]).map(logoOf);
export const logosBeingMade = () => (db().prepare("SELECT * FROM logos WHERE status = 'making' ORDER BY created_at").all() as Row[]).map(logoOf);
export function newLogo(ws: string, o: { ask: string; from?: string; fromAt?: number; drafts?: Draft[] }): Logo {
  const id = newId(), at = now();
  db().prepare("INSERT INTO logos (id, workspace_id, status, stage, ask, from_id, from_at, drafts, created_at, updated_at) VALUES (?,?,'making','waiting',?,?,?,?,?,?)").run(id, ws, o.ask, o.from ?? "", o.fromAt ?? 0, JSON.stringify(o.drafts ?? []), at, at);
  return getLogo(ws, id)!;
}
const json = (v: unknown) => JSON.stringify(v);
const COLUMNS = { status: String, stage: String, plan: String, crew: String, eyes: String, tries: Number, best: Number, chosen: Number, drafts: json, made: json, faults: (v: Fault[]) => json(v.slice(0, 40)), before: (v: Logo["before"]) => (v ? json(v) : "") } as const;
export function saveLogo(id: string, set: Partial<Pick<Logo, keyof typeof COLUMNS>>) {
  const keys = Object.keys(set) as (keyof typeof COLUMNS)[];
  if (keys.length) db().prepare(`UPDATE logos SET ${keys.map((k) => `${k === "before" ? "had" : k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => (COLUMNS[k] as (v: unknown) => string | number)(set[k])), now(), id);
}
export const MONTH = 30 * 86_400_000;
/** What the marks of other businesses here show, and the grounds they stand on: this one is to be another. */
export function takenElsewhere(ws: string, locale: string) {
  const rows = db().prepare("SELECT l.plan FROM logos l JOIN workspaces w ON w.id = l.workspace_id WHERE l.status = 'ready' AND l.plan != '' AND l.workspace_id != ? AND w.locale = ? ORDER BY l.created_at DESC LIMIT 10").all(ws, locale) as { plan: string }[];
  const kits = db().prepare("SELECT brand_kit FROM workspaces WHERE id != ? AND brand_kit LIKE '%\"drawn\"%' ORDER BY created_at DESC LIMIT 14").all(ws) as { brand_kit: string }[];
  const marks = rows.flatMap((r) => { try { const p = JSON.parse(r.plan) as { ideas: string[]; chosen: { idea: number }[] }; return p.chosen.map((c) => p.ideas[c.idea - 1]).filter(Boolean); } catch { return []; } });
  return { marks: marks.slice(0, 18), grounds: [...new Set(kits.map((k) => parseBrandKit(k.brand_kit).drawn?.colours.ground).filter((x): x is string => !!x))] };
}
export function workOf(l: Logo): LogoWork {
  const made: LogoWork["made"] = [];
  // A change shows what came out, and after it what it was made from: whoever liked that better still has it.
  for (let x: Logo | null = l, i = 0; x && i < 4 && made.length < 6; x = x.from ? getLogo(x.ws, x.from) : null, i++)
    made.push(...x.made.map((m, n) => ({ of: x!.id, n, title: m.title, why: m.why, best: !i && !l.from && n === l.best, drawn: m.drawn })));
  return { id: l.id, status: l.status, ask: l.ask, made: l.status === "making" ? [] : made.slice(0, 6) };
}
