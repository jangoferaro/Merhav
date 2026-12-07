import fs from "node:fs";
import path from "node:path";
import { db, tx } from "../db";
import { ENV } from "../env";

/**
 * Deletes a business and everything in it (privacy law: the right to erasure): every row of every
 * table that has a workspace_id, the business itself, its uploaded files, and the owner's user account
 * when it belongs to no other business. Backups roll off within a week.
 */
export function deleteWorkspace(workspaceId: string, userId: string | null) {
  const d = db();
  const tables = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
  const withWs = tables.filter((t) => (d.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).some((c) => c.name === "workspace_id"));
  tx(d, () => {
    d.exec("PRAGMA foreign_keys = OFF");
    for (const t of withWs) d.prepare(`DELETE FROM "${t}" WHERE workspace_id = ?`).run(workspaceId);
    d.prepare("DELETE FROM workspaces WHERE id = ?").run(workspaceId);
    if (userId && !d.prepare("SELECT 1 FROM members WHERE user_id = ? LIMIT 1").get(userId)) {
      if (tables.includes("sessions")) d.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
      d.prepare("DELETE FROM users WHERE id = ?").run(userId);
    }
    d.exec("PRAGMA foreign_keys = ON");
  });
  fs.rmSync(path.join(ENV.dataDir, "media", workspaceId), { recursive: true, force: true });
  return { tables: withWs.length };
}
