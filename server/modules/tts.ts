/**
 * Text to speech through OpenAI's speech API (the same OPENAI_API_KEY as transcription and images).
 * Used for WhatsApp voice-note answers (a customer who speaks gets an answer they can listen to)
 * and for the team reading its answers aloud in the live office.
 * Optional: OPENAI_TTS_MODEL (default gpt-4o-mini-tts), OPENAI_TTS_VOICE (default coral).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db, now } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import type { Locale } from "../../shared/locale";
import { speakHebrewNumbers } from "../../shared/heNumbers";

export const ttsReady = () => Boolean(process.env.OPENAI_API_KEY);

const ACCENT: Record<Locale, string> = {
  he: "You are a young Israeli woman talking on the phone, not reading. Native Tel Aviv Hebrew, quick natural tempo like real Israeli speech, sentences flowing into each other with no gaps, light and friendly, casual intonation that drops at the end of statements, small natural emphasis on the key word. Never slow, never over-articulated, never announcer-like. Say numbers, times and prices the way Israelis say them.",
  it: "You are a young Italian woman talking on the phone, not reading. Native standard Italian with a neutral central-Italian accent, quick natural tempo like real Italian speech, sentences flowing into each other with no gaps, warm and friendly, intonation that falls at the end of statements and rises on questions, small natural emphasis on the key word. Never slow, never over-articulated, never announcer-like or dubbing-like. Say prices, times, dates and numbers the way Italians say them: 12,50 € = \"dodici euro e cinquanta\"; 19:30 = \"diciannove e trenta\"; phone numbers in small groups of digits; @ = \"chiocciola\"; Roman numerals in street names as words (Via XX Settembre = \"via venti settembre\").",
} as Record<Locale, string>;

/** Markdown, links and emoji read badly aloud. */
/** Emails and web addresses read aloud the way people say them (TTS tends to skip or mumble them). */
const AT: Record<string, [string, string]> = { he: [" שטרודל ", " נקודה "], it: [" chiocciola ", " punto "] };
function sayAddresses(text: string, locale: string) {
  const [at, dot] = AT[locale] ?? AT.he;
  return text
    .replace(/https?:\/\/(www\.)?/g, "")
    .replace(/\b([\w.+-]+)@([\w-]+(?:\.[\w-]+)+)\b/g, (_, u: string, d: string) => `${u.replace(/\./g, dot)}${at}${d.replace(/\./g, dot)}`)
    .replace(/\b([\w-]+(?:\.[\w-]+)*\.(?:co\.il|org\.il|it|com|ai|net|org|eu|io))(\/[^\s]*)?/g, (_, d: string) => d.replace(/\./g, dot));
}

export function speakable(text: string, locale = "he") {
  const said = sayAddresses(text, locale);
  return (locale === "he" ? speakHebrewNumbers(said) : said)
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_#>`|]/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\p{Extended_Pictographic}️?/gu, "")
    .replace(/\n{2,}/g, "\n")
    .trim()
    .slice(0, 3800);
}

import { planSpeech, type SpeechProvider, type VoiceEngine } from "./continuity/speech";
export type { VoiceEngine };
export type VoiceChoice = {
  engine?: VoiceEngine;
  voice?: string;
  /** For Hebrew niqqud: whose usage it is, and the conversation so far (whom we address). */
  workspaceId?: string;
  context?: string;
  /** Hebrew niqqud before speaking (default on; HEBREW_NIQQUD=off turns it off everywhere). */
  niqqud?: boolean;
  /** ElevenLabs delivery: stability 0 (most expressive) to 1 (steadiest), speed 0.7–1.2, model, and an
   *  audio tag in front of the text (v3, e.g. "[cheerful]"). Defaults: ELEVENLABS_STABILITY/SPEED/MODEL/TAG. */
  stability?: number;
  speed?: number;
  model?: string;
  tag?: string;
};
export const OPENAI_VOICES = ["alloy", "ash", "ballad", "cedar", "coral", "echo", "fable", "marin", "nova", "onyx", "sage", "shimmer", "verse"] as const;

const LANG: Record<string, string> = { he: "Hebrew (Israel)", it: "Italian (Italy)" };

/**
 * Speech in one of three engines:
 *  - openai-tts (default): the speech endpoint with style instructions;
 *  - openai-audio: OpenAI's conversational audio model reading the text (more natural prosody, a bit slower);
 *  - elevenlabs: ElevenLabs (ELEVENLABS_API_KEY), a library or cloned voice id.
 * Defaults come from VOICE_ENGINE / OPENAI_TTS_VOICE / ELEVENLABS_VOICE_ID.
 * 7D.13 F: which engine and model is decided by continuity/speech.ts (a shut-down model is never
 * called: its configured successor, else VOICE_FALLBACK_ENGINE, else a clear error).
 */
export async function speak(text: string, locale: Locale, choice: VoiceChoice = {}): Promise<Buffer> {
  // The business's own voice (the "voiceClone" add-on), unless a voice was chosen explicitly.
  if (choice.workspaceId && !choice.engine && !choice.voice) {
    const own = (await import("./voiceClone")).ownVoice(choice.workspaceId);
    if (own) choice = { ...choice, engine: "elevenlabs", voice: own };
  }
  const plain = speakable(text, locale);
  if (!plain) throw new UserError("err.invalidInput");
  // As before: anything but the two other engines is the speech endpoint.
  const asked = choice.engine ?? process.env.VOICE_ENGINE;
  const engine: VoiceEngine = asked === "elevenlabs" || asked === "openai-audio" ? asked : "openai-tts";
  const steps = planSpeech(engine, { elevenModel: choice.model });
  let vocalized: string | null = null;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    // ElevenLabs' native Hebrew voices read plain text correctly from context, and stumble over niqqud
    // (owner's blind test): vocalize only for the OpenAI engines.
    let input = plain;
    if (locale === "he" && step.engine !== "elevenlabs" && choice.niqqud !== false) {
      if (vocalized === null) {
        const { addNiqqud } = await import("./niqqud");
        vocalized = await addNiqqud(plain, { workspaceId: choice.workspaceId, context: choice.context });
      }
      input = vocalized;
    }
    // A voice is engine-specific: an OpenAI voice name means nothing to ElevenLabs and the reverse.
    const voice = step.engine === engine ? choice.voice : undefined;
    try {
      const audio = await PROVIDERS[step.engine](choice).synthesize(input, step.model, locale, voice);
      // 7D.13 E: the speech is metered (an estimate from its characters; see economy/serviceMeter.ts).
      (await import("./economy/serviceMeter")).recordService({ ws: choice.workspaceId, route: "tts", model: step.model, units: input.length });
      return audio;
    } catch (e) {
      if (i === steps.length - 1) throw e;
      console.error(`voice: ${step.engine} (${step.model}) failed, trying ${steps[i + 1].engine}: ${(e as Error).message}`);
    }
  }
  throw new UserError("err.invalidInput"); // unreachable: planSpeech returns at least one step
}

const openaiBase = () => (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const openaiKey = () => {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new UserError("err.transcribeNotConfigured");
  return key;
};
const openaiVoice = (v?: string) => (v && (OPENAI_VOICES as readonly string[]).includes(v) ? v : process.env.OPENAI_TTS_VOICE || "coral");

/** The three speech providers behind one interface (continuity/speech.ts). All return MP3. */
const PROVIDERS: Record<VoiceEngine, (choice: VoiceChoice) => SpeechProvider> = {
  "openai-tts": () => ({
    engine: "openai-tts",
    async synthesize(input, model, locale, voice) {
      const key = openaiKey();
      const res = await fetch(`${openaiBase()}/audio/speech`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          model,
          voice: openaiVoice(voice),
          input,
          instructions: ACCENT[locale as Locale] ?? ACCENT.he,
          response_format: "mp3",
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) throw new UserError("err.transcribeFailed", { reason: `TTS HTTP ${res.status}` }, 502);
      return Buffer.from(await res.arrayBuffer());
    },
  }),
  "openai-audio": () => ({
    engine: "openai-audio",
    async synthesize(input, model, locale, voice) {
      const key = openaiKey();
      const res = await fetch(`${openaiBase()}/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
        body: JSON.stringify({
          model,
          modalities: ["text", "audio"],
          audio: { voice: openaiVoice(voice), format: "mp3" },
          messages: [
            {
              role: "system",
              content: `You are a voice actor. Read the user's text aloud exactly as written, word for word, in natural native ${LANG[locale] ?? LANG.he}, as if you are saying it yourself to a customer on the phone right now (talking, not reading). Do not add, drop or change any word, and do not answer it. ${ACCENT[locale as Locale] ?? ""}`,
            },
            { role: "user", content: input },
          ],
        }),
        signal: AbortSignal.timeout(60_000),
      });
      const j = (await res.json().catch(() => ({}))) as { choices?: { message?: { audio?: { data?: string } } }[]; error?: { message?: string } };
      const data = j.choices?.[0]?.message?.audio?.data;
      if (!res.ok || !data) throw new UserError("err.transcribeFailed", { reason: `audio ${res.status} ${j.error?.message ?? ""}`.trim() }, 502);
      return Buffer.from(data, "base64");
    },
  }),
  elevenlabs: (choice) => ({
    engine: "elevenlabs",
    synthesize: (input, model, locale, voice) => elevenlabs(input, locale as Locale, { ...choice, voice, model }),
  }),
};

async function elevenlabs(input: string, locale: Locale, choice: VoiceChoice) {
  const key = process.env.ELEVENLABS_API_KEY;
  const id = choice.voice || process.env.ELEVENLABS_VOICE_ID;
  const model = choice.model || process.env.ELEVENLABS_MODEL || "eleven_v3";
  const num = (v: number | undefined, env: string | undefined) => (v ?? (env ? Number(env) : undefined));
  const stability = num(choice.stability, process.env.ELEVENLABS_STABILITY);
  const speed = num(choice.speed, process.env.ELEVENLABS_SPEED);
  const tag = choice.tag ?? process.env.ELEVENLABS_TAG ?? "";
  const voice_settings: Record<string, number> = {};
  if (stability !== undefined && !Number.isNaN(stability)) voice_settings.stability = stability;
  if (speed !== undefined && !Number.isNaN(speed)) voice_settings.speed = speed;
  if (!key || !id) throw new UserError("err.transcribeNotConfigured");
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(id)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      text: tag && model === "eleven_v3" ? `${tag} ${input}` : input,
      model_id: model,
      language_code: locale,
      ...(Object.keys(voice_settings).length ? { voice_settings } : {}),
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new UserError("err.transcribeFailed", { reason: `ElevenLabs ${res.status} ${(await res.text()).slice(0, 120)}` }, 502);
  return Buffer.from(await res.arrayBuffer());
}

/** ElevenLabs voices this account can use (library and cloned), for picking one. */
export async function elevenlabsVoices() {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return [];
  const r = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": key } });
  const j = (await r.json().catch(() => ({}))) as { voices?: { voice_id: string; name: string; labels?: Record<string, string>; category?: string }[] };
  return (j.voices ?? []).map((v) => ({ id: v.voice_id, name: v.name, category: v.category ?? "", labels: v.labels ?? {} }));
}

const dir = () => path.join(ENV.dataDir, "voice");

/** Fixed phrases (greeting, "one moment", goodbye) are spoken once and reused for a day. */
const phrases = new Map<string, { id: string; at: number }>();
/** Drops the business's cached phrases (its voice changed). */
export function forgetPhrases(workspaceId: string) {
  for (const k of phrases.keys()) if (k.startsWith(`${workspaceId}|`)) phrases.delete(k);
}

export async function cachedClip(workspaceId: string, text: string, locale: Locale) {
  const key = `${workspaceId}|${locale}|${text}`;
  const hit = phrases.get(key);
  if (hit && hit.at > now() - 864e5 && clipPath(hit.id)) return hit.id;
  const id = saveClip(workspaceId, await speak(text, locale, { workspaceId }));
  if (phrases.size > 2000) phrases.clear();
  phrases.set(key, { id, at: now() });
  return id;
}

/** Keeps a clip for a week under an unguessable id, so WhatsApp (Twilio) can fetch it. */
export function saveClip(workspaceId: string, audio: Buffer) {
  const id = crypto.randomBytes(16).toString("hex");
  fs.mkdirSync(dir(), { recursive: true });
  fs.writeFileSync(path.join(dir(), `${id}.mp3`), audio);
  db().prepare("INSERT INTO voice_clips (id, workspace_id, created_at) VALUES (?,?,?)").run(id, workspaceId, now());
  const old = db().prepare("SELECT id FROM voice_clips WHERE created_at < ?").all(now() - 7 * 864e5) as { id: string }[];
  for (const o of old) fs.rmSync(path.join(dir(), `${o.id}.mp3`), { force: true });
  db().prepare("DELETE FROM voice_clips WHERE created_at < ?").run(now() - 7 * 864e5);
  return id;
}

export function clipPath(id: string) {
  if (!/^[a-f0-9]{32}$/.test(id)) return null;
  if (!db().prepare("SELECT 1 FROM voice_clips WHERE id = ?").get(id)) return null;
  const p = path.join(dir(), `${id}.mp3`);
  return fs.existsSync(p) ? p : null;
}

/** The ElevenLabs public voice library, filtered by language and gender (to find native voices). */
export async function elevenlabsLibrary(language: string, gender?: string) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return [];
  const q = new URLSearchParams({ language, page_size: "40", sort: "usage_character_count_1y" });
  if (gender) q.set("gender", gender);
  const r = await fetch(`https://api.elevenlabs.io/v1/shared-voices?${q}`, { headers: { "xi-api-key": key } });
  const j = (await r.json().catch(() => ({}))) as {
    voices?: { public_owner_id: string; voice_id: string; name: string; accent?: string; gender?: string; age?: string; use_case?: string; descriptive?: string; preview_url?: string; language?: string; category?: string }[];
  };
  return (j.voices ?? []).map((v) => ({
    ownerId: v.public_owner_id,
    id: v.voice_id,
    name: v.name,
    accent: v.accent ?? "",
    gender: v.gender ?? "",
    age: v.age ?? "",
    useCase: v.use_case ?? "",
    descriptive: v.descriptive ?? "",
    category: v.category ?? "",
    preview: v.preview_url ?? "",
  }));
}

/** Adds a library voice to the account so it can be used for speech. Returns its id in the account. */
export async function elevenlabsAdd(ownerId: string, voiceId: string, name: string) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new UserError("err.transcribeNotConfigured");
  const r = await fetch(`https://api.elevenlabs.io/v1/voices/add/${encodeURIComponent(ownerId)}/${encodeURIComponent(voiceId)}`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({ new_name: name.slice(0, 60) }),
  });
  const j = (await r.json().catch(() => ({}))) as { voice_id?: string; detail?: unknown };
  if (!r.ok || !j.voice_id) throw new UserError("err.transcribeFailed", { reason: `ElevenLabs add ${r.status} ${JSON.stringify(j.detail ?? "").slice(0, 120)}` }, 502);
  return j.voice_id;
}
