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

type Run = { measures: Map<string, Measures>; readingOrder: string[]; ownerSentence: string; selfVerdict: SelfVerdict | null; visualCheck: boolean | null };
const RUNS = new Map<string, Run>();
const runOf = (key: string): Run => {
  if (!RUNS.has(key)) RUNS.set(key, { measures: new Map(), readingOrder: [], ownerSentence: "", selfVerdict: null, visualCheck: null });
  return RUNS.get(key)!;
};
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
  const meas = runOf(runKey).measures.get(o.subject) ?? null;
  const measured = meas ? { blurKeepsOrder: meas.blur.keepsOrder, smallestInfoPx: meas.feedText.smallestInfo?.px ?? null, minText: meas.feedText.techMin } : undefined;
  const signals = reviseSignals({ ...last, blurKeepsOrder: meas?.blur.keepsOrder ?? null });
  return stageBlock(ws, {
    path: "pipeline",
    stage: "fix",
    cardStages: ["revise"],
    signals,
    pbStage: "fix",
    extra: [
      decisionsText(ws, o.job),
      fullCritique({ ...last, measured }),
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
  o: { subject: string; made: string; criticVerdict: string | null; fixOpen: boolean; f: { fix_type: string; changes_json: string; self?: z.infer<typeof SelfLook>; overrule?: unknown[] } }
): { run: boolean; notes: [string, string][] } {
  if (tamarMode(ws) !== "apply") return { run: true, notes: [] };
  const r = runOf(runKey);
  const last = lastRound(ws, o.subject) ?? { tech: [], blind: null, judgement: null };
  const meas = r.measures.get(o.subject);
  const w = biggestWeakness({ ...last, measured: meas ? { blurKeepsOrder: meas.blur.keepsOrder, smallestInfoPx: meas.feedText.smallestInfo?.px ?? null, minText: meas.feedText.techMin } : undefined });
  const code = decideAction({ level: w.level, roundsLeft: 1, fixOpen: o.fixOpen, newRoundPossible: false });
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
      JSON.stringify({ code: { level: w.level, why: w.why, action: code.action, reason: code.why }, hers: o.f.self ?? null, action, verdict, verdict_clamped: !!o.f.self && o.f.self.verdict !== verdict, variables: vars, overrule: o.f.overrule ?? [] }),
    ],
  ];
  if (vars.length > 1 && w.level !== "tech_block") notes.push(["fix_variables", `the fix touches ${vars.join(", ")}: more than one variable at once (recorded, not refused)`]);
  logTamar({ ws, locale: designLocale(ws)?.locale ?? "", path: "pipeline", stage: "fix_decision", mode: "apply", signals: [w.level], cards: [], sent: [], sources: [], units: [], reason: `code ${code.action}; hers ${hers}; kept ${action}; verdict ${verdict}`, pbMax: null, chars: 0 });
  const run = action === "fix" && o.f.fix_type !== "none";
  if (!run && o.f.fix_type !== "none") notes.push(["fix_not_run", `${action === "stop" ? "stopped: not good enough and no open fix would make it so" : "restart needed: the weakness is the idea; no new round in this step"} (${code.why})`]);
  return { run, notes };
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
  if (critiqued && measured) return [];
  return [layer.locale === "it" ? "il controllo visivo della versione finale non è stato eseguito" : "הבדיקה החזותית של הגרסה הסופית לא בוצעה"];
}

/** Her one honest sentence for the owner when the piece is not ready (apply only). */
export function ownerSentence(ws: string, runKey: string): string {
  if (tamarMode(ws) !== "apply") return "";
  return runOf(runKey).ownerSentence;
}
