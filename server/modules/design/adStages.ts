/**
 * 7D.5-D: an ad job in short conversations with one shared work state.
 *
 * Measured in the 7D.5 run (business 01): the designer's turn grew to about 53,000 tokens by its ninth call, and
 * the hard cap reserves every call as if nothing were cached (the whole input at the cache-write price). Every
 * concept list, layer document and critique stayed in the conversation to the end, read again on every call.
 *
 * Now the turn is split where the work changes: when the method is chosen (production starts) and when the first
 * critique is in (fixing starts), the conversation starts again from the request (with the owner's photo) and a
 * job card: the state saved in the job (brief, photo reading, chosen concept, method, references, pieces and their
 * checks, the last critique's fixes). The layer documents stay outside the conversation: read_layers fetches the
 * part that is needed. Each stage sees only the tools of its work. Nothing is removed from what is known: the
 * card is read from the saved job, not summarised by a model, and every tool still checks what it checked.
 *
 * Honest trade-off: with a perfect cache, a restart costs one cache write of the shorter prefix (about 8,000
 * tokens, $0.04 on Opus 5.5) and saves cheap cache reads; it pays off in the worst case (no cache), which is the
 * case the hard cap must reserve, and it bounds the context. DESIGN_STAGES=0 turns it off.
 */
import { presentedLines } from "../../profession/creative/presentation";
import { db } from "../../db";
import { openJob, getJob, layerDraft, type AdJob } from "./adJob";
import { getDirections, directionBrief } from "./directions";
import { deliveryText, versionsOf } from "./delivery";
import { critiquesPerPiece } from "../economy/outputBudget";

export type Stage = "open" | "make" | "fix";

/** The stage of the business's open ad job: open (no job, or still planning), make, fix. */
export function stageOf(ws: string): Stage {
  const j = openJob(ws);
  if (!j) return "open";
  const phase = j.phases.at(-1)?.phase ?? "planning";
  return phase === "planning" ? "open" : phase === "creative" ? "make" : "fix";
}

/** The tools each stage works with ("open" keeps every tool: the turn may not be an ad at all). */
export const STAGE_TOOLS: Record<Exclude<Stage, "open">, string[]> = {
  make: [
    "use_photo", "inspect_photo", "cut_out", "process_image", "compose_layers", "revise_layers", "read_layers", "render_still",
    "plan_ai_image", "make_ai_image", "plan_ai_edit", "edit_ai_image", "critique_design", "brand_visual_language", "design_toolbox",
    "visual_catalog", "list_pieces", "ask_teammate", "recall_design_knowledge", "finish_ad_job",
  ],
  fix: [
    "inspect_photo", "cut_out", "process_image", "compose_layers", "revise_layers", "read_layers", "critique_design", "list_pieces",
    "brand_visual_language", "derive_formats", "record_design_learning", "ask_teammate", "finish_ad_job",
  ],
};

const short = (s: string | undefined, n: number) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** The job card: the saved state of the open job, in plain lines, for a conversation that starts again. */
export async function jobCard(ws: string, jobId?: string, since?: number): Promise<string> {
  const j: AdJob | null = jobId ? getJob(ws, jobId) : openJob(ws);
  if (!j) return "";
  const stage = stageOf(ws);
  const out: string[] = [`JOB CARD (ad job ${j.id}; the conversation started again for the ${stage === "make" ? "production" : "fixing"} stage; everything below is saved in the job, read from it, not a summary).`];
  // Close-out: a request for several formats runs one job per format. When this conversation starts again for the
  // next job, the jobs this request already delivered are named from the records, so nothing delivered is made again.
  if (since != null) {
    const done = db().prepare("SELECT id, status, selected, delivery FROM ad_jobs WHERE workspace_id = ? AND id != ? AND status IN ('ready','not_ready') AND updated_at >= ? ORDER BY created_at, rowid").all(ws, j.id, since) as { id: string; status: string; selected: string; delivery: string }[];
    if (done.length) out.push(`Already delivered in this request (not to be made again): ${done.map((d) => `${(JSON.parse(d.delivery || "{}") as { format?: string }).format ?? "?"} (job ${d.id}, piece ${d.selected}, ${d.status === "ready" ? "ready" : "NOT READY"})`).join("; ")}. This job is the next format asked.`);
  }
  if (j.delivery) out.push(deliveryText(j.delivery));
  const b = j.brief;
  out.push(`Brief: sells ${b.sells} · to ${b.audience} · goal ${b.goal} · stopper ${b.stopper} · desire ${b.desire} · unique ${b.unique}${b.unknowns.length ? ` · unknown: ${b.unknowns.join("; ")}` : ""}`);
  if (j.photo) {
    const p = j.photo;
    out.push(`Photo reading (asset ${p.assetId}): composition ${short(p.composition, 220)} · light ${short(p.light, 160)} · product ${short(p.productQuality, 160)} · distractions ${short(p.distractions, 160)} · improvements ${short(p.improvements, 220)}`);
  }
  if (j.directionsId) {
    const d = getDirections(ws, j.directionsId);
    const c = d && d.chosen != null ? d.directions[d.chosen] : null;
    if (c) {
      out.push(`Chosen concept (directions ${j.directionsId}, index ${d!.chosen}): ${directionBrief(c)}`);
      if (c.concept) out.push(`  insight: ${c.concept.insight} · need: ${c.concept.need} · promise: ${c.concept.promise} · seen: ${c.concept.seen}${presentedLines(c.concept).map((l) => ` · ${l}`).join("")} · copy's role: ${c.concept.copyRole} · execution: ${c.concept.execution}`);
      if (c.reference) out.push(`  applies reference ${c.reference.id}: ${c.reference.principleApplied}`);
      out.push(`  why chosen: ${short(d!.reason, 400)}`);
    }
  }
  if (j.method) out.push(`Method: ${j.method.methods.join(" + ")} — ${short(j.method.reason, 300)}${j.method.paidReason ? ` · paid because: ${short(j.method.paidReason, 200)}` : ""}`);
  const refs = JSON.parse((db().prepare("SELECT refs FROM ad_jobs WHERE id = ?").get(j.id) as { refs?: string } | undefined)?.refs || "[]") as { id: string; title?: string }[];
  if (refs.length) out.push(`References retrieved in this job: ${refs.map((r) => r.id).join(", ")}`);
  const vs = await versionsOf(ws, j.pieces, j.selected);
  if (vs.length) {
    out.push("Pieces so far (oldest first):");
    for (const v of vs) out.push(`- piece ${v.productionId} · picture ${v.mediaId} · subject "${v.subject}" round ${v.round} · tech ${v.tech} · art ${v.art}${v.score != null ? ` (${v.score})` : ""}`);
  }
  const last = db()
    .prepare("SELECT subject, round, media_id, judgement FROM design_critiques WHERE workspace_id = ? AND judgement IS NOT NULL AND created_at >= ? ORDER BY created_at DESC LIMIT 1")
    .get(ws, j.createdAt) as { subject: string; round: number; media_id: string; judgement: string } | undefined;
  if (last) {
    const jj = JSON.parse(last.judgement) as { verdict?: string; intentGap?: string; topFixes?: string[] };
    out.push(`Last critique (picture ${last.media_id}, "${last.subject}" round ${last.round}): verdict ${jj.verdict ?? "?"} · gap: ${short(jj.intentGap, 300)}${jj.topFixes?.length ? `\n  top fixes:\n  - ${jj.topFixes.join("\n  - ")}` : ""}`);
  }
  const draft = layerDraft(ws);
  if (draft) {
    const L = await import("../visual/layers");
    const { repairAndParse, explainIssues } = await import("../visual/docRepair");
    const sizes: Record<string, [number, number]> = { post: [1080, 1080], portrait: [1080, 1350], story: [1080, 1920], reel_frame: [1080, 1920] };
    const [w, h] = sizes[String(draft.format)] ?? [1080, 1080];
    const r = repairAndParse({ ...(draft.doc as Record<string, unknown>), width: w, height: h }, L.LayerDoc);
    out.push(
      `A layer document for "${String(draft.subject)}" was refused before rendering and is saved as draft "job" (${((draft.doc as { layers?: unknown[] })?.layers ?? []).length} layers; no round used).` +
        (r.ok ? " It passes the check now: send compose_layers {\"fix_of\": \"job\", \"set\": {}} to render it as it is." : ` Still to fix:\n${explainIssues(r.issues, r.doc)}\nSend compose_layers {"fix_of": "job", "set": {"<field.path>": <new value>}} (paths from the top of the input, e.g. doc.layers.4.viewBox).`),
    );
  }
  const judged = (db().prepare("SELECT COUNT(*) n FROM design_critiques WHERE workspace_id = ? AND judgement IS NOT NULL AND created_at >= ?").get(ws, j.createdAt) as { n: number }).n;
  out.push(`Critiques used: ${judged} of ${critiquesPerPiece()} for this piece.`);
  // Spot2-1: the request's money, what is kept for the formats still missing and what is free for improvements.
  const plan = (await import("./requestPlan")).planLine(ws);
  if (plan) out.push(plan);
  // The design profession (TAMAR_GUIDANCE; off: nothing is added and nothing is read).
  const { chatCard } = await import("../../profession/design/chat");
  const extra = await chatCard(ws, j, stage);
  if (extra) out.push(extra);
  // Studio close-out: an adaptation of a delivered piece (adapt.ts): the piece, its layers and the pictures to look at;
  // in production its own "Now" (what to make from it) replaces the general one.
  const adapt = await (await import("./adapt")).adaptCard(ws, j, { now: stage === "make" });
  if (adapt) out.push(adapt);
  if (!adapt || stage !== "make")
  out.push(
    stage === "make"
      ? "Now: produce the chosen concept with the chosen method (the layer documents of this task stay outside the conversation: read_layers shows them), then critique_design."
      : "Now: fix what the critique found with revise_layers (send only what changes; read_layers shows the layer ids and fields you need), critique again if a critique is left, then finish_ad_job with the piece that is best on evidence.",
  );
  return out.join("\n");
}
