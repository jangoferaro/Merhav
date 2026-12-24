/**
 * 7D.14-T6: product decisions that change the service of businesses that already exist.
 *
 * The owner's rule (verbatim): "אין להשבית אוטומטית סוכנים קיימים או לשנות את השירות לעסקים קיימים ללא
 * החלטה מפורשת." So every such change ships behind a switch that is OFF by default: OFF is today's
 * production behaviour, for existing and new businesses alike. ON is the new behaviour, kept in the code
 * and tested, for when the decision is made.
 *
 * How a decision is read (the first that answers wins):
 *   1. a per-business override set by the platform admin ("on" / "off"), audited in that business's activity;
 *   2. the system switch, an environment variable: DECISION_<KEY>=on;
 *   3. the default: off.
 *
 * Security and authority fixes are NOT here: they stay on and cannot be switched off (approvals are the
 * owner's, API keys never approve, opt-outs are honoured...). See docs/agents-audit/7d14/T6/RESULTS.md.
 */
import { db, logActivity, now } from "./db";
import { workspaceLocale } from "./locale";

export type DecisionKey = "free_channel_handoff" | "pause_over_allowance";

export const DECISIONS: Record<DecisionKey, { env: string; default: false; since: string; he: string; it: string; en: string }> = {
  free_channel_handoff: {
    env: "DECISION_FREE_CHANNEL_HANDOFF",
    default: false,
    since: "7D.13-P",
    en: "Free plan: a customer's WhatsApp / e-mail goes to the owner with no AI answer (the plan page promises these channels from Starter).",
    he: "תוכנית חינם: הודעת ווטסאפ או מייל של לקוח עוברת לבעלים בלי תשובת AI",
    it: "Piano Free: WhatsApp ed e-mail dei clienti passano al titolare senza risposta AI",
  },
  pause_over_allowance: {
    env: "DECISION_PAUSE_OVER_ALLOWANCE",
    default: false,
    since: "7D.13-P",
    en: "Agents over the plan's allowance of active agents are paused (kept, not deleted) by the nightly step, the plan page and any turn.",
    he: "סוכנים מעבר למכסת התוכנית מושהים (נשמרים, לא נמחקים)",
    it: "Gli agenti oltre il limite del piano vengono messi in pausa (conservati, non cancellati)",
  },
};

export const isDecisionKey = (k: string): k is DecisionKey => Object.prototype.hasOwnProperty.call(DECISIONS, k);

/** The per-business override, if the admin set one. */
export function businessDecision(ws: string, key: DecisionKey): "on" | "off" | null {
  const r = db().prepare("SELECT state FROM product_decisions WHERE workspace_id = ? AND key = ?").get(ws, key) as { state: "on" | "off" } | undefined;
  return r?.state ?? null;
}

/** The system switch (environment). */
export const systemDecision = (key: DecisionKey) => process.env[DECISIONS[key].env] === "on";

/** Is this decision in force for this business now? Off unless switched on. */
export function decisionOn(ws: string, key: DecisionKey): boolean {
  const own = businessDecision(ws, key);
  if (own) return own === "on";
  return systemDecision(key) || DECISIONS[key].default;
}

/**
 * The platform admin turns a decision on or off for one business (null: back to the system switch).
 * Kept in the business's activity (who, when, what).
 */
export function setBusinessDecision(ws: string, key: DecisionKey, state: "on" | "off" | null, by: string) {
  if (!isDecisionKey(key)) throw new Error(`unknown decision: ${key}`);
  if (state !== null && state !== "on" && state !== "off") throw new Error(`bad state: ${state}`);
  const d = db();
  if (state === null) d.prepare("DELETE FROM product_decisions WHERE workspace_id = ? AND key = ?").run(ws, key);
  else d.prepare("INSERT INTO product_decisions (workspace_id, key, state, set_by, set_at) VALUES (?,?,?,?,?) ON CONFLICT(workspace_id, key) DO UPDATE SET state = excluded.state, set_by = excluded.set_by, set_at = excluded.set_at").run(ws, key, state, by, now());
  const it = workspaceLocale(ws) === "it";
  const what = it ? DECISIONS[key].it : DECISIONS[key].he;
  const word = state === null ? (it ? "come da impostazione generale" : "לפי ההגדרה הכללית") : state === "on" ? (it ? "attivo" : "פעיל") : it ? "non attivo" : "לא פעיל";
  logActivity(ws, "decision", `${what}: ${word}`, { key, state, by });
}

/**
 * What counts against the plan's agent allowance when a new agent is added.
 * Production counted every agent; with pause_over_allowance on, only active ones count (paused are kept).
 */
export function countedAgents(ws: string): number {
  const sql = decisionOn(ws, "pause_over_allowance") ? "SELECT count(*) AS n FROM agents WHERE workspace_id = ? AND paused = ''" : "SELECT count(*) AS n FROM agents WHERE workspace_id = ?";
  return (db().prepare(sql).get(ws) as { n: number }).n;
}
