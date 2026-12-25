/**
 * Which plan fits, by what the business really used in its trial: the smallest one that holds a whole month at this
 * pace. It is said to the owner as it is, also when it is the cheapest plan: whoever is pushed into more leaves.
 */
import { PLANS, type PlanKey } from "../../shared/plans";
import { db, now } from "../db";
import { usageCounts, workspacePlan } from "../plans";

const DAY = 864e5, MONTH = 30, ENOUGH = 7;
export function fits(ws: string): Exclude<PlanKey, "free" | "personal"> | null {
  if (!workspacePlan(ws).trial) return null;
  const { created_at } = db().prepare("SELECT created_at FROM workspaces WHERE id = ?").get(ws) as { created_at: number };
  const days = (now() - created_at) / DAY, u = usageCounts(ws);
  if (days < ENOUGH || !(u.aiReplies + u.teamTasks + u.media)) return null;
  const month = (n: number) => Math.round((n * MONTH) / Math.min(days, MONTH));
  const domain = !!db().prepare("SELECT 1 FROM site_domains WHERE workspace_id = ? LIMIT 1").get(ws);
  return (
    (["starter", "pro"] as const).find((k) => {
      const l = PLANS[k];
      return month(u.aiReplies) <= l.aiReplies && month(u.teamTasks) <= l.teamTasks && month(u.media) <= l.media && month(u.phoneMinutes) <= l.phoneMinutes && u.apps <= l.apps && u.docs <= l.docs && (!domain || l.customDomain);
    }) ?? "business"
  );
}
