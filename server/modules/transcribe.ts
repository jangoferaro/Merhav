/**
 * Speech to text through OpenAI's transcription API (the same OPENAI_API_KEY as the image model).
 * Used for voice notes on WhatsApp, the microphone in the dashboard chats, and meeting recordings.
 * OPENAI_TRANSCRIBE_MODEL is optional. Files up to 25 MB.
 * 7D.13 F: OPENAI_TRANSCRIBE_SUCCESSOR_MODEL replaces gpt-4o-transcribe from its shutdown date;
 * TRANSCRIBE_FALLBACK=elevenlabs adds ElevenLabs Scribe as a second provider.
 */
import { at } from "../atWork";
import { UserError } from "../errors";
import { planTranscription, transcribeFallback, type TranscriberName, type TranscriptionProvider } from "./continuity/transcription";

export const transcribeReady = () => Boolean(process.env.OPENAI_API_KEY) || transcribeFallback() !== null;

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

/** Models that take the singular `language` field (all shut down on 2027-02-26). Every other model gets `languages[]`. */
const LEGACY_LANGUAGE_FIELD = /^(whisper-1|gpt-4o(-mini)?-transcribe)/;

/** The providers behind continuity/transcription.ts. Both return the trimmed transcript text. */
const PROVIDERS: Record<TranscriberName, TranscriptionProvider> = {
  openai: {
    name: "openai",
    async transcribe(audio, type, ext, model, language) {
      const key = process.env.OPENAI_API_KEY;
      if (!key) throw new UserError("err.transcribeNotConfigured");
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(audio)], { type }), `audio.${ext}`);
      form.append("model", model);
      // gpt-transcribe (the successor) takes languages[] and refuses both fields together (speech-to-text guide,
      // read 2026-12-21); the models being shut down take language.
      if (language) form.append(LEGACY_LANGUAGE_FIELD.test(model) ? "language" : "languages[]", language);
      const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
      const res = await fetch(`${base}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(300_000) }).catch((e) => {
        throw new UserError("err.transcribeFailed", { reason: (e as Error).message }, 502);
      });
      const data = (await res.json().catch(() => ({}))) as { text?: string; error?: { message?: string; param?: string } };
      // A language hint the model refuses (unsupported code) is not worth losing the voice note over: once more without it.
      if (res.status === 400 && language && /language/i.test(`${data.error?.param ?? ""} ${data.error?.message ?? ""}`)) {
        console.error(`transcribe: ${model} refused the language hint "${language}"; retrying without it: ${data.error?.message ?? ""}`);
        return PROVIDERS.openai.transcribe(audio, type, ext, model, undefined);
      }
      if (!res.ok || typeof data.text !== "string") throw new UserError("err.transcribeFailed", { reason: data.error?.message ?? `HTTP ${res.status}` }, 502);
      return data.text.trim();
    },
  },
  elevenlabs: {
    name: "elevenlabs",
    async transcribe(audio, type, ext, model, language) {
      const key = process.env.ELEVENLABS_API_KEY;
      if (!key) throw new UserError("err.transcribeNotConfigured");
      const form = new FormData();
      form.append("file", new Blob([new Uint8Array(audio)], { type }), `audio.${ext}`);
      form.append("model_id", model);
      if (language) form.append("language_code", language === "it" ? "ita" : language === "he" ? "heb" : language);
      form.append("tag_audio_events", "false");
      const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": key }, body: form, signal: AbortSignal.timeout(300_000) }).catch((e) => {
        throw new UserError("err.transcribeFailed", { reason: (e as Error).message }, 502);
      });
      const data = (await res.json().catch(() => ({}))) as { text?: string; detail?: unknown };
      if (!res.ok || typeof data.text !== "string") throw new UserError("err.transcribeFailed", { reason: `ElevenLabs STT ${res.status} ${JSON.stringify(data.detail ?? "").slice(0, 120)}`.trim() }, 502);
      return data.text.trim();
    },
  },
};

/**
 * 7D.13 F: the provider and model come from continuity/transcription.ts. With no fallback set this is
 * exactly the old single OpenAI call; a shut-down model is never called.
 */
export async function transcribe(audio: Buffer, mime: string, language?: string, workspaceId?: string): Promise<string> {
  const steps = planTranscription();
  if (steps[0].provider === "openai" && !process.env.OPENAI_API_KEY && steps.length === 1) throw new UserError("err.transcribeNotConfigured");
  if (audio.length > 25 * 1024 * 1024) throw new UserError("err.audioTooBig");
  const type = mime.split(";")[0].trim().toLowerCase();
  const ext = EXT[type];
  if (!ext) throw new UserError("err.audioType");
  at("transcribe");
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    try {
      const text = await PROVIDERS[step.provider].transcribe(audio, type, ext, step.model, language);
      // 7D.13 E: metered as an estimate of minutes from the file's size (economy/serviceMeter.ts).
      const { recordService, audioMinutes } = await import("./economy/serviceMeter");
      recordService({ ws: workspaceId, route: "stt", model: step.model, units: audioMinutes(audio.length) });
      return text;
    } catch (e) {
      if (i === steps.length - 1) throw e;
      console.error(`transcribe: ${step.provider} (${step.model}) failed, trying ${steps[i + 1].provider}: ${(e as Error).message}`);
    }
  }
  throw new UserError("err.transcribeFailed", { reason: "no provider" }, 502); // unreachable
}
