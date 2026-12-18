/**
 * Design profession: the reduced path's hooks (pipeline.ts). Every function returns "" / null / its input before
 * reading anything when the switch is off for the business, so the pipeline's requests stay byte-identical.
 * No extra model call: the self-look reads the render she is already sent in the fix call, plus free code
 * measurements (measure.ts, its own module: techCheck and its thresholds are untouched).
 */
import { z } from "zod";
import { db } from "../../db";
import { stageBlock, ideaTestText, SELF_LOOK, fullCritique, type Block } from "./advise";
import { tamarMode, designLocale } from "./mode";
import { briefSignals, produceSignals, photoWeakFrom, reviseSignals } from "./signals";
import { biggestWeakness, decideAction, clampAction, clampVerdict, variableClasses, type ConceptLike, type Action, type SelfVerdict } from "./judgment";
import { measureRender, layersOf, typeSizesFrom, measuresText, type Measures } from "./measure";
import { logTamar } from "./log";
import type { AdJob } from "../../modules/design/adJob";
import type { TechFinding } from "../../modules/design/techCheck";
import type { ArtJudgement, BlindSeen } from "../../modules/design/blindCritic";
import { postFixReview, postFixText, postFixLook, postFixLookOn, type PostFixReview, type LookResult } from "./postfix";

const EMPTY: Block = { mode: "off", locale: "", text: "", cards: [], units: [], signals: [], pbMax: undefined };

// ------------------------------------------------------------------------------------------------ schemas (apply only)

export const IdeaTest = z.array(z.object({ name: z.string(), seen_first: z.string(), promise: z.string(), disproof: z.string(), without_style: z.string() })).max(6).default([]);
/** Independent judgement (owner directive 4): rejecting a teammate's idea or a handbook principle needs both. */
export const Overrule = z
  .array(z.object({ what: z.enum(["concept", "copy", "principle"]), which: z.string(), reason: z.string(), alternative: z.string() }))
  .max(4)
  .default([]);
export const SelfLook = z.object({
  seen_first: z.string(),
  offer_as_read: z.string(),
  weakness: z.object({ level: z.enum(["material", "tech_block", "offer", "stop", "owned", "craft", "none"]), where: z.string(), cause: z.string() }),
  variable: z.string(),
  action: z.enum(["fix", "restart", "stop"]),
  verdict: z.enum(["ready", "draft", "not_good_enough"]),
  owner_sentence: z.string(),
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const extendProduce = <T extends z.ZodObject<any>>(s: T) => s.extend({ idea_test: IdeaTest, reading_order: z.array(z.string()).max(4).default([]), overrule: Overrule });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const extendFix = <T extends z.ZodObject<any>>(s: T) => s.extend({ self: SelfLook.optional(), overrule: Overrule });

export const OVERRULE_TEXT =
  "You may overrule a teammate's concept or copy, or a principle given to you here, when you see it is wrong for THIS brief: in overrule write what you overrule, a professional reason (what in this brief, photo or fact makes it wrong) and the worthy alternative you use instead. Without both it is not an overrule: follow it.";

// ------------------------------------------------------------------------------------------------ per-run state

type Run = {
  measures: Map<string, Measures>;
  readingOrder: string[];
  ownerSentence: string;
  selfVerdict: SelfVerdict | null;
  visualCheck: boolean | null;
  /** T6: the measurement key of a piece's latest render (its fixes are measured as "<subject>#fix<n>"). */
  latest: Map<string, string>;
  /** T6: the post-fix review of a piece's latest fix (the existing re-critique, read in full; no call). */
  reviews: Map<string, PostFixReview>;
  /** T6: renders she was shown in one of her own calls (the fix call, or the post-fix look). */
  seen: Set<string>;
  /** T6: her own look at the post-fix render (TAMAR_POSTFIX_LOOK=apply), or why it did not happen. */
  look: LookResult | null;
};
const RUNS = new Map<string, Run>();
const runOf = (key: string): Run => {
  if (!RUNS.has(key)) RUNS.set(key, { measures: new Map(), readingOrder: [], ownerSentence: "", selfVerdict: null, visualCheck: null, latest: new Map(), reviews: new Map(), seen: new Set(), look: null });
  return RUNS.get(key)!;
};
const baseOf = (subject: string) => subject.replace(/#fix\d+$/, "");
/** The measurements of a piece's latest render (T2 read the first render's at every fix: stale after a fix). */
const latestMeasures = (r: Run, subject: string) => r.measures.get(r.latest.get(subject) ?? subject) ?? null;
const measuredOf = (m: Measures | null) => (m ? { blurKeepsOrder: m.blur.keepsOrder, smallestInfoPx: m.feedText.smallestInfo?.px ?? null, minText: m.feedText.techMin } : undefined);
export const endRun = (key: string) => RUNS.delete(key);

/** The decisions of this job so far, with their reasons (owner directive 2), read from the job's own records. */
export function decisionsText(ws: string, job: Pick<AdJob, "id" | "directionsId" | "method" | "brief"> | null): string {
  if (!job) return "";
  const out: string[] = [];
  try {
    if (job.directionsId) {
      const r = db().prepare("SELECT directions, chosen, reason FROM design_directions WHERE workspace_id = ? AND id = ?").get(ws, job.directionsId) as { directions: string; chosen: number | null; reason: string } | undefined;
      if (r && r.chosen != null) {
        const d = (JSON.parse(r.directions) as { name: string; idea: string }[])[r.chosen];
        if (d) out.push(`- Concept chosen: "${d.name}" (${d.idea.slice(0, 220)}). Why: ${r.reason.slice(0, 300)}`);
      }
    }
    const m = job.method as { methods?: string[]; reason?: string } | null | undefined;
    if (m?.methods?.length) out.push(`- Method: ${m.methods.join(", ")}. Why: ${(m.reason ?? "").slice(0, 300)}`);
  } catch {
    /* no record: nothing to carry */
  }
  return out.length ? `Your decisions in this job so far, and why (keep them unless the critique shows one was wrong; then say which and why):\n${out.join("\n")}` : "";
}

// ------------------------------------------------------------------------------------------------ plan / produce

export async function planHook(ws: string, hasPhoto: boolean): Promise<Block> {
  if (tamarMode(ws) === "off") return EMPTY;
  return stageBlock(ws, { path: "pipeline", stage: "plan", cardStages: ["brief"], signals: briefSignals({ hasPhoto }), pbStage: "plan", pbState: { hasPhoto } });
}

export async function produceHook(ws: string, o: { job: AdJob; assetId: string | null; subject?: string }): Promise<Block> {
  if (tamarMode(ws) === "off") return EMPTY;
  const layer = designLocale(ws)!;
  let photoWeak = false;
  if (o.assetId) {
    const { inspectPhoto } = await import("../../modules/visual/inspect");
    photoWeak = photoWeakFrom(await inspectPhoto(ws, o.assetId).catch(() => null));
  }
  let concepts: ConceptLike[] | null = null;
  if (o.job.directionsId) {
    const { getDirections } = await import("../../modules/design/directions");
    concepts = (getDirections(ws, o.job.directionsId)?.directions ?? null) as ConceptLike[] | null;
  }
  const signals = produceSignals(ws, { layer, job: o.job, hasPhoto: !!o.assetId, photoWeak, concepts, subject: o.subject });
  return stageBlock(ws, {
    path: "pipeline",
    stage: "produce",
    cardStages: ["choose", "compose"],
    signals,
    pbStage: "produce",
    pbState: { hasPhoto: !!o.assetId, kind: o.job.kind },
    extra: [decisionsText(ws, o.job), ideaTestText(concepts), OVERRULE_TEXT],
    fonts: true,
    craft: true,
  });
}

/** Her answer's judgement fields, recorded (apply only). */
export function afterProduce(ws: string, runKey: string, p: { reading_order?: string[]; idea_test?: unknown[]; overrule?: unknown[] }): string {
  if (tamarMode(ws) !== "apply") return "";
  const r = runOf(runKey);
  r.readingOrder = (p.reading_order ?? []).slice(0, 3);
  return JSON.stringify({ reading_order: r.readingOrder, idea_test: p.idea_test ?? [], overrule: p.overrule ?? [] });
}

/** Free measurements of the render just made (no model). Kept for the fix step; a note for the record. */
export async function afterRender(ws: string, runKey: string, o: { made: string; docJson: string; format: string; subject: string }): Promise<string> {
  if (tamarMode(ws) === "off") return "";
  const r = runOf(runKey);
  const picId = /\(piece [^,]+, picture ([^,)\s]+)/.exec(o.made)?.[1];
  if (!picId) {
    r.visualCheck = false;
    return "";
  }
  try {
    const fs = await import("node:fs");
    const { getMedia, mediaPath } = await import("../../modules/studio");
    const m = getMedia(ws, picId);
    if (!m || !fs.existsSync(mediaPath(m))) return "";
    let doc: unknown = {};
    try {
      doc = JSON.parse(o.docJson || "{}");
    } catch {
      /* measured without layer boxes */
    }
    const [focal, offer, brand] = r.readingOrder;
    const fmt = (["post", "portrait", "story", "reel_frame", "square", "landscape"].includes(o.format) ? o.format : "portrait") as never;
    const meas = await measureRender(fs.readFileSync(mediaPath(m)), { format: fmt, layers: layersOf(doc, typeSizesFrom(o.made)), intent: { focal, offer, brand } });
    r.measures.set(o.subject, meas);
    r.latest.set(baseOf(o.subject), o.subject);
    return measuresText(meas);
  } catch (e) {
    return `not measured: ${(e as Error).message}`.slice(0, 200);
  }
}

// ------------------------------------------------------------------------------------------------ fix

type Last = { tech: TechFinding[]; blind: BlindSeen | null; judgement: ArtJudgement | null };
function lastRound(ws: string, subject: string): Last | null {
  const r = db().prepare("SELECT tech, blind, judgement FROM design_critiques WHERE workspace_id = ? AND subject = ? ORDER BY round DESC, created_at DESC LIMIT 1").get(ws, subject) as { tech: string | null; blind: string | null; judgement: string | null } | undefined;
  if (!r) return null;
  const p = <T>(s: string | null): T | null => (s ? (JSON.parse(s) as T) : null);
  return { tech: p<TechFinding[]>(r.tech) ?? [], blind: p<BlindSeen>(r.blind), judgement: p<ArtJudgement>(r.judgement) };
}

export async function fixHook(ws: string, runKey: string, o: { subject: string; job: Pick<AdJob, "id" | "directionsId" | "method" | "brief"> | null; sees: boolean }): Promise<Block> {
  if (tamarMode(ws) === "off") return EMPTY;
  const last = lastRound(ws, o.subject) ?? { tech: [], blind: null, judgement: null };
  const run = runOf(runKey);
  const meas = latestMeasures(run, o.subject);
  const measured = measuredOf(meas);
  const signals = reviseSignals({ ...last, blurKeepsOrder: meas?.blur.keepsOrder ?? null });
  // T6: after an earlier fix, this call is her look at its actual result: the full post-fix review replaces the bare critique.
  const rv = run.reviews.get(o.subject);
  return stageBlock(ws, {
    path: "pipeline",
    stage: "fix",
    cardStages: ["revise"],
    signals,
    pbStage: "fix",
    extra: [
      decisionsText(ws, o.job),
      rv ? postFixText(rv, measured) : fullCritique({ ...last, measured }),
      meas ? measuresText(meas) : "",
      o.sees ? SELF_LOOK : "You are not shown the render in this step: write self from the critique and the measurements, and say in where that you did not see it.",
      OVERRULE_TEXT,
    ],
  });
}

/**
 * Code's decision next to hers (apply only): her action can be weaker than code's, never stronger; her verdict
 * never stronger than the critic's. Returns whether the fix should run, and the notes for the record.
 */
export function afterFix(
  ws: string,
  runKey: string,
  o: { subject: string; made: string; criticVerdict: string | null; fixOpen: boolean; roundsLeft?: number; f: { fix_type: string; changes_json: string; self?: z.infer<typeof SelfLook>; overrule?: unknown[] } }
): { run: boolean; notes: [string, string][] } {
  if (tamarMode(ws) !== "apply") return { run: true, notes: [] };
  const r = runOf(runKey);
  const last = lastRound(ws, o.subject) ?? { tech: [], blind: null, judgement: null };
  const meas = latestMeasures(r, o.subject);
  const w = biggestWeakness({ ...last, measured: measuredOf(meas) });
  const code = decideAction({ level: w.level, roundsLeft: o.roundsLeft ?? 1, fixOpen: o.fixOpen, newRoundPossible: false });
  const hers: Action = o.f.self?.action ?? "fix";
  const action = clampAction(hers, code.action);
  const verdict = clampVerdict(o.f.self?.verdict ?? "draft", o.criticVerdict);
  r.selfVerdict = verdict;
  r.ownerSentence = (o.f.self?.owner_sentence ?? "").trim().slice(0, 400);
  let changes: unknown = null;
  try {
    changes = JSON.parse(o.f.changes_json || "null");
  } catch {
    /* not a list */
  }
  const vars = variableClasses(changes);
  const notes: [string, string][] = [
    [
      "self_look",
      // T18 (G199/G201): her look was written in the same request that carried the critique: it is guided, not blind.
      JSON.stringify({ code: { level: w.level, why: w.why, action: code.action, reason: code.why }, hers: o.f.self ?? null, action, verdict, verdict_clamped: !!o.f.self && o.f.self.verdict !== verdict, variables: vars, overrule: o.f.overrule ?? [], independence: "guided: the critique was in the same request" }),
    ],
  ];
  if (vars.length > 1 && w.level !== "tech_block") notes.push(["fix_variables", `the fix touches ${vars.join(", ")}: more than one variable at once (recorded, not refused)`]);
  logTamar({ ws, locale: designLocale(ws)?.locale ?? "", path: "pipeline", stage: "fix_decision", mode: "apply", signals: [w.level], cards: [], sent: [], sources: [], units: [], reason: `code ${code.action}; hers ${hers}; kept ${action}; verdict ${verdict}`, pbMax: null, chars: 0 });
  const run = action === "fix" && o.f.fix_type !== "none";
  if (!run && o.f.fix_type !== "none") notes.push(["fix_not_run", `${action === "stop" ? "stopped: not good enough and no open fix would make it so" : "restart needed: the weakness is the idea; no new round in this step"} (${code.why})`]);
  return { run, notes };
}

/**
 * T6 (apply only): the pictures her next fix call adds after an earlier fix of this piece: the version before that
 * fix and the owner's photo (her post-fix render is already Picture 1). None before the first fix.
 */
export async function reviewPictures(ws: string, runKey: string, subject: string, after: string): Promise<{ id: string; what: string; pic: { mime: "image/jpeg"; data: string } }[]> {
  if (tamarMode(ws) !== "apply") return [];
  const rv = runOf(runKey).reviews.get(subject);
  if (!rv || rv.after !== after) return [];
  const { designerPhoto } = await import("./advise");
  const out: { id: string; what: string; pic: { mime: "image/jpeg"; data: string } }[] = [];
  for (const [id, what] of [[rv.before, "the version before your last fix"], [rv.source, "the owner's original photo"]] as const) {
    const p = id ? await designerPhoto(ws, id) : null;
    if (p) out.push({ id: id!, what, pic: p as { mime: "image/jpeg"; data: string } });
  }
  return out;
}

/** T6: she was shown this render in one of her own calls (recorded after the call returned). */
export function sawRender(ws: string, runKey: string, mediaId: string | null) {
  if (tamarMode(ws) !== "apply" || !mediaId) return;
  runOf(runKey).seen.add(mediaId);
}

/**
 * T6, no new call: after a fix rendered, read the existing re-critique of the post-fix render in full (with its
 * comparison to the version before and the owner's photo) and decide with the core's judgement. Apply only.
 */
export async function afterFixReview(ws: string, runKey: string, o: { subject: string; made: string; roundsLeft: number; fixOpen: boolean; jobId: string | null }): Promise<string> {
  if (tamarMode(ws) !== "apply") return "";
  const r = runOf(runKey);
  const rv = await postFixReview(ws, { ...o, measured: measuredOf(latestMeasures(r, o.subject)) });
  if (!rv) return "";
  r.reviews.set(o.subject, rv);
  const layer = designLocale(ws)!;
  logTamar({ ws, locale: layer.locale, path: "pipeline", stage: "postfix_review", mode: "apply", signals: [rv.decision.level], cards: [], sent: [], sources: [], units: [], reason: `critiqued ${rv.critiqued}; outcome ${rv.outcome}; delivered ${rv.delivered}; ready ${rv.readyByCode}; decision ${rv.decision.action}`, pbMax: null, chars: 0 });
  const { round: _round, ...shown } = rv;
  return JSON.stringify(shown);
}

/**
 * T6, the extra look (TAMAR_POSTFIX_LOOK=apply and TAMAR_GUIDANCE=apply only): when the last fix rendered and no
 * call of hers has shown her that render, she looks at it now. Returns the notes for the record.
 */
export async function finalLook(ws: string, runKey: string, o: { subject: string; made: string; system: string }): Promise<[string, string][]> {
  if (!postFixLookOn(ws)) return [];
  const r = runOf(runKey);
  const rv = r.reviews.get(o.subject);
  const pic = /\(piece [^,]+, picture ([^,)\s]+)/.exec(o.made)?.[1] ?? null;
  if (!rv || !pic || rv.after !== pic || r.seen.has(pic)) return [];
  const meas = latestMeasures(r, o.subject);
  const look = await postFixLook(ws, { rv, subject: o.subject, system: o.system, measured: measuredOf(meas), measuresText: meas ? measuresText(meas) : "" });
  r.look = look;
  if (look.ran) {
    r.seen.add(pic);
    r.selfVerdict = look.verdict;
    if (look.look.owner_sentence.trim()) r.ownerSentence = look.look.owner_sentence.trim().slice(0, 400);
    return [["postfix_look", JSON.stringify({ images: look.images, hers: look.look, kept: { action: look.action, verdict: look.verdict }, clamped: look.clamped, code: rv.decision, independence: "guided: the full post-fix review was in the same request" })]];
  }
  return [["postfix_look_not_run", `${look.why}: ${look.detail}`]];
}

/** After the last version: the required visual check (owner directive 3). Unmet = not ready (the job's existing rule). */
export function visualCheckUnmet(ws: string, runKey: string, finalOut: string, verdict: string): string[] {
  if (tamarMode(ws) !== "apply") return [];
  const layer = designLocale(ws)!;
  const r = runOf(runKey);
  const rendered = /\(piece [^,]+, picture /.test(finalOut);
  const critiqued = rendered && ["ready_for_owner", "fix_first", "rethink"].includes(verdict);
  const measured = r.measures.size > 0;
  if (!rendered) return [];
  const out: string[] = [];
  if (!(critiqued && measured)) out.push(layer.locale === "it" ? "il controllo visivo della versione finale non è stato eseguito" : "הבדיקה החזותית של הגרסה הסופית לא בוצעה");
  // T6: with her post-fix look switched on, it is part of the required visual check of a fixed piece.
  if (postFixLookOn(ws) && r.reviews.size) {
    const pic = /\(piece [^,]+, picture ([^,)\s]+)/.exec(finalOut)?.[1] ?? "";
    if (!r.seen.has(pic)) out.push(r.look && !r.look.ran && r.look.why === "budget" ? layer.afterFix.lookBudget : layer.afterFix.lookError);
    else if (r.look?.ran && r.look.verdict !== "ready" && r.reviews.get([...r.reviews.keys()].at(-1)!)?.readyByCode) out.push(layer.afterFix.lookWeaker);
  }
  return out;
}

/** Her one honest sentence for the owner when the piece is not ready (apply only), and the post-fix decision's line. */
export function ownerSentence(ws: string, runKey: string): string {
  if (tamarMode(ws) !== "apply") return "";
  const r = runOf(runKey);
  const layer = designLocale(ws)!;
  const rv = [...r.reviews.values()].at(-1);
  const action = r.look?.ran ? r.look.action : rv?.decision.action;
  const line = rv && action && action !== "accept" ? layer.afterFix[action] : "";
  return [line, r.ownerSentence].filter(Boolean).join("\n");
}
