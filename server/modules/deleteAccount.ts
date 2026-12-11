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
  // Spoken replies (voice/<id>.mp3) are files named by clip, not by business: found before the rows go.
  const clips = tables.includes("voice_clips") ? (d.prepare("SELECT id FROM voice_clips WHERE workspace_id = ?").all(workspaceId) as { id: string }[]).map((r) => r.id) : [];
  // The other people in this business: their accounts go too when it was their only one.
  const others = (d.prepare("SELECT user_id FROM members WHERE workspace_id = ? AND user_id <> ?").all(workspaceId, userId ?? "") as { user_id: string }[]).map((r) => r.user_id);
  // The business's own WhatsApp line (its customers' numbers and waiting replies), found before the rows go.
  const line = ((d.prepare("SELECT whatsapp_from FROM workspaces WHERE id = ?").get(workspaceId) as { whatsapp_from: string | null } | undefined)?.whatsapp_from ?? "").replace(/^whatsapp:/, "");
  tx(d, () => {
    d.exec("PRAGMA foreign_keys = OFF");
    // Tables without a workspace_id: kept through the business's conversations, or its own line.
    if (tables.includes("conversation_records")) d.prepare("DELETE FROM conversation_records WHERE conversation_id IN (SELECT id FROM conversations WHERE workspace_id = ?)").run(workspaceId);
    if (tables.includes("messages")) d.prepare("DELETE FROM messages WHERE conversation_id IN (SELECT id FROM conversations WHERE workspace_id = ?)").run(workspaceId);
    if (line) for (const t of ["wa_pending", "wa_inbound"]) if (tables.includes(t)) d.prepare(`DELETE FROM "${t}" WHERE line = ?`).run(line);
    for (const t of withWs) d.prepare(`DELETE FROM "${t}" WHERE workspace_id = ?`).run(workspaceId);
    d.prepare("DELETE FROM workspaces WHERE id = ?").run(workspaceId);
    for (const u of [userId, ...others]) {
      if (!u || d.prepare("SELECT 1 FROM members WHERE user_id = ? LIMIT 1").get(u)) continue;
      for (const t of ["sessions", "password_resets", "email_verify"]) if (tables.includes(t)) d.prepare(`DELETE FROM "${t}" WHERE user_id = ?`).run(u);
      d.prepare("DELETE FROM users WHERE id = ?").run(u);
    }
    d.exec("PRAGMA foreign_keys = ON");
  });
  fs.rmSync(path.join(ENV.dataDir, "media", workspaceId), { recursive: true, force: true });
  for (const id of clips) if (/^[\w-]+$/.test(id)) fs.rmSync(path.join(ENV.dataDir, "voice", `${id}.mp3`), { force: true });
  return { tables: withWs.length };
}
