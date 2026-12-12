import { db, now } from "./db";
import { parseApprovals, type ApprovalRules } from "../shared/approvals";
import { mailConfigured } from "./mailer";
import { sendOutboxItem, whatsappConfigured } from "./channels";
import { isPaused } from "./modules/pause";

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
  msg: { agentId?: string | null; channel: string; recipient: string; subject?: string; body: string }
): Promise<"queued" | "sent" | "failed"> {
  const id = Number(
    db()
      .prepare("INSERT INTO outbox (workspace_id, agent_id, channel, recipient, subject, body, created_at) VALUES (?,?,?,?,?,?,?)")
      .run(workspaceId, msg.agentId ?? null, msg.channel, msg.recipient, msg.subject ?? "", msg.body, now()).lastInsertRowid
  );
  // Paused: what the team prepared waits for the owner, whatever the rule says.
  if (getApprovals(workspaceId)[rule] !== "auto" || !connected(msg.channel) || isPaused(workspaceId)) return "queued";
  try {
    await sendOutboxItem(workspaceId, id);
    return "sent";
  } catch {
    return "failed";
  }
}
