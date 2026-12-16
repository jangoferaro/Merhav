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

/** Puts a conversation in the hands of the team and tells the owners. */
export async function handOff(workspaceId: string, conversationId: string, summary: string, reason: string, by: string) {
  db()
    .prepare("UPDATE conversations SET mode = 'human', handoff_summary = ?, handoff_at = ? WHERE id = ? AND workspace_id = ?")
    .run(`${reason}\n${summary}`.trim().slice(0, 2000), now(), conversationId, workspaceId);
  logActivity(workspaceId, "handoff", wsText(workspaceId, "activity.handoff", { by, reason: reason.slice(0, 200) }), { conversationId });
  // The owners are told, a fair number of times an hour (a flood of new visitors can't fill their inbox),
  // and the words, steered by whoever wrote in, carry no links in our own mail and messages.
  if (!rateLimit(`handoff-notice:${workspaceId}`, 20, 3600e3)) return;
  reason = noLinks(reason, 300);
  summary = noLinks(summary, 2000);
  if (mailConfigured()) {
    const owners = db()
      .prepare("SELECT u.email FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner'")
      .all(workspaceId) as { email: string }[];
    const link = `${linkBase("")}/inbox/${conversationId}`;
    for (const o of owners) {
      await sendMail({
        to: o.email,
        subject: wsText(workspaceId, "mail.handoffSubject"),
        text: wsText(workspaceId, "mail.handoffBody", { reason, summary, link }),
      }).catch(() => false);
    }
  }
  // And on the owner's WhatsApp line, when they set one up: a short note with the link.
  const { notifyOwner } = await import("./ownerline");
  await notifyOwner(workspaceId, wsText(workspaceId, "owner.handoffNote", { reason: reason.slice(0, 200), link: `${linkBase("")}/inbox/${conversationId}` }));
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
      await handOff(workspaceId, conversationId, input.summary, input.reason, agentName);
      return "Handed off. Tell the customer, in one short sentence in their language, that a person from the team will continue here soon.";
    },
  } as unknown as ToolImpl;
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
  return { delivered };
}

export function setMode(workspaceId: string, conversationId: string, mode: ConversationMode) {
  const c = getConversation(workspaceId, conversationId);
  if (!c) throw new UserError("err.conversationNotFound", undefined, 404);
  db().prepare("UPDATE conversations SET mode = ? WHERE id = ?").run(mode, conversationId);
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
