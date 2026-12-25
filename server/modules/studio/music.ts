import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { at } from "../../atWork";
import { ENV } from "../../env";
import { db, newId, now } from "../../db";
import { MUSIC_OUTPUT_FORMAT, planMusic, type MusicProvider } from "../continuity/music";

/**
 * Original background music for the studio's videos, made by ElevenLabs Eleven Music: trained on
 * licensed music and cleared for commercial use on paid plans (film and TV aside). Always
 * instrumental, and the brief never names an artist, a song or lyrics (their Music Terms).
 * Each track is the business's own and is kept in its library, so a video can reuse one.
 */

const require = createRequire(import.meta.url);
const ffmpegPath = (): string => process.env.FFMPEG_PATH || (require("ffmpeg-static") as string);

type Fetch = typeof fetch;
let fetcher: Fetch | null = null;
/** Tests replace the ElevenLabs call. */
export function setMusicFetch(f: Fetch | null) {
  fetcher = f;
}

/** On when ElevenLabs is connected; STUDIO_MUSIC=off turns it off. Never calls out from tests unless faked. */
export const musicReady = () =>
  Boolean(process.env.ELEVENLABS_API_KEY) && process.env.STUDIO_MUSIC !== "off" && (!process.env.VITEST || fetcher !== null);

/** New tracks a business may have made in a month (each costs us music minutes); after that, its library is reused. */
const monthlyCap = () => Number(process.env.STUDIO_MUSIC_MONTHLY || 30);

export type Track = { id: string; workspace_id: string; file: string; brief: string; seconds: number; created_at: number; /** Set when an earlier track was used instead of a new one. */ reused?: true };

const musicDir = (ws: string) => {
  const dir = path.join(ENV.dataDir, "media", ws, "music");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
export const trackPath = (t: Track) => path.join(musicDir(t.workspace_id), t.file);

export function getTrack(ws: string, id: string) {
  return (db().prepare("SELECT * FROM music_tracks WHERE id = ? AND workspace_id = ?").get(id, ws) as Track | undefined) ?? null;
}

function tracksThisMonth(ws: string) {
  const d = new Date();
  const since = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  return (db().prepare("SELECT COUNT(*) AS n FROM music_tracks WHERE workspace_id = ? AND created_at >= ?").get(ws, since) as { n: number }).n;
}

// Names of people, songs and bands are not allowed in the brief: anything capitalised after
// "like", "in the style of", "by" or "à la" is dropped, and quotes (song titles) go too.
const STYLE_OF = /\b(?:in the style of|like|by|inspired by|à la|a la|similar to|reminiscent of)\s+["'“”‘’]?[A-Z][\w'’.-]*(?:\s+[A-Z][\w'’.-]*)*["'“”‘’]?/g;
export function cleanBrief(brief: string) {
  return brief
    .replace(STYLE_OF, "")
    .replace(/["“”][^"“”]{1,60}["“”]/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;])/g, "$1")
    .replace(/([,;])(?:\s*[,;])+/g, "$1")
    .replace(/^[\s,;.]+|[\s,;]+$/g, "")
    .slice(0, 400);
}

/** The words sent to the model: the brief plus the fixed frame (instrumental, made for an ad). */
export function musicPrompt(brief: string, seconds: number) {
  const b = cleanBrief(brief) || "warm, modern, upbeat";
  return `Instrumental background music for a ${Math.round(seconds)}-second social media video ad for a small local business. ${b}. Clean mix that leaves room for text on screen, a clear start and a gentle ending. No vocals.`;
}

/** A generic brief for a business that has none yet, from its tone. */
export function defaultBrief(ws: string) {
  const w = db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string } | undefined;
  let tone = "";
  try {
    tone = String((JSON.parse(w?.profile || "{}") as { tone?: string }).tone ?? "");
  } catch {
    /* no profile */
  }
  if (/formal|professional|מקצועי|רשמי|professionale/i.test(tone)) return "elegant, confident, light piano and soft strings, medium tempo";
  if (/fun|playful|כיפי|שובב|divertente/i.test(tone)) return "playful, bright, light percussion and plucked guitar, upbeat tempo";
  return "warm, friendly, modern acoustic pop feel, light percussion, medium tempo";
}

/** The ElevenLabs provider behind continuity/music.ts. `model` null = no model_id (ElevenLabs' default, as before 7D.13). */
export const elevenMusic: MusicProvider = {
  name: "elevenlabs",
  compose: (prompt, seconds, model) => compose(prompt, seconds, model),
};

async function compose(prompt: string, seconds: number, model: string | null = null) {
  const f = fetcher ?? fetch;
  const res = await f(`https://api.elevenlabs.io/v1/music?output_format=${MUSIC_OUTPUT_FORMAT}`, {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, music_length_ms: Math.round(Math.min(120, Math.max(5, seconds)) * 1000), force_instrumental: true, ...(model ? { model_id: model } : {}) }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`music ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return Buffer.from(await res.arrayBuffer());
}

/** One part of a piece written to measure: how long it is, and what is heard in it. */
export type Part = { text: string; duration_ms: number; positive_styles: string[]; negative_styles: string[] };
/** Eleven Music writes in parts of exact length from this model on. */
export const PARTS_MODEL = () => process.env.REEL_MUSIC_MODEL?.trim() || "music_v2_5";
export class MusicRefused extends Error {}
/** A key of its own opens the composer for the director's films alone: ELEVENLABS_API_KEY also turns on voices, captions, effects and music everywhere else. */
const composerKey = () => process.env.REEL_ELEVENLABS_KEY?.trim() || process.env.ELEVENLABS_API_KEY || "";
export const composerReady = () => Boolean(composerKey()) && (!process.env.VITEST || fetcher !== null);
/**
 * A piece in parts of exact length (reel/compose.ts). Throws MusicRefused when nothing was made and nothing is paid:
 * their rules refused the words, or the account may not. Any other error leaves open whether it was made.
 */
export async function composeParts(parts: Part[]): Promise<Buffer> {
  // The finer file is for the larger plans: refused, the usual one is asked for.
  for (const format of ["mp3_48000_192", MUSIC_OUTPUT_FORMAT]) {
    const res = await (fetcher ?? fetch)(`https://api.elevenlabs.io/v1/music?output_format=${format}`, {
      method: "POST",
      headers: { "xi-api-key": composerKey(), "Content-Type": "application/json" },
      body: JSON.stringify({ composition_plan: { chunks: parts.map((p) => ({ ...p, context_adherence: "high" })) }, model_id: PARTS_MODEL() }),
      signal: AbortSignal.timeout(240_000),
    });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    const said = (await res.text()).slice(0, 600);
    if (res.status >= 500) throw new Error(`music ${res.status}: ${said}`);
    if (format !== MUSIC_OUTPUT_FORMAT && /output_format|format|192/i.test(said)) continue;
    throw new MusicRefused(`music ${res.status}: ${said}`);
  }
  throw new MusicRefused("music: no format was accepted");
}
/** Puts a piece into the business's own library, and gives its id. */
export function keepTrack(ws: string, mp3: Buffer, brief: string, seconds: number): string {
  const id = newId(), file = `${id}.mp3`;
  fs.writeFileSync(path.join(musicDir(ws), file), mp3);
  db().prepare("INSERT INTO music_tracks (id, workspace_id, file, brief, seconds, created_at) VALUES (?,?,?,?,?,?)").run(id, ws, file, brief.slice(0, 400), Math.round(seconds), now());
  return id;
}

/**
 * A track for a video of this length: a new one while the month's allowance lasts (if ElevenLabs
 * refuses the brief, once more with a plain one), else the latest one in the library. Null when
 * there is no music at all, so the video goes out silent rather than failing.
 */
export async function trackFor(ws: string, brief: string, seconds: number, opts: { fresh?: boolean } = {}): Promise<Track | null> {
  // 7D.13 F: a shut-down music model is never called (continuity/music.ts); the reason is logged for the admin.
  const plan = musicReady() ? planMusic() : "blocked";
  if (musicReady() && plan !== "blocked" && tracksThisMonth(ws) < monthlyCap()) {
    at("music");
    for (const b of [brief, defaultBrief(ws)]) {
      try {
        const mp3 = await elevenMusic.compose(musicPrompt(b, seconds), seconds + 1, plan.modelId);
        const id = newId();
        const file = `${id}.mp3`;
        fs.writeFileSync(path.join(musicDir(ws), file), mp3);
        db()
          .prepare("INSERT INTO music_tracks (id, workspace_id, file, brief, seconds, created_at) VALUES (?,?,?,?,?,?)")
          .run(id, ws, file, cleanBrief(b), Math.round(seconds + 1), now());
        return getTrack(ws, id);
      } catch (e) {
        console.error("music:", (e as Error).message);
      }
    }
  }
  // Over the allowance or the model failed: an earlier track of the business (another one, when a change was asked).
  const rows = db().prepare("SELECT * FROM music_tracks WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 20").all(ws) as unknown as Track[];
  const usable = rows.filter((t) => fs.existsSync(trackPath(t)));
  if (!usable.length) return null;
  const pick = opts.fresh && usable.length > 1 ? usable[1 + Math.floor(Math.random() * (usable.length - 1))] : usable[0];
  // Marked: an earlier track, not one made for this video (F08: never called "made for it").
  return { ...pick, reused: true };
}

function run(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(ffmpegPath(), args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed (${code}): ${err.split("\n").slice(-6).join(" ")}`))));
  });
}

/**
 * Puts a track under a video: the picture is copied as is, the music is cut to the video's length
 * with a short fade in and a longer fade out. Any old soundtrack is dropped (changing the music of
 * a reel); with `underSpeech` the video's own sound (speech) stays on top and the music goes
 * quietly underneath.
 */
export async function addMusic(video: string, track: string, out: string, seconds: number, opts: { underSpeech?: boolean } = {}) {
  const fadeOut = Math.max(0, seconds - 1.2).toFixed(2);
  // Any silence before the first note goes, so the music's first beat is the picture's first frame.
  const music = `[1:a]silenceremove=start_periods=1:start_threshold=-45dB,atrim=0:${seconds.toFixed(2)},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.4,afade=t=out:st=${fadeOut}:d=1.2`;
  const filter = opts.underSpeech
    ? `${music},volume=0.14[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`
    : `${music},volume=0.9[a]`;
  await run(["-y", "-i", video, "-i", track, "-filter_complex", filter, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-t", seconds.toFixed(2), out]);
}
