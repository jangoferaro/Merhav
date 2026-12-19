/**
 * Design profession: the internal record of every selection, on N6's pattern (guidance_log): what was SELECTED in
 * code, what was SENT to the model ([] in shadow), and evidence of application = 'unknown' for anything sent,
 * 'not_sent' otherwise. Receiving a card is never recorded as using it. Ids, signals, sources and sizes only:
 * no customer content and no card text.
 */
import { db } from "../../db";

let ready = false;
function ensure() {
  if (ready) return;
  db().exec(`CREATE TABLE IF NOT EXISTS design_guidance_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id TEXT NOT NULL,
    locale TEXT NOT NULL DEFAULT '',
    path TEXT NOT NULL,
    stage TEXT NOT NULL,
    mode TEXT NOT NULL,
    signals TEXT NOT NULL DEFAULT '[]',
    card_ids TEXT NOT NULL DEFAULT '[]',
    sent_ids TEXT NOT NULL DEFAULT '[]',
    sources TEXT NOT NULL DEFAULT '[]',
    units TEXT NOT NULL DEFAULT '[]',
    reason TEXT NOT NULL DEFAULT '',
    pb_max INTEGER,
    chars INTEGER NOT NULL DEFAULT 0,
    evidence TEXT NOT NULL DEFAULT 'not_sent',
    at INTEGER NOT NULL
  )`);
  ready = true;
}
export const resetTamarLog = () => void (ready = false);

export type TamarLog = { ws: string; locale: string; path: "pipeline" | "chat"; stage: string; mode: string; signals: string[]; cards: string[]; sent: string[]; sources: string[]; units: string[]; reason: string; pbMax: number | null; chars: number };
const TRACE: (TamarLog & { at: number })[] = [];
export const tamarTrace = (): readonly (TamarLog & { at: number })[] => TRACE;
export const clearTamarTrace = () => void TRACE.splice(0);

export function logTamar(e: TamarLog) {
  TRACE.push({ ...e, at: Date.now() });
  if (TRACE.length > 300) TRACE.splice(0, TRACE.length - 300);
  try {
    ensure();
    db()
      .prepare("INSERT INTO design_guidance_log (workspace_id, locale, path, stage, mode, signals, card_ids, sent_ids, sources, units, reason, pb_max, chars, evidence, at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(e.ws, e.locale, e.path, e.stage, e.mode, JSON.stringify(e.signals), JSON.stringify(e.cards), JSON.stringify(e.sent), JSON.stringify(e.sources), JSON.stringify(e.units), e.reason, e.pbMax, e.chars, e.sent.length ? "unknown" : "not_sent", Date.now());
  } catch (err) {
    console.error("tamar log:", (err as Error).message);
  }
}
