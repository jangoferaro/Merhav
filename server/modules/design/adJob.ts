/**
 * 7D.4 part 6: from an owner's ordinary photo to a professional ad, as one job the designer (Tamar) runs
 * herself with the product's own tools. The job keeps every decision on record:
 *
 *   brief       what is sold, to whom, the business goal, what makes a viewer stop, what makes them want it,
 *               what is unique; anything not known is marked "unknown", never invented
 *   photo       her own reading of the photo she has seen (composition, light, colour, product, distractions,
 *               commercial potential, improvements, brand fit) next to the free measurement (inspect_photo)
 *   directions  the existing propose_directions / choose_direction (three that differ; nothing rendered)
 *   method      how it will be made, chosen by her for this photo and this idea (never by business type);
 *               a paid method needs an artistic reason and why the free ones are not enough
 *   pieces      the drafts made for the job; critiques are on design_critiques
 *   phases      when each phase started, so real spend is split into planning / creative / critique / fixes,
 *               with pictures (images) counted apart by their kind
 *
 * The owner's decisions on a piece (approve, reject, ask for a fix) are stored with their reason and turned
 * into this business's learnings, kept apart: the owner's taste, the brand, a professional-quality fault
 * (a hypothesis to verify, never a general rule from one business) and what is still unsure.
 */
import { peerNames } from "./peers";
import sharp from "sharp";
import fs from "node:fs";
import { db, newId, now } from "../../db";
import { learn, learningsFor, learningsText } from "./learnings";
import { buildDelivery, PLATFORMS, type DeliverySpec, type Platform } from "./delivery";
import type { DesignFormat } from "./techCheck";
import { getDirections, saveDirections, type DesignDirection } from "./directions";
import { priceOnly } from "../../profession/design/signals";
import { ownerWords } from "./ownerWords";
import { codeCloseOn, critiquesPerPiece, setBudgetCloser, setStepResolver, type OutputTask } from "../economy/outputBudget";

export const METHODS = [
  "original_photo",
  "local_processing",
  "background_removal",
  "code_environment",
  "ai_environment",
  "ai_still_edit",
  "photo_with_illustration",
  "creative_typography",
  "collage",
] as const;
export type Method = (typeof METHODS)[number];
export const PAID_METHODS = new Set<Method>(["ai_environment", "ai_still_edit"]);

export const PHASES = ["planning", "creative", "critique", "fixes"] as const;
export type Phase = (typeof PHASES)[number];

export type AdBrief = { sells: string; audience: string; goal: string; stopper: string; desire: string; unique: string; unknowns: string[] };
export type PhotoReading = {
  assetId: string;
  composition: string;
  light: string;
  colorTexture: string;
  productQuality: string;
  distractions: string;
  commercialPotential: string;
  improvements: string;
  brandFit: string;
  measured: unknown;
};
export type MethodChoice = { methods: Method[]; reason: string; paidReason: string; whyNotFree: string; at: number; alternatives?: { option: string; verdict: string }[]; unavailable?: string[] };

/** 7D.5-D: new = a new campaign or a new original ad (the concept step runs); adapt = a price, size or text change, or an existing campaign adapted (no new concept). */
export type JobKind = "new" | "adapt";
/** One event of the concept step: who offered concepts, whether they were rejected (and why) or one was chosen (and why). */
export type ConceptEvent = { at: number; source: "team" | "designer"; outcome: "offered" | "failed" | "rejected" | "chosen"; directionsId: string; reason?: string; index?: number; name?: string; next?: "ask_team_again" | "write_own" };

export type AdJob = {
  id: string;
  kind: JobKind;
  concepts: ConceptEvent[];
  workspaceId: string;
  /** ready: delivered and ready for the owner. not_ready: delivered as a draft that still needs work (never shown as ready). */
  status: "open" | "ready" | "not_ready" | "approved" | "rejected" | "fix_asked";
  request: string;
  mediaId: string;
  brief: AdBrief;
  photo: PhotoReading | null;
  directionsId: string;
  method: MethodChoice | null;
  pieces: string[];
  phases: { phase: Phase; at: number }[];
  createdAt: number;
  delivery: DeliverySpec | null;
  /** The piece delivered (named by the designer, checked); "" until finish. */
  selected: string;
  selection: { ready?: boolean; why?: string; file?: { width: number; height: number; mediaId: string } };
};

type Row = { kind?: string; concepts?: string; id: string; workspace_id: string; status: string; request: string; media_id: string; brief: string; photo: string; directions_id: string; method: string; pieces: string; phases: string; created_at: number; delivery?: string; selected?: string; selection?: string };
const fromRow = (r: Row): AdJob => ({
  id: r.id,
  kind: r.kind === "adapt" ? "adapt" : "new",
  concepts: r.concepts ? JSON.parse(r.concepts) : [],
  workspaceId: r.workspace_id,
  status: r.status as AdJob["status"],
  request: r.request,
  mediaId: r.media_id,
  brief: JSON.parse(r.brief),
  photo: r.photo === "{}" ? null : JSON.parse(r.photo),
  directionsId: r.directions_id,
  method: r.method === "{}" ? null : JSON.parse(r.method),
  pieces: JSON.parse(r.pieces),
  phases: JSON.parse(r.phases),
  createdAt: r.created_at,
  delivery: r.delivery && r.delivery !== "{}" ? JSON.parse(r.delivery) : null,
  selected: r.selected ?? "",
  selection: r.selection ? JSON.parse(r.selection) : {},
});

export function getJob(ws: string, id: string): AdJob | null {
  const r = db().prepare("SELECT * FROM ad_jobs WHERE workspace_id = ? AND id = ?").get(ws, id) as Row | undefined;
  return r ? fromRow(r) : null;
}

/** The job the designer is working on now: the latest open one of this business. */
export function openJob(ws: string): AdJob | null {
  const r = db().prepare("SELECT * FROM ad_jobs WHERE workspace_id = ? AND status = 'open' ORDER BY created_at DESC, rowid DESC LIMIT 1").get(ws) as Row | undefined;
  return r ? fromRow(r) : null;
}

const save = (j: AdJob) =>
  db()
    .prepare("UPDATE ad_jobs SET status = ?, concepts = ?, photo = ?, directions_id = ?, method = ?, pieces = ?, phases = ?, delivery = ?, selected = ?, selection = ?, updated_at = ? WHERE id = ? AND workspace_id = ?")
    .run(j.status, JSON.stringify(j.concepts), j.photo ? JSON.stringify(j.photo) : "{}", j.directionsId, j.method ? JSON.stringify(j.method) : "{}", JSON.stringify(j.pieces), JSON.stringify(j.phases), j.delivery ? JSON.stringify(j.delivery) : "{}", j.selected, JSON.stringify(j.selection), now(), j.id, j.workspaceId);

/**
 * 7D.6: the last layer document of the open job that was refused before rendering (a compose_layers input), or
 * null. Saved on a refusal, cleared when a document of the job renders. Read by the job card and by the fix
 * mechanism of the agent loop (draft "job"), so it survives a stopped turn and a stage restart.
 */
export function saveLayerDraft(ws: string, input: Record<string, unknown> | null) {
  const j = openJob(ws);
  if (!j) return;
  db().prepare("UPDATE ad_jobs SET layer_draft = ? WHERE id = ? AND workspace_id = ?").run(input ? JSON.stringify(input) : "", j.id, ws);
}
export function layerDraft(ws: string): Record<string, unknown> | null {
  const j = openJob(ws);
  if (!j) return null;
  const r = db().prepare("SELECT layer_draft FROM ad_jobs WHERE id = ?").get(j.id) as { layer_draft?: string } | undefined;
  return r?.layer_draft ? (JSON.parse(r.layer_draft) as Record<string, unknown>) : null;
}

/** Fields of the brief the designer could not learn: kept as unknown (to ask), never filled in. */
const UNKNOWN = /^(unknown|לא ידוע|non noto|\?)/i;

/**
 * 7D.5: an order (a runner, a campaign) fixes the delivery before the designer starts; used by the next job.
 * Studio spot G1/K1: the order is for the work it was placed for, not for every later job of the business. It applies
 * to the jobs started until one of them is closed (delivered, as a draft or ready, or ended); after that the order is
 * spent and a later job (a follow-up "also make a story") gets the format asked for it. The product itself never
 * sets an order (only runners and tests do), so the product's own jobs are not affected.
 */
export function presetDelivery(ws: string, spec: { platform?: Platform; format?: DesignFormat; ownerRequirements?: string[]; budgetUsd?: number | null }) {
  db().prepare("INSERT INTO ad_delivery_presets (workspace_id, spec, created_at) VALUES (?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET spec = excluded.spec, created_at = excluded.created_at").run(ws, JSON.stringify(spec), now());
}

type Order = { platform?: Platform; format?: DesignFormat; ownerRequirements?: string[]; budgetUsd?: number | null };
/** The order still in force for the next job ({} when none, or spent: a job started after it was already closed). */
export function activeOrder(ws: string): Order {
  const preset = db().prepare("SELECT spec, created_at FROM ad_delivery_presets WHERE workspace_id = ?").get(ws) as { spec: string; created_at: number } | undefined;
  if (!preset) return {};
  const spent = db().prepare("SELECT 1 FROM ad_jobs WHERE workspace_id = ? AND created_at >= ? AND status != 'open' LIMIT 1").get(ws, preset.created_at);
  return spent ? {} : (JSON.parse(preset.spec) as Order);
}

export function startJob(ws: string, i: { request: string; mediaId: string; brief: Omit<AdBrief, "unknowns">; platform?: Platform; format?: DesignFormat; kind?: JobKind; language?: DeliverySpec["language"] }): AdJob {
  const unknowns = (Object.entries(i.brief) as [keyof AdBrief, string][]).filter(([, v]) => !v.trim() || UNKNOWN.test(v.trim())).map(([k]) => k);
  const brief: AdBrief = { ...i.brief, unknowns };
  const id = `aj_${newId()}`;
  const order = activeOrder(ws);
  const delivery = buildDelivery(ws, { request: i.request, platform: order.platform ?? i.platform, format: i.format, orderFormat: order.format, ownerRequirements: order.ownerRequirements, budgetUsd: order.budgetUsd, ...(i.language ? { language: i.language } : {}) });
  // Close-out: the owner's own words of the turn that opened the job (from the turn, never a model's text), so a
  // one-off price they gave stays theirs for this job in a later turn ("continue") without changing the details.
  const said = ownerWords().trim();
  if (said) delivery.ownerSaid = said.slice(0, 2000);
  db()
    .prepare("INSERT INTO ad_jobs (id, workspace_id, kind, status, request, media_id, brief, phases, delivery, created_at, updated_at) VALUES (?,?,?,'open',?,?,?,?,?,?,?)")
    .run(id, ws, i.kind === "adapt" ? "adapt" : "new", i.request.slice(0, 2000), i.mediaId, JSON.stringify(brief), JSON.stringify([{ phase: "planning", at: now() }]), JSON.stringify(delivery), now(), now());
  return getJob(ws, id)!;
}

/**
 * 7D.5: the output allowance of the designer's next step follows the open job's phase, and money is kept for
 * what must still happen: the critique (until a piece was critiqued and no fix is under way) and the final answer.
 */
/** 7D.8: jobs run by the production pipeline (pipeline.ts): their end is always written by code, never by a model. */
export const codeClosedJobs = new Set<string>();
const STEP: Record<Phase, OutputTask> = { planning: "planning", creative: "creative", critique: "fix", fixes: "fix" };
export const stepFor = (ws: string): { task: OutputTask; reserveAhead: ("critique" | "final")[] } | null => {
  const j = openJob(ws);
  if (!j) return null;
  const phase = j.phases.at(-1)?.phase ?? "planning";
  // 7D.5 fix: the critique is kept only while one can still happen. Once the job used its critiques (judged
  // rounds, not refusals of the measured check), their money is released to the fixes and the finish.
  const judged = (db().prepare("SELECT count(*) AS n FROM design_critiques WHERE workspace_id = ? AND created_at >= ? AND judgement IS NOT NULL").get(ws, j.createdAt) as { n: number }).n;
  // 7D.8: money is kept only for the job's FIRST critique. A critique of a fix is "if the money allows": kept ahead,
  // it blocked the fix it was meant to judge (Harsit dry run at $0.25: the fix was refused to keep $0.18 for its
  // own re-critique). A fix that is not critiqued again is never delivered as ready (delivery.judgeSelection).
  const critiqueAhead = phase !== "critique" && judged < Math.min(1, critiquesPerPiece());
  // 7D.8: once the job has a piece, its closing message can be written by code (ownerMessage.ts), so no money is
  // kept for a final model answer: it goes to the fixes. Before the first piece the final answer is still kept.
  const final: "final"[] = codeCloseOn() && (j.pieces.length || codeClosedJobs.has(j.id)) ? [] : ["final"];
  return { task: STEP[phase], reserveAhead: critiqueAhead ? ["critique", ...final] : final };
};
setStepResolver(stepFor);
setBudgetCloser(async (ws) => {
  const j = openJob(ws);
  if (!codeCloseOn() || !j?.pieces.length) return null;
  const { jobStatusMessage } = await import("./ownerMessage");
  return (await jobStatusMessage(ws, { jobId: j.id, stopped: "budget", close: true, showCost: false }))?.text ?? null;
});

/** A phase starts now (a no-op when it is already the current one). */
export function enterPhase(ws: string, id: string, phase: Phase) {
  const j = getJob(ws, id);
  if (!j || j.status !== "open") return;
  if (j.phases.at(-1)?.phase === phase) return;
  j.phases.push({ phase, at: now() });
  save(j);
}

export function setPhoto(ws: string, id: string, reading: PhotoReading) {
  const j = getJob(ws, id);
  if (!j) return null;
  j.photo = reading;
  save(j);
  return j;
}

export function linkDirections(ws: string, id: string, directionsId: string) {
  const j = getJob(ws, id);
  if (!j) return;
  j.directionsId = directionsId;
  save(j);
}

/**
 * The production method. Paid methods are checked in code against the economy rule (existing assets, local
 * code, local models, reuse, and only then paid AI with an artistic reason): a paid choice needs both the
 * reason and why the free methods would not reach the same result.
 */
export function chooseMethod(ws: string, id: string, i: { methods: Method[]; reason: string; paidReason?: string; whyNotFree?: string; alternatives?: { option: string; verdict: string }[]; unavailable?: string[] }): { ok: true; job: AdJob; paid: boolean } | { ok: false; problem: string } {
  const j = getJob(ws, id);
  if (!j) return { ok: false, problem: "no such job" };
  if (!j.photo && j.mediaId) return { ok: false, problem: "read the photo first (assess_photo): the method follows from what is in it" };
  // 7D.12: without the owner's photo there is nothing to keep, process, cut out or edit.
  const needPhoto = [...new Set(i.methods)].filter((m) => ["original_photo", "local_processing", "background_removal", "ai_still_edit", "photo_with_illustration"].includes(m));
  if (!j.mediaId && needPhoto.length) return { ok: false, problem: `there is no owner photo for this job, so ${needPhoto.join(", ")} cannot be used: choose among code_environment, ai_environment, creative_typography, collage` };
  if (!j.directionsId) return { ok: false, problem: "choose a direction first (propose_directions, choose_direction): the method serves the idea" };
  // 7D.5-D: concepts that exist are not a choice: the method follows a concept that was chosen, with its reason.
  if (getDirections(ws, j.directionsId)?.chosen == null) return { ok: false, problem: "no concept was chosen yet: choose_direction with the index, the name and why (or reject_concepts with why)" };
  const methods = [...new Set(i.methods)];
  if (!methods.length) return { ok: false, problem: "name at least one method" };
  if (i.reason.trim().length < 20) return { ok: false, problem: "say why these methods suit this photo and this idea" };
  const paid = methods.some((m) => PAID_METHODS.has(m));
  if (paid && ((i.paidReason ?? "").trim().length < 20 || (i.whyNotFree ?? "").trim().length < 20))
    return { ok: false, problem: "a paid method needs an artistic reason (paid_reason) and why the free methods (the photo itself, local processing, cut-out, a set built in code, type) would not reach it (why_not_free)" };
  // 7D.5: a method whose tool is not fully usable here is chosen only after weighing the alternatives, in writing.
  const alts = (i.alternatives ?? []).filter((a) => a.option.trim() && a.verdict.trim().length >= 8);
  if (i.unavailable?.length && alts.length < 2)
    return { ok: false, problem: `${i.unavailable.join("; ")}. Weigh at least two professional alternatives first (alternatives: option + verdict): a creative crop, another composition, another way to separate the object, local treatment, another of the business's pictures, asking the owner for a better photo, an AI edit with the owner's approval` };
  j.method = { methods, reason: i.reason.trim(), paidReason: (i.paidReason ?? "").trim(), whyNotFree: (i.whyNotFree ?? "").trim(), at: now(), ...(alts.length ? { alternatives: alts } : {}), ...(i.unavailable?.length ? { unavailable: i.unavailable } : {}) };
  save(j);
  enterPhase(ws, id, "creative");
  return { ok: true, job: getJob(ws, id)!, paid };
}

/** 7D.5-D: one event of the concept step, kept in the job. */
export function logConcept(ws: string, id: string, e: Omit<ConceptEvent, "at">) {
  const j = getJob(ws, id);
  if (!j) return null;
  j.concepts.push({ at: now(), ...e });
  save(j);
  return j;
}

/**
 * 7D.5-D: what the concept step of a new ad allows now. The team (Alon and Adi, one combined call) is asked
 * first; the designer may write her own concepts only after the team failed or after she rejected theirs in
 * writing. At most TEAM_ROUNDS team rounds. An adaptation needs no concept step.
 */
export const TEAM_ROUNDS = 2;
export function conceptStep(j: AdJob): { askTeam: boolean; writeOwn: boolean; why: string } {
  // T21 (G083): a price-only change (kind adapt AND the only difference from the previous job's verified facts is a
  // price: signals.priceOnly, a code diff of structured facts) never calls the concept team: no new idea is asked,
  // the previous ad's direction is carried (carryDirection). Other adaptations, and a price-only change whose previous
  // job never chose a direction (nothing to carry), keep the earlier rule.
  if (j.kind === "adapt" && (keptDirection(j) || previousChosen(j.workspaceId, j))) return { askTeam: false, writeOwn: true, why: "a price-only change of the previous ad: no new concept and no concept-team call; the campaign's direction is kept and only the price changes" };
  if (j.kind === "adapt") return { askTeam: !j.directionsId, writeOwn: true, why: "an adaptation: no new concept is needed" };
  const team = j.concepts.filter((c) => c.source === "team" && (c.outcome === "offered" || c.outcome === "failed"));
  const lastTeam = team.at(-1);
  const rejected = j.concepts.filter((c) => c.outcome === "rejected");
  const lastRejection = rejected.at(-1);
  if (!team.length) {
    const p = peerNames(j.workspaceId);
    return { askTeam: true, writeOwn: false, why: `a new ad starts with the concept step: ask_concept_team first (${p.creative} and ${p.copywriter}, one combined call)` };
  }
  if (lastTeam!.outcome === "failed") return { askTeam: false, writeOwn: true, why: "the team's concepts did not pass the checks: write them yourself" };
  if (j.directionsId) return { askTeam: false, writeOwn: false, why: "concepts are on the table: choose one (choose_direction, with why) or reject them (reject_concepts, with why)" };
  if (lastRejection?.next === "ask_team_again" && team.length < TEAM_ROUNDS) return { askTeam: true, writeOwn: false, why: "you asked the team again: ask_concept_team (your rejection reason goes with it)" };
  return { askTeam: false, writeOwn: !!lastRejection, why: lastRejection ? "you rejected the team's concepts: write your own (propose_directions)" : "choose a concept" };
}

/**
 * T21 (G083): the direction a price-only change keeps: the one chosen in the previous job (the same previous job
 * signals.priceOnly compares facts with). Saved as this job's single direction and linked, with no model call.
 * null when the change is not price-only, or the previous job never chose a direction (nothing to carry).
 */
export function carryDirection(ws: string, j: AdJob): { directionsId: string; direction: DesignDirection; fromJob: string } | null {
  const had = keptDirection(j);
  if (had) return had;
  const prev = previousChosen(ws, j);
  if (!prev) return null;
  const { id } = saveDirections(ws, j.request, [prev.direction], { source: `carried from job ${prev.jobId} (price-only change, no concept call)` });
  linkDirections(ws, j.id, id);
  logConcept(ws, j.id, { source: "designer", outcome: "offered", directionsId: id, reason: `carried from job ${prev.jobId}: a price-only change keeps the campaign's direction` });
  return { directionsId: id, direction: prev.direction, fromJob: prev.jobId };
}
/** Read only: the direction chosen in the previous job, when this job is a price-only change of it. */
export function previousChosen(ws: string, j: AdJob): { jobId: string; direction: DesignDirection } | null {
  if (j.kind !== "adapt" || !priceOnly(ws, j)) return null;
  // The same previous job priceOnly compares the facts with.
  const prev = db().prepare("SELECT id, directions_id FROM ad_jobs WHERE workspace_id = ? AND id != ? AND created_at <= ? AND delivery IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 1").get(ws, j.id, j.createdAt) as { id: string; directions_id: string } | undefined;
  const d = prev?.directions_id ? getDirections(ws, prev.directions_id) : null;
  const chosen = d && d.chosen != null ? d.directions[d.chosen] : null;
  return prev && chosen ? { jobId: prev.id, direction: chosen } : null;
}
/** Read only: this job's direction when it was already carried (its last concept event says so). */
function keptDirection(j: AdJob): { directionsId: string; direction: DesignDirection; fromJob: string } | null {
  const e = j.concepts.filter((c) => c.directionsId === j.directionsId).at(-1);
  if (!j.directionsId || !e?.reason?.startsWith("carried from job ")) return null;
  const d = getDirections(j.workspaceId, j.directionsId);
  return d?.directions[0] ? { directionsId: j.directionsId, direction: d.directions[0], fromJob: /carried from job (\S+):/.exec(e.reason)?.[1] ?? "" } : null;
}

export function addPiece(ws: string, id: string, productionId: string) {
  const j = getJob(ws, id);
  if (!j || j.pieces.includes(productionId)) return;
  j.pieces.push(productionId);
  save(j);
}

/** Close the job on the piece the designer selected, with what was proven about it (see delivery.ts). */
export function finishJob(ws: string, id: string, sel?: { pieceId: string; ready: boolean; why: string; file?: { width: number; height: number; mediaId: string } }) {
  const j = getJob(ws, id);
  if (!j) return null;
  j.status = sel && !sel.ready ? "not_ready" : "ready";
  if (sel) {
    j.selected = sel.pieceId;
    j.selection = { ready: sel.ready, why: sel.why, file: sel.file };
  }
  j.phases.push({ phase: j.phases.at(-1)!.phase, at: now() });
  save(j);
  return j;
}

/**
 * Real spend of a job, split by phase: every settled (or still held) budget line of this business between the
 * job's start and its end, in the window of the phase it fell in. Pictures (kind image) are counted apart.
 * The critic's calls are always the critique; the rest is split by time, so it is exact when one job runs at
 * a time in a business (the acceptance run).
 */
export function jobCost(ws: string, id: string) {
  const j = getJob(ws, id);
  if (!j) return null;
  const end = j.status === "open" ? now() + 1 : (j.phases.at(-1)?.at ?? now()) + 1;
  const rows = db()
    .prepare("SELECT kind, what, at, coalesce(cost_usd, est_usd) AS usd FROM budget_ledger WHERE workspace_id = ? AND at >= ? AND at < ? AND state != 'released'")
    .all(ws, j.createdAt, end) as { kind: string; what: string; at: number; usd: number }[];
  const out: Record<Phase | "images", number> = { planning: 0, creative: 0, critique: 0, fixes: 0, images: 0 };
  for (const r of rows) {
    if (r.kind === "image") {
      out.images += r.usd;
      continue;
    }
    // The critic's own calls are the critique, whatever the clock says; everything else by its time.
    let phase: Phase = "planning";
    if (r.what.startsWith("design_critic")) phase = "critique";
    else for (const p of j.phases) if (p.at <= r.at) phase = p.phase;
    out[phase] += r.usd;
  }
  const round = (x: number) => Math.round(x * 1e6) / 1e6;
  const by = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, round(v)])) as typeof out;
  return { by, total: round(Object.values(out).reduce((s, v) => s + v, 0)) };
}

/**
 * How close a new design is to this business's earlier pieces (other subjects, not the rounds of the same
 * piece): a perceptual hash of the layout and a colour histogram, measured locally, free. 1 = the same picture.
 */
export async function similarToPrevious(ws: string, mediaId: string, subject: string, limit = 12): Promise<{ similarity: number; mediaId: string } | null> {
  const { getMedia, mediaPath } = await import("../studio");
  const me = getMedia(ws, mediaId);
  if (!me || !fs.existsSync(mediaPath(me))) return null;
  const rows = db()
    .prepare("SELECT media_id, subject FROM design_critiques WHERE workspace_id = ? AND media_id != ? AND lower(subject) != lower(?) ORDER BY created_at DESC LIMIT 200")
    .all(ws, mediaId, subject) as { media_id: string; subject: string }[];
  const seen = new Set<string>();
  const others = rows.filter((r) => r.media_id && !seen.has(r.subject.toLowerCase()) && seen.add(r.subject.toLowerCase())).slice(0, limit);
  if (!others.length) return null;
  const a = await signature(mediaPath(me));
  let best: { similarity: number; mediaId: string } | null = null;
  for (const o of others) {
    const m = getMedia(ws, o.media_id);
    if (!m || !fs.existsSync(mediaPath(m))) continue;
    const s = compare(a, await signature(mediaPath(m)));
    if (!best || s > best.similarity) best = { similarity: s, mediaId: o.media_id };
  }
  return best;
}

type Sig = { gray: number[]; hist: number[] };
async function signature(file: string): Promise<Sig> {
  const g = await sharp(file).flatten({ background: "#ffffff" }).resize(16, 16, { fit: "fill" }).greyscale().raw().toBuffer();
  const c = await sharp(file).flatten({ background: "#ffffff" }).resize(32, 32, { fit: "fill" }).removeAlpha().raw().toBuffer();
  const hist = new Array(64).fill(0);
  for (let i = 0; i < c.length; i += 3) hist[((c[i] >> 6) << 4) | ((c[i + 1] >> 6) << 2) | (c[i + 2] >> 6)]++;
  const n = c.length / 3;
  return { gray: [...g], hist: hist.map((x) => x / n) };
}
function compare(a: Sig, b: Sig) {
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = mean(a.gray);
  const mb = mean(b.gray);
  let same = 0;
  for (let i = 0; i < a.gray.length; i++) if (a.gray[i] > ma === b.gray[i] > mb) same++;
  const layout = same / a.gray.length;
  let inter = 0;
  for (let i = 0; i < a.hist.length; i++) inter += Math.min(a.hist[i], b.hist[i]);
  return Math.round((0.5 * layout + 0.5 * inter) * 100) / 100;
}

/* ------------------------------ the owner's decisions ------------------------------ */

export const DECISIONS = ["approve", "reject", "fix"] as const;
export type OwnerDecision = (typeof DECISIONS)[number];
/** What the reason is about, so it is learned in the right place. */
export const REASON_KINDS = ["taste", "brand", "quality", "unsure"] as const;
export type ReasonKind = (typeof REASON_KINDS)[number];

export function recordDecision(ws: string, i: { productionId: string; decision: OwnerDecision; reason: string; kind: ReasonKind }) {
  const job = (db().prepare("SELECT id, pieces FROM ad_jobs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 200").all(ws) as { id: string; pieces: string }[]).find((r) => (JSON.parse(r.pieces) as string[]).includes(i.productionId));
  const reason = i.reason.trim().slice(0, 500);
  db()
    .prepare("INSERT INTO ad_decisions (id, workspace_id, job_id, production_id, decision, reason, reason_kind, created_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(`ad_${newId()}`, ws, job?.id ?? "", i.productionId, i.decision, reason, i.kind, now());
  if (job) {
    const j = getJob(ws, job.id)!;
    j.status = i.decision === "approve" ? "approved" : i.decision === "reject" ? "rejected" : "fix_asked";
    save(j);
  }
  if (reason.length < 8) return { learned: null as string | null };
  const verb = { approve: "approved", reject: "rejected", fix: "asked to change" }[i.decision];
  const statement = `The owner ${verb} a piece: ${reason}`;
  const source = i.decision === "approve" ? "approved_version" : i.decision === "reject" ? "rejected_version" : "owner_feedback";
  // Taste and brand are this business's preferences. A professional-quality fault seen by one owner is a
  // hypothesis to verify across businesses, never a general rule; so is anything unsure.
  const layer = i.kind === "taste" ? "owner_pref" : i.kind === "brand" ? "brand_pref" : "hypothesis";
  const text = i.kind === "quality" ? `Quality fault named by an owner (to verify across businesses before it is a rule): ${reason}` : statement;
  learn({ workspaceId: ws, layer, statement: text.slice(0, 500), source, sourceRef: i.productionId, confidence: i.kind === "unsure" ? 0.3 : 0.6, retest: "Check it against this owner's next decision." });
  return { learned: layer };
}

export function recentDecisions(ws: string, n = 8) {
  return db().prepare("SELECT decision, reason, reason_kind, created_at FROM ad_decisions WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?").all(ws, n) as { decision: string; reason: string; reason_kind: string; created_at: number }[];
}

/** What the designer reads when a job starts: this owner's decisions and this business's learnings. */
export function contextForJob(ws: string) {
  const d = recentDecisions(ws);
  const own = learningsText(learningsFor(ws).filter((l) => l.workspace_id === ws).slice(0, 12));
  return [
    d.length ? `The owner's recent decisions (newest first):\n${d.map((x) => `- ${x.decision} (${x.reason_kind}): ${x.reason}`).join("\n")}` : "The owner's recent decisions: none yet.",
    own ? `This business's learnings (preferences and hypotheses, kept apart):\n${own}` : "This business's learnings: none yet.",
  ].join("\n\n");
}

/**
 * 7D.5: a render in another format than the open job's delivery is refused before it uses a round (in the 7D.4
 * run the order was 4:5 and every piece was made 1:1). Outside a job, any format.
 */
/**
 * 7D.5-D: inside an open ad job, nothing is rendered before the concept was chosen and the method recorded
 * (choose_direction, then choose_method): the concept step cannot be skipped by composing straight away.
 */
export function productionRefusal(ws: string): string | null {
  const j = openJob(ws);
  if (!j) return null;
  // V2 run 3: an adaptation keeps the campaign's idea and method (a price, a text, another size): it renders at once.
  if (j.method || j.kind === "adapt") return null;
  const chosen = j.directionsId ? getDirections(ws, j.directionsId)?.chosen != null : false;
  return `Not rendered (no round used): this ad job has ${chosen ? "a chosen concept but no method yet: choose_method first" : "no chosen concept yet: the concept step first (ask_concept_team for a new ad, then choose_direction or reject_concepts), then choose_method"}.`;
}

/**
 * V2 run 3: a follow-up rendered with no open job was never delivered (finish_ad_job said "No open job" and the
 * owner was told it was done). When no job is open, a piece of an earlier job was opened (open_piece) and this
 * business already had a job, a render opens an adaptation job on the spot: the previous job's brief and photo, the format being rendered, the owner's request.
 * finish_ad_job then delivers it like any job. Returns the job opened, or null when nothing was needed.
 */
const openedPieces = new Map<string, string>();
/** open_piece: a piece of an earlier task was opened (the follow-up that followUpJob gives a job). */
export function markOpenedPiece(ws: string, pieceId: string) {
  openedPieces.set(ws, pieceId);
}
export function followUpJob(ws: string, format: DesignFormat, request: string): AdJob | null {
  if (openJob(ws) || !openedPieces.has(ws)) return null;
  openedPieces.delete(ws);
  const prev = db().prepare("SELECT id FROM ad_jobs WHERE workspace_id = ? AND status != 'open' ORDER BY created_at DESC, rowid DESC LIMIT 1").get(ws) as { id: string } | undefined;
  const p = prev ? getJob(ws, prev.id) : null;
  if (!p) return null;
  const { unknowns: _u, ...brief } = p.brief;
  // The earlier job's platform when it publishes this format; else the platform of this format (a story is a story).
  const keep = p.delivery?.platform && PLATFORMS[p.delivery.platform].format === format ? p.delivery.platform : (Object.keys(PLATFORMS) as Platform[]).find((k) => PLATFORMS[k].format === format);
  return startJob(ws, { kind: "adapt", request: `Follow-up of job ${p.id}: ${request}`.slice(0, 2000), mediaId: p.mediaId, brief, platform: keep, format });
}

/**
 * Close-out: the owner's words a price check may trust for the work in progress: this turn's own words and those kept
 * with the open job (startJob). Never a model's text. Used by the offer check of a render and of a production.
 */
export function ownerTextForChecks(ws: string): string {
  return [ownerWords(), openJob(ws)?.delivery?.ownerSaid ?? ""].filter((s) => s.trim()).join("\n");
}

export function deliveryRefusal(ws: string, format: DesignFormat): string | null {
  const j = openJob(ws);
  const d = j?.delivery;
  if (!d || d.format === format) return null;
  return `Not rendered (no round used): this job is delivered as ${d.format} ${d.width}x${d.height} (${d.aspect}, ${d.platform}; fixed by ${d.lockedBy === "order" ? "the order" : d.lockedBy === "owner" ? "the owner" : "the platform's default"}), and you asked for ${format}. Make it in ${d.format}. One format per job: to deliver ${format} too (an earlier piece updated in its own format, another size), finish this job with finish_ad_job, then start_ad_job with kind adapt for ${format}.`;
}
