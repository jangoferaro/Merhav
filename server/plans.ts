import { db, now } from "./db";
import { ENV } from "./env";
import { UserError } from "./errors";
import { effectivePlan, FREE_KINDS, PLANS, TEAM_TASK_KINDS, isUnlimited, type PlanKey, type PlanLimits } from "../shared/plans";
import { BASE_RECORDINGS } from "../shared/addons";
import { VERSIONS } from "../shared/studio";
import { addonState } from "./modules/addons";
import { countedAgents } from "./productDecisions";

/**
 * The plan in force, with its add-ons: each one adds to the limit it is about (phone minutes,
 * studio images and videos, meeting summaries).
 */
export function workspacePlan(workspaceId: string): {
  plan: PlanKey;
  trial: boolean;
  trialEndsAt: number | null;
  limits: PlanLimits & { recordings: number };
  addons: ReturnType<typeof addonState>;
} {
  const w = db().prepare("SELECT plan, trial_ends_at, trial_full, kind FROM workspaces WHERE id = ?").get(workspaceId) as { plan: string; trial_ends_at: number | null; trial_full: number; kind: string } | undefined;
  // The platform's own admins run their business with everything on, to try every part of it.
  const { plan, trial } = ownerIsAdmin(workspaceId)
    ? { plan: "business" as const, trial: false }
    : w?.kind === "personal"
      ? personalPlan(w.plan, w.trial_ends_at, now())
      : effectivePlan(w?.plan === "personal" ? "free" : w?.plan ?? "free", w?.trial_ends_at ?? null, now());
  const addons = addonState(workspaceId, plan, trial);
  const base = PLANS[plan];
  const limits = {
    ...base,
    phoneMinutes: base.phoneMinutes + (addons.phone.active ? addons.phone.quota : 0),
    media: base.media + (addons.studioPlus.active ? addons.studioPlus.quota : 0),
    recordings: plan === "business" && !trial ? BASE_RECORDINGS.business : BASE_RECORDINGS[plan] + (addons.meetings.active ? addons.meetings.quota : 0),
  };
  // Before the owner's e-mail is verified, the trial is a short taste with smaller allowances: a
  // throwaway address can't run up the full trial's AI, calls and studio.
  if (trial && w && !w.trial_full) {
    for (const [k, cap] of Object.entries(PROVISIONAL_CAPS) as [keyof typeof PROVISIONAL_CAPS, number][]) limits[k] = Math.min(limits[k], cap);
  }
  return { plan, trial, trialEndsAt: w?.trial_ends_at ?? null, limits, addons };
}

/** A personal account: the assistant while paid or on trial, then Free (she stops calling). */
export function personalPlan(stored: string, trialEndsAt: number | null, at: number): { plan: PlanKey; trial: boolean } {
  if (stored === "personal") return { plan: "personal", trial: false };
  if (trialEndsAt && trialEndsAt > at) return { plan: "personal", trial: true };
  return { plan: "free", trial: false };
}

/** The unverified trial's allowances (the full trial's open on verifying the e-mail). */
export const PROVISIONAL_CAPS = { aiReplies: 150, teamTasks: 20, media: 20, phoneMinutes: 10 } as const;

/** The same day and time `k` months after `a`, on the month's last day when it is shorter. */
const monthsAfter = (a: number, k: number) => {
  const d = new Date(a);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + k;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
};

/**
 * The month the allowances count in: it starts on the day the plan was bought (each renewal), not on
 * the 1st, so a business that joined on the 23rd gets a full month. Before buying, from sign-up.
 */
export function usageCycle(workspaceId: string, at = now()): { start: number; end: number } {
  // A cancelled plan stays until the end of what was paid for, and so does its month: cancelling doesn't
  // move the month's start (which would empty the counters and give a second allowance).
  const sub = db().prepare("SELECT period_end FROM subscriptions WHERE workspace_id = ? AND (status IN ('active','past_due') OR period_end > ?) ORDER BY period_end DESC LIMIT 1").get(workspaceId, at) as
    | { period_end: number }
    | undefined;
  const w = db().prepare("SELECT created_at FROM workspaces WHERE id = ?").get(workspaceId) as { created_at: number } | undefined;
  const anchor = sub?.period_end ?? w?.created_at ?? 0;
  const a = new Date(anchor);
  const t = new Date(at);
  let k = (t.getUTCFullYear() - a.getUTCFullYear()) * 12 + (t.getUTCMonth() - a.getUTCMonth());
  while (monthsAfter(anchor, k) > at) k--;
  while (monthsAfter(anchor, k + 1) <= at) k++;
  return { start: monthsAfter(anchor, k), end: monthsAfter(anchor, k + 1) };
}

const monthStart = (workspaceId: string, at = now()) => usageCycle(workspaceId, at).start;

const notIn = (kinds: readonly string[]) => `kind NOT IN (${kinds.map(() => "?").join(",")})`;
const isIn = (kinds: readonly string[]) => `kind IN (${kinds.map(() => "?").join(",")})`;

export function aiRepliesThisMonth(workspaceId: string) {
  const skip = [...TEAM_TASK_KINDS, ...FREE_KINDS];
  return (db().prepare(`SELECT count(*) AS n FROM ai_replies WHERE workspace_id = ? AND created_at >= ? AND ${notIn(skip)}`).get(workspaceId, monthStart(workspaceId), ...skip) as { n: number }).n;
}

export function teamTasksThisMonth(workspaceId: string) {
  return (db().prepare(`SELECT count(*) AS n FROM ai_replies WHERE workspace_id = ? AND created_at >= ? AND ${isIn(TEAM_TASK_KINDS)}`).get(workspaceId, monthStart(workspaceId), ...TEAM_TASK_KINDS) as { n: number }).n;
}

/** True when the workspace may get another AI reply this month. */
export function canUseAi(workspaceId: string) {
  return aiRepliesThisMonth(workspaceId) < workspacePlan(workspaceId).limits.aiReplies;
}

/** Read-aloud answers and dictation a day (each is paid per character or minute). */
export function voicePerDay(workspaceId: string) {
  const { plan, trial, limits } = workspacePlan(workspaceId);
  if (plan === "free" || limits.aiReplies <= PROVISIONAL_CAPS.aiReplies) return 30;
  return trial ? 100 : plan === "starter" ? 100 : 250;
}

/** True when the owner may give the team another request this month. */
export function canUseTeam(workspaceId: string) {
  return teamTasksThisMonth(workspaceId) < workspacePlan(workspaceId).limits.teamTasks;
}

/** Phone receptionist minutes this month, from the calls' first and last moments. */
export function phoneMinutesThisMonth(workspaceId: string) {
  return (
    db().prepare("SELECT coalesce(sum(max(1, (last_at - started_at + 59999) / 60000)), 0) AS n FROM phone_calls WHERE workspace_id = ? AND kind != 'callback' AND started_at >= ?").get(workspaceId, monthStart(workspaceId)) as { n: number }
  ).n;
}

export function canUsePhone(workspaceId: string) {
  return phoneMinutesThisMonth(workspaceId) < workspacePlan(workspaceId).limits.phoneMinutes;
}

/** Throws a clear error for the owner when the monthly AI allowance is used up. */
export function assertAi(workspaceId: string) {
  if (!canUseAi(workspaceId)) throw new UserError("err.planAiLimit", undefined, 402);
}

export function countAiReply(workspaceId: string, kind: string) {
  db().prepare("INSERT INTO ai_replies (workspace_id, kind, created_at) VALUES (?,?,?)").run(workspaceId, kind, now());
}

const COUNTS = {
  // 7D.13-P: with the pause decision on, only active agents count (productDecisions.countedAgents decides).
  agents: "SELECT count(*) AS n FROM agents WHERE workspace_id = ? AND paused = ''",
  apps: "SELECT count(*) AS n FROM apps WHERE workspace_id = ?",
  docs: "SELECT count(*) AS n FROM docs WHERE workspace_id = ?",
} as const;

/** What counts as a piece in the month: made here, and not a corrected version of one that counted already. */
export const COUNTS_AS_PIECE = `(kind IN ('image','video') OR json_extract(meta, '$.generated') = 1) AND coalesce(json_extract(meta, '$.again'), 0) NOT BETWEEN 2 AND ${VERSIONS}`;
export function mediaThisMonth(workspaceId: string) {
  const since = monthStart(workspaceId);
  const live = (db().prepare(`SELECT count(*) AS n FROM media WHERE workspace_id = ? AND ${COUNTS_AS_PIECE} AND created_at >= ?`).get(workspaceId, since) as { n: number }).n;
  const gone = (db().prepare("SELECT count(*) AS n FROM media_deleted WHERE workspace_id = ? AND created_at >= ?").get(workspaceId, since) as { n: number }).n;
  return live + gone;
}

export function assertMedia(workspaceId: string, adding = 1) {
  if (mediaThisMonth(workspaceId) + adding > workspacePlan(workspaceId).limits.media) throw new UserError("err.planLimit", { limit: workspacePlan(workspaceId).limits.media }, 402);
}

/** Meeting and call recordings written up this month (deleted documents still count). */
export function recordingsThisMonth(workspaceId: string) {
  return (db().prepare("SELECT count(*) AS n FROM activity WHERE workspace_id = ? AND kind = 'recording' AND created_at >= ?").get(workspaceId, monthStart(workspaceId)) as { n: number }).n;
}

export function assertRecording(workspaceId: string) {
  const limit = workspacePlan(workspaceId).limits.recordings;
  if (recordingsThisMonth(workspaceId) >= limit) throw new UserError("addons.err.recordingsLimit", { limit }, 402);
}

export function usageCounts(workspaceId: string) {
  const c = (sql: string) => (db().prepare(sql).get(workspaceId) as { n: number }).n;
  return {
    aiReplies: aiRepliesThisMonth(workspaceId),
    teamTasks: teamTasksThisMonth(workspaceId),
    phoneMinutes: phoneMinutesThisMonth(workspaceId),
    agents: countedAgents(workspaceId),
    apps: c(COUNTS.apps),
    docs: c(COUNTS.docs),
    media: mediaThisMonth(workspaceId),
    recordings: recordingsThisMonth(workspaceId),
  };
}

/** Before creating one more agent, app or document: is there room in the plan? */
export function assertRoom(workspaceId: string, what: keyof typeof COUNTS, adding = 1) {
  const limit = workspacePlan(workspaceId).limits[what];
  if (isUnlimited(limit)) return;
  // 7D.14-T6: agents count as production did (every agent) unless the pause decision is on (active only).
  const n = what === "agents" ? countedAgents(workspaceId) : (db().prepare(COUNTS[what]).get(workspaceId) as { n: number }).n;
  if (n + adding > limit) throw new UserError("err.planLimit", { what, limit }, 402);
}

export function assertFeature(workspaceId: string, feature: "whatsapp" | "email" | "customDomain") {
  if (!workspacePlan(workspaceId).limits[feature]) throw new UserError("err.planFeature", undefined, 402);
}

export function ownerIsAdmin(workspaceId: string) {
  if (!ENV.adminEmails.length) return false;
  const o = db()
    .prepare("SELECT u.email, u.email_verified FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner' ORDER BY u.created_at LIMIT 1")
    .get(workspaceId) as { email: string; email_verified: number } | undefined;
  return !!o && !!o.email_verified && ENV.adminEmails.includes(o.email.toLowerCase());
}

