import crypto from "node:crypto";
import { z } from "zod";
import { db, newId, now } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { generateStructured } from "../llm";
import { workspaceLocale, wsText } from "../locale";
import { hasAddon } from "./addons";
import { appendMessages, findOrCreateConversation, loadHistory } from "./agents";
import { notifyOwner, ownerPhones, teamLead } from "./ownerline";
import { llmSecret } from "./realtime";
import { tavus, tavusKeyReady, videoMinutesLeft } from "./videoAgent";

/**
 * A meeting with the CEO (the "videoAgent" add-on, Tavus): the owner opens a video call and the CEO,
 * with a face the owner chose, runs a short business meeting. It is the same CEO as on WhatsApp: same
 * tools, same memory, same team. Tavus calls /api/meeting-llm/<CEO token> for every reply; a call is
 * found by the meeting id in its context, and only a meeting that is open and belongs to that business
 * is answered. When it ends, a short summary goes to the owner's WhatsApp.
 */

const MAX_MEETING_S = 20 * 60;
const LANG: Record<string, string> = { he: "hebrew", it: "italian" };

export type Replica = { id: string; name: string; preview: string; image: string };
let gallery: { at: number; list: Replica[] } | null = null;

/** The faces the owner can choose from: Tavus' ready-made presenters, cached for an hour. */
export async function replicas(): Promise<Replica[]> {
  if (!tavusKeyReady()) return [];
  if (gallery && Date.now() - gallery.at < 3600e3) return gallery.list;
  const r = await tavus<{ data?: { replica_id: string; replica_name?: string; thumbnail_video_url?: string; thumbnail_url?: string; status?: string }[] }>(
    "/replicas?replica_type=system&limit=100&verbose=true"
  );
  const list = (r.data ?? [])
    .filter((x) => !x.status || x.status === "completed")
    .map((x) => ({ id: x.replica_id, name: x.replica_name ?? "", preview: x.thumbnail_video_url ?? "", image: x.thumbnail_url ?? "" }));
  gallery = { at: Date.now(), list };
  return list;
}

/** The face the owner chose, else the platform's default presenter. */
export function meetingReplica(ws: string) {
  const w = db().prepare("SELECT meeting_replica FROM workspaces WHERE id = ?").get(ws) as { meeting_replica: string } | undefined;
  return w?.meeting_replica || process.env.TAVUS_REPLICA_ID || "";
}

export async function setMeetingReplica(ws: string, id: string) {
  if (!(await replicas()).some((r) => r.id === id)) throw new UserError("err.invalidInput");
  db().prepare("UPDATE workspaces SET meeting_replica = ? WHERE id = ?").run(id, ws);
}

export function meetingReady(ws: string) {
  return tavusKeyReady() && !!meetingReplica(ws) && hasAddon(ws, "videoAgent") && !!teamLead(ws) && videoMinutesLeft(ws) > 0;
}

export function meetingStatus(ws: string) {
  const w = db().prepare("SELECT meeting_replica FROM workspaces WHERE id = ?").get(ws) as { meeting_replica: string };
  return { active: hasAddon(ws, "videoAgent"), connected: tavusKeyReady(), chosen: w.meeting_replica, ready: meetingReady(ws), left: videoMinutesLeft(ws), ceo: teamLead(ws)?.name ?? "" };
}

/** One Tavus persona per business for the CEO, updated when its face or address changes. */
async function ensurePersona(ws: string) {
  const ceo = teamLead(ws)!;
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string };
  const config = {
    persona_name: `${w.name} · ${ceo.name}`.slice(0, 80),
    pipeline_mode: "full",
    system_prompt: `The CEO of ${w.name}, in a meeting with the owner. Replies come from the custom LLM.`,
    default_replica_id: meetingReplica(ws),
    layers: { llm: { model: "beesness", base_url: `${ENV.publicUrl}/api/meeting-llm/${ceo.public_token}`, api_key: llmSecret(), speculative_inference: true } },
  };
  const hash = crypto.createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 16);
  const row = db().prepare("SELECT persona_id, config_hash FROM meeting_personas WHERE workspace_id = ?").get(ws) as { persona_id: string; config_hash: string } | undefined;
  if (row && row.config_hash === hash) return row.persona_id;
  if (row) await tavus(`/personas/${encodeURIComponent(row.persona_id)}`, undefined, "DELETE").catch(() => null);
  const created = await tavus<{ persona_id: string }>("/personas", config);
  db()
    .prepare("INSERT INTO meeting_personas (workspace_id, persona_id, config_hash, updated_at) VALUES (?,?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET persona_id = excluded.persona_id, config_hash = excluded.config_hash, updated_at = excluded.updated_at")
    .run(ws, created.persona_id, hash, now());
  return created.persona_id;
}

/** The owner opens a meeting: returns the room to show. */
export async function startMeeting(ws: string, ownerName: string) {
  if (!meetingReady(ws)) throw new UserError("meeting.err.off", undefined, 404);
  const open = db().prepare("SELECT id FROM video_calls WHERE workspace_id = ? AND kind = 'meeting' AND ended_at IS NULL AND started_at > ?").all(ws, now() - MAX_MEETING_S * 1000) as { id: string }[];
  for (const o of open) await endMeeting(ws, o.id, false);
  const personaId = await ensurePersona(ws);
  const id = newId();
  const maxS = Math.min(MAX_MEETING_S, videoMinutesLeft(ws) * 60);
  const first = ownerName.trim().split(/\s+/)[0] ?? "";
  const conv = await tavus<{ conversation_id: string; conversation_url: string }>("/conversations", {
    persona_id: personaId,
    replica_id: meetingReplica(ws),
    conversation_name: `meeting ${id}`.slice(0, 80),
    custom_greeting: first ? wsText(ws, "meeting.greeting", { name: first }) : wsText(ws, "meeting.greetingNoName"),
    // Our endpoint finds the meeting by this line.
    conversational_context: `Owner meeting ${id}.`,
    properties: { max_call_duration: maxS, participant_left_timeout: 30, participant_absent_timeout: 120, language: LANG[workspaceLocale(ws)] ?? "multilingual" },
  });
  db().prepare("INSERT INTO video_calls (id, workspace_id, conversation_id, started_at, ended_at, max_s, kind) VALUES (?,?,?,?, NULL, ?, 'meeting')").run(id, ws, conv.conversation_id, now(), maxS);
  return { id, url: conv.conversation_url };
}

/** The open meeting named in the call's context, if it belongs to this business. */
export function openMeeting(ws: string, messages: { role: string; content?: unknown }[]) {
  const system = messages.filter((m) => m.role === "system").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
  const id = system.match(/Owner meeting ([\w-]+)\./)?.[1];
  if (!id) return null;
  const r = db().prepare("SELECT id, started_at, max_s FROM video_calls WHERE id = ? AND workspace_id = ? AND kind = 'meeting' AND ended_at IS NULL").get(id, ws) as
    | { id: string; started_at: number; max_s: number }
    | undefined;
  // A little slack past the limit for the last reply; never a meeting that is long over.
  return r && now() < r.started_at + r.max_s * 1000 + 120e3 ? r.id : null;
}

export const meetingConversation = (ws: string, ceoId: string, id: string) => findOrCreateConversation(ws, ceoId, "agent", "owner_meeting", `meeting:${id}`, wsText(ws, "meeting.title"));

/** The meeting ended: stop the minutes at Tavus, and send the owner what was agreed. */
export async function endMeeting(ws: string, id: string, summarize = true) {
  const r = db().prepare("SELECT conversation_id, ended_at FROM video_calls WHERE id = ? AND workspace_id = ? AND kind = 'meeting'").get(id, ws) as { conversation_id: string; ended_at: number | null } | undefined;
  if (!r || r.ended_at) return;
  db().prepare("UPDATE video_calls SET ended_at = ? WHERE id = ?").run(now(), id);
  await tavus(`/conversations/${encodeURIComponent(r.conversation_id)}/end`, {}).catch((e) => console.error("tavus end:", (e as Error).message));
  if (summarize) await sendSummary(ws, id).catch((e) => console.error("meeting summary:", (e as Error).message));
}

async function sendSummary(ws: string, id: string) {
  const ceo = teamLead(ws);
  if (!ceo) return;
  const said = loadHistory(meetingConversation(ws, ceo.id, id))
    .map((m) => {
      const text = typeof m.content === "string" ? m.content : (m.content ?? []).map((p) => ("text" in p ? p.text : "")).join(" ");
      return text.trim() ? `${m.role === "user" ? "Owner" : "CEO"}: ${text.trim()}` : "";
    })
    .filter(Boolean);
  if (said.length < 2) return;
  const out = await generateStructured({
    workspaceId: ws,
    feature: "meeting-summary",
    schema: z.object({ text: z.string() }),
    system:
      "You are the CEO of a small business, sending the owner a WhatsApp right after your video meeting. Write in the business's language " +
      `(${workspaceLocale(ws) === "it" ? "Italian" : "Hebrew"}), as yourself, first person, warm and short: what you agreed, what you are doing now, ` +
      "and anything still waiting for the owner's yes. Plain text, at most 6 short lines, no headings, nothing that wasn't said in the meeting.",
    prompt: said.join("\n").slice(-12000),
  });
  const text = out.text.trim();
  await notifyOwner(ws, text);
  // In the owner's WhatsApp conversation too, so a reply ("yes, send it") has the context.
  const phones = ownerPhones(ws);
  if (phones.length) {
    const conv = findOrCreateConversation(ws, ceo.id, "agent", "owner_whatsapp", `whatsapp:${phones[0]}`, wsText(ws, "ownerLine.title"));
    appendMessages(conv, [
      { role: "user", content: wsText(ws, "meeting.trigger") },
      { role: "assistant", content: [{ type: "text", text }] },
    ]);
  }
}
