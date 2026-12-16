import crypto from "node:crypto";
import { db, now, newId } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { workspaceLocale, wsText } from "../locale";
import { hasAddon } from "./addons";
import { llmSecret } from "./realtime";
import { usageCycle, workspacePlan } from "../plans";
import { ownReplica } from "./twin";

/**
 * A live video assistant on the business's page (the "videoAgent" add-on, Tavus): a visitor taps
 * "talk on video", a face answers in real time. The words come from the same front-desk agent as the
 * chat and the phone (Tavus calls our OpenAI-compatible endpoint, /api/voice-llm/<token>), so it knows
 * the prices, the free times and can book. It opens by saying it is an AI. Each business has one
 * Tavus persona (kept in step with its settings); each visit is a Tavus conversation, limited to the
 * minutes left this month.
 */

let fetchImpl: typeof fetch = (...args) => fetch(...args);
export function setTavusFetch(f: typeof fetch) {
  fetchImpl = f;
}

const API = "https://tavusapi.com/v2";
const MAX_CALL_S = 600;
const LANG: Record<string, string> = { he: "hebrew", it: "italian" };

export const tavusReady = () => Boolean(process.env.TAVUS_API_KEY && process.env.TAVUS_REPLICA_ID && ENV.publicUrl);
export const tavusKeyReady = () => Boolean(process.env.TAVUS_API_KEY && ENV.publicUrl);

export async function tavus<T>(path: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetchImpl(`${API}${path}`, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { "x-api-key": process.env.TAVUS_API_KEY!, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string; error?: string };
  if (!res.ok) throw new Error(`Tavus ${res.status}: ${data.message ?? data.error ?? ""}`.trim());
  return data;
}

/** The agent that answers: the site's front desk, else the manager. */
function desk(ws: string) {
  return db()
    .prepare("SELECT id, public_token, name FROM agents WHERE workspace_id = ? ORDER BY widget_enabled DESC, (role = 'manager') DESC, created_at LIMIT 1")
    .get(ws) as { id: string; public_token: string; name: string } | undefined;
}

/** Video minutes this month: each call counts until it ended (or its time limit, if never ended). */
export function videoMinutesThisMonth(ws: string, at = now()) {
  const { start } = usageCycle(ws, at);
  const rows = db().prepare("SELECT started_at, ended_at, max_s FROM video_calls WHERE workspace_id = ? AND started_at >= ?").all(ws, start) as { started_at: number; ended_at: number | null; max_s: number }[];
  return rows.reduce((n, r) => n + Math.max(1, Math.ceil(((r.ended_at ?? r.started_at + r.max_s * 1000) - r.started_at) / 60e3)), 0);
}

export function videoMinutesLeft(ws: string) {
  const a = workspacePlan(ws).addons.videoAgent;
  return a.active ? Math.max(0, a.quota - videoMinutesThisMonth(ws)) : 0;
}

/**
 * Whether the page offers a video call now. Off: the video add-on is the owner's meeting with the CEO
 * (meeting.ts); the site call stays in the code, and comes back only with SITE_VIDEO=on.
 */
export function videoAgentReady(ws: string) {
  return process.env.SITE_VIDEO === "on" && tavusReady() && hasAddon(ws, "videoAgent") && !!desk(ws) && videoMinutesLeft(ws) > 0;
}

/** One Tavus persona per business, updated when its setup changes. */
async function ensurePersona(ws: string) {
  const agent = desk(ws)!;
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string };
  const config = {
    persona_name: `${w.name} · ${agent.name}`.slice(0, 80),
    pipeline_mode: "full",
    system_prompt: `The front desk of ${w.name}. Replies come from the custom LLM.`,
    // The owner's own face when they have a digital twin, else the platform's presenter.
    default_replica_id: ownReplica(ws) ?? process.env.TAVUS_REPLICA_ID,
    layers: { llm: { model: "beesness", base_url: `${ENV.publicUrl}/api/voice-llm/${agent.public_token}`, api_key: llmSecret(), speculative_inference: true } },
  };
  const hash = crypto.createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 16);
  const row = db().prepare("SELECT persona_id, config_hash FROM video_personas WHERE workspace_id = ?").get(ws) as { persona_id: string; config_hash: string } | undefined;
  if (row && row.config_hash === hash) return row.persona_id;
  if (row) await tavus(`/personas/${encodeURIComponent(row.persona_id)}`, undefined, "DELETE").catch(() => null);
  const created = await tavus<{ persona_id: string }>("/personas", config);
  db()
    .prepare("INSERT INTO video_personas (workspace_id, persona_id, config_hash, updated_at) VALUES (?,?,?,?) ON CONFLICT(workspace_id) DO UPDATE SET persona_id = excluded.persona_id, config_hash = excluded.config_hash, updated_at = excluded.updated_at")
    .run(ws, created.persona_id, hash, now());
  return created.persona_id;
}

/** A visitor starts a video call: returns the room to show on the page. */
export async function startVideoCall(ws: string) {
  if (!videoAgentReady(ws)) throw new UserError("videoAgent.err.off", undefined, 404);
  const personaId = await ensurePersona(ws);
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string };
  const id = newId();
  const maxS = Math.min(MAX_CALL_S, videoMinutesLeft(ws) * 60);
  const conv = await tavus<{ conversation_id: string; conversation_url: string }>("/conversations", {
    persona_id: personaId,
    replica_id: ownReplica(ws) ?? process.env.TAVUS_REPLICA_ID,
    conversation_name: `${w.name} · site`.slice(0, 80),
    // Says it's an AI, in the business's language, before anything else.
    custom_greeting: wsText(ws, "phone.opener", { business: w.name }),
    // Our LLM endpoint finds the conversation (and its history) by this line.
    conversational_context: `Phone call vid-${id} twilio web from site.`,
    properties: { max_call_duration: maxS, participant_left_timeout: 20, participant_absent_timeout: 60, language: LANG[workspaceLocale(ws)] ?? "multilingual" },
  });
  db()
    .prepare("INSERT INTO video_calls (id, workspace_id, conversation_id, started_at, ended_at, max_s) VALUES (?,?,?,?, NULL, ?)")
    .run(id, ws, conv.conversation_id, now(), maxS);
  return { id, url: conv.conversation_url };
}

/** The visitor closed the call: end it at Tavus so the minutes stop. */
export async function endVideoCall(ws: string, id: string) {
  const r = db().prepare("SELECT conversation_id, ended_at FROM video_calls WHERE id = ? AND workspace_id = ? AND kind = 'site'").get(id, ws) as { conversation_id: string; ended_at: number | null } | undefined;
  if (!r || r.ended_at) return;
  db().prepare("UPDATE video_calls SET ended_at = ? WHERE id = ?").run(now(), id);
  await tavus(`/conversations/${encodeURIComponent(r.conversation_id)}/end`, {}).catch((e) => console.error("tavus end:", (e as Error).message));
}

export function videoAgentStatus(ws: string) {
  const a = workspacePlan(ws).addons.videoAgent;
  return { active: a.active, ready: tavusReady(), quota: a.quota, used: videoMinutesThisMonth(ws), left: videoMinutesLeft(ws) };
}
