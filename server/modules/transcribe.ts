/**
 * Speech to text through OpenAI's transcription API (the same OPENAI_API_KEY as the image model).
 * Used for voice notes on WhatsApp, the microphone in the dashboard chats, and meeting recordings.
 * OPENAI_TRANSCRIBE_MODEL is optional. Files up to 25 MB.
 */
import { UserError } from "../errors";

export const transcribeReady = () => Boolean(process.env.OPENAI_API_KEY);

const EXT: Record<string, string> = {
  "audio/ogg": "ogg",
  "audio/opus": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "m4a",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/webm": "webm",
  "video/webm": "webm",
  "video/mp4": "mp4",
};

export async function transcribe(audio: Buffer, mime: string, language?: string, workspaceId?: string): Promise<string> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new UserError("err.transcribeNotConfigured");
  if (audio.length > 25 * 1024 * 1024) throw new UserError("err.audioTooBig");
  const type = mime.split(";")[0].trim().toLowerCase();
  const ext = EXT[type];
  if (!ext) throw new UserError("err.audioType");
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type }), `audio.${ext}`);
  form.append("model", process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-transcribe");
  if (language) form.append("language", language);
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const res = await fetch(`${base}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(300_000) }).catch((e) => {
    throw new UserError("err.transcribeFailed", { reason: (e as Error).message }, 502);
  });
  const data = (await res.json().catch(() => ({}))) as { text?: string; error?: { message?: string } };
  if (!res.ok || typeof data.text !== "string") throw new UserError("err.transcribeFailed", { reason: data.error?.message ?? `HTTP ${res.status}` }, 502);
  // 7D.13 E: metered as an estimate of minutes from the file's size (economy/serviceMeter.ts).
  const { recordService, audioMinutes } = await import("./economy/serviceMeter");
  recordService({ ws: workspaceId, route: "stt", model: process.env.OPENAI_TRANSCRIBE_MODEL || "gpt-4o-transcribe", units: audioMinutes(audio.length) });
  return data.text.trim();
}
