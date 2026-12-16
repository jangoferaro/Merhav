/**
 * Real-time phone calls: ElevenLabs Agents handle the live voice (listening, turn-taking, being
 * interrupted, speaking in the business's voice) and call back into OUR server for every reply, as an
 * OpenAI-compatible "custom LLM". That reply comes from the same front-desk agent as everywhere else
 * (Claude, the business's knowledge, booking tools, handoff), so a phone call behaves like the chat.
 *
 * Flow: Twilio "A call comes in" → /hooks/voice/<token> → registerCall() returns TwiML that streams the
 * call to ElevenLabs → each turn ElevenLabs POSTs to /api/voice-llm/<token> → we answer as SSE.
 * Transfers to the owner go through Twilio's API (the register-call path can't transfer).
 *
 * Needs ELEVENLABS_API_KEY and a voice (ELEVENLABS_VOICE_ID). VOICE_REALTIME=off keeps the older
 * turn-by-turn phone flow.
 */
import crypto from "node:crypto";
import { ownVoice } from "./voiceClone";
import { db, now } from "../db";
import { ENV } from "../env";
import { workspaceLocale, wsText } from "../locale";
import type { Agent } from "./agents";
import { bookableServices } from "./booking";

const API = "https://api.elevenlabs.io/v1";

export const realtimeReady = () => Boolean(process.env.ELEVENLABS_API_KEY && process.env.ELEVENLABS_VOICE_ID && process.env.VOICE_REALTIME !== "off" && ENV.publicUrl);

async function el<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "content-type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`ElevenLabs ${path} ${res.status}: ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

function setting(key: string): string | null {
  return (db().prepare("SELECT value FROM settings_kv WHERE key = ?").get(key) as { value: string } | undefined)?.value ?? null;
}
function setSetting(key: string, value: string) {
  db().prepare("INSERT INTO settings_kv (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}

/** The shared secret ElevenLabs sends to our LLM endpoint (stored there as a workspace secret). */
export function llmSecret() {
  let s = setting("voice_llm_secret");
  if (!s) {
    s = crypto.randomBytes(32).toString("base64url");
    setSetting("voice_llm_secret", s);
  }
  return s;
}

async function secretId() {
  const cached = setting("voice_llm_secret_id");
  if (cached) return cached;
  const r = await el<{ secret_id: string }>("/convai/secrets", { method: "POST", body: JSON.stringify({ type: "new", name: `beesness-voice-llm-${crypto.randomBytes(3).toString("hex")}`, value: llmSecret() }) });
  setSetting("voice_llm_secret_id", r.secret_id);
  return r.secret_id;
}

/** What the phone agent is told about the call: the call id lets our LLM endpoint find the conversation. */
const CALL_PROMPT = "Phone call {{system__conversation_id}} twilio {{call_sid}} from {{caller}}.";

function agentConfig(agent: Agent, business: string, secret: string, web = false) {
  const ws = agent.workspace_id;
  const locale = workspaceLocale(ws);
  // One short sentence that still says it's an AI assistant.
  const first = wsText(ws, "phone.opener", { business });
  const stability = Number(process.env.ELEVENLABS_STABILITY ?? "0.5");
  // Speaking pace, 0.7–1.2 (1 = the voice's own pace). Unset keeps the voice as it is.
  const speed = process.env.ELEVENLABS_SPEED ? Math.min(1.2, Math.max(0.7, Number(process.env.ELEVENLABS_SPEED))) : NaN;
  return {
    name: `${business} · ${agent.name}${web ? " (browser)" : ""}`.slice(0, 80),
    conversation_config: {
      agent: {
        first_message: first,
        language: locale,
        // The AI disclosure is heard in full.
        disable_first_message_interruptions: true,
        prompt: {
          prompt: CALL_PROMPT,
          llm: "custom-llm",
          custom_llm: { url: `${ENV.publicUrl}/api/voice-llm/${agent.public_token}`, api_key: { secret_id: secret } },
        },
        dynamic_variables: { dynamic_variable_placeholders: { call_sid: "test", caller: "unknown" } },
      },
      tts: {
        model_id: process.env.ELEVENLABS_AGENT_MODEL || "eleven_v3_conversational",
        // The owner's own voice when the business has one (the "voiceClone" add-on).
        voice_id: ownVoice(ws) ?? process.env.ELEVENLABS_VOICE_ID,
        // Phone calls arrive as 8 kHz μ-law (Twilio); the browser preview gets full quality.
        agent_output_audio_format: web ? "pcm_16000" : "ulaw_8000",
        ...(Number.isNaN(stability) ? {} : { stability }),
        ...(Number.isNaN(speed) ? {} : { speed }),
      },
      // Better Hebrew/Italian recognition: high quality, and the business's own words as keywords.
      asr: { user_input_audio_format: web ? "pcm_16000" : "ulaw_8000", quality: "high", keywords: keywordsFor(agent.workspace_id, business) },
      // client_events must be listed whenever "conversation" is set: without "interruption" the caller
      // can't cut the agent off.
      conversation: {
        // The browser preview is a short try-out; a real call may run longer.
        max_duration_seconds: web ? 300 : 900,
        client_events: ["conversation_initiation_metadata", "audio", "interruption", "user_transcript", "agent_response", "agent_response_correction", "ping"],
      },
      turn: { silence_end_call_timeout: 25 },
    },
  };
}

function keywordsFor(ws: string, business: string) {
  const services = bookableServices(ws).map((x) => x.name);
  return [...new Set([business, ...services].map((x) => x.trim()).filter((x) => x && x.length <= 40))].slice(0, 30);
}

/** One ElevenLabs agent per front desk; created on the first call, updated when its voice or greeting changes. */
export async function ensureVoiceAgent(agent: Agent, web = false) {
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(agent.workspace_id) as { name: string };
  const config = agentConfig(agent, w.name, await secretId(), web);
  const key = web ? `${agent.id}:web` : agent.id;
  const hash = crypto.createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 16);
  const row = db().prepare("SELECT el_agent_id, config_hash FROM voice_agents WHERE agent_id = ?").get(key) as { el_agent_id: string; config_hash: string } | undefined;
  if (row && row.config_hash === hash) return row.el_agent_id;
  if (row) {
    await el(`/convai/agents/${encodeURIComponent(row.el_agent_id)}`, { method: "PATCH", body: JSON.stringify(config) });
    db().prepare("UPDATE voice_agents SET config_hash = ?, updated_at = ? WHERE agent_id = ?").run(hash, now(), key);
    return row.el_agent_id;
  }
  const created = await el<{ agent_id: string }>("/convai/agents/create", { method: "POST", body: JSON.stringify(config) });
  db()
    .prepare("INSERT INTO voice_agents (agent_id, workspace_id, el_agent_id, config_hash, updated_at) VALUES (?,?,?,?,?)")
    .run(key, agent.workspace_id, created.agent_id, hash, now());
  return created.agent_id;
}

/** Hands a Twilio call to the ElevenLabs agent; returns the TwiML to answer Twilio with. */
export async function registerCall(agent: Agent, call: { sid: string; from: string; to: string }) {
  const agentId = await ensureVoiceAgent(agent);
  return el<string>("/convai/twilio/register-call", {
    method: "POST",
    body: JSON.stringify({
      agent_id: agentId,
      from_number: call.from,
      to_number: call.to,
      direction: "inbound",
      conversation_initiation_client_data: { dynamic_variables: { call_sid: call.sid, caller: call.from } },
    }),
  });
}

/**
 * Nirit's calls (errands.ts): one ElevenLabs agent per market, shared by every business. The opener
 * and the errand id come with each call as dynamic variables; every reply comes from our errand LLM
 * endpoint, which knows the task, the limits and what the owner allowed her to say.
 */
export async function ensureErrandAgent(locale: string) {
  const stability = Number(process.env.ELEVENLABS_STABILITY ?? "0.5");
  const speed = process.env.ELEVENLABS_SPEED ? Math.min(1.2, Math.max(0.7, Number(process.env.ELEVENLABS_SPEED))) : NaN;
  const config = {
    name: `Nirit · errands (${locale})`,
    conversation_config: {
      agent: {
        first_message: "{{opener}}",
        language: locale,
        disable_first_message_interruptions: true,
        prompt: {
          prompt: "Errand call {{errand_id}}.",
          llm: "custom-llm",
          custom_llm: { url: `${ENV.publicUrl}/api/errand-llm`, api_key: { secret_id: await secretId() } },
        },
        dynamic_variables: { dynamic_variable_placeholders: { errand_id: "test", opener: "" } },
      },
      tts: {
        model_id: process.env.ELEVENLABS_AGENT_MODEL || "eleven_v3_conversational",
        voice_id: process.env.ERRAND_VOICE_ID || process.env.ELEVENLABS_VOICE_ID,
        agent_output_audio_format: "ulaw_8000",
        ...(Number.isNaN(stability) ? {} : { stability }),
        ...(Number.isNaN(speed) ? {} : { speed }),
      },
      asr: { user_input_audio_format: "ulaw_8000", quality: "high" },
      conversation: {
        max_duration_seconds: 600,
        client_events: ["conversation_initiation_metadata", "audio", "interruption", "user_transcript", "agent_response", "agent_response_correction", "ping"],
      },
      // Waiting on hold or for the owner's answer: long silences are normal on these calls.
      turn: { silence_end_call_timeout: 90 },
    },
  };
  const key = `errand:${locale}`;
  const hash = crypto.createHash("sha256").update(JSON.stringify(config)).digest("hex").slice(0, 16);
  const row = db().prepare("SELECT el_agent_id, config_hash FROM voice_agents WHERE agent_id = ?").get(key) as { el_agent_id: string; config_hash: string } | undefined;
  if (row && row.config_hash === hash) return row.el_agent_id;
  if (row) {
    await el(`/convai/agents/${encodeURIComponent(row.el_agent_id)}`, { method: "PATCH", body: JSON.stringify(config) });
    db().prepare("UPDATE voice_agents SET config_hash = ?, updated_at = ? WHERE agent_id = ?").run(hash, now(), key);
    return row.el_agent_id;
  }
  const created = await el<{ agent_id: string }>("/convai/agents/create", { method: "POST", body: JSON.stringify(config) });
  db().prepare("INSERT INTO voice_agents (agent_id, workspace_id, el_agent_id, config_hash, updated_at) VALUES (?,?,?,?,?)").run(key, "", created.agent_id, hash, now());
  return created.agent_id;
}

/** The person Nirit called picked up: hand the call to her ElevenLabs agent. Returns TwiML. */
export async function registerErrandCall(locale: string, call: { from: string; to: string }, vars: { errand_id: string; opener: string }) {
  const agentId = await ensureErrandAgent(locale);
  return el<string>("/convai/twilio/register-call", {
    method: "POST",
    body: JSON.stringify({ agent_id: agentId, from_number: call.from, to_number: call.to, direction: "outbound", conversation_initiation_client_data: { dynamic_variables: vars } }),
  });
}

/** Ends a live call (Twilio API), after the last line has been spoken. */
export async function hangUp(callSid: string) {
  if (!ENV.twilioSid || !ENV.twilioToken || !callSid.startsWith("CA")) return false;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${ENV.twilioSid}/Calls/${encodeURIComponent(callSid)}.json`, {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${ENV.twilioSid}:${ENV.twilioToken}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ Status: "completed" }),
  });
  return res.ok;
}

/** Reads the call id and caller back out of the system message ElevenLabs sends us. */
export function callFromMessages(messages: { role: string; content?: unknown }[]) {
  const system = messages.filter((m) => m.role === "system").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
  // Each conversation is its own (ElevenLabs' id); the Twilio call sid is only for transferring a real call.
  const m = system.match(/Phone call (\S+) twilio (\S+) from (\S+)\./);
  if (m) return { conversation: m[1], sid: m[2], caller: m[3] };
  const old = system.match(/Phone call (\S+) from (\S+)\./);
  return old ? { conversation: old[1], sid: old[1], caller: old[2] } : null;
}

/** The latest thing the caller said. */
export function lastUserText(messages: { role: string; content?: unknown }[]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "user") continue;
    if (typeof m.content === "string") return m.content;
    if (Array.isArray(m.content)) return m.content.map((p: { text?: string }) => p.text ?? "").join(" ");
  }
  return "";
}

/** Puts a live call through to the owner (Twilio API), after the goodbye line has been spoken. */
export async function transferToOwner(callSid: string, owner: string, callerId: string) {
  if (!ENV.twilioSid || !ENV.twilioToken) return false;
  const twiml = `<Response><Dial timeout="25"${callerId ? ` callerId="${callerId.replace(/[^+\d]/g, "")}"` : ""}>${owner.replace(/[^+\d]/g, "")}</Dial></Response>`;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${ENV.twilioSid}/Calls/${encodeURIComponent(callSid)}.json`, {
    method: "POST",
    headers: { authorization: `Basic ${Buffer.from(`${ENV.twilioSid}:${ENV.twilioToken}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ Twiml: twiml }),
  });
  return res.ok;
}
