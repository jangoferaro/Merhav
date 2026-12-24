/**
 * T22 (owner decision 5.5, T14 gap 7), behind TAMAR_GUIDANCE=apply: the piece itself goes back up, not only her text.
 *
 * Before, a delegation to the designer returned her own words (and the server's action-results block when an action
 * failed): the CEO and the CMO relied on what she wrote about the piece. Now, when the designer's run delivered a
 * piece, the delegation's answer carries a block written by the code from the records:
 *   - the piece id and the selected version (the version the job delivered, or the one chosen on evidence, as the
 *     owner's message shows it: ownerMessage.ts jobStatusMessage), with its round in the job;
 *   - its state: draft, ready for the owner's approval, approved by the owner (or rejected / fix asked);
 *   - its picture, as a see mark: the agent loop turns it into an image block, counted by the existing budget
 *     reservation like every picture (llm.ts messagesImages, 1,600 tokens each in worstCase). No new model call.
 * The block goes to the agent that handed off the work and on up the chain (designer → CMO → CEO), like the
 * action-results block, and only within the same business.
 *
 * view_piece (managers above the designer, apply only): opens a piece of THIS business by id, or the latest delivered
 * one: its state, the owner's latest decision and its picture. It changes nothing: approving, sending and publishing
 * stay with the owner's own tools and permissions (productionTools.ts ownerProductionTools, approvals).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { z } from "zod";
import { db, now } from "../../db";
import type { ToolImpl } from "../../llm";
import { seeMedia } from "../visual/see";

export type PieceState = "draft" | "ready" | "approved" | "rejected" | "fix_asked";
export type Handback = { pieceId: string; format: string; mediaId: string; state: PieceState; jobId: string | null; round: number; rounds: number; selected: boolean };

const store = new AsyncLocalStorage<{ ws: string; items: Handback[] }>();

/** Runs a delegation and returns the pieces delivered inside it (at any depth); they are also passed up to the caller's own delegation. */
export async function collectHandbacks<T>(ws: string, fn: () => Promise<T>): Promise<{ value: T; items: Handback[] }> {
  const parent = store.getStore();
  const mine = { ws, items: [] as Handback[] };
  try {
    const value = await store.run(mine, fn);
    return { value, items: mine.items };
  } finally {
    // Same business only (a run belongs to one business).
    if (parent && parent.ws === ws) for (const h of mine.items) if (!parent.items.some((p) => p.pieceId === h.pieceId)) parent.items.push(h);
  }
}
/** Adds a piece to the delegation running now (the designer's own delivery). */
export function noteHandback(ws: string, h: Handback) {
  const s = store.getStore();
  if (s && s.ws === ws && !s.items.some((x) => x.pieceId === h.pieceId)) s.items.push(h);
}

export const startClock = () => now();

const OWNER_STATE: Record<string, PieceState> = { approved_for_publish: "approved", ready_for_approval: "ready", draft: "draft", rejected: "rejected", fix_asked: "fix_asked" };
const fromProduction = (status: string): PieceState | null => (["approved", "sent", "exported", "published"].includes(status) ? "approved" : status === "rejected" ? "rejected" : status === "needs_changes" ? "fix_asked" : null);

/** The state of a piece of this business, from the records (the job's own reading when the piece is in a job). */
export async function pieceState(ws: string, pieceId: string): Promise<Omit<Handback, "pieceId"> | null> {
  const p = db().prepare("SELECT id, format, status, media FROM productions WHERE workspace_id = ? AND id = ?").get(ws, pieceId) as { id: string; format: string; status: string; media: string } | undefined;
  if (!p) return null;
  const mediaId = (JSON.parse(p.media || "[]") as string[])[0] ?? "";
  const row = db().prepare("SELECT id, pieces FROM ad_jobs WHERE workspace_id = ? AND pieces LIKE ? ORDER BY updated_at DESC, rowid DESC LIMIT 1").get(ws, `%"${pieceId}"%`) as { id: string; pieces: string } | undefined;
  const pieces = row ? (JSON.parse(row.pieces) as string[]) : [];
  let state = fromProduction(p.status);
  let selected = false;
  if (row) {
    const { jobStatusMessage } = await import("./ownerMessage");
    const st = await jobStatusMessage(ws, { jobId: row.id, showCost: false });
    selected = st?.pieceId === pieceId;
    state ??= selected && st ? OWNER_STATE[st.state] ?? "draft" : "draft";
  }
  // The design format (portrait, story...) when the piece's layer document was kept; else the studio's format.
  const format = (await import("./pieceDoc")).pieceDoc(ws, pieceId)?.format || p.format;
  return { format, mediaId, state: state ?? "draft", jobId: row?.id ?? null, round: pieces.indexOf(pieceId) + 1, rounds: pieces.length, selected };
}

/** The piece the designer delivered in a run that started at `since`: the selected version of the job she worked on, else her latest piece. */
export async function deliveredPiece(ws: string, designerId: string, since: number): Promise<Handback | null> {
  const job = db().prepare("SELECT id FROM ad_jobs WHERE workspace_id = ? AND updated_at >= ? AND pieces != '[]' ORDER BY updated_at DESC, rowid DESC LIMIT 1").get(ws, since) as { id: string } | undefined;
  let id = "";
  if (job) {
    const { jobStatusMessage } = await import("./ownerMessage");
    id = (await jobStatusMessage(ws, { jobId: job.id, showCost: false }))?.pieceId ?? "";
  }
  if (!id) id = (db().prepare("SELECT id FROM productions WHERE workspace_id = ? AND agent_id = ? AND updated_at >= ? ORDER BY updated_at DESC, rowid DESC LIMIT 1").get(ws, designerId, since) as { id: string } | undefined)?.id ?? "";
  if (!id) return null;
  const s = await pieceState(ws, id);
  return s ? { pieceId: id, ...s } : null;
}

const STATE_TEXT: Record<PieceState, string> = {
  draft: "draft (not ready: the owner sees it as a draft, not offered for approval to publish)",
  ready: "ready for the owner's approval (not approved yet)",
  approved: "approved by the owner for publishing",
  rejected: "rejected by the owner",
  fix_asked: "the owner asked for a change",
};
const line = (h: Handback) =>
  `- piece ${h.pieceId} (${h.format})${h.jobId ? `, ${h.selected ? "the selected version" : "a version"} of job ${h.jobId} (round ${h.round} of ${h.rounds})` : ""}; state: ${STATE_TEXT[h.state]}${h.mediaId ? `; picture ${h.mediaId}, shown with this answer` : ""}.`;

/** The fixed block for the agent above (empty without pieces). At most two pictures (see.ts MAX_SEEN). */
export function handbackBlock(items: Handback[]): string {
  if (!items.length) return "";
  return `\n\n[Delivered piece${items.length > 1 ? "s" : ""}, recorded by the server from the records (not the specialist's words; do not change the state when you report it)]\n${items.map(line).join("\n")}\nTo look at it again: view_piece. Viewing changes nothing: approving, sending and publishing stay the owner's decision.${items.slice(0, 2).map((h) => (h.mediaId ? seeMedia(h.mediaId) : "")).join("")}`;
}

/** Whether this agent manages the designer (directly or through a department head): the CEO and the CMO. */
export async function managesDesigner(ws: string, agentId: string): Promise<boolean> {
  const { listAgents } = await import("../agents");
  const team = listAgents(ws);
  const d = team.find((a) => a.catalog_key === "designer");
  for (let a = d ? team.find((x) => x.id === d.parent_id) : undefined, i = 0; a && i < 6; a = team.find((x) => x.id === a!.parent_id), i++) if (a.id === agentId) return true;
  return false;
}

/** view_piece: read only, this business only. */
export function viewPieceTool(ws: string): ToolImpl {
  return {
    name: "view_piece",
    description:
      "Look at a piece the designer delivered (the picture, its state: draft, ready for the owner's approval or approved, and the owner's latest decision). Without piece_id: the latest delivered piece (the version its job selected). This business's pieces only. It only shows: approving, sending and publishing stay the owner's decision. Free.",
    schema: z.object({ piece_id: z.string().min(3).max(80).optional() }),
    inputSchema: { type: "object", properties: { piece_id: { type: "string", description: "The piece id; leave out for the latest delivered piece" } } },
    run: async (i: { piece_id?: string }) => {
      let id = i.piece_id?.trim() ?? "";
      if (!id) {
        const job = db().prepare("SELECT id FROM ad_jobs WHERE workspace_id = ? AND pieces != '[]' ORDER BY updated_at DESC, rowid DESC LIMIT 1").get(ws) as { id: string } | undefined;
        if (job) id = (await (await import("./ownerMessage")).jobStatusMessage(ws, { jobId: job.id, showCost: false }))?.pieceId ?? "";
        if (!id) return "No delivered piece in this business yet.";
      }
      const s = await pieceState(ws, id);
      if (!s) return `Not found: no piece ${id} in this business.`;
      const d = db().prepare("SELECT decision, reason FROM ad_decisions WHERE workspace_id = ? AND production_id = ? ORDER BY created_at DESC LIMIT 1").get(ws, id) as { decision: string; reason: string } | undefined;
      return [
        line({ pieceId: id, ...s }).slice(2),
        d ? `The owner's latest decision on it: ${d.decision}, in their words: "${d.reason}".` : "No decision of the owner on it yet.",
        "Viewing only: nothing was approved, sent or published.",
      ].join("\n") + (s.mediaId ? seeMedia(s.mediaId) : "");
    },
  } as unknown as ToolImpl;
}
