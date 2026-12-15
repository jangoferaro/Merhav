import { db, now } from "./db";
import { parseApprovals, type ApprovalRules } from "../shared/approvals";
import { mailConfigured } from "./mailer";
import { marketingOptedOut, sendOutboxItem, whatsappConfigured } from "./channels";
import { isPaused } from "./modules/pause";
import { recordAction } from "./actionResults";
import { UserError } from "./errors";
import { normalizePhone } from "../shared/phone";
import { workspaceLocale } from "./locale";

export function getApprovals(workspaceId: string): ApprovalRules {
  const w = db().prepare("SELECT approvals FROM workspaces WHERE id = ?").get(workspaceId) as { approvals: string } | undefined;
  return parseApprovals(w?.approvals);
}

export function saveApprovals(workspaceId: string, rules: ApprovalRules) {
  db().prepare("UPDATE workspaces SET approvals = ? WHERE id = ?").run(JSON.stringify(parseApprovals(rules)), workspaceId);
  return getApprovals(workspaceId);
}

const connected = (channel: string) => (channel === "whatsapp" ? whatsappConfigured() : mailConfigured());

/**
 * Puts a message in the outbox and, when the rule says so and the channel is connected,
 * sends it at once. A failed send stays in the outbox (status failed) for the owner.
 */
export async function queueMessage(
  workspaceId: string,
  rule: "messages" | "reminders",
  msg: { agentId?: string | null; channel: string; recipient: string; subject?: string; body: string; ref?: string }
): Promise<"queued" | "sent" | "failed"> {
  return (await queueMessageDetailed(workspaceId, rule, msg)).state;
}

/**
 * The same, with what really happened: the outbox id, and the reason when the send failed (in the
 * business's language). Every outcome is recorded (action message.send): waiting for approval, sent
 * (accepted by the provider, not yet delivered) or failed, which needs the owner.
 */
export async function queueMessageDetailed(
  workspaceId: string,
  rule: "messages" | "reminders",
  msg: { agentId?: string | null; channel: string; recipient: string; subject?: string; body: string; purpose?: "marketing" | "service"; ref?: string; hold?: boolean }
): Promise<{ state: "queued" | "sent" | "failed"; id: number; reason?: string; optedOut?: boolean }> {
  // 7D.12: a marketing message to someone who asked not to get them is not even queued.
  if (msg.purpose === "marketing" && marketingOptedOut(workspaceId, msg.recipient)) return { state: "failed", id: 0, reason: "opted out of marketing messages", optedOut: true };
  const id = Number(
    db()
      .prepare("INSERT INTO outbox (workspace_id, agent_id, channel, recipient, subject, body, ref, created_at, purpose) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(workspaceId, msg.agentId ?? null, msg.channel, msg.recipient, msg.subject ?? "", msg.body, msg.ref ?? "", now(), msg.purpose ?? "").lastInsertRowid
  );
  const proof = { outbox: String(id) };
  // Paused: what the team prepared waits for the owner, whatever the rule says.
  // hold: this one waits for the owner whatever the rule says (e.g. a second contact with the same person).
  if (msg.hold || getApprovals(workspaceId)[rule] !== "auto" || !connected(msg.channel) || isPaused(workspaceId)) {
    recordAction({ workspaceId, kind: "message.send", status: "PENDING_APPROVAL", proof, next: "waiting for the owner's approval in the outbox" });
    return { state: "queued", id };
  }
  try {
    await sendOutboxItem(workspaceId, id);
    const sid = (db().prepare("SELECT provider_id FROM outbox WHERE id = ?").get(id) as { provider_id: string }).provider_id;
    recordAction({ workspaceId, kind: "message.send", status: "SUCCESS", delivery: "accepted", proof: { ...proof, sid } });
    return { state: "sent", id };
  } catch (e) {
    const reason = (db().prepare("SELECT error FROM outbox WHERE id = ?").get(id) as { error: string } | undefined)?.error || (e as Error).message;
    const code = e instanceof UserError ? e.key : "";
    const failure = code === "err.sendDailyLimit" ? "over_budget" : /NotConfigured|verifyToSend/.test(code) ? "not_connected" : code ? "permanent" : "temporary";
    recordAction({ workspaceId, kind: "message.send", status: "FAILED", failure, reason, proof, needsHuman: true, recovery: "in the outbox as failed: the owner can fix it and send again, or discard it" });
    return { state: "failed", id, reason };
  }
}

/**
 * 7D.12: messages about something that changed (a booking cancelled or moved) are withdrawn: what still
 * waits for approval, or failed and could be resent, is discarded with the reason. Sent ones stay as they
 * were (history). Returns how many were withdrawn.
 */
export function withdrawMessages(workspaceId: string, refPrefix: string, reason: string) {
  if (!refPrefix) return 0;
  return Number(
    db()
      .prepare("UPDATE outbox SET status = 'discarded', error = ? WHERE workspace_id = ? AND substr(ref, 1, length(?)) = ? AND status IN ('pending','failed')")
      .run(reason.slice(0, 300), workspaceId, refPrefix, refPrefix).changes
  );
}

/** The outbox ref of a message about a booking at its current time (booking:<id>@<starts_at>). */
export const bookingRef = (b: { id: string; starts_at: number }) => `booking:${b.id}@${b.starts_at}`;

/**
 * 7D.12: the outbox ref of a message an agent wrote to a person on its own initiative (send_message):
 * one per person and channel, so a second contact while one still waits is caught, and a message
 * written before the person booked is withdrawn when they book.
 */
export function outreachRef(workspaceId: string, channel: string, recipient: string) {
  const who = channel === "whatsapp" ? normalizePhone(recipient.replace(/^whatsapp:/, ""), workspaceLocale(workspaceId)) : recipient.trim().toLowerCase();
  return `outreach:${channel}:${who};`;
}
