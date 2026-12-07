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

export const ttsReady = () => Boolean(process.env.OPENAI_API_KEY);

const ACCENT: Record<Locale, string> = {
  he: "Speak natural, warm, native Israeli Hebrew at a relaxed conversational pace, like a friendly person at a small business. Read numbers, times and prices the way Israelis say them.",
  it: "Parla in italiano naturale e cordiale, con pronuncia madrelingua dell'Italia centrale e ritmo colloquiale, come una persona gentile in una piccola attività. Leggi prezzi, orari, date e numeri come si dicono in Italia: 12,50 € = dodici euro e cinquanta; 19:30 = diciannove e trenta; i numeri di telefono a gruppi di cifre; @ = chiocciola; i numeri romani nelle vie come parole (Via XX Settembre = via venti settembre).",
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
  return sayAddresses(text, locale)
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_#>`|]/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\p{Extended_Pictographic}️?/gu, "")
    .replace(/\n{2,}/g, "\n")
    .trim()
    .slice(0, 3800);
}

export async function speak(text: string, locale: Locale): Promise<Buffer> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new UserError("err.transcribeNotConfigured");
  const input = speakable(text, locale);
  if (!input) throw new UserError("err.invalidInput");
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const res = await fetch(`${base}/audio/speech`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts",
      voice: process.env.OPENAI_TTS_VOICE || "coral",
      input,
      instructions: ACCENT[locale] ?? ACCENT.he,
      response_format: "mp3",
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new UserError("err.transcribeFailed", { reason: `TTS HTTP ${res.status}` }, 502);
  return Buffer.from(await res.arrayBuffer());
}

const dir = () => path.join(ENV.dataDir, "voice");

/** Fixed phrases (greeting, "one moment", goodbye) are spoken once and reused for a day. */
const phrases = new Map<string, { id: string; at: number }>();
export async function cachedClip(workspaceId: string, text: string, locale: Locale) {
  const key = `${workspaceId}|${locale}|${text}`;
  const hit = phrases.get(key);
  if (hit && hit.at > now() - 864e5 && clipPath(hit.id)) return hit.id;
  const id = saveClip(workspaceId, await speak(text, locale));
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
