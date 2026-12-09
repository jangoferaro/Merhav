import { db, now, logActivity } from "../db";
import { UserError } from "../errors";
import { wsText } from "../locale";
import { ipHash } from "../privacy";
import { assertAddon, hasAddon } from "./addons";

/**
 * The owner's own voice (the "voiceClone" add-on): the owner records about a minute of their voice,
 * confirms it is their own and agrees to it being cloned, and the business's voice notes on WhatsApp and
 * its phone answers are spoken in it (ElevenLabs instant voice cloning). The assistant still says it is
 * an AI. The owner can delete the voice at any time, and it is deleted at ElevenLabs too.
 */

let fetchImpl: typeof fetch = (...args) => fetch(...args);
export function setVoiceCloneFetch(f: typeof fetch) {
  fetchImpl = f;
}

const API = "https://api.elevenlabs.io/v1";
const MAX_BYTES = 10 * 1024 * 1024;
const MIN_BYTES = 40 * 1024;

export const cloneReady = () => Boolean(process.env.ELEVENLABS_API_KEY);

type Row = { workspace_id: string; voice_id: string; consent_text: string; consent_at: number; created_at: number };

function row(ws: string) {
  return (db().prepare("SELECT * FROM voice_clones WHERE workspace_id = ?").get(ws) as Row | undefined) ?? null;
}

/** The voice the business speaks in, when it has its own (and the add-on is on). */
export function ownVoice(ws: string) {
  if (!cloneReady() || !hasAddon(ws, "voiceClone")) return null;
  return row(ws)?.voice_id ?? null;
}

export function voiceCloneStatus(ws: string) {
  const r = row(ws);
  return { active: hasAddon(ws, "voiceClone"), ready: cloneReady(), has: !!r, since: r?.created_at ?? 0 };
}

async function removeAtProvider(voiceId: string) {
  const res = await fetchImpl(`${API}/voices/${encodeURIComponent(voiceId)}`, { method: "DELETE", headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! } });
  if (!res.ok && res.status !== 404) throw new Error(`ElevenLabs delete ${res.status}`);
}

/** Clones the owner's voice from a recording. The owner's consent is recorded with it. */
export async function createClone(ws: string, input: { audio: Buffer; mime: string; consent: true; userId?: string; ip?: string }) {
  assertAddon(ws, "voiceClone");
  if (!cloneReady()) throw new UserError("voiceClone.err.notReady", undefined, 503);
  if (input.consent !== true) throw new UserError("voiceClone.err.consent");
  if (input.audio.length < MIN_BYTES) throw new UserError("voiceClone.err.short");
  if (input.audio.length > MAX_BYTES) throw new UserError("voiceClone.err.long");
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string };
  const form = new FormData();
  form.set("name", `${w.name}`.slice(0, 40) || `business ${ws.slice(0, 8)}`);
  form.set("description", `Owner's own voice, cloned with their consent (workspace ${ws}).`);
  form.set("remove_background_noise", "true");
  const ext = input.mime.includes("webm") ? "webm" : input.mime.includes("ogg") ? "ogg" : input.mime.includes("wav") ? "wav" : input.mime.includes("mp4") || input.mime.includes("m4a") ? "m4a" : "mp3";
  form.append("files", new Blob([new Uint8Array(input.audio)], { type: input.mime || "audio/mpeg" }), `sample.${ext}`);
  const res = await fetchImpl(`${API}/voices/add`, { method: "POST", headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! }, body: form });
  const j = (await res.json().catch(() => ({}))) as { voice_id?: string; detail?: unknown };
  if (!res.ok || !j.voice_id) {
    console.error("voice clone:", res.status, JSON.stringify(j.detail ?? "").slice(0, 200));
    throw new UserError("voiceClone.err.failed", undefined, 502);
  }
  const old = row(ws);
  db()
    .prepare(
      `INSERT INTO voice_clones (workspace_id, voice_id, consent_text, consent_at, user_id, ip_hash, created_at) VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(workspace_id) DO UPDATE SET voice_id = excluded.voice_id, consent_text = excluded.consent_text, consent_at = excluded.consent_at, user_id = excluded.user_id, ip_hash = excluded.ip_hash, created_at = excluded.created_at`
    )
    .run(ws, j.voice_id, wsText(ws, "voiceClone.consent"), now(), input.userId ?? "", ipHash(input.ip), now());
  if (old && old.voice_id !== j.voice_id) await removeAtProvider(old.voice_id).catch((e) => console.error("voice clone cleanup:", (e as Error).message));
  (await import("./tts")).forgetPhrases(ws);
  logActivity(ws, "voice", wsText(ws, "voiceClone.activity.created"), {});
  return voiceCloneStatus(ws);
}

/** Deletes the owner's voice, here and at ElevenLabs. */
export async function deleteClone(ws: string) {
  const r = row(ws);
  if (!r) return voiceCloneStatus(ws);
  if (cloneReady()) await removeAtProvider(r.voice_id);
  db().prepare("DELETE FROM voice_clones WHERE workspace_id = ?").run(ws);
  (await import("./tts")).forgetPhrases(ws);
  logActivity(ws, "voice", wsText(ws, "voiceClone.activity.deleted"), {});
  return voiceCloneStatus(ws);
}
