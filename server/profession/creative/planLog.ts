/**
 * Round 2, task D (measurement only; no behaviour change): the creative lead's plan as he first wrote it, kept apart from
 * the brief he then produced, with provenance, so that later we can tell "the idea invented with the knowledge" from
 * "an existing idea improved with the knowledge" without any new model call.
 *
 * In a direct request the cards (CREATIVE_CARDS) reach the creative lead inside the plan_production RESULT, i.e. after
 * his first plan is already written (see /home/user/alon-luca-work/build2/CARDS-TIMING.md). So:
 *   stage "plan"     the brief exactly as given to plan_production (plan v1 when it is the first in the task), and the
 *                    ids of the cards that came back WITH that result (seen only after this plan was written);
 *   stage "produce"  the brief given to produce_piece, with the ids of every card seen earlier in the same task.
 * A later reader compares the idea fields of plan v1 (written before any card) with the produced brief (written after).
 *
 * Recorded only with CREATIVE_FREEDOM on (default off: nothing is written, no table is made). Only the brief's own
 * idea fields are kept, never the conversation; the table is made on first use (like refbank.ts).
 */
import crypto from "node:crypto";
import { db, newId, now } from "../../db";

export const IDEA_FIELDS = ["request", "format", "goal", "audience", "insight", "promise", "message", "concept", "artDirection", "emotion", "cta"] as const;
export type PlanRow = { id: string; workspace_id: string; agent_id: string; agent_key: string; task: string; request_key: string; stage: "plan" | "produce"; seq: number; idea: string; cards_with: string; cards_before: string; at: number };

const table = () => {
  db().exec(
    "CREATE TABLE IF NOT EXISTS creative_plans (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, agent_id TEXT NOT NULL, agent_key TEXT NOT NULL, task TEXT NOT NULL, request_key TEXT NOT NULL, stage TEXT NOT NULL, seq INTEGER NOT NULL, idea TEXT NOT NULL, cards_with TEXT NOT NULL, cards_before TEXT NOT NULL, at INTEGER NOT NULL)"
  );
  return db();
};

/** Same request = same business, format and owner's request (as the maker wrote it), normalised. */
export const requestKey = (ws: string, b: { request: string; format?: string }) =>
  crypto.createHash("sha256").update(`${ws}|${b.format ?? ""}|${b.request.toLowerCase().replace(/\s+/g, " ").trim()}`).digest("hex").slice(0, 24);

export function recordPlan(ws: string, r: { agentId: string; agentKey: string | null; task: string; stage: "plan" | "produce"; brief: Record<string, unknown> & { request: string; format?: string }; cardsWith: string[] }) {
  const d = table();
  const key = requestKey(ws, r.brief);
  const earlier = d.prepare("SELECT stage, cards_with FROM creative_plans WHERE workspace_id = ? AND task = ? ORDER BY seq").all(ws, r.task) as { stage: string; cards_with: string }[];
  const before = [...new Set(earlier.flatMap((e) => JSON.parse(e.cards_with) as string[]))];
  const seq = (d.prepare("SELECT count(*) AS n FROM creative_plans WHERE workspace_id = ? AND task = ? AND request_key = ?").get(ws, r.task, key) as { n: number }).n + 1;
  const idea = Object.fromEntries(IDEA_FIELDS.filter((k) => r.brief[k] !== undefined && r.brief[k] !== "").map((k) => [k, r.brief[k]]));
  d.prepare("INSERT INTO creative_plans (id, workspace_id, agent_id, agent_key, task, request_key, stage, seq, idea, cards_with, cards_before, at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(
    `cp_${newId()}`, ws, r.agentId, r.agentKey ?? "", r.task, key, r.stage, seq, JSON.stringify(idea), JSON.stringify(r.cardsWith), JSON.stringify(before), now()
  );
}

/** The rows of one business (oldest first), for the measurement and the tests. Empty when nothing was ever recorded. */
export function plansOf(ws: string): PlanRow[] {
  if (!db().prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'creative_plans'").get()) return [];
  return db().prepare("SELECT * FROM creative_plans WHERE workspace_id = ? ORDER BY at, rowid").all(ws) as PlanRow[];
}
