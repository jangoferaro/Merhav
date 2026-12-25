import { db, now } from "./db";
import { hasAccessSecret } from "./modules/accessSecrets";
import { parseApprovals, type ApprovalRules } from "../shared/approvals";
import { mailConfigured } from "./mailer";
import { assertStillSendable, marketingOptedOut, sendOutboxItem, whatsappConfigured } from "./channels";
import { assertCanApprove, auditApproved, currentActor, type Actor } from "./authority";
import { isPaused } from "./modules/pause";
import { recordAction } from "./actionResults";
import { UserError } from "./errors";
import { normalizePhone } from "../shared/phone";
import { workspaceLocale } from "./locale";
import { reminderAtSend, reminderSent } from "./modules/payments";
import { learnFrom, learningOn } from "./modules/corrections";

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
  msg: { agentId?: string | null; channel: string; recipient: string; subject?: string; body: string; ref?: string; purpose?: "marketing" | "service"; dedupeKey?: string }
): Promise<"queued" | "sent" | "failed" | "duplicate"> {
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
  msg: { agentId?: string | null; channel: string; recipient: string; subject?: string; body: string; purpose?: "marketing" | "service"; ref?: string; hold?: boolean; dedupeKey?: string }
): Promise<{ state: "queued" | "sent" | "failed" | "duplicate"; id: number; reason?: string; optedOut?: boolean }> {
  // 7D.12: a marketing message to someone who asked not to get them is not even queued.
  if (msg.purpose === "marketing" && marketingOptedOut(workspaceId, msg.recipient)) return { state: "failed", id: 0, reason: "opted out of marketing messages", optedOut: true };
  // 7D.13: one message per purpose (e.g. the reminder of a booking at its time), whoever drafts it: the
  // database refuses a second one while the first still counts (waiting, going out, sent, failed).
  const existing = () =>
    (db().prepare("SELECT id FROM outbox WHERE workspace_id = ? AND dedupe_key = ? AND status IN ('pending','sending','sent','failed') ORDER BY id LIMIT 1").get(workspaceId, msg.dedupeKey ?? "") as { id: number } | undefined)?.id ?? 0;
  if (msg.dedupeKey && existing()) return { state: "duplicate", id: existing() };
  let id: number;
  try {
    id = Number(
      db()
        .prepare("INSERT INTO outbox (workspace_id, agent_id, channel, recipient, subject, body, ref, created_at, purpose, dedupe_key) VALUES (?,?,?,?,?,?,?,?,?,?)")
        .run(workspaceId, msg.agentId ?? null, msg.channel, msg.recipient, msg.subject ?? "", msg.body, msg.ref ?? "", now(), msg.purpose ?? "", msg.dedupeKey ?? "").lastInsertRowid
    );
  } catch (e) {
    if (msg.dedupeKey && /UNIQUE constraint failed/.test((e as Error).message)) return { state: "duplicate", id: existing() };
    throw e;
  }
  const proof = { outbox: String(id) };
  // Paused: what the team prepared waits for the owner, whatever the rule says.
  // hold: this one waits for the owner whatever the rule says (e.g. a second contact with the same person).
  // 7D.13-S: an API key (REST or MCP, and every agent turn it started) only prepares: whatever path
  // queues the message (a payment reminder, a booking or stay notice, send_message), it waits for the owner.
  // 7D.15 release: a message to anyone that carries one of the business's entry codes goes out only if the owner sends
  // it (their own action, or approval in the outbox): never by a rule, a routine or a customer's conversation.
  const secretHeld = currentActor()?.kind !== "owner" && hasAccessSecret(workspaceId, `${msg.subject ?? ""}\n${msg.body}`);
  if (secretHeld || msg.hold || currentActor()?.kind === "api_key" || getApprovals(workspaceId)[rule] !== "auto" || !connected(msg.channel) || isPaused(workspaceId)) {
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

/** 7D.13: the one reminder of a booking at its time, whoever drafts it (the system or an agent). */
export const reminderKey = (b: { id: string; starts_at: number }) => `reminder:${b.id}@${b.starts_at}`;

/** 7D.13: the tag on an agent's own-initiative contact that is a follow-up (checking in, chasing a quote). */
export const FOLLOWUP_TAG = "followup";

/**
 * 7D.13: follow-ups written to a person who then wrote in (answered, asked something) are out of date:
 * withdrawn, not sent. Answers drafted to what they wrote are not follow-ups and stay.
 */
export function withdrawFollowups(workspaceId: string, channel: "whatsapp" | "email", contact: string, reason: string) {
  return withdrawMessages(workspaceId, outreachRef(workspaceId, channel, contact) + FOLLOWUP_TAG, reason);
}

/** 7D.13: everything the team drafted on its own to this person (follow-ups, quotes): e.g. the quote was rejected. */
export function withdrawOutreach(workspaceId: string, contact: string, reason: string) {
  let n = 0;
  if (contact.includes("@")) n += withdrawMessages(workspaceId, outreachRef(workspaceId, "email", contact), reason);
  else if (/\d{6,}/.test(contact.replace(/\D/g, ""))) n += withdrawMessages(workspaceId, outreachRef(workspaceId, "whatsapp", contact), reason);
  return n;
}

/**
 * 7D.12: the outbox ref of a message an agent wrote to a person on its own initiative (send_message):
 * one per person and channel, so a second contact while one still waits is caught, and a message
 * written before the person booked is withdrawn when they book.
 */
export function outreachRef(workspaceId: string, channel: string, recipient: string) {
  const who = channel === "whatsapp" ? normalizePhone(recipient.replace(/^whatsapp:/, ""), workspaceLocale(workspaceId)) : recipient.trim().toLowerCase();
  return `outreach:${channel}:${who};`;
}

/**
 * 7D.13: the one way a person (or an agent for a person) approves a waiting message: send it, mark it
 * sent by hand, discard it or reopen it. Only who may approve messages (authority.ts): the owner, or
 * staff with the owner's grant; never an API key or a routine. The send itself keeps every 7D.12 check
 * (opt-out, booking still standing, one send).
 */
export async function approveOutboxItem(workspaceId: string, id: number, actor: Actor | undefined, editedBody?: string) {
  assertCanApprove(workspaceId, actor, "messages", `send outbox #${id}`);
  const draft = editedBody === undefined ? undefined : (db().prepare("SELECT body, recipient FROM outbox WHERE id = ? AND workspace_id = ?").get(id, workspaceId) as { body: string; recipient: string } | undefined);
  const r = await sendOutboxItem(workspaceId, id, editedBody);
  if (draft && editedBody !== undefined && learningOn()) learnFrom(workspaceId, id, draft.body, editedBody, draft.recipient);
  auditApproved(workspaceId, actor, "messages", `sent outbox #${id}`);
  return r;
}

export function decideOutboxItem(workspaceId: string, id: number, actor: Actor | undefined, status: "pending" | "sent" | "discarded" | "failed", body?: string) {
  assertCanApprove(workspaceId, actor, "messages", `${status} outbox #${id}`);
  const item = db().prepare("SELECT * FROM outbox WHERE id = ? AND workspace_id = ?").get(id, workspaceId) as Parameters<typeof assertStillSendable>[1] | undefined;
  if (!item) return { ok: true as const };
  // Marked sent by hand (sent from the owner's own phone or mail): the same rules as a real send.
  if (status === "sent") assertStillSendable(workspaceId, item);
  // 7D.13-R2: a payment reminder marked sent by hand passes the same balance check as a real send (nothing
  // to ask for -> withdrawn; amount changed -> rewritten and held), and is recorded on the request.
  const payReminder = status === "sent" && item.status !== "sent" && (item.ref ?? "").startsWith("payreq:");
  if (payReminder && reminderAtSend(workspaceId, item.ref!)) throw new UserError("err.paymentReminderStale", undefined, 409);
  // What already went out (or is going out) stays as it was: it can't be reopened, rewritten and sent again.
  const changed = db()
    .prepare("UPDATE outbox SET status = ?, body = coalesce(?, body) WHERE id = ? AND workspace_id = ? AND coalesce(status, 'pending') NOT IN ('sent','sending')")
    .run(status, body ?? null, id, workspaceId).changes;
  if (payReminder && changed) reminderSent(workspaceId, item.ref!, "marked sent by hand");
  auditApproved(workspaceId, actor, "messages", `${status} outbox #${id}`);
  return { ok: true as const };
}
