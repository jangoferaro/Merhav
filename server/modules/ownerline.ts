import crypto from "node:crypto";
import { noteIdentity } from "./trial";
import { db } from "../db";
import { UserError } from "../errors";
import { workspaceLocale, wsText } from "../locale";
import { normalizePhone } from "../../shared/phone";
import { sendWhatsApp, whatsappConfigured, whatsappSender } from "../channels";
import { mailConfigured } from "../mailer";
import { appendMessages, findOrCreateConversation, listAgents, type Agent } from "./agents";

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
// person). An unverified claim gets nothing: no messages in, none out. A code always wins, so a
// business that claimed someone else's number loses it the moment the real owner sends their code.

const claimants = (phone: string) =>
  (db().prepare("SELECT id, owner_whatsapp FROM workspaces WHERE ',' || owner_whatsapp || ',' LIKE ? ORDER BY created_at DESC").all(`%,${phone},%`) as { id: string; owner_whatsapp: string }[])
    .filter((r) => r.owner_whatsapp.split(",").includes(phone))
    .map((r) => r.id);

/** The business whose owner this number is: only a number verified with the code counts. */
export function ownerOf(phone: string): string | null {
  const n = phone.replace(/^whatsapp:/, "");
  if (!/^\+\d{7,15}$/.test(n)) return null;
  const v = db().prepare("SELECT workspace_id FROM owner_phone_verified WHERE phone = ?").get(n) as { workspace_id: string } | undefined;
  return v && claimants(n).includes(v.workspace_id) ? v.workspace_id : null;
}

/** Is the number claimed by some business but not verified yet (so the sender should send the code)? */
export function ownerUnverified(phone: string) {
  const n = phone.replace(/^whatsapp:/, "");
  return /^\+\d{7,15}$/.test(n) && claimants(n).length > 0 && !ownerOf(n);
}

// A code lives a day and is used once: after it links a number, the next one is fresh.
const CODE_TTL = 24 * 3600e3;

/** The code that links this business's account to the owner's phone (sent once from WhatsApp). */
export function ownerCode(workspaceId: string) {
  const row = db().prepare("SELECT code, created_at FROM owner_line_codes WHERE workspace_id = ?").get(workspaceId) as { code: string; created_at: number } | undefined;
  if (row && Date.now() - row.created_at < CODE_TTL) return row.code;
  const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
  db().prepare("INSERT INTO owner_line_codes (workspace_id, code, created_at) VALUES (?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET code = excluded.code, created_at = excluded.created_at").run(workspaceId, code, Date.now());
  return code;
}

/** Is the number verified for this business (not only claimed)? */
export function ownerVerified(workspaceId: string, phone: string) {
  return Boolean(db().prepare("SELECT 1 FROM owner_phone_verified WHERE phone = ? AND workspace_id = ?").get(phone.replace(/^whatsapp:/, ""), workspaceId));
}

/**
 * A message from a number: if it carries "🔑<code>" of a business that claims the number, the number
 * is now that business's (verified) and the code is spent. On a business's own line (lineWs) only
 * that business's code counts. Returns the owner's business, if any.
 */
export function ownerFromMessage(from: string, body: string, lineWs?: string): string | null {
  const n = from.replace(/^whatsapp:/, "");
  if (!/^\+\d{7,15}$/.test(n)) return null;
  const codes = [...body.matchAll(/🔑\s*(\d{6})(?!\d)/gu)].map((m) => m[1]);
  if (codes.length) {
    for (const ws of claimants(n).filter((w) => !lineWs || w === lineWs)) {
      const row = db().prepare("SELECT code, created_at FROM owner_line_codes WHERE workspace_id = ?").get(ws) as { code: string; created_at: number } | undefined;
      if (row && Date.now() - row.created_at < CODE_TTL && codes.includes(row.code)) {
        db().prepare("INSERT INTO owner_phone_verified (phone, workspace_id, at) VALUES (?,?,?) ON CONFLICT(phone) DO UPDATE SET workspace_id = excluded.workspace_id, at = excluded.at").run(n, ws, Date.now());
        db().prepare("DELETE FROM owner_line_codes WHERE workspace_id = ?").run(ws);
        noteIdentity(ws, "phone", n);
        return ws;
      }
    }
  }
  return ownerOf(n);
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

export const ownerEmail = (ws: string) =>
  (db().prepare("SELECT u.email FROM users u JOIN members m ON m.user_id = u.id WHERE m.workspace_id = ? AND m.role = 'owner' LIMIT 1").get(ws) as { email: string } | undefined)?.email ?? "";
/** Where a notice of ours reaches the owner: a WhatsApp number this business has verified (a typed number may be someone else's), else the account's e-mail; "" when neither is set up. */
export function ownerChannel(ws: string): "wa" | "mail" | "" {
  if (whatsappConfigured() && ownerPhones(ws).some((p) => ownerOf(p) === ws)) return "wa";
  if (mailConfigured() && ownerEmail(ws)) return "mail";
  return "";
}
/**
 * A message in the team's own words to the owner on WhatsApp, kept in their conversation, so that a short answer
 * ("yes") has its context and is acted on. Nothing in it may come from customers or other people: a notice with their
 * words is kept with OUTSIDE_NOTICE. False when it did not go out.
 */
export async function writeToOwner(ws: string, key: string, text: string, opts: { recorded?: boolean } = {}) {
  if (ownerChannel(ws) !== "wa" || !(await notifyOwner(ws, text, opts))) return false;
  const lead = teamLead(ws), phone = ownerPhones(ws).find((p) => ownerOf(p) === ws);
  if (lead && phone)
    appendMessages(findOrCreateConversation(ws, lead.id, "agent", "owner_whatsapp", `whatsapp:${phone}`, wsText(ws, "ownerLine.title")), [
      { role: "user", content: wsText(ws, "nudge.trigger", { key }) },
      { role: "assistant", content: [{ type: "text", text }] },
    ]);
  return true;
}

/** Tells the owner something on WhatsApp, when the line and Twilio are set up. Never throws. */
export async function notifyOwner(workspaceId: string, text: string, opts: { recorded?: boolean } = {}) {
  // Only to numbers verified with the code for this business (not someone else's number typed in the settings).
  const phones = ownerPhones(workspaceId).filter((p) => ownerOf(p) === workspaceId);
  const sent = phones.length && whatsappConfigured() ? await sendToOwner(workspaceId, phones, text) : false;
  // 7B F23: a notice that reached no one is never just dropped. Recorded once per notice and day, without
  // its text (it can hold a customer's details); callers that record their own say so.
  if (!sent && !opts.recorded) {
    try {
      const { recordAction } = await import("../actionResults");
      const day = new Date().toISOString().slice(0, 10);
      const h = crypto.createHash("sha256").update(text).digest("hex").slice(0, 12);
      recordAction({ workspaceId, kind: "owner.notice", status: "FAILED", failure: "not_connected", reason: phones.length ? "a notice to the owner was not taken by WhatsApp" : "a notice to the owner reached no one: no verified WhatsApp number", recovery: "link or check the owner's WhatsApp number in Settings; the same information is on the dashboard", needsHuman: true, idemKey: `notice:${day}:${h}` });
    } catch (e) {
      console.error("owner notice record:", (e as Error).message);
    }
  }
  return sent;
}

async function sendToOwner(workspaceId: string, phones: string[], text: string) {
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
