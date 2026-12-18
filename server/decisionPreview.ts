/**
 * 7D.14-T6: what would change for a business if each pending product decision were switched on.
 * READ ONLY: nothing here writes to the database (decisionPreview.test.ts checks it). Used by
 * scripts/decisions/preview.ts (dummy data -> docs/agents-audit/7d14/T6/PREVIEW.md) and by the platform
 * admin's read-only route GET /api/admin/decisions/preview.
 */
import { db, now } from "./db";
import { workspacePlan } from "./plans";
import { PLANS, isUnlimited, type PlanKey } from "../shared/plans";
import { overAllowance } from "./modules/agentLimit";
import { APPROVAL_KINDS, canApprove } from "./authority";
import { DECISIONS, businessDecision, decisionOn, systemDecision, type DecisionKey } from "./productDecisions";

const DAY = 864e5;

export type BusinessPreview = {
  id: string;
  name: string;
  locale: string;
  plan: string;
  trial: boolean;
  decisions: Record<DecisionKey, { inForce: boolean; source: "business" | "system" | "default" }>;
  agents: { total: number; active: number; limit: number | null };
  /** pause_over_allowance: who would be paused now, and (on a trial) when the trial ends on the paid plan. */
  pauseOverAllowance: { now: AgentImpact; afterTrial: (AgentImpact & { plan: string }) | null };
  /** free_channel_handoff: customer WhatsApp / e-mail of the last 30 days that would have gone to the owner. */
  freeChannelHandoff: { applies: boolean; conversations: { whatsapp: number; email: number }; customerMessages: number; answeredBy: string[] };
  /** Decided by the owner (no switch): staff never get approval automatically. What each one could do in production and now. */
  staff: { name: string; role: string; productionCouldApprove: string[]; nowCanApprove: string[]; needsOwnerGrantFor: string[] }[];
};
type AgentImpact = { wouldPause: string[]; routinesStopped: number; customerFacingPaused: string[] };

function impact(ws: string, limit: number): AgentImpact {
  const { pause } = overAllowance(ws, limit);
  const ids = pause.map((a) => a.id);
  const routines = ids.length
    ? (db().prepare(`SELECT count(*) AS n FROM routines WHERE workspace_id = ? AND enabled = 1 AND agent_id IN (${ids.map(() => "?").join(",")})`).get(ws, ...ids) as { n: number }).n
    : 0;
  return { wouldPause: pause.map((a) => a.name), routinesStopped: routines, customerFacingPaused: pause.filter((a) => a.widget_enabled).map((a) => a.name) };
}

function source(ws: string, key: DecisionKey): "business" | "system" | "default" {
  return businessDecision(ws, key) ? "business" : systemDecision(key) ? "system" : "default";
}

export function previewBusiness(ws: string, at = now()): BusinessPreview {
  const w = db().prepare("SELECT id, name, locale, plan FROM workspaces WHERE id = ?").get(ws) as { id: string; name: string; locale: string; plan: string };
  const p = workspacePlan(ws);
  const agents = db().prepare("SELECT count(*) AS total, sum(paused = '') AS active FROM agents WHERE workspace_id = ?").get(ws) as { total: number; active: number | null };
  const paid = (w.plan in PLANS ? w.plan : "free") as PlanKey;

  const since = at - 30 * DAY;
  const conv = (ch: string) => (db().prepare("SELECT count(*) AS n FROM conversations WHERE workspace_id = ? AND channel = ? AND updated_at >= ?").get(ws, ch, since) as { n: number }).n;
  const offPlan = !p.limits.whatsapp || !p.limits.email;
  const chans = ["whatsapp", "email"].filter((c) => !p.limits[c as "whatsapp" | "email"]);
  const msgs = chans.length
    ? (db().prepare(`SELECT count(*) AS n FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.workspace_id = ? AND c.channel IN (${chans.map(() => "?").join(",")}) AND m.role = 'user' AND m.created_at >= ?`).get(ws, ...chans, since) as { n: number }).n
    : 0;
  const answeredBy = chans.length
    ? (db().prepare(`SELECT DISTINCT a.name FROM conversations c JOIN agents a ON a.id = c.agent_id WHERE c.workspace_id = ? AND c.channel IN (${chans.map(() => "?").join(",")}) AND c.updated_at >= ? ORDER BY a.name`).all(ws, ...chans, since) as { name: string }[]).map((r) => r.name)
    : [];

  const members = db().prepare("SELECT u.id, u.name, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role <> 'owner' ORDER BY u.name").all(ws) as { id: string; name: string; role: string }[];
  // Production (before 7D.13): any signed-in member could send / discard what waits, confirm a booking
  // request and publish (the outbox, booking and social routes checked only that they were signed in).
  const PRODUCTION_ANY_MEMBER = ["messages", "bookings", "studio"];

  return {
    id: w.id,
    name: w.name,
    locale: w.locale,
    plan: p.plan,
    trial: p.trial,
    decisions: Object.fromEntries((Object.keys(DECISIONS) as DecisionKey[]).map((k) => [k, { inForce: decisionOn(ws, k), source: source(ws, k) }])) as BusinessPreview["decisions"],
    agents: { total: agents.total, active: agents.active ?? 0, limit: isUnlimited(p.limits.agents) ? null : p.limits.agents },
    pauseOverAllowance: {
      now: impact(ws, p.limits.agents),
      afterTrial: p.trial ? { plan: paid, ...impact(ws, PLANS[paid].agents) } : null,
    },
    freeChannelHandoff: { applies: offPlan, conversations: { whatsapp: p.limits.whatsapp ? 0 : conv("whatsapp"), email: p.limits.email ? 0 : conv("email") }, customerMessages: msgs, answeredBy },
    staff: members.map((m) => {
      const nowCan = APPROVAL_KINDS.filter((k) => canApprove(ws, { kind: "staff", userId: m.id }, k));
      return { name: m.name, role: m.role, productionCouldApprove: PRODUCTION_ANY_MEMBER, nowCanApprove: [...nowCan], needsOwnerGrantFor: PRODUCTION_ANY_MEMBER.filter((k) => !nowCan.includes(k as never)) };
    }),
  };
}

export function previewAll(at = now()) {
  const ids = db().prepare("SELECT id FROM workspaces WHERE coalesce(kind, '') <> 'personal' ORDER BY id").all() as { id: string }[];
  return { at, decisions: DECISIONS, businesses: ids.map(({ id }) => previewBusiness(id, at)) };
}
