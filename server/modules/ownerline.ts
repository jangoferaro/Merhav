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

/** Is this WhatsApp sender ("whatsapp:+972...") one of the owner's numbers? */
export function isOwner(workspaceId: string, from: string) {
  const n = from.replace(/^whatsapp:/, "");
  return ownerPhones(workspaceId).includes(n);
}

/** Who answers the owner: the CEO of the full team, or else the main agent. */
export function teamLead(workspaceId: string): Agent | null {
  const agents = listAgents(workspaceId);
  return agents.find((a) => a.department === "ceo" && !a.parent_id) ?? agents.find((a) => a.role === "manager") ?? null;
}

/** Tells the owner something on WhatsApp, when the line and Twilio are set up. Never throws. */
export async function notifyOwner(workspaceId: string, text: string) {
  const phones = ownerPhones(workspaceId);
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
 * owner writes to the same BEESNESS number). With several businesses, the most recently active one.
 */
export function workspaceByOwnerPhone(from: string): string | null {
  const n = from.replace(/^whatsapp:/, "");
  if (!/^\+\d{7,15}$/.test(n)) return null;
  const rows = db()
    .prepare("SELECT id, owner_whatsapp FROM workspaces WHERE ',' || owner_whatsapp || ',' LIKE ? ORDER BY created_at DESC")
    .all(`%,${n},%`) as { id: string; owner_whatsapp: string }[];
  return rows.find((r) => r.owner_whatsapp.split(",").includes(n))?.id ?? null;
}
