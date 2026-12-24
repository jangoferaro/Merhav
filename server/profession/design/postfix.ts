/**
 * T6: the designer's professional review of the ACTUAL result after a fix, on the reduced path, in both markets
 * (Tamar he, Giada it). Shared core: one file for every market; the owner-facing lines are the locale layers'
 * (`afterFix`), never written here.
 *
 * 1. No new model call (TAMAR_GUIDANCE=apply): the existing re-critique already looks at the post-fix render. After
 *    every fix, revise_layers renders, runs the measured check and (autoCritique, 7D.10) the critic again, as a
 *    comparison: the blind viewer sees the new render (full and feed size); the judge sees the new render, the version
 *    before the fix (as A/B in a random order), the owner's original photo, the fix's goals and what code measured.
 *    `postFixReview` reads that stored round in full and decides, with the core's judgement (judgment.ts): accept, fix
 *    again, restart, or stop as "not good enough". When another fix round follows (PIPELINE_FIXES >= 2), her next fix
 *    call IS her look: it gets the review, her post-fix render, the render before it and the owner's photo.
 * 2. One extra vision call, only behind TAMAR_POSTFIX_LOOK=apply (default off, separate from TAMAR_GUIDANCE, and only
 *    where TAMAR_GUIDANCE=apply): when no designer call follows the last fix, she looks at her own post-fix render next
 *    to the version before it and the owner's photo, with the full review. Paid like every call (reservation, every cap
 *    level, the piece scope); when the money left cannot pay it, it is not made and the work stays a draft, said why.
 * Neither can make anything "ready" that the measured check, the critic and the comparison did not: her verdict and
 * her action are clamped by code to be no stronger than theirs.
 */
import { z } from "zod";
import { tamarMode, designLocale } from "./mode";
import { biggestWeakness, decideAction, clampVerdict, type WeaknessLevel, type Action, type SelfVerdict } from "./judgment";
import { reviseSignals } from "./signals";
import { stageBlock, fullCritique } from "./advise";
import { logTamar } from "./log";
import type { ArtJudgement, BlindSeen } from "../../modules/design/blindCritic";
import type { TechFinding } from "../../modules/design/techCheck";

// ------------------------------------------------------------------------------------------------ the switch

export type PostFixLookMode = "off" | "apply";
/** TAMAR_POSTFIX_LOOK=off|apply (anything else, or unset, = off). Read on every call. */
export const systemPostFixLook = (): PostFixLookMode => (process.env.TAMAR_POSTFIX_LOOK?.trim() === "apply" ? "apply" : "off");
/** The extra look runs only for a business whose design profession is in apply (it uses the core and its market layer). */
export const postFixLookOn = (ws: string) => systemPostFixLook() === "apply" && tamarMode(ws) === "apply";

// ------------------------------------------------------------------------------------------------ 1. the review (no call)

export type PostFixAction = "accept" | Action;
export type PostFixReview = {
  /** The picture ids: her post-fix render, the render it fixed, the owner's original photo (null when none). */
  after: string;
  before: string | null;
  source: string | null;
  /** Whether the existing re-critique ran on the post-fix render, and if not, why (the smart critic's policy, a cap, money). */
  critiqued: boolean;
  notCritiqued: string;
  /** What each of the critic's two calls was shown (ids only). */
  criticSaw: { blind: string[]; judge: string[] };
  verdict: string | null;
  outcome: string | null;
  next: string | null;
  why: string;
  scores: { before: number | null; after: number | null };
  publishable: { before: boolean | null; after: boolean | null };
  material: { before: string[]; after: string[] };
  goals: { goal: string; met: string; evidence: string }[];
  newProblems: string[];
  /** The version code will deliver (delivery.chooseVersion), and whether it is proven ready. */
  delivered: "after" | "before";
  readyByCode: boolean;
  deliveredWhy: string;
  /** Code's decision with the core's judgement: accept, fix again, restart, or stop ("not good enough"). */
  decision: { action: PostFixAction; level: WeaknessLevel; why: string };
  round: { tech: TechFinding[]; blind: BlindSeen | null; judgement: ArtJudgement | null };
};

const picOf = (out: string) => /\(piece [^,]+, picture ([^,)\s]+)/.exec(out)?.[1] ?? null;

/** Why the re-critique did not run on the post-fix render, read from what revise_layers returned. */
export function notCritiquedReason(made: string): string {
  if (/CRITIQUE: not run\. The money left/.test(made)) return "budget: the money left for this job could not pay the critic pair";
  const nc = /Not critiqued: ([^\n]+)/.exec(made)?.[1];
  if (nc) return `critic policy: ${nc.slice(0, 300)}`;
  if (/found blocking problems/.test(made)) return "the measured check blocks the fixed render: the critic does not look at a blocked picture (fix it first, free)";
  if (/No critique: /.test(made)) return /No critique: ([^\n]+)/.exec(made)![1].slice(0, 300);
  return "the critique did not run";
}

/**
 * The full post-fix review from the stored round of the post-fix render (no model call). Null when the fix did not
 * render (nothing to look at). `roundsLeft`: designer fix calls still allowed in this job after this one.
 */
export async function postFixReview(ws: string, o: { subject: string; made: string; roundsLeft: number; fixOpen: boolean; jobId: string | null; measured?: { blurKeepsOrder: boolean | null; smallestInfoPx: number | null; minText: number } }): Promise<PostFixReview | null> {
  const after = picOf(o.made);
  if (!after) return null;
  const { rounds } = await import("../../modules/design/blindCritic");
  const { lastFixFor } = await import("../../modules/visual/verifyFix");
  const { getJob } = await import("../../modules/design/adJob");
  const job = o.jobId ? getJob(ws, o.jobId) : null;
  const all = rounds(ws, o.subject);
  const r = [...all].reverse().find((x) => x.mediaId === after) ?? null;
  const j = r?.judgement ?? null;
  const res = j?.resolved ?? null;
  const before = res?.originalMediaId ?? lastFixFor(ws, after)?.beforeMediaId ?? null;
  const source = job?.mediaId || null;
  const critiqued = !!(r?.blind && j);
  const v = (label: "A" | "B" | undefined) => res?.versions.find((x) => x.label === label);
  const vb = v(res?.originalLabel);
  const va = v(res?.fixLabel);
  // Which version the system delivers, by its own rule (delivery.ts), so her look is about that version.
  let delivered: "after" | "before" = "after";
  let readyByCode = false;
  let deliveredWhy = "";
  if (job) {
    const D = await import("../../modules/design/delivery");
    const c = D.chooseVersion(await D.versionsOf(ws, job.pieces));
    if (c) {
      const { getProduction } = await import("../../modules/studio/production");
      const media = (JSON.parse(getProduction(ws, c.productionId)?.media ?? "[]") as string[])[0];
      delivered = media && media === before ? "before" : "after";
      readyByCode = c.ready;
      deliveredWhy = c.why;
    }
  }
  const tech = r?.tech ?? [];
  const w = biggestWeakness({ tech, judgement: j, blind: r?.blind ?? null, measured: o.measured });
  const materialOnFix = (va?.material ?? []).length > 0;
  let decision: PostFixReview["decision"];
  if (critiqued && readyByCode) decision = { action: "accept", level: w.level, why: `the comparison chose ${delivered === "after" ? "the fix" : "the version before the fix"} and the system's delivery rule proves it ready` };
  else {
    const d = decideAction({ level: w.level, roundsLeft: o.roundsLeft, fixOpen: o.fixOpen, newRoundPossible: false, lastComparison: res ? { outcome: res.outcome, materialOnFix } : null });
    decision = { action: d.action, level: w.level, why: critiqued ? d.why : `${d.why}; the fixed render was not critiqued (${notCritiquedReason(o.made)})` };
    // The critic itself says the idea fails, or sends it back to the team: a restart (a new direction), not another fix.
    // The reduced path has no new production round in this job, so it ends as an honest draft that says so.
    if (critiqued && (res?.outcome === "idea_fails" || ["back_to_team", "reject_restart"].includes(res?.next ?? ""))) decision = { action: "restart", level: "owned", why: `the critic's comparison: ${res?.outcome}, next ${res?.next}; no new production round in this job` };
  }
  return {
    after,
    before,
    source,
    critiqued,
    notCritiqued: critiqued ? "" : notCritiquedReason(o.made),
    criticSaw: critiqued ? { blind: [`${after} (full size)`, `${after} (feed size, 390 px)`], judge: [after, ...(before && res ? [before] : []), ...(source ? [`${source} (owner photo)`] : [])] } : { blind: [], judge: [] },
    verdict: j?.verdict ?? null,
    outcome: res?.outcome ?? null,
    next: res?.next ?? null,
    why: res?.why ?? "",
    scores: { before: vb?.score ?? null, after: va?.score ?? null },
    publishable: { before: vb?.publishable ?? null, after: va?.publishable ?? null },
    material: { before: (vb?.material ?? []).map((m) => `${m.kind}: ${m.what}`), after: (va?.material ?? []).map((m) => `${m.kind}: ${m.what}`) },
    goals: res?.goals ?? [],
    newProblems: res?.newProblems ?? [],
    delivered,
    readyByCode,
    deliveredWhy,
    decision,
    round: { tech, blind: r?.blind ?? null, judgement: j },
  };
}

/** The review as she reads it (procedure text, English like every procedure text; the cards are in her market's words). */
export function postFixText(rv: PostFixReview, measured?: { blurKeepsOrder: boolean | null; smallestInfoPx: number | null; minText: number }): string {
  const out: string[] = ["THE RESULT OF YOUR LAST FIX (the critic's look at the actual post-fix render, compared with the version before it and with the owner's photo):"];
  if (!rv.critiqued) out.push(`The fixed render was not critiqued: ${rv.notCritiqued}.`);
  else {
    out.push(`Comparison: ${rv.outcome ?? "none"}; next step the critic proposes: ${rv.next ?? "none"}. ${rv.why}`.trim());
    out.push(`Before your fix: ${rv.scores.before ?? "?"}/10, publishable ${rv.publishable.before ?? "?"}${rv.material.before.length ? `, material defects: ${rv.material.before.join("; ")}` : ""}. After your fix: ${rv.scores.after ?? "?"}/10, publishable ${rv.publishable.after ?? "?"}${rv.material.after.length ? `, material defects: ${rv.material.after.join("; ")}` : ""}.`);
    if (rv.goals.length) out.push(`Your goals, checked on the new render:\n${rv.goals.map((g) => `- ${g.goal}: ${g.met} (${g.evidence})`).join("\n")}`);
    if (rv.newProblems.length) out.push(`New problems:\n${rv.newProblems.map((p) => `- ${p}`).join("\n")}`);
  }
  out.push(fullCritique({ ...rv.round, measured }));
  out.push(`The system delivers ${rv.delivered === "after" ? "your fixed version" : "the version before your fix"} (${rv.deliveredWhy || "no comparison"}). Code's decision from this review: ${rv.decision.action} (${rv.decision.why}).`);
  return out.join("\n\n");
}

// ------------------------------------------------------------------------------------------------ 2. her own look (one call, off by default)

export const POSTFIX_FEATURE = "design_postfix_look";
/** Field names avoid "verdict" and "changes_json": nothing here is a critic's or a fix's answer. */
export const PostFixLookOut = z.object({
  seen_first: z.string(),
  offer_as_read: z.string(),
  against_before: z.enum(["better", "same", "worse"]),
  against_source: z.string(),
  weakness: z.object({ level: z.enum(["material", "tech_block", "offer", "stop", "owned", "craft", "none"]), where: z.string(), cause: z.string() }),
  action: z.enum(["accept", "fix", "restart", "stop"]),
  look_verdict: z.enum(["ready", "draft", "not_good_enough"]),
  reason: z.string(),
  owner_sentence: z.string(),
});
export type PostFixLook = z.infer<typeof PostFixLookOut>;

export const POSTFIX_LOOK_TEXT =
  "Your own look at the ACTUAL result of your fix, before anything goes to the owner. Picture 1 is your render after the fix; Picture 2 is the version before your fix; the last picture is the owner's original photo (the raw material), when there is one. Look first, then read the review. seen_first: what a stranger sees first in Picture 1. offer_as_read: the offer as a stranger would read it. against_before: is Picture 1 better, the same or worse than Picture 2 as an ad (newer is not better for being newer). against_source: is the product as in the owner's photo (shape, colour, details), and is the photo's treatment right. weakness: the single biggest weakness of the version the system delivers, at the highest level that applies (material > a blocking check > the offer not understood > it does not stop > the idea is not owned > craft). action: accept (nothing material left; it can go to the owner), fix (one more targeted fix would make it good enough: name it in reason), restart (the weakness is the idea), or stop (not good enough, and no fix open here would make it so). look_verdict for the version delivered: ready, draft or not_good_enough; it can never be stronger than the critic's verdict and the system's delivery rule (code enforces it), and it can be weaker: your professional reason in reason. owner_sentence: one sentence for the owner in the business's language: what works, the one thing not good enough yet, and what would solve it.";

/** Worst-case price of the look (input at the cache-write price, the whole output allowance): the reservation's own rule. */
export async function lookWorst(chars: number, images: number, maxTokens = LOOK_MAX) {
  const { worstCase } = await import("../../llm");
  const { route } = await import("../../modules/economy/routing");
  return worstCase(route(POSTFIX_FEATURE).model, chars, images, maxTokens);
}
export const LOOK_MAX = 4000;
export const LOOK_MIN = 1500;

export type LookResult =
  | { ran: true; look: PostFixLook; action: PostFixAction; verdict: SelfVerdict; clamped: { action: boolean; verdict: boolean }; images: string[]; chars: number; worstUsd: number }
  | { ran: false; why: "budget" | "error" | "no_render"; detail: string; images: string[]; worstUsd: number };

const ACTION_RANK: Record<PostFixAction, number> = { stop: 0, restart: 1, fix: 2, accept: 3 };

/**
 * Her look at the post-fix render (TAMAR_POSTFIX_LOOK=apply only; the caller checks). One structured call with three
 * pictures. The money is checked first against what the tightest budget level still allows; the call itself then
 * reserves its own worst case like every call (generateStructured), inside the piece's scope.
 */
export async function postFixLook(ws: string, o: { rv: PostFixReview; subject: string; system: string; measured?: { blurKeepsOrder: boolean | null; smallestInfoPx: number | null; minText: number }; measuresText?: string }): Promise<LookResult> {
  const { designerPhoto } = await import("./advise");
  const ids = [o.rv.after, o.rv.before, o.rv.source].filter((x): x is string => !!x);
  const pics: { id: string; pic: { mime: "image/jpeg" | "image/png"; data: string } }[] = [];
  for (const id of ids) {
    const p = await designerPhoto(ws, id);
    if (p) pics.push({ id, pic: p });
  }
  if (!pics.length || pics[0].id !== o.rv.after) return { ran: false, why: "no_render", detail: "the post-fix render could not be read", images: [], worstUsd: 0 };
  const block = await stageBlock(ws, {
    path: "pipeline",
    stage: "postfix_look",
    cardStages: ["revise"],
    signals: reviseSignals({ ...o.rv.round, blurKeepsOrder: o.measured?.blurKeepsOrder ?? null }),
    pbStage: null,
    extra: [postFixText(o.rv, o.measured), o.measuresText ?? "", POSTFIX_LOOK_TEXT],
  });
  const prompt = [
    pics.length === 3 ? "Picture 1: your render after the fix. Picture 2: the version before your fix. Picture 3: the owner's original photo." : pics.length === 2 ? (pics[1].id === o.rv.before ? "Picture 1: your render after the fix. Picture 2: the version before your fix. There is no owner photo in this job." : "Picture 1: your render after the fix. Picture 2: the owner's original photo. The version before your fix could not be read.") : "Picture 1: your render after the fix. Neither the version before it nor an owner photo could be shown.",
    block.text,
  ]
    .filter(Boolean)
    .join("\n\n");
  const worstUsd = await lookWorst(o.system.length + prompt.length, pics.length);
  const { headroom, withBudgetScope } = await import("../../modules/economy/budget");
  const piece = `design:${o.subject.trim().toLocaleLowerCase()}`;
  const room = withBudgetScope({ piece }, () => headroom(ws));
  // The least useful size of the call (LOOK_MIN output) must fit what is left; otherwise it is not made.
  const least = await lookWorst(o.system.length + prompt.length, pics.length, LOOK_MIN);
  if (room && room.usd < least) return { ran: false, why: "budget", detail: `the money left ($${room.usd.toFixed(4)}, ${room.level}) cannot pay her look at the final version (at least $${least.toFixed(4)})`, images: pics.map((p) => p.id), worstUsd };
  const { generateStructured, isBudgetStop } = await import("../../llm");
  let look: PostFixLook;
  try {
    look = await withBudgetScope({ piece }, () =>
      generateStructured({ workspaceId: ws, feature: "design_postfix_look", schema: PostFixLookOut, system: o.system, images: pics.map((p) => p.pic), effort: "medium", task: "fix", maxTokens: LOOK_MAX, minTokens: LOOK_MIN, prompt })
    );
  } catch (e) {
    if (isBudgetStop(e)) return { ran: false, why: "budget", detail: "the budget refused the call (a cap level would be passed)", images: pics.map((p) => p.id), worstUsd };
    return { ran: false, why: "error", detail: `${(e as Error)?.message ?? e}`.slice(0, 300), images: pics.map((p) => p.id), worstUsd };
  }
  // Code clamps: her action never stronger than the review's decision, her verdict never stronger than the critic's
  // verdict on the delivered version, and never "ready" when the system's delivery rule does not prove it.
  const code = o.rv.decision.action;
  const action: PostFixAction = ACTION_RANK[look.action] <= ACTION_RANK[code] ? look.action : code;
  const criticOnDelivered = o.rv.delivered === "after" ? o.rv.verdict : o.rv.readyByCode ? "ready_for_owner" : "fix_first";
  let verdict = clampVerdict(look.look_verdict, criticOnDelivered);
  if (verdict === "ready" && !o.rv.readyByCode) verdict = "draft";
  logTamar({ ws, locale: designLocale(ws)?.locale ?? "", path: "pipeline", stage: "postfix_decision", mode: "apply", signals: [o.rv.decision.level], cards: [], sent: [], sources: [], units: [], reason: `code ${code}; hers ${look.action}; kept ${action}; verdict ${verdict}`, pbMax: null, chars: 0 });
  return { ran: true, look, action, verdict, clamped: { action: action !== look.action, verdict: verdict !== look.look_verdict }, images: pics.map((p) => p.id), chars: o.system.length + prompt.length, worstUsd };
}
