import { db, now } from "./db";
import { UserError } from "./errors";
import { effectivePlan, PLANS, isUnlimited, type PlanKey, type PlanLimits } from "../shared/plans";

export function workspacePlan(workspaceId: string): { plan: PlanKey; trial: boolean; trialEndsAt: number | null; limits: PlanLimits } {
  const w = db().prepare("SELECT plan, trial_ends_at FROM workspaces WHERE id = ?").get(workspaceId) as { plan: string; trial_ends_at: number | null } | undefined;
  const { plan, trial } = effectivePlan(w?.plan ?? "free", w?.trial_ends_at ?? null, now());
  return { plan, trial, trialEndsAt: w?.trial_ends_at ?? null, limits: PLANS[plan] };
}

const monthStart = (at = now()) => {
  const d = new Date(at);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
};

export function aiRepliesThisMonth(workspaceId: string) {
  return (db().prepare("SELECT count(*) AS n FROM ai_replies WHERE workspace_id = ? AND created_at >= ?").get(workspaceId, monthStart()) as { n: number }).n;
}

/** True when the workspace may get another AI reply this month. */
export function canUseAi(workspaceId: string) {
  return aiRepliesThisMonth(workspaceId) < workspacePlan(workspaceId).limits.aiReplies;
}

/** Throws a clear error for the owner when the monthly AI allowance is used up. */
export function assertAi(workspaceId: string) {
  if (!canUseAi(workspaceId)) throw new UserError("err.planAiLimit", undefined, 402);
}

export function countAiReply(workspaceId: string, kind: string) {
  db().prepare("INSERT INTO ai_replies (workspace_id, kind, created_at) VALUES (?,?,?)").run(workspaceId, kind, now());
}

const COUNTS = {
  agents: "SELECT count(*) AS n FROM agents WHERE workspace_id = ?",
  apps: "SELECT count(*) AS n FROM apps WHERE workspace_id = ?",
  docs: "SELECT count(*) AS n FROM docs WHERE workspace_id = ?",
} as const;

export function mediaThisMonth(workspaceId: string) {
  return (db().prepare("SELECT count(*) AS n FROM media WHERE workspace_id = ? AND (kind IN ('image','video') OR json_extract(meta, '$.generated') = 1) AND created_at >= ?").get(workspaceId, monthStart()) as { n: number }).n;
}

export function assertMedia(workspaceId: string) {
  if (mediaThisMonth(workspaceId) >= workspacePlan(workspaceId).limits.media) throw new UserError("err.planLimit", { limit: workspacePlan(workspaceId).limits.media }, 402);
}

export function usageCounts(workspaceId: string) {
  const c = (sql: string) => (db().prepare(sql).get(workspaceId) as { n: number }).n;
  return { aiReplies: aiRepliesThisMonth(workspaceId), agents: c(COUNTS.agents), apps: c(COUNTS.apps), docs: c(COUNTS.docs), media: mediaThisMonth(workspaceId) };
}

/** Before creating one more agent, app or document: is there room in the plan? */
export function assertRoom(workspaceId: string, what: keyof typeof COUNTS, adding = 1) {
  const limit = workspacePlan(workspaceId).limits[what];
  if (isUnlimited(limit)) return;
  const n = (db().prepare(COUNTS[what]).get(workspaceId) as { n: number }).n;
  if (n + adding > limit) throw new UserError("err.planLimit", { what, limit }, 402);
}

export function assertFeature(workspaceId: string, feature: "whatsapp" | "email" | "customDomain") {
  if (!workspacePlan(workspaceId).limits[feature]) throw new UserError("err.planFeature", undefined, 402);
}
