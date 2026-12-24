import { rateLimit } from "../auth";
import { noLinks } from "../../shared/noLinks";
import { z } from "zod";
import { db, now, logActivity } from "../db";
import { wsText } from "../locale";
import { UserError } from "../errors";
import type { ToolImpl, MessageParam } from "../llm";
import { sendMail, mailConfigured, linkBase } from "../mailer";
import { sendWhatsApp, whatsappConfigured, sendOutboxItem } from "../channels";
import { normalizePhone } from "../../shared/phone";
import { workspaceLocale } from "../locale";
import { appendMessages } from "./agents";
import { isPaused } from "./pause";

export type ConversationMode = "ai" | "human" | "closed";

type ConvRow = {
  id: string;
  workspace_id: string;
  agent_id: string | null;
  channel: string;
  external_id: string;
  title: string;
  mode: ConversationMode;
  handoff_summary: string;
  handoff_at: number | null;
  updated_at: number;
};

export function getConversation(workspaceId: string, id: string): ConvRow | null {
  return (db().prepare("SELECT * FROM conversations WHERE id = ? AND workspace_id = ?").get(id, workspaceId) as ConvRow | undefined) ?? null;
}

/** A conversation with a customer (what the inbox shows and the team may answer); never the owner's own chats. */
export function getCustomerConversation(workspaceId: string, id: string): ConvRow | null {
  return (
    (db()
      .prepare("SELECT * FROM conversations WHERE id = ? AND workspace_id = ? AND kind = 'agent' AND channel IN ('widget','whatsapp','email','phone') AND owner_private = 0")
      .get(id, workspaceId) as ConvRow | undefined) ?? null
  );
}

/** How a conversation is handled now; while the business is paused, every one is in the team's hands. */
export const conversationMode = (id: string): ConversationMode => {
  const r = db().prepare("SELECT c.mode, w.paused_at FROM conversations c JOIN workspaces w ON w.id = c.workspace_id WHERE c.id = ?").get(id) as { mode: ConversationMode; paused_at: number | null } | undefined;
  if (!r) return "ai";
  return r.mode === "ai" && r.paused_at !== null ? "human" : r.mode;
};

/**
 * Puts a conversation in the hands of the team and tells the owners. Returns whether anyone was
 * reached (an e-mail the provider took, or a WhatsApp that went out). Either way the open request
 * is recorded (handoff.notify): when nobody was reached it needs a person and is retried later.
 */
export async function handOff(workspaceId: string, conversationId: string, summary: string, reason: string, by: string) {
  // 7D.12: the same open case handed off again (the customer insists, the tool is called twice) is one
  // case: the summary is updated, but no second record and no second notice to the owner.
  const { ensureActionTable } = await import("../actionResults");
  ensureActionTable();
  const prev = db().prepare("SELECT mode, handoff_at FROM conversations WHERE id = ? AND workspace_id = ?").get(conversationId, workspaceId) as { mode: string; handoff_at: number | null } | undefined;
  const open =
    prev?.mode === "human" && prev.handoff_at
      ? (db()
          .prepare("SELECT status, proof FROM action_results WHERE workspace_id = ? AND kind = 'handoff.notify' AND json_extract(proof, '$.conversation') = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 1")
          .get(workspaceId, conversationId, prev.handoff_at) as { status: string; proof: string } | undefined)
      : undefined;
  if (open) {
    db().prepare("UPDATE conversations SET handoff_summary = ? WHERE id = ? AND workspace_id = ?").run(`${reason}\n${summary}`.trim().slice(0, 2000), conversationId, workspaceId);
    const via = (JSON.parse(open.proof) as { via?: string }).via;
    return { reached: open.status === "SUCCESS", channels: via ? via.split("+") : [], again: true };
  }
  db()
    .prepare("UPDATE conversations SET mode = 'human', handoff_summary = ?, handoff_at = ? WHERE id = ? AND workspace_id = ?")
    .run(`${reason}\n${summary}`.trim().slice(0, 2000), now(), conversationId, workspaceId);
  logActivity(workspaceId, "handoff", wsText(workspaceId, "activity.handoff", { by, reason: reason.slice(0, 200) }), { conversationId });
  // The owners are told, a fair number of times an hour (a flood of new visitors can't fill their inbox),
  // and the words, steered by whoever wrote in, carry no links in our own mail and messages.
  const limited = !rateLimit(`handoff-notice:${workspaceId}`, 20, 3600e3);
  const channels = limited ? [] : await noticeOwners(workspaceId, conversationId, noLinks(reason, 300), noLinks(summary, 2000));
  const { recordAction } = await import("../actionResults");
  const proof = { conversation: conversationId };
  if (channels.length) recordAction({ workspaceId, kind: "handoff.notify", status: "SUCCESS", delivery: "accepted", proof: { ...proof, via: channels.join("+") } });
  else
    recordAction({
      workspaceId, kind: "handoff.notify", status: "FAILED", failure: limited ? "over_budget" : "not_connected", proof, needsHuman: true,
      reason: limited ? "too many handoff notices this hour" : "no e-mail or WhatsApp reached the owner",
      recovery: "the conversation waits in the inbox (needs a person); the notice is retried", next: "retry the notice",
    });
  return { reached: channels.length > 0, channels };
}

/** E-mail to every owner, and a note on the owner's WhatsApp. Returns the channels that went out. */
async function noticeOwners(workspaceId: string, conversationId: string, reason: string, summary: string) {
  const channels: string[] = [];
  const link = `${linkBase("")}/inbox/${conversationId}`;
  if (mailConfigured()) {
    const owners = db()
      .prepare("SELECT u.email FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner'")
      .all(workspaceId) as { email: string }[];
    let mailed = false;
    for (const o of owners) {
      const ok = await sendMail({ to: o.email, subject: wsText(workspaceId, "mail.handoffSubject"), text: wsText(workspaceId, "mail.handoffBody", { reason, summary, link }) }).catch(() => false);
      mailed ||= !!ok;
    }
    if (mailed) channels.push("email");
  }
  // And on the owner's WhatsApp line, when they set one up: a short note with the link.
  const { notifyOwner } = await import("./ownerline");
  if (await notifyOwner(workspaceId, wsText(workspaceId, "owner.handoffNote", { reason: reason.slice(0, 200), link }), { recorded: true })) channels.push("whatsapp");
  return channels;
}

/**
 * Scheduler: handoff notices that reached nobody are tried again, every 10 minutes for a day, while
 * the conversation still waits for a person. Each one succeeds at most once (no repeated notices).
 */
export async function retryHandoffNotices(at = now()) {
  const { ensureActionTable, updateAction } = await import("../actionResults");
  ensureActionTable();
  const rows = db()
    // 7D.12: a case a person already took (answered, closed or given back to the AI) is not notified again.
    .prepare("SELECT id, workspace_id, proof FROM action_results WHERE kind = 'handoff.notify' AND status = 'FAILED' AND needs_human = 1 AND created_at > ? AND updated_at < ? ORDER BY created_at LIMIT 20")
    .all(at - 864e5, at - 10 * 60e3 + 1) as { id: string; workspace_id: string; proof: string }[];
  let n = 0;
  for (const r of rows) {
    const conv = JSON.parse(r.proof).conversation as string;
    const c = db().prepare("SELECT mode, handoff_summary FROM conversations WHERE id = ? AND workspace_id = ?").get(conv, r.workspace_id) as { mode: string; handoff_summary: string } | undefined;
    if (!c || c.mode !== "human") continue; // already taken care of
    const [reason, ...rest] = c.handoff_summary.split("\n");
    const channels = await noticeOwners(r.workspace_id, conv, reason ?? "", rest.join("\n"));
    if (channels.length) {
      updateAction(r.id, r.workspace_id, { status: "SUCCESS", delivery: "accepted", proof: { via: channels.join("+") }, needsHuman: false, next: "" });
      n++;
    } else updateAction(r.id, r.workspace_id, { at });
  }
  return n;
}

/** The tool customer-facing agents get: pass the conversation to a person, with a summary. */
export function handoffTool(workspaceId: string, conversationId: string, agentName: string): ToolImpl {
  const schema = z.object({ reason: z.string().min(1).max(300), summary: z.string().min(1).max(2000) });
  return {
    name: "handoff_to_human",
    description:
      "Pass this conversation to a person from the business. Use it when the customer asks for a person, is upset or complaining, the matter involves money, refunds, disputes, legal or medical questions, or anything you cannot answer from your tools or promise yourself. After calling it, tell the customer briefly that a team member will continue here soon, and stop.",
    schema,
    inputSchema: {
      type: "object",
      properties: {
        reason: { type: "string", description: "one line: why a person is needed" },
        summary: { type: "string", description: "what the customer wants and what was already said, so the team member doesn't have to ask again; include name and contact details if given" },
      },
      required: ["reason", "summary"],
    },
    run: async (input: z.infer<typeof schema>) => {
      const r = await handOff(workspaceId, conversationId, input.summary, input.reason, agentName);
      // 7D.17 N2: say only what is known. A notice that went out is not a person who read it; a notice that
      // failed is not "nobody saw it" (the case is in the team's inbox). And never ask for contact details the
      // channel already gives (WhatsApp number, e-mail address, caller's number).
      const known = knownContact(workspaceId, conversationId);
      if (r.reached)
        return `Handed off: the request is saved in the team's inbox and the owner was notified (${r.channels.join(" and ")}). A notice that went out does not mean a person has read it yet. Tell the customer, in one short sentence in their language, that a person from the team will continue here soon.`;
      // Nobody could be told right now: the request is saved and retried, but no promise of when.
      return `Handed off, but could not reach the owner right now (no e-mail or WhatsApp got through). The request is saved in the team's inbox, where the team sees it when they open the app, and the notice will be retried. It is not known whether anyone has seen it yet: do not say that nobody saw it, or that someone did. Tell the customer honestly, in one or two short sentences in their language, that their request is saved for the team; do not promise when someone will answer or call back. ${
        known ? `The customer's ${known} is already known from this conversation: do not ask for it.` : "If they have not given a phone number or e-mail, ask for one."
      }`;
    },
  } as unknown as ToolImpl;
}

/** The contact the conversation's own channel gives (so the agent never asks the customer for it again). */
function knownContact(workspaceId: string, conversationId: string): string {
  const c = db().prepare("SELECT channel, external_id, contact FROM conversations WHERE id = ? AND workspace_id = ?").get(conversationId, workspaceId) as
    | { channel: string; external_id: string; contact: string }
    | undefined;
  if (!c) return "";
  if (c.channel === "whatsapp" && /\d{6,}/.test(c.external_id)) return "WhatsApp number";
  if (c.channel === "email" && c.external_id.includes("@")) return "e-mail address";
  if (c.channel === "phone" && /\d{6,}/.test(c.contact)) return "phone number";
  return "";
}

/**
 * 7D.17 N2: a person of the team opened a handed-off conversation in the inbox (the app, or the link in the
 * notice, which leads there). That is the only evidence the product has that a case was seen. An automation
 * with an API key reading it is not a person and is not recorded.
 */
export function markHandoffSeen(workspaceId: string, conversationId: string, via: "session" | "api_key" | string, at = now()) {
  if (via === "api_key") return;
  db()
    .prepare("UPDATE conversations SET handoff_seen_at = ? WHERE id = ? AND workspace_id = ? AND handoff_at IS NOT NULL AND (handoff_seen_at IS NULL OR handoff_seen_at < handoff_at)")
    .run(at, conversationId, workspaceId);
}

/**
 * 7D.17 N2: what the product can prove about one hand-off, state by state (the owner's six states: request
 * saved, notice sent, notice failed, seen, in handling, customer answered). A state with no evidence is
 * "unknown" (or "none_recorded"), never inferred either way: a failed notice does not mean nobody saw it,
 * a sent notice does not mean someone read it, and no reply here does not mean the customer got no answer
 * (the team may have called them).
 */
export type HandoffRecord = {
  request_saved: "yes";
  owner_notice: "sent" | "failed" | "no_record";
  owner_notice_via?: string;
  owner_notice_retry?: "retrying" | "stopped";
  seen_by_team: "yes" | "unknown";
  in_handling: "yes" | "unknown";
  handled_by?: "team_replied" | "closed_by_team" | "given_back_to_ai";
  customer_answer: "sent" | "waiting_to_send" | "send_failed" | "in_chat" | "stored_only" | "unknown" | "none_recorded";
};

export function handoffRecord(workspaceId: string, conversationId: string): HandoffRecord | null {
  const c = db()
    .prepare("SELECT channel, external_id, mode, handoff_at, handoff_seen_at FROM conversations WHERE id = ? AND workspace_id = ?")
    .get(conversationId, workspaceId) as { channel: string; external_id: string; mode: string; handoff_at: number | null; handoff_seen_at: number | null } | undefined;
  if (!c?.handoff_at) return null;
  let notice: { status: string; proof: string; needs_human: number; created_at: number } | undefined;
  try {
    notice = db()
      .prepare("SELECT status, proof, needs_human, created_at FROM action_results WHERE workspace_id = ? AND kind = 'handoff.notify' AND json_extract(proof, '$.conversation') = ? ORDER BY created_at DESC LIMIT 1")
      .get(workspaceId, conversationId) as typeof notice;
  } catch {
    notice = undefined; // no action log yet
  }
  const rec: HandoffRecord = { request_saved: "yes", owner_notice: !notice ? "no_record" : notice.status === "SUCCESS" ? "sent" : "failed", seen_by_team: "unknown", in_handling: "unknown", customer_answer: "none_recorded" };
  if (notice?.status === "SUCCESS") {
    const via = (JSON.parse(notice.proof || "{}") as { via?: string }).via;
    if (via) rec.owner_notice_via = via;
  } else if (notice) rec.owner_notice_retry = notice.needs_human && notice.created_at > now() - 864e5 ? "retrying" : "stopped";
  if (c.handoff_seen_at && c.handoff_seen_at >= c.handoff_at) rec.seen_by_team = "yes";
  // A team member's message in this conversation since the hand-off (teamReply writes the author).
  const reply = db()
    .prepare("SELECT content, created_at FROM messages WHERE conversation_id = ? AND role = 'assistant' AND author != '' AND created_at >= ? ORDER BY id DESC LIMIT 1")
    .get(conversationId, c.handoff_at) as { content: string; created_at: number } | undefined;
  if (reply) {
    rec.in_handling = "yes";
    rec.handled_by = "team_replied";
    if (c.channel === "widget") rec.customer_answer = "in_chat";
    else if (c.channel === "whatsapp" || c.channel === "email") {
      const recipient = c.channel === "whatsapp" ? c.external_id.replace(/^whatsapp:/, "") : c.external_id;
      const out = db()
        .prepare("SELECT status FROM outbox WHERE workspace_id = ? AND channel = ? AND recipient = ? AND body = ? AND created_at >= ? ORDER BY id DESC LIMIT 1")
        .get(workspaceId, c.channel, recipient, textOf(JSON.parse(reply.content)).trim(), c.handoff_at) as { status: string } | undefined;
      rec.customer_answer = !out ? "unknown" : out.status === "sent" ? "sent" : out.status === "failed" || out.status === "discarded" ? "send_failed" : "waiting_to_send";
    } else rec.customer_answer = "stored_only";
  } else if (c.mode === "closed" || c.mode === "ai") {
    // Only a person in the inbox changes the mode of a handed-off conversation (setMode).
    rec.in_handling = "yes";
    rec.handled_by = c.mode === "closed" ? "closed_by_team" : "given_back_to_ai";
  }
  return rec;
}

/** A customer message that arrives while a person is handling the conversation: stored, not answered by the AI. */
export function storeWhileHuman(workspaceId: string, conversationId: string, text: string) {
  appendMessages(conversationId, [{ role: "user", content: text }]);
  logActivity(workspaceId, "handoff", wsText(workspaceId, "activity.customerWaiting"), { conversationId });
  // Paused: nobody else will answer, so the owner hears of it (once per conversation in a while).
  if (isPaused(workspaceId) && rateLimit(`paused-notice:${conversationId}`, 1, 30 * 60e3) && rateLimit(`paused-notice-ws:${workspaceId}`, 10, 3600e3)) {
    void import("./ownerline").then(({ notifyOwner }) => notifyOwner(workspaceId, wsText(workspaceId, "pause.customerWrote", { link: `${linkBase("")}/inbox/${conversationId}` }))).catch(() => undefined);
  }
}

/** A reply written by a team member: stored as the team's message and delivered on the conversation's channel. */
export async function teamReply(workspaceId: string, conversationId: string, text: string, author: string) {
  const c = getConversation(workspaceId, conversationId);
  if (!c) throw new UserError("err.conversationNotFound", undefined, 404);
  const body = text.trim();
  const msg: MessageParam = { role: "assistant", content: [{ type: "text", text: body }] };
  db()
    .prepare("INSERT INTO messages (conversation_id, role, content, author, created_at) VALUES (?,?,?,?,?)")
    .run(conversationId, msg.role, JSON.stringify(msg.content), author || "team", now());
  db().prepare("UPDATE conversations SET updated_at = ?, mode = CASE WHEN mode = 'ai' THEN 'human' ELSE mode END WHERE id = ?").run(now(), conversationId);

  // Widget: the visitor's page picks the message up. WhatsApp and e-mail: send it (or queue it).
  let delivered: "stored" | "sent" | "queued" = "stored";
  if (c.channel === "whatsapp" || c.channel === "email") {
    const recipient = c.channel === "whatsapp" ? c.external_id.replace(/^whatsapp:/, "") : c.external_id;
    const id = Number(
      db()
        .prepare("INSERT INTO outbox (workspace_id, agent_id, channel, recipient, subject, body, created_at) VALUES (?,?,?,?,?,?,?)")
        .run(workspaceId, c.agent_id, c.channel, recipient, c.channel === "email" ? `Re: ${c.title}` : "", body, now()).lastInsertRowid
    );
    delivered = "queued";
    const canSend = c.channel === "whatsapp" ? whatsappConfigured() && normalizePhone(recipient, workspaceLocale(workspaceId)).startsWith("+") : mailConfigured();
    if (canSend) {
      // The owner wrote it, so it goes out now; a failure leaves it in the outbox with the reason.
      try {
        await sendOutboxItem(workspaceId, id);
        delivered = "sent";
      } catch {
        delivered = "queued";
      }
    }
  }
  await settleHandoff(workspaceId, conversationId, `a team member (${(author || "team").slice(0, 40)}) answered in the inbox: the case is taken`);
  return { delivered };
}

/**
 * 7D.12: a handoff notice that never got through stops being "waiting for a person" once a person took
 * the case (answered it, closed it, or gave it back to the AI). Its status stays FAILED: the notice itself
 * never reached anyone, and that is not rewritten as sent.
 */
async function settleHandoff(workspaceId: string, conversationId: string, how: string) {
  const { ensureActionTable, updateAction } = await import("../actionResults");
  ensureActionTable();
  const rows = db()
    .prepare("SELECT id FROM action_results WHERE workspace_id = ? AND kind = 'handoff.notify' AND status = 'FAILED' AND needs_human = 1 AND json_extract(proof, '$.conversation') = ?")
    .all(workspaceId, conversationId) as { id: string }[];
  for (const r of rows) updateAction(r.id, workspaceId, { needsHuman: false, next: "", recovery: how });
}

export function setMode(workspaceId: string, conversationId: string, mode: ConversationMode) {
  const c = getConversation(workspaceId, conversationId);
  if (!c) throw new UserError("err.conversationNotFound", undefined, 404);
  db().prepare("UPDATE conversations SET mode = ? WHERE id = ?").run(mode, conversationId);
  if (mode !== "human") void settleHandoff(workspaceId, conversationId, mode === "closed" ? "the case was closed by the team" : "the conversation was given back to the AI");
}

/** Chat bubbles for the inbox: customer, AI and team messages, with tool calls hidden. */
export function inboxThread(conversationId: string) {
  const rows = db().prepare("SELECT role, content, author, created_at FROM messages WHERE conversation_id = ? ORDER BY id").all(conversationId) as {
    role: "user" | "assistant";
    content: string;
    author: string;
    created_at: number;
  }[];
  const out: { from: "customer" | "ai" | "team"; text: string; at: number }[] = [];
  for (const r of rows) {
    const text = textOf(JSON.parse(r.content));
    if (!text.trim()) continue;
    const from = r.role === "user" ? "customer" : r.author ? "team" : "ai";
    const last = out[out.length - 1];
    if (last && last.from === from && from === "ai") last.text += text;
    else out.push({ from, text, at: r.created_at });
  }
  return out;
}

/** Conversations with customers, those waiting for a person first. */
export function listInbox(workspaceId: string, filter: "human" | "all") {
  const rows = db()
    .prepare(
      `SELECT c.id, c.channel, c.external_id, c.title, c.mode, c.handoff_summary, c.handoff_at, c.updated_at, a.name AS agent_name
       FROM conversations c LEFT JOIN agents a ON a.id = c.agent_id
       WHERE c.workspace_id = ? AND c.kind = 'agent' AND c.channel IN ('widget','whatsapp','email','phone')
       ${filter === "human" ? "AND c.mode = 'human'" : ""}
       ORDER BY (c.mode = 'human') DESC, c.updated_at DESC LIMIT 200`
    )
    .all(workspaceId) as (Omit<ConvRow, "workspace_id" | "agent_id"> & { agent_name: string | null })[];
  return rows.map((r) => {
    const last = db().prepare("SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 1").get(r.id) as
      | { role: string; content: string }
      | undefined;
    let preview = "";
    if (last) {
      preview = textOf(JSON.parse(last.content)).slice(0, 140);
    }
    return { ...r, preview, waiting: r.mode === "human" && last?.role === "user" };
  });
}

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((b: { type?: string; text?: string }) => (b?.type === "text" ? b.text ?? "" : "")).join("");
}
