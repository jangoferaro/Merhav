import { db, now, logActivity } from "../db";
import { workspacePlan } from "../plans";
import { wsText } from "../locale";

/**
 * What a plan includes and costs us every month (a phone number, a custom domain) ends a week after
 * the plan stops including it (a trial that ended, a downgrade): time to upgrade, then it is released.
 */
const GRACE = 7 * 864e5;

function lapse(ws: string, what: string, lapsed: boolean) {
  if (!lapsed) {
    db().prepare("DELETE FROM entitlement_lapses WHERE workspace_id = ? AND what = ?").run(ws, what);
    return false;
  }
  db().prepare("INSERT OR IGNORE INTO entitlement_lapses (workspace_id, what, since) VALUES (?,?,?)").run(ws, what, now());
  const since = (db().prepare("SELECT since FROM entitlement_lapses WHERE workspace_id = ? AND what = ?").get(ws, what) as { since: number }).since;
  return now() - since > GRACE;
}

export async function dueEntitlements() {
  // 7D.13-P: a plan that now includes fewer active agents (trial ended, downgrade): the extra agents are
  // paused (kept, never deleted) and the owner sees which on the plan page; room again brings them back.
  const { enforceAgentLimit } = await import("./agentLimit");
  for (const { workspace_id: ws } of db().prepare("SELECT DISTINCT workspace_id FROM agents").all() as { workspace_id: string }[]) {
    try {
      enforceAgentLimit(ws);
    } catch (e) {
      console.error("entitlements agents:", (e as Error).message);
    }
  }
  for (const { workspace_id: ws } of db().prepare("SELECT workspace_id FROM phone_numbers").all() as { workspace_id: string }[]) {
    if (!lapse(ws, "phone", workspacePlan(ws).limits.phoneMinutes <= 0)) continue;
    try {
      await (await import("./phoneNumbers")).deactivatePhone(ws);
      db().prepare("DELETE FROM entitlement_lapses WHERE workspace_id = ? AND what = 'phone'").run(ws);
      logActivity(ws, "phone", wsText(ws, "plan.phoneReleased"));
    } catch (e) {
      console.error("entitlements phone:", (e as Error).message);
    }
  }
  for (const { workspace_id: ws } of db().prepare("SELECT workspace_id FROM site_domains").all() as { workspace_id: string }[]) {
    if (!lapse(ws, "domain", !workspacePlan(ws).limits.customDomain)) continue;
    try {
      await (await import("./domains")).removeDomain(ws);
      db().prepare("DELETE FROM entitlement_lapses WHERE workspace_id = ? AND what = 'domain'").run(ws);
      logActivity(ws, "domain", wsText(ws, "plan.domainReleased"));
    } catch (e) {
      console.error("entitlements domain:", (e as Error).message);
    }
  }
}
