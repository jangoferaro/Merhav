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
  // Everything kept in files, by business: uploads, the visual engine's pictures, the pictures of its web page.
  if (/^[\w-]+$/.test(workspaceId)) for (const kept of ["media", "visual", "pages"]) fs.rmSync(path.join(ENV.dataDir, kept, workspaceId), { recursive: true, force: true });
  for (const id of clips) if (/^[\w-]+$/.test(id)) fs.rmSync(path.join(ENV.dataDir, "voice", `${id}.mp3`), { force: true });
  return { tables: withWs.length };
}

/**
 * Closes a business for good: charges stop first (if the payment provider can't be reached this throws
 * and nothing is deleted), then what costs money or holds the owner's likeness at providers goes (the
 * phone number, voice clone, twin, Google access, own domain), then every row and file.
 */
export async function closeBusiness(ws: string, userId: string | null) {
  await (await import("../routes/billing")).stopAllCharges(ws);
  const gone = (what: string) => (e: unknown) => console.error(`delete ${what}:`, (e as Error).message);
  await (await import("./phoneNumbers")).deactivatePhone(ws).catch(gone("phone number"));
  await (await import("./voiceClone")).deleteClone(ws).catch(gone("voice clone"));
  await (await import("./twin")).deleteTwin(ws).catch(gone("twin"));
  try {
    (await import("./google")).disconnectGoogle(ws);
  } catch (e) {
    gone("google")(e);
  }
  // Left attached, whoever claims the domain next would be served on it with a working certificate.
  await (await import("./domains")).removeDomain(ws).catch(gone("domain"));
  deleteWorkspace(ws, userId);
}

/** Our own test addresses: example.com is reserved (RFC 2606), no real person has one. */
const TEST = "%@example.com";

/** Businesses whose every member signed up with a test address. */
export function testBusinesses() {
  return db()
    .prepare(
      `SELECT w.id, w.name, w.primary_owner FROM workspaces w
       WHERE EXISTS (SELECT 1 FROM members m WHERE m.workspace_id = w.id)
         AND NOT EXISTS (SELECT 1 FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = w.id AND lower(u.email) NOT LIKE ?)`
    )
    .all(TEST) as { id: string; name: string; primary_owner: string }[];
}

/** Deletes the test businesses and any test user left with no business. */
export async function deleteTestAccounts() {
  const deleted: string[] = [];
  const failed: string[] = [];
  for (const b of testBusinesses()) {
    try {
      await closeBusiness(b.id, b.primary_owner || null);
      deleted.push(b.name);
    } catch (e) {
      console.error("delete test business:", b.name, (e as Error).message);
      failed.push(b.name);
    }
  }
  const users = db().prepare("DELETE FROM users WHERE lower(email) LIKE ? AND NOT EXISTS (SELECT 1 FROM members m WHERE m.user_id = users.id)").run(TEST).changes;
  console.log(`[admin] test accounts deleted: ${deleted.length} businesses, ${users} lone users, ${failed.length} failed`);
  return { deleted, failed, users: Number(users) };
}
