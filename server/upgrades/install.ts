/**
 * 7C: an agent installed from the catalog records what it is (key, version) and the exact content it was
 * installed from (its base), so later upgrades can tell the owner's changes from the catalog's.
 */
import { db, now } from "../db";
import { catalogContent, latestVersion } from "./catalog";
import { pick } from "./merge";
import { workspaceLocaleOf } from "./identify";

export function recordInstalled(workspaceId: string, agentId: string, key: string) {
  const version = latestVersion(key);
  const content = catalogContent(key, workspaceLocaleOf(workspaceId), version);
  if (!content) return;
  db().prepare("UPDATE agents SET catalog_key = ?, catalog_version = ? WHERE id = ? AND workspace_id = ?").run(key, version, agentId, workspaceId);
  db()
    .prepare(
      `INSERT INTO agent_base (agent_id, workspace_id, catalog_key, version, locale, base, identified_by, updated_at) VALUES (?,?,?,?,?,?,'installed',?)
       ON CONFLICT(agent_id) DO NOTHING`
    )
    .run(agentId, workspaceId, key, version, workspaceLocaleOf(workspaceId), JSON.stringify(pick(content)), now());
}
