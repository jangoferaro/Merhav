/**
 * The owner's request as a plan for its money (spot2-1 follow-ups, he and it: "fix the price in the post and also make a
 * story"). Seen: the corrected post was rendered, checked and critiqued ready for the owner; the designer then paid for
 * optional improvement rounds of that same post (a second and a third render, each critiqued again), and the story,
 * which the owner had asked for, was made and critiqued but stopped by the cap before it was delivered.
 *
 * Now, in an owner's request, the formats asked (the jobs opened in it, and the formats the owner's own words name:
 * deliveryLine.askedFormats) are compared with what the request already delivered. While a requested format is still
 * missing, the money it needs (outputBudget.formatAheadUsd: its steps and critique as billed, and the worst case of the
 * request's last step) is kept first:
 *   - an optional improvement round (one more render of a job whose piece is already deliverable as ready) runs only
 *     when, after it, that money is still free; otherwise it is refused before any round or critique is used, and the
 *     designer is told to deliver the ready piece and make what is missing;
 *   - the designer is told, in the job card and in the tools' answers, how much is left for the request, how much is
 *     kept for what is missing and how much is free for improvements.
 * Nothing about the composition is decided here (layout, type, crop, colours stay the designer's), and nothing required
 * is refused: a job with no ready piece yet, a fix of a piece that is not ready, and any new format run as before. No
 * cap is changed and every reservation and check is as strict as before. With no cap at any level, nothing is kept.
 * DESIGN_REQUEST_PLAN=0 turns it off (used by the free replay of the recorded run, whose calls were made without it).
 */
import { db } from "../../db";
import { ENV } from "../../env";
import { pricesOf } from "../../llm";
import { route } from "../economy/routing";
import { headroom } from "../economy/budget";
import { conversationTokensOf, formatAheadUsd } from "../economy/outputBudget";
import { askedFormats } from "./deliveryLine";
import { openJob } from "./adJob";
import { ownerTurnStart, ownerWords } from "./ownerWords";

export const requestPlanOn = () => process.env.DESIGN_REQUEST_PLAN !== "0";

const NAMES: Record<string, string> = { post: "square post 1:1", portrait: "feed post 4:5", story: "story 9:16", reel_frame: "reel frame 9:16" };
const name = (f: string) => NAMES[f] ?? f;

export type RequestPlan = {
  /** The formats this request asked for (jobs opened in it and the owner's own words). */
  asked: string[];
  /** Delivered by this request (a job of it finished, ready or as a draft). */
  delivered: string[];
  /** The format of the job open now (null: none). */
  open: string | null;
  /** Asked, not delivered and not being made now. */
  missing: string[];
  /** What the tightest budget level still allows (null: no cap at any level). */
  leftUsd: number | null;
  /** Kept first for what is missing (0 when nothing is missing). */
  keepUsd: number;
  /** What one more optional round costs (one step and one critique pair, as billed). */
  roundUsd: number;
};

type JobRow = { id: string; status: string; selected: string; delivery: string; created_at: number; updated_at: number };
const fmtOf = (j: { delivery: string }) => {
  try {
    return (JSON.parse(j.delivery || "{}") as { format?: string }).format ?? "";
  } catch {
    return "";
  }
};

/** The plan of the owner's request running now (null outside an owner's request, or when the plan is off). */
export function requestPlan(ws: string, prices?: { model: Parameters<typeof formatAheadUsd>[0]["model"]; critic: Parameters<typeof formatAheadUsd>[0]["critic"] }): RequestPlan | null {
  if (!requestPlanOn()) return null;
  const since = ownerTurnStart();
  if (since == null) return null;
  const jobs = (db().prepare("SELECT id, status, selected, delivery, created_at, updated_at FROM ad_jobs WHERE workspace_id = ? AND (created_at >= ? OR (updated_at >= ? AND status IN ('open','ready','not_ready'))) ORDER BY created_at, rowid").all(ws, since, since) as JobRow[]);
  const feed = [...new Set(jobs.map(fmtOf).filter((f) => f === "post" || f === "portrait"))];
  // The feed format an update of an earlier delivered post is in (the owner says "the post", the piece is 4:5 or 1:1).
  if (!feed.length) {
    const prev = db().prepare("SELECT delivery FROM ad_jobs WHERE workspace_id = ? AND selected != '' AND created_at < ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(ws, since) as { delivery: string } | undefined;
    const f = prev ? fmtOf(prev) : "";
    if (f === "post" || f === "portrait") feed.push(f);
  }
  const asked = [...new Set([...jobs.filter((j) => j.created_at >= since).map(fmtOf).filter(Boolean), ...askedFormats(ownerWords(), feed)])];
  const delivered = [...new Set(jobs.filter((j) => j.updated_at >= since && j.selected && (j.status === "ready" || j.status === "not_ready")).map(fmtOf))];
  const open = openJob(ws);
  const openFormat = open?.delivery?.format ?? null;
  const missing = asked.filter((f) => !delivered.includes(f) && f !== openFormat);
  const room = headroom(ws);
  const p = prices ?? defaultPrices();
  const est = formatAheadUsd({ formats: missing.length, openJobSteps: open ? 1 : 0, conversationTokens: conversationTokensOf(ws), model: p.model, critic: p.critic });
  return { asked, delivered, open: openFormat, missing, leftUsd: room ? room.usd : null, keepUsd: missing.length ? est.total : 0, roundUsd: est.round };
}

/** The prices of the designer's model and of the critic, as the budget prices their calls. */
const defaultPrices = () => ({ model: pricesOf(ENV.model), critic: pricesOf(route("design_critic_judge").model) });

const usd = (x: number) => `$${x.toFixed(2)}`;

/** One line for the designer: the request's money, what is kept for what is missing, what is free. "" when no plan. */
export function planLine(ws: string, plan: RequestPlan | null = requestPlan(ws)): string {
  if (!plan || plan.leftUsd == null || (plan.asked.length < 2 && !plan.missing.length)) return "";
  const free = Math.max(0, plan.leftUsd - plan.keepUsd);
  const parts = [`Budget of this request: ${usd(plan.leftUsd)} left.`, `Asked: ${plan.asked.map(name).join(", ")}${plan.delivered.length ? `; delivered: ${plan.delivered.map(name).join(", ")}` : ""}${plan.open ? `; in this job: ${name(plan.open)}` : ""}.`];
  if (plan.missing.length) parts.push(`Kept first for what is still missing (${plan.missing.map(name).join(", ")}): about ${usd(plan.keepUsd)}. Free for optional improvements: ${usd(free)} (one more round costs about ${usd(plan.roundUsd)}).`);
  return parts.join(" ");
}

/**
 * The refusal of an optional improvement round (null: the round runs). Only when the open job already has a piece that
 * can be delivered as ready, a requested format is still missing, and after this round the money kept for it would not
 * be free any more.
 */
export async function optionalRoundRefusal(ws: string): Promise<string | null> {
  const plan = requestPlan(ws);
  if (!plan || plan.leftUsd == null || !plan.missing.length) return null;
  const j = openJob(ws);
  if (!j || !j.pieces.length) return null;
  const D = await import("./delivery");
  const best = D.chooseVersion(await D.versionsOf(ws, j.pieces, j.selected));
  if (!best?.ready) return null;
  if (plan.leftUsd - plan.roundUsd >= plan.keepUsd) return null;
  return (
    `Not rendered (no round used): the piece of this job (piece ${best.productionId}) already passed the technical check and the critique, so it can be delivered as ready; another round of it is optional. ` +
    `The owner's request still needs ${plan.missing.map(name).join(", ")}, and the money left for the request (${usd(plan.leftUsd)}) is kept for that first (about ${usd(plan.keepUsd)} to make, check and deliver it; one more round here would take about ${usd(plan.roundUsd)}). ` +
    `Deliver this piece now with finish_ad_job, then start the next format with start_ad_job kind adapt. An improvement can follow once what was asked is delivered, if money is left.`
  );
}

/** After a render was critiqued ready while a requested format is missing: the next step that completes the request. */
export function readyNextLine(ws: string): string {
  const plan = requestPlan(ws);
  if (!plan || !plan.missing.length) return "";
  return `This request still needs ${plan.missing.map(name).join(", ")}: a ready piece here is delivered with finish_ad_job before any optional improvement, then the next format starts. ${planLine(ws, plan)}`;
}

/**
 * compose_layers / revise_layers inside the owner's request (outermost: the tools' names, descriptions and schemas are
 * unchanged): an optional round is refused while a requested format is missing and its money would not stay free
 * (optionalRoundRefusal); a render of an adaptation in the delivered piece's own format says what changed against that
 * piece (adapt.ts adaptChangeNote); a render critiqued ready while a requested format is missing says the next step
 * that completes the request (readyNextLine). Off (DESIGN_REQUEST_PLAN=0): the tools as they were.
 */
export function withRequestPlan<T extends { name: string; run: (input: never) => unknown }>(ws: string, list: T[]): T[] {
  if (!requestPlanOn()) return list;
  return list.map((t) => {
    if (t.name !== "compose_layers" && t.name !== "revise_layers") return t;
    return {
      ...t,
      run: async (input: never) => {
        const refused = await optionalRoundRefusal(ws);
        if (refused) return refused;
        const out = String(await t.run(input));
        if (!/^Rendered /.test(out)) return out;
        const notes: string[] = [];
        const change = (await import("./adapt")).adaptChangeNote(ws, out);
        if (change) notes.push(change);
        const verdicts = [...out.matchAll(/Verdict: (ready_for_owner|fix_first|rethink)/g)];
        if (verdicts.at(-1)?.[1] === "ready_for_owner") {
          const next = readyNextLine(ws);
          if (next) notes.push(next);
        }
        return notes.length ? `${out}\n\n${notes.join("\n")}` : out;
      },
    } as T;
  });
}
