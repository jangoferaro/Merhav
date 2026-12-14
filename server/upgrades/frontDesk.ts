/**
 * 7C, X7: one source of truth for the agent that answers the business's customers (site chat, phone,
 * video). The business's own choice is workspaces.front_desk_agent_id. Before 7C, each entry point chose
 * by its own order, and onboarding could leave two site-chat agents (the team front desk and the
 * industry receptionist). Without a recorded choice, the old order still applies (the site's order:
 * a manager first, then the earliest), so nothing an existing business sees changes until someone decides.
 * Public links stay as they are: every agent whose site chat is on keeps answering on its own link.
 */
import { db } from "../db";

type Front = { id: string; public_token: string; name: string };

export function widgetAgents(workspaceId: string): (Front & { catalog_key: string; conversations: number })[] {
  return db()
    .prepare(
      `SELECT a.id, a.public_token, a.name, a.catalog_key,
        (SELECT count(*) FROM conversations c WHERE c.agent_id = a.id) AS conversations
       FROM agents a WHERE a.workspace_id = ? AND a.widget_enabled = 1 ORDER BY (a.role = 'manager') DESC, a.created_at, a.id`
    )
    .all(workspaceId) as never;
}

/** The agent that answers customers in the site chat (null: none has the site chat on). */
export function frontDeskOf(workspaceId: string): Front | null {
  const pinned = (db().prepare("SELECT front_desk_agent_id AS id FROM workspaces WHERE id = ?").get(workspaceId) as { id: string | null } | undefined)?.id;
  if (pinned) {
    const a = db().prepare("SELECT id, public_token, name FROM agents WHERE id = ? AND workspace_id = ? AND widget_enabled = 1").get(pinned, workspaceId) as Front | undefined;
    if (a) return a;
  }
  const w = widgetAgents(workspaceId)[0];
  return w ? { id: w.id, public_token: w.public_token, name: w.name } : null;
}

/** For the phone and video: the front desk, or else the team's manager, or else the first agent. */
export function customerAgentOf(workspaceId: string): Front | null {
  return (
    frontDeskOf(workspaceId) ??
    ((db().prepare("SELECT id, public_token, name FROM agents WHERE workspace_id = ? ORDER BY (role = 'manager') DESC, created_at, id LIMIT 1").get(workspaceId) as Front | undefined) ?? null)
  );
}

/** The owner's decision: this agent answers customers. It must belong to the business and have the site chat on. */
export function setFrontDesk(workspaceId: string, agentId: string) {
  const ok = db().prepare("SELECT 1 FROM agents WHERE id = ? AND workspace_id = ? AND widget_enabled = 1").get(agentId, workspaceId);
  if (!ok) return false;
  db().prepare("UPDATE workspaces SET front_desk_agent_id = ? WHERE id = ?").run(agentId, workspaceId);
  db().prepare("UPDATE agent_conflicts SET status = 'resolved' WHERE workspace_id = ? AND field = 'front_desk' AND status = 'open'").run(workspaceId);
  return true;
}
