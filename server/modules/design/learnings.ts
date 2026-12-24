/**
 * 7D.2: what the designer learns, kept in separate layers. Nothing here trains a model: a learning is a
 * written statement the agent reads back (retrieval), with its source, a confidence and a way to test it again.
 *
 *   general          professional knowledge (from the school, references, professional critique); no business
 *   owner_pref       what one owner likes or rejects; that business only
 *   brand_pref       how one brand should look; that business only
 *   hypothesis       a guess to test (e.g. "warm light sells this café's mornings"); that business only
 *   tested           a hypothesis with a test behind it (an A/B, a before/after); that business only
 *   business_result  a measured result (reach, clicks, bookings); that business only, with the numbers
 *
 * Rules enforced here, not by a prompt:
 *   - one owner's reaction never becomes general knowledge: owner/brand/feedback sources cannot write "general";
 *   - every non-general learning carries its workspace id, and a business reads only its own plus general;
 *   - "tested" needs evidence of a test, "business_result" needs a measured number;
 *   - nothing is promoted automatically: promotion is an explicit call that checks the evidence.
 */
import { db, newId, now } from "../../db";

export const LAYERS = ["general", "owner_pref", "brand_pref", "hypothesis", "tested", "business_result"] as const;
export type Layer = (typeof LAYERS)[number];
export const SOURCES = ["school", "reference", "professional_critique", "owner_feedback", "approved_version", "rejected_version", "ab_test", "performance"] as const;
export type SourceKind = (typeof SOURCES)[number];

/** Sources that may write general professional knowledge. Anything from one business may not. */
const GENERAL_SOURCES = new Set<SourceKind>(["school", "reference", "professional_critique"]);

export type Learning = {
  id: string;
  workspace_id: string | null;
  layer: Layer;
  statement: string;
  source_kind: SourceKind;
  source_ref: string;
  confidence: number;
  retest: string;
  evidence: string;
  status: "active" | "retired";
  created_at: number;
  updated_at: number;
};

export type LearnInput = {
  workspaceId: string | null;
  layer: Layer;
  statement: string;
  source: SourceKind;
  sourceRef?: string;
  confidence: number;
  retest: string;
  evidence?: { kind: string; ref: string; numbers?: Record<string, number> }[];
};

export class LearningRefused extends Error {}

export function learn(i: LearnInput): Learning {
  if (!LAYERS.includes(i.layer)) throw new LearningRefused(`unknown layer ${i.layer}`);
  if (!SOURCES.includes(i.source)) throw new LearningRefused(`unknown source ${i.source}`);
  const statement = i.statement.trim();
  if (statement.length < 8) throw new LearningRefused("a learning needs a full statement");
  if (!i.retest.trim()) throw new LearningRefused("a learning needs a way to test it again");
  if (!(i.confidence >= 0 && i.confidence <= 1)) throw new LearningRefused("confidence is between 0 and 1");
  if (i.layer === "general") {
    if (i.workspaceId) throw new LearningRefused("general knowledge belongs to no business");
    if (!GENERAL_SOURCES.has(i.source)) throw new LearningRefused("one business's reaction or result never becomes a general rule");
  } else if (!i.workspaceId) throw new LearningRefused(`${i.layer} belongs to one business: workspace required`);
  const ev = i.evidence ?? [];
  if (i.layer === "tested" && !ev.some((e) => e.kind === "ab_test" || e.kind === "before_after")) throw new LearningRefused("tested needs the test it came from");
  if (i.layer === "business_result" && !ev.some((e) => e.numbers && Object.keys(e.numbers).length)) throw new LearningRefused("a business result needs measured numbers");
  // Feedback is a preference until tested, however sure the owner sounds.
  const confidence = i.source === "owner_feedback" ? Math.min(i.confidence, 0.6) : i.confidence;
  const at = now();
  const row: Learning = {
    id: `dl_${newId()}`,
    workspace_id: i.workspaceId,
    layer: i.layer,
    statement,
    source_kind: i.source,
    source_ref: i.sourceRef ?? "",
    confidence,
    retest: i.retest.trim(),
    evidence: JSON.stringify(ev),
    status: "active",
    created_at: at,
    updated_at: at,
  };
  db()
    .prepare("INSERT INTO design_learnings (id, workspace_id, layer, statement, source_kind, source_ref, confidence, retest, evidence, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)")
    .run(row.id, row.workspace_id, row.layer, row.statement, row.source_kind, row.source_ref, row.confidence, row.retest, row.evidence, row.status, at, at);
  return row;
}

/** What one business's designer may read: general knowledge and that business's own layers. Never another's. */
export function learningsFor(workspaceId: string, layers: readonly Layer[] = LAYERS): Learning[] {
  const marks = layers.map(() => "?").join(",");
  return db()
    .prepare(`SELECT * FROM design_learnings WHERE status = 'active' AND layer IN (${marks}) AND (workspace_id IS NULL OR workspace_id = ?) ORDER BY layer, confidence DESC, updated_at DESC`)
    .all(...layers, workspaceId) as Learning[];
}

/** A hypothesis becomes "tested" only with the test that backs it. Same business; the old row is retired. */
export function promote(workspaceId: string, id: string, evidence: { kind: "ab_test" | "before_after"; ref: string; numbers?: Record<string, number> }, confidence: number) {
  const r = db().prepare("SELECT * FROM design_learnings WHERE id = ? AND workspace_id = ?").get(id, workspaceId) as Learning | undefined;
  if (!r) throw new LearningRefused("not found in this business");
  if (r.layer !== "hypothesis") throw new LearningRefused("only a hypothesis is promoted to tested");
  const next = learn({ workspaceId, layer: "tested", statement: r.statement, source: "ab_test", sourceRef: evidence.ref, confidence, retest: r.retest, evidence: [evidence] });
  db().prepare("UPDATE design_learnings SET status = 'retired', updated_at = ? WHERE id = ?").run(now(), id);
  return next;
}

/** The learnings as the agent reads them, each with its layer, source and confidence. */
export function learningsText(ls: Learning[]) {
  if (!ls.length) return "";
  return ls.map((l) => `- [${l.layer}, ${l.source_kind}, confidence ${l.confidence.toFixed(1)}] ${l.statement} (re-test: ${l.retest})`).join("\n");
}
