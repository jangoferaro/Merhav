/**
 * 7C: an agent installed from the catalog records what it is (key, version) and the exact content it was
 * installed from (its base), so later upgrades can tell the owner's changes from the catalog's.
 */
import { db, now } from "../db";
import { catalogContent, catalogEntry, catalogRoutines, installVersion, latestVersion } from "./catalog";
import { pick } from "./merge";
import { workspaceLocaleOf } from "./identify";

export function recordInstalled(workspaceId: string, agentId: string, key: string) {
  const version = installVersion(key);
  const content = catalogContent(key, workspaceLocaleOf(workspaceId), version);
  if (!content) return;
  // Team members read the shared rules at run time (coreRules.ts); template agents never had them.
  const shared = catalogEntry(key)?.layer === "team" ? "runtime" : "inline";
  db().prepare("UPDATE agents SET catalog_key = ?, catalog_version = ?, shared_rules = ? WHERE id = ? AND workspace_id = ?").run(key, version, shared, agentId, workspaceId);
  db()
    .prepare(
      `INSERT INTO agent_base (agent_id, workspace_id, catalog_key, version, locale, base, identified_by, updated_at) VALUES (?,?,?,?,?,?,'installed',?)
       ON CONFLICT(agent_id) DO NOTHING`
    )
    .run(agentId, workspaceId, key, version, workspaceLocaleOf(workspaceId), JSON.stringify(pick(content)), now());
}

/**
 * 7D.1: routines just installed with a catalog agent record their kind ("<agent key>#<n>"), version 1 and
 * the content they came from, so later routine versions merge safely. Only an exact copy is recorded.
 */
export function recordRoutinesInstalled(workspaceId: string) {
  const locale = workspaceLocaleOf(workspaceId);
  const rows = db()
    .prepare("SELECT r.id, r.name, r.prompt, a.catalog_key AS key FROM routines r JOIN agents a ON a.id = r.agent_id WHERE r.workspace_id = ? AND r.catalog_key = '' AND a.catalog_key != ''")
    .all(workspaceId) as { id: string; name: string; prompt: string; key: string }[];
  for (const r of rows) {
    const m = catalogRoutines(r.key, locale).find((c) => c.name === r.name && c.prompt === r.prompt);
    if (!m) continue;
    db().prepare("UPDATE routines SET catalog_key = ?, catalog_version = 1, base = ? WHERE id = ?").run(m.key, JSON.stringify({ name: m.name, prompt: m.prompt, every_minutes: m.every_minutes }), r.id);
  }
}
