/**
 * T15: a piece the designer made can be opened again by its id, in a later task (T14 measured the gap: on the
 * owner's fix decision handed on by the CEO she got the piece id and the reason, but revise_layers knew only the
 * pieces composed in the same task and answered "Nothing to revise").
 *
 *  rememberPieceDoc  every compose_layers / revise_layers render keeps the piece's layer document (the fixed one a
 *                    patch applies to), keyed by business and piece. A local record only: no model sees it unless
 *                    open_piece is called, and open_piece exists only behind TAMAR_GUIDANCE=apply.
 *  openPiece         the piece of THIS business (productions and the record are both read by workspace, so another
 *                    business's piece is "not found"): its picture, its layer document when one was kept, its last
 *                    critique and the owner's latest decision with the reason in their words.
 */
import { db } from "../../db";

let ready = false;
function ensure() {
  if (ready) return;
  db().exec("CREATE TABLE IF NOT EXISTS design_piece_docs (workspace_id TEXT NOT NULL, production_id TEXT NOT NULL, subject TEXT NOT NULL, format TEXT NOT NULL, request TEXT NOT NULL, doc TEXT NOT NULL, media_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (workspace_id, production_id))");
  ready = true;
}
export const resetPieceDocs = () => void (ready = false);

export type PieceDoc = { subject: string; format: string; request: string; doc: Record<string, unknown>; mediaId: string };

export function rememberPieceDoc(ws: string, productionId: string, d: PieceDoc) {
  try {
    ensure();
    db()
      .prepare("INSERT OR REPLACE INTO design_piece_docs (workspace_id, production_id, subject, format, request, doc, media_id, at) VALUES (?,?,?,?,?,?,?,?)")
      .run(ws, productionId, d.subject.slice(0, 120), d.format, d.request.slice(0, 1000), JSON.stringify(d.doc), d.mediaId, Date.now());
  } catch {
    /* a record that cannot be kept never stops the render */
  }
}

export function pieceDoc(ws: string, productionId: string): PieceDoc | null {
  ensure();
  const r = db().prepare("SELECT subject, format, request, doc, media_id FROM design_piece_docs WHERE workspace_id = ? AND production_id = ?").get(ws, productionId) as { subject: string; format: string; request: string; doc: string; media_id: string } | undefined;
  return r ? { subject: r.subject, format: r.format, request: r.request, doc: JSON.parse(r.doc) as Record<string, unknown>, mediaId: r.media_id } : null;
}

export type OpenedPiece = {
  id: string;
  status: string;
  format: string;
  mediaId: string;
  doc: PieceDoc | null;
  critique: { subject: string; round: number; tech: string | null; blind: string | null; judgement: string | null } | null;
  decision: { decision: string; reason: string; kind: string } | null;
};

/** The piece of this business by id, or null (another business's id, or no such piece). */
export async function openPiece(ws: string, productionId: string): Promise<OpenedPiece | null> {
  const { getProduction } = await import("../studio/production");
  const p = getProduction(ws, productionId);
  if (!p) return null;
  const mediaId = (JSON.parse(p.media || "[]") as string[])[0] ?? "";
  const doc = pieceDoc(ws, productionId);
  const critique = mediaId
    ? ((db().prepare("SELECT subject, round, tech, blind, judgement FROM design_critiques WHERE workspace_id = ? AND media_id = ? ORDER BY (judgement IS NOT NULL) DESC, created_at DESC, round DESC LIMIT 1").get(ws, mediaId) as OpenedPiece["critique"] | undefined) ?? null)
    : null;
  const d = db().prepare("SELECT decision, reason, reason_kind FROM ad_decisions WHERE workspace_id = ? AND production_id = ? ORDER BY created_at DESC LIMIT 1").get(ws, productionId) as { decision: string; reason: string; reason_kind: string } | undefined;
  return { id: p.id, status: p.status, format: p.format, mediaId, doc, critique, decision: d ? { decision: d.decision, reason: d.reason, kind: d.reason_kind } : null };
}

/**
 * The version the owner chose for a fix: the piece of this business's latest "fix" decision (decide_piece, the
 * owner's words through the CEO or in the chat) that still waits for its change. Read from the records, so the
 * designer opens the version the owner decided on, not the newest round and not an id a model copied.
 */
export function pendingFixPiece(ws: string): { productionId: string; reason: string } | null {
  const r = db()
    .prepare("SELECT d.production_id, d.reason FROM ad_decisions d JOIN productions p ON p.id = d.production_id AND p.workspace_id = d.workspace_id WHERE d.workspace_id = ? AND d.decision = 'fix' AND p.status = 'needs_changes' ORDER BY d.created_at DESC, d.rowid DESC LIMIT 1")
    .get(ws) as { production_id: string; reason: string } | undefined;
  return r ? { productionId: r.production_id, reason: r.reason } : null;
}
