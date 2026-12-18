import { db, logActivity } from "../db";
import { UserError } from "../errors";
import { workspacePlan } from "../plans";
import { isUnlimited } from "../../shared/plans";
import { wsText } from "../locale";
import { countedAgents, decisionOn } from "../productDecisions";

/**
 * 7D.13-P: the plan's agent allowance is about ACTIVE agents, and it is kept here, in one place, for every
 * way an agent can become active (created, template, team, industry roles, upgrade, owner resumes one) and
 * for every way the allowance can shrink (trial ends, downgrade, cancelled plan, unverified trial).
 *
 * - Nothing is ever deleted. Agents over the allowance are paused: they keep their instructions,
 *   conversations and routines, but they don't answer, take tasks or run routines.
 * - Which stay active: the owner's choice (chooseActiveAgents). Until the owner chooses, the team lead,
 *   then the agents answering customers, then the department heads, then the oldest.
 * - Agents paused by the plan come back by themselves when there is room again (an upgrade); agents
 *   the owner paused stay paused until the owner resumes them.
 */

type Row = { id: string; name: string; role: string; parent_id: string | null; widget_enabled: number; paused: string; created_at: number };

const rows = (ws: string) =>
  db().prepare("SELECT id, name, role, parent_id, widget_enabled, paused, created_at FROM agents WHERE workspace_id = ?").all(ws) as Row[];

/** The order in which agents keep (or get back) a place in the allowance. */
function priority(all: Row[]): Row[] {
  const top = new Set(all.filter((a) => a.role === "manager" && !a.parent_id).map((a) => a.id));
  const rank = (a: Row) => (top.has(a.id) ? 0 : a.widget_enabled ? 1 : a.parent_id && top.has(a.parent_id) ? 2 : 3);
  return [...all].sort((a, b) => rank(a) - rank(b) || a.created_at - b.created_at || a.id.localeCompare(b.id));
}

export const agentLimit = (ws: string) => workspacePlan(ws).limits.agents;

/**
 * 7D.14-T6: read only. Which active agents the plan would pause at this allowance if pause_over_allowance
 * were on (the same order enforceAgentLimit uses). Changes nothing: for the decision preview.
 */
export function overAllowance(ws: string, limit = agentLimit(ws)): { keep: Row[]; pause: Row[] } {
  const active = rows(ws).filter((a) => !a.paused);
  if (isUnlimited(limit) || active.length <= limit) return { keep: priority(active), pause: [] };
  const ordered = priority(active);
  return { keep: ordered.slice(0, limit), pause: ordered.slice(limit) };
}
/**
 * 7D.14-T1A: a business that existed before this allowance was enforced (upgraded from the production
 * version) keeps every agent it had working until the owner chooses who stays active (chooseActiveAgents).
 */
export const agentsOnHold = (ws: string) => Boolean((db().prepare("SELECT agents_plan_hold AS h FROM workspaces WHERE id = ?").get(ws) as { h: number } | undefined)?.h);
/**
 * 7D.14 T1B: a business that existed before these rules (workspaces.legacy_agents, set by the migration in db.ts)
 * keeps the service it had until an explicit decision (applyCurrentPlanRules): up to the agents it had then, the plan
 * pauses none of them, and the customer channels it was answered on stay answered. Adding agents still needs room in
 * the plan (as before). NULL: a business made since, under the rules above.
 */
const legacyAgents = (ws: string) => (db().prepare("SELECT legacy_agents AS n FROM workspaces WHERE id = ?").get(ws) as { n: number | null } | undefined)?.n ?? null;
export const keepsProductionService = (ws: string) => legacyAgents(ws) !== null;
/** How many agents may stay active before the plan pauses any: the plan's allowance, or what a legacy business had. */
function pauseLimit(ws: string) {
  const limit = agentLimit(ws);
  const kept = legacyAgents(ws);
  return isUnlimited(limit) || kept === null ? limit : Math.max(limit, kept);
}

/** The explicit decision: from now on this business follows the current plan rules (logged). */
export function applyCurrentPlanRules(ws: string, by: string) {
  const kept = legacyAgents(ws);
  if (kept === null) return false;
  // 7D.14 integration: the same explicit decision also ends T1A's holds for this business.
  db().prepare("UPDATE workspaces SET legacy_agents = NULL, agents_plan_hold = 0, channels_plan_hold = 0 WHERE id = ?").run(ws);
  logActivity(ws, "plan", wsText(ws, "plan.rulesApplied"), { keptAtUpgrade: kept, by });
  return true;
}

export function activeAgentCount(ws: string) {
  return (db().prepare("SELECT count(*) AS n FROM agents WHERE workspace_id = ? AND paused = ''").get(ws) as { n: number }).n;
}

/**
 * Brings the active agents within the plan: pauses the extra ones (never deletes), and when there is
 * room, brings back agents the plan had paused. Returns what changed. Cheap: called before a turn runs.
 */
export function enforceAgentLimit(ws: string): { paused: string[]; resumed: string[] } {
  const limit = pauseLimit(ws);
  const all = rows(ws);
  const active = all.filter((a) => !a.paused);
  const out = { paused: [] as string[], resumed: [] as string[] };
  // 7D.14-T6: pausing over the allowance waits for the owner's explicit decision (productDecisions.ts,
  // pause_over_allowance, off by default). Off = production: no agent is paused by the plan; any the plan
  // paused while it was on come back. Agents the owner paused stay paused.
  if (!decisionOn(ws, "pause_over_allowance")) {
    const back = all.filter((a) => a.paused === "plan");
    if (back.length) {
      db().prepare("UPDATE agents SET paused = '' WHERE workspace_id = ? AND paused = 'plan'").run(ws);
      out.resumed = back.map((a) => a.id);
      logActivity(ws, "plan", wsText(ws, "plan.agentsResumedLog", { n: back.length, names: back.map((a) => a.name).join(", ") }), { resumed: out.resumed, decision: "pause_over_allowance:off" });
    }
    db().prepare("UPDATE workspaces SET agents_limit_seen = NULL WHERE id = ? AND agents_limit_seen IS NOT NULL").run(ws);
    return out;
  }
  if (!isUnlimited(limit) && active.length > limit && !agentsOnHold(ws)) {
    const extra = priority(active).slice(limit);
    const set = db().prepare("UPDATE agents SET paused = 'plan' WHERE id = ? AND workspace_id = ? AND paused = ''");
    for (const a of extra) set.run(a.id, ws);
    out.paused = extra.map((a) => a.id);
    logActivity(ws, "plan", wsText(ws, "plan.agentsPausedLog", { n: extra.length, limit, names: extra.map((a) => a.name).join(", ") }), { paused: out.paused, limit });
  } else if (!isUnlimited(limit) && active.length > limit) {
    // On hold (an existing business, see agentsOnHold): nothing is paused and nothing is logged.
  } else {
    // Back only when the allowance grew (an upgrade), not because the owner paused someone: that place
    // is the owner's to give (resumeAgent).
    const seen = (db().prepare("SELECT agents_limit_seen AS n FROM workspaces WHERE id = ?").get(ws) as { n: number | null } | undefined)?.n ?? null;
    const grew = seen === null || limit > seen;
    const room = !grew ? 0 : isUnlimited(limit) ? Infinity : limit - active.length;
    const back = room > 0 ? priority(all.filter((a) => a.paused === "plan")).slice(0, room === Infinity ? undefined : room) : [];
    if (back.length) {
      const set = db().prepare("UPDATE agents SET paused = '' WHERE id = ? AND workspace_id = ? AND paused = 'plan'");
      for (const a of back) set.run(a.id, ws);
      out.resumed = back.map((a) => a.id);
      logActivity(ws, "plan", wsText(ws, "plan.agentsResumedLog", { n: back.length, names: back.map((a) => a.name).join(", ") }), { resumed: out.resumed });
    }
  }
  db().prepare("UPDATE workspaces SET agents_limit_seen = ? WHERE id = ? AND agents_limit_seen IS NOT ?").run(limit, ws, limit);
  return out;
}

/** True when this agent may work now (after bringing the team within the plan). */
export function agentActive(ws: string, agentId: string): boolean {
  enforceAgentLimit(ws);
  const r = db().prepare("SELECT paused FROM agents WHERE id = ? AND workspace_id = ?").get(agentId, ws) as { paused: string } | undefined;
  return !!r && !r.paused;
}

/** What the owner sees: the allowance, who is active and who is paused (and why). */
export function agentLimitState(ws: string) {
  enforceAgentLimit(ws);
  const limit = agentLimit(ws);
  const all = rows(ws);
  const active = all.filter((a) => !a.paused);
  const hold = agentsOnHold(ws);
  return {
    limit: isUnlimited(limit) ? null : limit,
    active: active.length,
    /** 7D.14 T1B: agents a business from before these rules keeps active whatever the plan (null: none). */
    keptAtUpgrade: legacyAgents(ws),
    total: all.length,
    paused: priority(all.filter((a) => a.paused)).map((a) => ({ id: a.id, name: a.name, by: a.paused as "plan" | "owner" })),
    // 7D.14-T1A: an existing business on hold: who the plan WOULD pause if the owner applied it (a preview only).
    hold,
    wouldPause: hold && !isUnlimited(limit) && active.length > limit ? priority(active).slice(limit).map((a) => ({ id: a.id, name: a.name })) : [],
  };
}

/**
 * The owner picks which agents stay active (at most the plan's allowance); the others are paused by the
 * plan, so they come back by themselves after an upgrade. An agent the owner had paused and did not keep
 * stays paused by the owner (7D.13-R2): an upgrade must not bring it back.
 */
export function chooseActiveAgents(ws: string, keep: string[]) {
  const limit = agentLimit(ws);
  const all = rows(ws);
  const ids = new Set(all.map((a) => a.id));
  const wanted = [...new Set(keep)].filter((id) => ids.has(id));
  // 7D.14-T6: without the pause decision the plan pauses nobody, so the owner's choice is the owner's own
  // pause (kept until the owner resumes), and it is never capped below what already works.
  const byPlan = decisionOn(ws, "pause_over_allowance");
  if (byPlan && !isUnlimited(limit) && wanted.length > limit) throw new UserError("err.planLimit", { what: "agents", limit }, 402);
  const keepSet = new Set(wanted);
  db().exec("BEGIN");
  try {
    for (const a of all) db().prepare("UPDATE agents SET paused = ? WHERE id = ? AND workspace_id = ?").run(keepSet.has(a.id) ? "" : a.paused === "owner" || !byPlan ? "owner" : "plan", a.id, ws);
    // The owner's explicit choice: from now on the allowance is kept as for any business.
    db().prepare("UPDATE workspaces SET agents_plan_hold = 0 WHERE id = ?").run(ws);
    db().exec("COMMIT");
  } catch (e) {
    db().exec("ROLLBACK");
    throw e;
  }
  logActivity(ws, "plan", wsText(ws, "plan.agentsChosenLog", { n: keepSet.size }), { active: wanted });
  return agentLimitState(ws);
}

/** The owner pauses one agent (kept, not deleted). */
export function pauseAgent(ws: string, agentId: string) {
  db().prepare("UPDATE agents SET paused = 'owner' WHERE id = ? AND workspace_id = ?").run(agentId, ws);
  return agentLimitState(ws);
}

/** The owner brings one agent back: only when the plan has room for one more active agent. */
export function resumeAgent(ws: string, agentId: string) {
  enforceAgentLimit(ws);
  const r = db().prepare("SELECT paused FROM agents WHERE id = ? AND workspace_id = ?").get(agentId, ws) as { paused: string } | undefined;
  if (!r) throw new UserError("err.notFound", undefined, 404);
  if (r.paused) {
    const limit = pauseLimit(ws);
    // 7D.14-T6: without the pause decision every agent already counts against the allowance (production),
    // so bringing one back adds nothing: always allowed.
    if (decisionOn(ws, "pause_over_allowance") && !isUnlimited(limit) && countedAgents(ws) + 1 > limit) throw new UserError("err.planLimit", { what: "agents", limit }, 402);
    db().prepare("UPDATE agents SET paused = '' WHERE id = ? AND workspace_id = ?").run(agentId, ws);
  }
  return agentLimitState(ws);
}
