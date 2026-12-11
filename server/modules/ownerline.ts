import crypto from "node:crypto";
import { db } from "../db";
import { UserError } from "../errors";
import { workspaceLocale, wsText } from "../locale";
import { normalizePhone } from "../../shared/phone";
import { sendWhatsApp, whatsappConfigured, whatsappSender } from "../channels";
import { listAgents, type Agent } from "./agents";

/**
 * The owner's own WhatsApp line to the team: messages from the owner's numbers go to the CEO (or the
 * main agent) as the owner, not as a customer, and the team can reach the owner there.
 */
export function ownerPhones(workspaceId: string): string[] {
  const w = db().prepare("SELECT owner_whatsapp FROM workspaces WHERE id = ?").get(workspaceId) as { owner_whatsapp: string } | undefined;
  return (w?.owner_whatsapp ?? "").split(",").filter(Boolean);
}

export function setOwnerPhones(workspaceId: string, phones: string[]) {
  const locale = workspaceLocale(workspaceId);
  const clean = [...new Set(phones.map((p) => normalizePhone(p, locale)).filter(Boolean))].slice(0, 3);
  for (const p of clean) if (!/^\+\d{7,15}$/.test(p)) throw new UserError("err.phoneNotInternational", { phone: p });
  db().prepare("UPDATE workspaces SET owner_whatsapp = ? WHERE id = ?").run(clean.join(","), workspaceId);
  return clean;
}

// ---- Whose number is it ----------------------------------------------------------------------
// Anyone can type any number in the settings, so a number in a business's list is only a claim.
// Messages from a number go to the business that owns it: the one it was verified for (the owner
// sent the business's code from that phone, which proves the account and the phone are the same
// person), or, while no business has verified it, the one business that claims it. A code always
// wins, so a business that claimed someone else's number loses it the moment the real owner sends
// their code.

const claimants = (phone: string) =>
  (db().prepare("SELECT id, owner_whatsapp FROM workspaces WHERE ',' || owner_whatsapp || ',' LIKE ? ORDER BY created_at DESC").all(`%,${phone},%`) as { id: string; owner_whatsapp: string }[])
    .filter((r) => r.owner_whatsapp.split(",").includes(phone))
    .map((r) => r.id);

/** The business whose owner this number is, or null (no claim, or several and none verified). */
export function ownerOf(phone: string): string | null {
  const n = phone.replace(/^whatsapp:/, "");
  if (!/^\+\d{7,15}$/.test(n)) return null;
  const who = claimants(n);
  const v = db().prepare("SELECT workspace_id FROM owner_phone_verified WHERE phone = ?").get(n) as { workspace_id: string } | undefined;
  if (v && who.includes(v.workspace_id)) return v.workspace_id;
  return who.length === 1 ? who[0] : null;
}

/** The code that links this business's account to the owner's phone (sent once from WhatsApp). */
export function ownerCode(workspaceId: string) {
  const row = db().prepare("SELECT code FROM owner_line_codes WHERE workspace_id = ?").get(workspaceId) as { code: string } | undefined;
  if (row) return row.code;
  const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
  db().prepare("INSERT INTO owner_line_codes (workspace_id, code, created_at) VALUES (?,?,?)").run(workspaceId, code, Date.now());
  return code;
}

/** Is the number verified for this business (not only claimed)? */
export function ownerVerified(workspaceId: string, phone: string) {
  return Boolean(db().prepare("SELECT 1 FROM owner_phone_verified WHERE phone = ? AND workspace_id = ?").get(phone, workspaceId));
}

/**
 * A message from a number: if it carries the code of a business that claims the number, the number
 * is now that business's (verified). Otherwise a sole claimant is verified by use. Returns the owner's
 * business, if any.
 */
export function ownerFromMessage(from: string, body: string): string | null {
  const n = from.replace(/^whatsapp:/, "");
  if (!/^\+\d{7,15}$/.test(n)) return null;
  const who = claimants(n);
  const codes = [...body.matchAll(/(?<!\d)(\d{6})(?!\d)/g)].map((m) => m[1]);
  for (const ws of who) {
    if (codes.includes(ownerCode(ws))) {
      db().prepare("INSERT INTO owner_phone_verified (phone, workspace_id, at) VALUES (?,?,?) ON CONFLICT(phone) DO UPDATE SET workspace_id = excluded.workspace_id, at = excluded.at").run(n, ws, Date.now());
      return ws;
    }
  }
  const ws = ownerOf(n);
  if (ws && !ownerVerified(ws, n)) {
    db().prepare("INSERT INTO owner_phone_verified (phone, workspace_id, at) VALUES (?,?,?) ON CONFLICT(phone) DO UPDATE SET workspace_id = excluded.workspace_id, at = excluded.at").run(n, ws, Date.now());
  }
  return ws;
}

/** Is this WhatsApp sender ("whatsapp:+972...") the owner of this business? */
export function isOwner(workspaceId: string, from: string) {
  return ownerOf(from) === workspaceId;
}

/** Who answers the owner: the CEO of the full team, or else the main agent. */
export function teamLead(workspaceId: string): Agent | null {
  const agents = listAgents(workspaceId);
  return agents.find((a) => a.department === "ceo" && !a.parent_id) ?? agents.find((a) => a.role === "manager") ?? null;
}

/** Tells the owner something on WhatsApp, when the line and Twilio are set up. Never throws. */
export async function notifyOwner(workspaceId: string, text: string) {
  // Only to numbers that are this business's owner (not someone else's number typed in the settings).
  const phones = ownerPhones(workspaceId).filter((p) => ownerOf(p) === workspaceId);
  if (!phones.length || !whatsappConfigured()) return false;
  let sent = false;
  for (const p of phones) {
    try {
      await sendWhatsApp(p, text.slice(0, 1500), whatsappSender(workspaceId), undefined, wsText(workspaceId, "wa.fromTeam"), true);
      sent = true;
    } catch (e) {
      console.error("owner WhatsApp failed:", (e as Error).message);
    }
  }
  return sent;
}

/**
 * The business whose owner writes from this number, for the platform's shared WhatsApp line (every
 * owner writes to the same BEESNESS number). See ownerFromMessage.
 */
export function workspaceByOwnerPhone(from: string, body = ""): string | null {
  return ownerFromMessage(from, body);
}
