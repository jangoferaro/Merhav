/**
 * Agents upgrade (AGENT_CRAFT on): the CEO keeps the whole team in view. The owner can talk to any member directly in
 * the platform; this read-only tool shows the CEO, from the records (never a model's text), what happened across the
 * team lately: the owner's direct conversations with members, the hand-offs between them, actions that failed or need
 * a person, and drafts waiting for the owner's approval. Names, counts and summaries only: no customer's words.
 */
import { z } from "zod";
import { db, now } from "../../db";
import type { ToolImpl } from "../../llm";

const OWNER_CHANNELS = ["web", "owner_whatsapp", "owner_meeting"];
const HOUR = 60 * 60 * 1000;

type Named = { id: string; name: string };

export function teamOverview(workspaceId: string, ceoId: string, hours = 72): string {
  const since = now() - hours * HOUR;
  const d = db();
  const agents = new Map((d.prepare("SELECT id, name FROM agents WHERE workspace_id = ?").all(workspaceId) as Named[]).map((a) => [a.id, a.name]));
  const who = (id: string | null) => (id && agents.get(id)) || "?";

  const direct = d
    .prepare(
      `SELECT c.agent_id, c.channel, c.title, c.updated_at, (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.created_at >= ?) AS n
       FROM conversations c WHERE c.workspace_id = ? AND c.agent_id IS NOT NULL AND c.agent_id != ? AND c.channel IN (${OWNER_CHANNELS.map(() => "?").join(",")}) AND c.updated_at >= ?
       ORDER BY c.updated_at DESC LIMIT 12`
    )
    .all(since, workspaceId, ceoId, ...OWNER_CHANNELS, since) as { agent_id: string; channel: string; title: string; updated_at: number; n: number }[];

  const handoffs = d
    .prepare("SELECT summary, created_at FROM activity WHERE workspace_id = ? AND kind = 'delegation' AND created_at >= ? ORDER BY created_at DESC LIMIT 15")
    .all(workspaceId, since) as { summary: string; created_at: number }[];

  let problems: { agent_id: string | null; kind: string; status: string; reason: string; needs_human: number }[] = [];
  try {
    problems = d
      .prepare("SELECT agent_id, kind, status, reason, needs_human FROM action_results WHERE workspace_id = ? AND created_at >= ? AND (status = 'FAILED' OR needs_human = 1) ORDER BY created_at DESC LIMIT 10")
      .all(workspaceId, since) as typeof problems;
  } catch {
    /* no action results table yet */
  }

  const waiting = d
    .prepare("SELECT agent_id, channel, COUNT(*) AS n FROM outbox WHERE workspace_id = ? AND status = 'pending' GROUP BY agent_id, channel ORDER BY n DESC")
    .all(workspaceId) as { agent_id: string | null; channel: string; n: number }[];

  const when = (t: number) => `${Math.max(0, Math.round((now() - t) / HOUR))}h ago`;
  const out = [`Team over the last ${hours} hours (from the records):`];
  out.push(
    direct.length
      ? `The owner talked directly with:\n${direct.map((c) => `- ${who(c.agent_id)} (${c.channel}${c.title ? `, "${c.title.slice(0, 80)}"` : ""}), ${c.n} messages, last ${when(c.updated_at)}`).join("\n")}`
      : "The owner talked directly with: nobody else."
  );
  out.push(handoffs.length ? `Hand-offs between members:\n${handoffs.map((h) => `- ${h.summary} (${when(h.created_at)})`).join("\n")}` : "Hand-offs between members: none.");
  out.push(
    problems.length
      ? `Failed or waiting for a person:\n${problems.map((p) => `- ${who(p.agent_id)}: ${p.kind} ${p.status}${p.needs_human ? ", needs a person" : ""}${p.reason ? `: ${p.reason.slice(0, 120)}` : ""}`).join("\n")}`
      : "Failed or waiting for a person: nothing."
  );
  out.push(waiting.length ? `Drafts waiting for the owner's approval:\n${waiting.map((w) => `- ${who(w.agent_id)}: ${w.n} (${w.channel})`).join("\n")}` : "Drafts waiting for the owner's approval: none.");
  return out.join("\n\n");
}

export function teamOverviewTool(workspaceId: string, ceoId: string): ToolImpl {
  return {
    name: "team_overview",
    description:
      "See what happened across your team lately, from the records: the owner's direct conversations with members, hand-offs between members, actions that failed or need a person, and drafts waiting for approval. Use it before a status update, when the owner asks what is going on, or before you hand out work that someone may already be doing.",
    schema: z.object({ hours: z.number().int().min(1).max(336).optional() }),
    inputSchema: { type: "object", properties: { hours: { type: "integer", minimum: 1, maximum: 336 } } },
    run: async (input: { hours?: number }) => teamOverview(workspaceId, ceoId, input.hours ?? 72),
  } as unknown as ToolImpl;
}
