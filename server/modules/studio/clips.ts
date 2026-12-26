import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { z } from "zod";
import { at, heard } from "../../atWork";
import { db, newId, now, logActivity } from "../../db";
import { ENV } from "../../env";
import { UserError } from "../../errors";
import { resolveModel, tryResolveModel } from "../continuity/retirements";
import { workspaceLocale, wsText } from "../../locale";
import { languageName } from "../../../shared/locale";
import { WORDS_A_SECOND } from "../../../shared/prompter";
import { contrast, parseBrandKit } from "../../../shared/brandkit";
import { assertMedia } from "../../plans";
import { errorForPerson, generateStructured } from "../../llm";
import { begin, type OnBoard } from "../now";
import { dropKept } from "../small";
import { renderPng, fontCss } from "./render";

/**
 * From a phone video to ready Reels, the "small CapCut" of the studio:
 *  1. the owner uploads a video (up to 500 MB, 30 minutes);
 *  2. it is transcribed with a time for every word (ElevenLabs Scribe, or OpenAI Whisper);
 *  3. the owner reads the transcript, corrects it and approves it: nothing is made before that;
 *  4. of a take from the teleprompter the whole becomes a Reel; of any other video the AI picks the 1-3 moments
 *     that stand on their own as short videos, each with a hook title;
 *  5. one click renders a clip: silences and filler words cut, vertical 9:16 (or square), Hebrew or
 *     Italian captions with the spoken word highlighted, the hook title over the first seconds.
 * The finished clip is a studio video like any other: download it or publish it from the studio.
 */

const require = createRequire(import.meta.url);
const ffmpegPath = (): string => process.env.FFMPEG_PATH || (require("ffmpeg-static") as string);

export const MAX_BYTES = 500 * 1024 * 1024;
const MAX_SECONDS = 30 * 60;

function ffmpeg(args: string[], opts: { capture?: boolean } = {}) {
  return new Promise<string>((resolve, reject) => {
    const p = spawn(ffmpegPath(), args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err = opts.capture ? err + d : (err + d).slice(-6000)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 || opts.capture ? resolve(err) : reject(new Error(`ffmpeg failed (${code}): ${err.split("\n").slice(-6).join(" ")}`))));
  });
}

/** Duration and display size (after the phone's rotation flag) from ffmpeg's own report. */
export async function probe(file: string) {
  const out = await ffmpeg(["-hide_banner", "-i", file], { capture: true });
  const d = out.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
  const v = out.match(/Video: [^\n]*?(\d{2,5})x(\d{2,5})/);
  if (!v) throw new UserError("video.unreadable");
  let duration = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0;
  // Videos recorded in the browser (WebM) often carry no duration: read it by decoding once.
  if (!duration) {
    const full = await ffmpeg(["-hide_banner", "-i", file, "-f", "null", "-"], { capture: true });
    const times = [...full.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
    const t = times[times.length - 1];
    if (t) duration = Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]);
  }
  if (!duration) throw new UserError("video.unreadable");
  let [w, h] = [Number(v[1]), Number(v[2])];
  if (/rotation of -?90|rotate\s*:\s*-?(90|270)/.test(out)) [w, h] = [h, w];
  return { duration, width: w, height: h, audio: /Audio: /.test(out) };
}

// ---- Storage ---------------------------------------------------------------------------------

/** `off`: the owner took it out of the transcript, so it is not in the captions, and what was said there is not in the video. */
export type Word = { text: string; start: number; end: number; off?: true };
export type Highlight = { start: number; end: number; title: string; why: string };
type VideoRow = {
  id: string;
  workspace_id: string;
  name: string;
  file: string;
  size: number;
  duration: number;
  width: number;
  height: number;
  /** `check`: transcribed, and waiting for the owner to approve the words. */
  status: "uploaded" | "transcribing" | "check" | "ready" | "failed";
  /** A take from the teleprompter becomes a Reel as a whole, under this title. */
  auto: string | null;
  /** The camera gave a mirror picture: turned round in everything made from it. */
  flip: number;
  /** The owner has approved the words. */
  checked: number;
  words: string;
  highlights: string;
  error: string;
  created_at: number;
};

const dir = (ws: string) => {
  const d = path.join(ENV.dataDir, "media", ws);
  fs.mkdirSync(d, { recursive: true });
  return d;
};

export function getVideo(ws: string, id: string) {
  return db().prepare("SELECT * FROM videos WHERE id = ? AND workspace_id = ?").get(id, ws) as VideoRow | undefined;
}
/** Where the video lies, as the owner sent it. */
export const videoPath = (v: VideoRow) => path.join(dir(v.workspace_id), v.file);

export function videoView(v: VideoRow, whole = v.status === "check") {
  const clips = db().prepare("SELECT id, title, status, media_id, error, created_at FROM video_clips WHERE video_id = ? ORDER BY created_at DESC").all(v.id);
  return { id: v.id, name: v.name, duration: v.duration, width: v.width, height: v.height, status: v.status, error: v.error, highlights: JSON.parse(v.highlights || "[]") as Highlight[], created_at: v.created_at, clips, auto: v.auto, flip: !!v.flip, checked: !!v.checked, ...(whole && { lines: transcript(JSON.parse(v.words || "[]") as Word[]) }) };
}

export function listVideos(ws: string) {
  return (db().prepare("SELECT * FROM videos WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 20").all(ws) as VideoRow[]).map((v) => videoView(v));
}

type Sent = { autoClip?: string; flip?: boolean; /** Who sent it. */ by?: string };
/** Saves an uploaded video stream to disk; probes it; starts the transcription in the background. */
export async function saveVideo(ws: string, name: string, stream: NodeJS.ReadableStream, opts: Sent = {}) {
  const id = newId();
  const full = path.join(dir(ws), `src-${id}.mp4`);
  let size = 0;
  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(full);
    stream.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BYTES) {
        stream.removeAllListeners("data");
        out.destroy();
        reject(new UserError("video.tooBig", undefined, 413));
      }
    });
    stream.on("error", reject);
    out.on("error", reject);
    out.on("finish", resolve);
    stream.pipe(out);
  }).catch((e) => {
    fs.rmSync(full, { force: true });
    throw e;
  });
  return arrived(ws, id, name, size, opts);
}

/** The whole file is there: is it a video, and then on to its words. */
async function arrived(ws: string, id: string, name: string, size: number, opts: Sent) {
  const file = `src-${id}.mp4`, full = path.join(dir(ws), file);
  const info = await probe(full).catch((e) => {
    fs.rmSync(full, { force: true });
    throw e;
  });
  if (info.duration > MAX_SECONDS) {
    fs.rmSync(full, { force: true });
    throw new UserError("video.tooLong", undefined, 413);
  }
  db()
    .prepare("INSERT INTO videos (id, workspace_id, name, file, size, duration, width, height, status, words, highlights, error, created_at, auto, flip) VALUES (?,?,?,?,?,?,?,?,'uploaded','[]','[]','',?,?,?)")
    .run(id, ws, name.slice(0, 120), file, size, info.duration, info.width, info.height, now(), opts.autoClip ?? null, opts.flip ? 1 : 0);
  // On the board from now on: others may be before it in the queue.
  const seen = begin(ws, { ...BOARD, path: "/api/studio/videos", id: `video:${id}`, kind: "video", title: opts.autoClip || name, by: opts.by });
  void queue(() => heard(seen.hear, () => transcribe(ws, id, seen)));
  return videoView(getVideo(ws, id)!);
}

// ---- A video that comes in parts -------------------------------------------------------------
// A phone sends it a few megabytes at a time. Whatever cuts it off (another app, a locked screen, a lost connection, a
// new version of ours, a closed window), it goes on from the last byte that is here (client/src/lib/takes.ts).

type UploadRow = { id: string; workspace_id: string; user_id: string; name: string; size: number; auto: string | null; flip: number; created_at: number };
const UPLOAD_KEPT = 3 * 864e5;
const partFile = (ws: string, id: string) => path.join(dir(ws), `up-${id}.part`);
const here = (file: string) => (fs.existsSync(file) ? fs.statSync(file).size : 0);
const getUpload = (ws: string, id: string) => db().prepare("SELECT * FROM video_uploads WHERE id = ? AND workspace_id = ?").get(id, ws) as UploadRow | undefined;
function dropUpload(u: { id: string; workspace_id: string }) {
  fs.rmSync(partFile(u.workspace_id, u.id), { force: true });
  db().prepare("DELETE FROM video_uploads WHERE id = ?").run(u.id);
}

/** What the business's videos take on our disk, with those on their way. */
export const videoBytes = (ws: string) =>
  (db().prepare("SELECT (SELECT coalesce(sum(size),0) FROM videos WHERE workspace_id = ?) + (SELECT coalesce(sum(size),0) FROM video_uploads WHERE workspace_id = ?) AS b").get(ws, ws) as { b: number }).b;

export function beginUpload(ws: string, name: string, size: number, opts: Sent = {}) {
  if (size > MAX_BYTES) throw new UserError("video.tooBig", undefined, 413);
  // Begun and never gone on with.
  for (const u of db().prepare("SELECT id, workspace_id FROM video_uploads WHERE created_at < ?").all(now() - UPLOAD_KEPT) as UploadRow[]) dropUpload(u);
  const id = newId();
  db().prepare("INSERT INTO video_uploads (id, workspace_id, user_id, name, size, auto, flip, created_at) VALUES (?,?,?,?,?,?,?,?)").run(id, ws, opts.by ?? "", name.slice(0, 120), size, opts.autoClip ?? null, opts.flip ? 1 : 0, now());
  return { id };
}

/** How much of it is here. It keeps its name as a video, so whoever missed the last answer still learns that all of it has come. */
export function uploadState(ws: string, id: string): { at: number; done?: true } {
  const u = getUpload(ws, id);
  if (u) return { at: here(partFile(ws, id)) };
  const v = getVideo(ws, id);
  if (!v) throw new UserError("err.notFound", undefined, 404);
  return { at: v.size, done: true };
}

const taking = new Map<string, Promise<unknown>>();
/** The next part, from byte `at` on. Not where we are: nothing is taken, and the answer says where to go on. */
export function addPart(ws: string, id: string, at: number, stream: Readable, length = 0): Promise<{ at: number; done?: true }> {
  const work = async () => {
    const u = getUpload(ws, id), file = partFile(ws, id);
    if (!u || at !== here(file)) {
      stream.resume();
      return uploadState(ws, id);
    }
    if (at + length > u.size) {
      stream.resume();
      dropUpload(u);
      throw new UserError("video.unreadable");
    }
    const out = fs.createWriteStream(file, { flags: "a" }), shut = new Promise<void>((r) => void out.once("close", () => r()));
    let broken: Error | undefined;
    out.once("error", (e: NodeJS.ErrnoException) => void (e.syscall && (broken = e)));
    let size = at;
    stream.on("data", (c: Buffer) => (size += c.length) > u.size && stream.destroy(new Error("more than was said")));
    // Cut off in the middle: what came stays, and the next part begins there.
    await pipeline(stream, out).catch(() => {});
    await shut;
    // Our own disk refused it: that is said, not passed off as a part cut off on the way.
    if (broken) throw broken;
    size = here(file);
    if (size > u.size) {
      dropUpload(u);
      throw new UserError("video.unreadable");
    }
    if (size < u.size) return { at: size };
    fs.renameSync(file, path.join(dir(ws), `src-${id}.mp4`));
    try {
      await arrived(ws, id, u.name, size, { autoClip: u.auto ?? undefined, flip: !!u.flip, by: u.user_id });
    } finally {
      dropUpload(u);
    }
    return { at: size, done: true as const };
  };
  const next = (taking.get(id) ?? Promise.resolve()).then(work, work);
  taking.set(id, next);
  const over = () => taking.get(id) === next && taking.delete(id);
  next.then(over, over);
  return next;
}
export const cancelUpload = (ws: string, id: string) => {
  const u = getUpload(ws, id);
  if (u) dropUpload(u);
};

export function deleteVideo(ws: string, id: string) {
  const v = getVideo(ws, id);
  if (!v) return;
  fs.rmSync(videoPath(v), { force: true });
  dropKept(ws, `${id}.`);
  db().prepare("DELETE FROM video_clips WHERE video_id = ?").run(id);
  db().prepare("DELETE FROM videos WHERE id = ?").run(id);
}

/** Heavy work (transcription, ffmpeg) runs one job at a time, so the server stays responsive. */
let chain: Promise<unknown> = Promise.resolve();
function queue<T>(job: () => Promise<T>) {
  const next = chain.then(job, job);
  chain = next.catch(() => {});
  return next;
}

// ---- Transcription ---------------------------------------------------------------------------

async function scribe(audio: Buffer, locale: string): Promise<Word[]> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: "audio/mpeg" }), "audio.mp3");
  form.append("model_id", process.env.ELEVENLABS_STT_MODEL || "scribe_v1");
  form.append("language_code", locale === "it" ? "ita" : "heb");
  form.append("timestamps_granularity", "word");
  form.append("tag_audio_events", "false");
  const res = await fetch("https://api.elevenlabs.io/v1/speech-to-text", { method: "POST", headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY! }, body: form, signal: AbortSignal.timeout(600_000) });
  const data = (await res.json().catch(() => ({}))) as { words?: { text: string; start: number; end: number; type?: string }[]; detail?: unknown };
  if (!res.ok || !data.words) throw new Error(`ElevenLabs STT ${res.status}: ${JSON.stringify(data.detail ?? "").slice(0, 200)}`);
  return data.words.filter((w) => (w.type ?? "word") === "word" && w.text.trim()).map((w) => ({ text: w.text.trim(), start: w.start, end: w.end }));
}

async function whisper(audio: Buffer, locale: string, model = "whisper-1"): Promise<Word[]> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: "audio/mpeg" }), "audio.mp3");
  form.append("model", model);
  form.append("language", locale);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  const base = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
  const res = await fetch(`${base}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: form, signal: AbortSignal.timeout(600_000) });
  const data = (await res.json().catch(() => ({}))) as { words?: { word: string; start: number; end: number }[]; error?: { message?: string } };
  if (!res.ok || !data.words) throw new Error(`Whisper ${res.status}: ${data.error?.message ?? ""}`);
  return data.words.map((w) => ({ text: w.word.trim(), start: w.start, end: w.end })).filter((w) => w.text);
}

export const clipsReady = () => Boolean(process.env.ELEVENLABS_API_KEY || process.env.OPENAI_API_KEY);

export async function transcribeWords(file: string, locale: string): Promise<Word[]> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stt-"));
  try {
    const mp3 = path.join(tmp, "a.mp3");
    await ffmpeg(["-y", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "48k", mp3]);
    const audio = fs.readFileSync(mp3);
    if (process.env.ELEVENLABS_API_KEY) {
      try {
        return await scribe(audio, locale);
      } catch (e) {
        // 7D.13 F: whisper-1 is never called from its shutdown date (no documented successor has word timestamps).
        if (!process.env.OPENAI_API_KEY || !tryResolveModel("whisper-1")) throw e;
        console.error("scribe failed, trying whisper:", (e as Error).message);
      }
    }
    const model = resolveModel("whisper-1").model; // throws a clear ModelRetiredError once shut down with no successor
    if (audio.length > 25 * 1024 * 1024) throw new UserError("video.tooLong", undefined, 413);
    return await whisper(audio, locale, model);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ---- Highlights ------------------------------------------------------------------------------

/** Sentence by sentence, or up to a pause. */
function rows(words: Word[]) {
  const out: Word[][] = [];
  let cur: Word[] = [];
  const flush = () => {
    if (cur.length) out.push(cur);
    cur = [];
  };
  words.forEach((w, i) => {
    const gap = i > 0 ? w.start - words[i - 1].end : 0;
    if (cur.length && (gap > 0.8 || cur.length >= 28)) flush();
    cur.push(w);
    if (/[.!?…]$/.test(w.text)) flush();
  });
  flush();
  return out;
}
type Said = { start: number; end: number; text: string };
/** For the owner to read and correct. A line they emptied stays, empty. */
const transcript = (words: Word[]): Said[] => rows(words).map((r) => ({ start: r[0].start, end: r[r.length - 1].end, text: r.filter((w) => !w.off).map((w) => w.text).join(" ") }));
/** The same as the model reads it: only what stays. */
export const sentences = (words: Word[]): Said[] => transcript(words.filter((w) => !w.off));

/** `tokens` in the time from `start` to `end`, each by its length. */
function spread(tokens: string[], start: number, end: number): Word[] {
  const all = tokens.reduce((n, x) => n + x.length + 1, 0);
  let t = start;
  return tokens.map((text) => ({ text, start: t, end: (t += ((end - start) * (text.length + 1)) / all) }));
}
/**
 * One line as the owner wrote it, on the times of what was said: a word they left keeps its time, what they wrote in
 * place of others takes the time of those, and a word they took out is off.
 */
function rewrite(was: Word[], text: string): Word[] {
  const to = text.split(/\s+/).filter(Boolean), a = was.map((w) => bareWord(w.text) || w.text), b = to.map((x) => bareWord(x) || x);
  // The longest run of words both have, in order.
  const long = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) long[i][j] = a[i] === b[j] ? long[i + 1][j + 1] + 1 : Math.max(long[i + 1][j], long[i][j + 1]);
  const out: Word[] = [];
  const between = (old: Word[], fresh: string[], next?: Word) => {
    if (!fresh.length) return void out.push(...old.map((w) => ({ ...w, off: true as const })));
    if (old.length) return void out.push(...(old.length === fresh.length ? fresh.map((x, i) => ({ text: x, start: old[i].start, end: old[i].end })) : spread(fresh, old[0].start, old[old.length - 1].end)));
    // Written in where nothing was heard: in the pause there, or together with the word before it (or after).
    const prev = out[out.length - 1], from = prev?.end ?? next?.start ?? 0, till = next?.start ?? from;
    if (till - from > 0.12 * fresh.length) out.push(...spread(fresh, from, till));
    else if (prev && !prev.off) out.splice(-1, 1, ...spread([prev.text, ...fresh], prev.start, prev.end));
    else if (next) Object.assign(next, { text: `${fresh.join(" ")} ${next.text}` });
  };
  let i = 0, j = 0, i0 = 0, j0 = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      const kept: Word = { text: to[j], start: was[i].start, end: was[i].end };
      between(was.slice(i0, i), to.slice(j0, j), kept);
      out.push(kept);
      i0 = ++i;
      j0 = ++j;
    } else if (long[i + 1][j] >= long[i][j + 1]) i++;
    else j++;
  }
  between(was.slice(i0), to.slice(j0));
  return out;
}
/** The transcript after the owner went over it, line by line as they were shown (`transcript`). */
export function corrected(words: Word[], lines: string[]): Word[] {
  const was = rows(words);
  if (was.length !== lines.length) throw new UserError("video.changed", undefined, 409);
  return was.flatMap((r, i) => rewrite(r, lines[i]));
}

const Picks = z.object({
  clips: z
    .array(z.object({ start: z.number(), end: z.number(), title: z.string(), why: z.string() }))
    .describe("1 to 3 moments, best first"),
});

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/** Snaps a range to whole words: from the first word that starts in it to the last that ends in it. */
export function snap(words: Word[], start: number, end: number) {
  const inside = words.filter((w) => w.start >= start - 0.3 && w.end <= end + 0.3);
  if (!inside.length) return null;
  return { start: inside[0].start, end: inside[inside.length - 1].end };
}

async function pickHighlights(ws: string, words: Word[], duration: number): Promise<Highlight[]> {
  const locale = workspaceLocale(ws);
  const lines = sentences(words).map((s) => `[${fmt(s.start)}-${fmt(s.end)}] ${s.text}`);
  if (!lines.length) return [];
  const short = duration <= 75;
  const r = await generateStructured({
    workspaceId: ws,
    feature: "studio:highlights",
    schema: Picks,
    system: `You are a short-form video editor for a small local business. From the transcript of the owner's video, choose the moments that work on their own as a Reel / TikTok / Short: a clear start (a hook in the first seconds), one idea, a natural end. Prefer concrete, surprising, useful or emotional moments; skip greetings, "so…" warm-ups and trailing endings. Each clip 15-60 seconds (shorter is better when it still makes sense). ${short ? "The whole video is short: one clip may be most of it." : "Choose 1 to 3 clips that do not overlap."} Times are in seconds from the transcript's [m:ss] marks. For each clip write "title": a hook of 2-6 words in ${languageName(locale)} for the top of the video (no emoji, no hashtags, not clickbait), and "why": one short sentence in ${languageName(locale)} on why it works.`,
    prompt: lines.join("\n"),
  });
  const out: Highlight[] = [];
  for (const c of r.clips.slice(0, 3)) {
    const s = snap(words, Math.max(0, c.start), Math.min(duration, c.end));
    if (!s || s.end - s.start < 5 || s.end - s.start > 120) continue;
    if (out.some((o) => s.start < o.end && s.end > o.start)) continue;
    out.push({ start: s.start, end: s.end, title: c.title.trim().slice(0, 80), why: c.why.trim().slice(0, 240) });
  }
  return out;
}

/** The words first. Then it waits for the owner: nothing is made of a video before they have approved what is said in it. */
const transcribe = (ws: string, id: string, seen: OnBoard) =>
  onVideo(ws, id, seen, async (v) => {
    at("spoken");
    const words = (await probe(videoPath(v))).audio ? await transcribeWords(videoPath(v), workspaceLocale(ws)) : [];
    db().prepare("UPDATE videos SET words = ?, status = 'check', error = '' WHERE id = ?").run(JSON.stringify(words), id);
  });
/** Of approved words: the moments that stand on their own. */
const pick = (ws: string, id: string, seen: OnBoard) =>
  onVideo(ws, id, seen, async (v) => {
    at("studio:highlights");
    const highlights = await pickHighlights(ws, JSON.parse(v.words) as Word[], v.duration);
    db().prepare("UPDATE videos SET status = 'ready', highlights = ?, error = '' WHERE id = ?").run(JSON.stringify(highlights), id);
  });

/** The longest a clip may be, and so the longest take that becomes one as a whole. */
const CLIP_SECONDS = 180;
/**
 * The owner has read the transcript: their corrections go into the captions, what they took out is cut out of the video,
 * and only now something is made of it: a take from the teleprompter becomes a Reel, and of any other video the moments
 * are picked. Also later, to correct it again.
 */
export function approveWords(ws: string, id: string, { lines, title }: { lines: string[]; title?: string }, by?: string) {
  const v = getVideo(ws, id);
  if (!v) throw new UserError("err.notFound", undefined, 404);
  if (v.status !== "check" && v.status !== "ready") throw new UserError("video.notReady", undefined, 409);
  const words = corrected(JSON.parse(v.words || "[]") as Word[], lines);
  if (words.length && words.every((w) => w.off)) throw new UserError("video.allCut");
  const whole = v.auto !== null && v.duration <= CLIP_SECONDS, name = (title ?? v.auto ?? "").trim();
  if (whole) assertMedia(ws); // said before anything is taken as approved
  const pickNow = !whole && words.length > 0;
  db().prepare("UPDATE videos SET words = ?, checked = 1, status = ?, auto = ?, error = '' WHERE id = ?").run(JSON.stringify(words), pickNow ? "transcribing" : "ready", v.auto === null ? null : name, id);
  if (whole) startClip(ws, id, { start: 0, end: v.duration, title: name, captions: true, cleanup: true, format: "vertical" }, { by });
  else if (pickNow) {
    const seen = begin(ws, { ...BOARD, path: `/api/studio/videos/${id}/words`, id: `moments:${id}`, kind: "moments", title: v.name, by });
    void queue(() => heard(seen.hear, () => pick(ws, id, seen)));
  }
  return videoView(getVideo(ws, id)!);
}

async function onVideo(ws: string, id: string, seen: OnBoard, work: (v: VideoRow) => Promise<void>) {
  const v = getVideo(ws, id);
  if (!v) return seen.gone(); // deleted meanwhile
  db().prepare("UPDATE videos SET status = 'transcribing' WHERE id = ?").run(id);
  try {
    await work(v);
    seen.end(true);
  } catch (e) {
    console.error("video analysis:", (e as Error).message);
    seen.end(false, { error: errorForPerson(e, workspaceLocale(ws)) });
    db().prepare("UPDATE videos SET status = 'failed', error = ? WHERE id = ?").run((e as Error).message.slice(0, 300), id);
  }
}

// ---- Editing ---------------------------------------------------------------------------------

/** Pure filler sounds, cut when "clean up" is on (never real words). */
const FILLERS: Record<string, Set<string>> = {
  he: new Set(["אה", "אהה", "אההה", "אמ", "אממ", "אמממ", "המ", "הממ", "אֶה", "eh", "uh", "um", "umm", "hmm"]),
  it: new Set(["eh", "ehm", "ehmm", "uhm", "mmm", "mh", "ehh", "uh", "um", "hmm"]),
};
const bareWord = (t: string) => t.toLowerCase().replace(/[.,!?…:;"'״׳-]/g, "");

/**
 * The parts of [start, end] to keep: every spoken word (minus fillers), with silences longer than
 * a natural pause cut out. Without `cleanup` everything, but for the words the owner took out.
 * Returns segments in source time.
 */
export function keepSegments(words: Word[], start: number, end: number, locale: string, cleanup: boolean) {
  const inRange = words.filter((w) => w.start >= start - 0.05 && w.end <= end + 0.05);
  const off = inRange.filter((w) => w.off);
  if (!inRange.length || (!cleanup && !off.length)) return [{ start, end }];
  const segs: { start: number; end: number }[] = [];
  if (!cleanup) {
    let from = start;
    inRange.forEach((w, i) => {
      if (!w.off) return;
      // Words taken out one after the other are one cut, with the moments between them.
      if (!inRange[i - 1]?.off && w.start - from > 0.05) segs.push({ start: from, end: w.start });
      from = Math.max(from, w.end);
    });
    if (end - from > 0.05) segs.push({ start: from, end });
    return segs.length ? segs : [{ start, end }];
  }
  const fill = FILLERS[locale] ?? FILLERS.he;
  for (const w of inRange) {
    if (w.off || fill.has(bareWord(w.text))) continue;
    // Never into a word that was taken out, on either side.
    const before = off.filter((o) => o.end <= w.start + 0.001).pop(), after = off.find((o) => o.start >= w.end - 0.001);
    const a = Math.max(start, w.start - 0.06, before?.end ?? 0);
    const b = Math.min(end, w.end + 0.12, after?.start ?? end);
    const last = segs[segs.length - 1];
    if (last && a - last.end <= 0.35 && !(before && before.start >= last.end - 0.001)) last.end = Math.max(last.end, b);
    else segs.push({ start: a, end: b });
  }
  return segs.length ? segs : [{ start, end }];
}

/** Where each kept word lands in the edited clip's own time. */
export function remapWords(words: Word[], segs: { start: number; end: number }[]) {
  const out: Word[] = [];
  let offset = 0;
  for (const s of segs) {
    for (const w of words) {
      if (w.start >= s.start - 0.001 && w.end <= s.end + 0.001) out.push({ text: w.text, start: w.start - s.start + offset, end: w.end - s.start + offset });
    }
    offset += s.end - s.start;
  }
  return { words: out, duration: offset };
}

/** Words that lean on the next one: a line that ends in one of them leaves the eye hanging. */
const LEANS = new Set(("של את עם על אל לא כל גם אם או כי זה זו אני הוא היא אנחנו יש אין עוד רק בלי בין לפני אחרי כמו מה מי איך " +
  "di a da in con su per tra fra il lo la i gli le un uno una e o ma che non del della dei delle al alla nel nella sul sulla è ho hai ha si mi ti ci").split(" "));
const ends = (w: Word) => /[.!?…]$/.test(w.text);
const wide = (l: Word[]) => l.reduce((n, x) => n + x.text.length + 1, -1);

/**
 * Lines that ran out of room are evened out: no word left alone after a full line, and none that leans on the
 * next one left at an end. A break at a pause or after a sentence stays where the speaker made it.
 */
function evened(lines: Word[][]) {
  for (let i = 0; i < lines.length - 1; i++) {
    const a = lines[i], b = lines[i + 1];
    if (ends(a[a.length - 1]) || b[0].start - a[a.length - 1].end > 0.6) continue;
    while (a.length > 1 && b.length < 4 && wide([a[a.length - 1], ...b]) <= 22 && ((b.length === 1 && a.length > 2) || LEANS.has(bareWord(a[a.length - 1].text)))) b.unshift(a.pop()!);
  }
  return lines;
}

/** Caption lines: up to 4 words / ~22 characters, broken at pauses and at the end of a sentence. */
export function captionLines(words: Word[]) {
  const lines: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    const len = cur.reduce((n, x) => n + x.text.length + 1, 0);
    const gap = cur.length ? w.start - cur[cur.length - 1].end : 0;
    const endOfSentence = cur.length > 0 && ends(cur[cur.length - 1]);
    if (cur.length && (cur.length >= 4 || len + w.text.length > 22 || gap > 0.6 || endOfSentence)) {
      lines.push(cur);
      cur = [];
    }
    cur.push(w);
  }
  if (cur.length) lines.push(cur);
  return evened(lines);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function captionHtml(market: "he" | "it", line: Word[], active: number, accent: string, w: number, h: number) {
  const dir = market === "he" ? "rtl" : "ltr";
  const words = line.map((x, i) => `<span class="w${i === active ? " on" : ""}">${esc(x.text)}</span>`).join(" ");
  return `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><style>${fontCss(market)}
*{margin:0;padding:0;box-sizing:border-box}html,body{width:${w}px;height:${h}px;background:transparent;overflow:hidden}
body{display:flex;align-items:center;justify-content:center;font-family:"Display","Body",sans-serif;font-weight:800}
p{max-width:${w - 120}px;text-align:center;font-size:${Math.round(w * 0.088)}px;line-height:1.15;color:#fff;text-wrap:balance;
  -webkit-text-stroke:${Math.round(w * 0.006)}px #000;paint-order:stroke fill;text-shadow:0 6px 24px rgba(0,0,0,.45)}
.w{display:inline-block;padding:0 .12em;border-radius:.18em}
.on{background:${accent};-webkit-text-stroke:0;color:${contrast(accent, "#FFFFFF") >= 3 ? "#fff" : "#111"};text-shadow:none}
</style></head><body><p>${words}</p></body></html>`;
}

function titleHtml(market: "he" | "it", title: string, w: number, h: number) {
  const dir = market === "he" ? "rtl" : "ltr";
  return `<!doctype html><html dir="${dir}"><head><meta charset="utf-8"><style>${fontCss(market)}
*{margin:0;padding:0;box-sizing:border-box}html,body{width:${w}px;height:${h}px;background:transparent;overflow:hidden}
body{display:flex;align-items:center;justify-content:center;font-family:"Display","Body",sans-serif;font-weight:800}
p{max-width:${w - 140}px;text-align:center;font-size:${Math.round(w * 0.072)}px;line-height:1.12;color:#111;background:#fff;
  padding:.35em .6em;border-radius:.3em;box-shadow:0 10px 40px rgba(0,0,0,.25);text-wrap:balance}
</style></head><body><p>${esc(title)}</p></body></html>`;
}

const SIZES = { vertical: [1080, 1920], square: [1080, 1080], original: [0, 0] } as const;
export type ClipFormat = keyof typeof SIZES;

/** Renders one clip and saves it as a studio video. */
async function renderClip(ws: string, clipId: string, seen: OnBoard) {
  const c = db().prepare("SELECT * FROM video_clips WHERE id = ?").get(clipId) as { id: string; video_id: string; title: string; opts: string };
  const v = c && getVideo(ws, c.video_id);
  if (!v) return seen.gone(); // deleted meanwhile
  at("cut");
  const opts = JSON.parse(c.opts) as { start: number; end: number; captions: boolean; cleanup: boolean; format: ClipFormat };
  const market = workspaceLocale(ws) === "it" ? "it" : "he";
  const words = JSON.parse(v.words || "[]") as Word[];
  const segs = keepSegments(words, opts.start, opts.end, market, opts.cleanup);
  const mapped = remapWords(words.filter((w) => !w.off && (!opts.cleanup || !(FILLERS[market] ?? FILLERS.he).has(bareWord(w.text)))), segs);
  // Output size: even numbers; "original" keeps the source shape at up to 1920 on the long side.
  let [W, H] = SIZES[opts.format];
  if (!W) {
    const k = Math.min(1, 1920 / Math.max(v.width, v.height));
    W = Math.round((v.width * k) / 2) * 2;
    H = Math.round((v.height * k) / 2) * 2;
  }
  const own = db().prepare("SELECT site_content, brand_kit FROM workspaces WHERE id = ?").get(ws) as { site_content: string; brand_kit: string };
  const accent = parseBrandKit(own.brand_kit).palette?.accent ?? own.site_content.match(/"color":"(#[0-9a-fA-F]{6})"/)?.[1] ?? "#E8551F";
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "clip-"));
  try {
    const src = path.join(dir(ws), v.file);
    const { audio } = await probe(src);
    // A video without sound gets a silent track, so every clip has audio for the social apps.
    const inputs = ["-i", src, ...(audio ? [] : ["-f", "lavfi", "-t", String(Math.ceil(opts.end) + 1), "-i", "anullsrc=r=44100:cl=stereo"])];
    const aIn = audio ? "0:a" : "1:a";
    const parts: string[] = [];
    segs.forEach((s, i) => {
      parts.push(`[0:v]trim=start=${s.start.toFixed(3)}:end=${s.end.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);
      parts.push(`[${aIn}]atrim=start=${s.start.toFixed(3)}:end=${s.end.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
    });
    parts.push(`${segs.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${segs.length}:v=1:a=1[cv][ca]`);
    parts.push(`[cv]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=30${v.flip ? ",hflip" : ""}[base]`);
    let last = "base";
    let n = audio ? 1 : 2;
    // Captions: one image per moment (the line, with the spoken word highlighted), played in time.
    if (opts.captions && mapped.words.length) {
      const capH = Math.round(H * 0.24);
      const list: string[] = [];
      const blank = path.join(tmp, "blank.png");
      fs.writeFileSync(blank, await renderPng(`<html><body style="background:transparent"></body></html>`, W, capH, { transparent: true }));
      let t = 0;
      let k = 0;
      const lines = captionLines(mapped.words);
      for (const [row, line] of lines.entries()) {
        if (line[0].start > t + 0.01) {
          list.push(`file '${blank}'`, `duration ${(line[0].start - t).toFixed(3)}`);
          t = line[0].start;
        }
        for (let i = 0; i < line.length; i++) {
          // A short breath between two lines keeps the words up: blinking off and on again is what tires the eye.
          const then = i < line.length - 1 ? line[i + 1].start : (lines[row + 1]?.[0].start ?? Infinity);
          const until = i < line.length - 1 || then - line[i].end < 0.6 ? then : line[i].end + 0.25;
          const png = path.join(tmp, `c${k++}.png`);
          fs.writeFileSync(png, await renderPng(captionHtml(market, line, i, accent, W, capH), W, capH, { transparent: true }));
          list.push(`file '${png}'`, `duration ${Math.max(0.04, until - t).toFixed(3)}`);
          t = until;
        }
      }
      list.push(`file '${blank}'`, `duration ${Math.max(0.1, mapped.duration - t + 0.5).toFixed(3)}`, `file '${blank}'`);
      const listFile = path.join(tmp, "captions.txt");
      fs.writeFileSync(listFile, list.join("\n"));
      inputs.push("-f", "concat", "-safe", "0", "-i", listFile);
      parts.push(`[${n}:v]fps=30,format=rgba[cap]`, `[${last}][cap]overlay=0:${Math.round(H * 0.62)}:format=auto:eof_action=pass[wc]`);
      last = "wc";
      n++;
    }
    // The hook title over the first seconds, there from the first frame: that frame is what a feed shows.
    if (c.title) {
      const tH = Math.round(H * 0.2);
      const png = path.join(tmp, "title.png");
      fs.writeFileSync(png, await renderPng(titleHtml(market, c.title, W, tH), W, tH, { transparent: true }));
      inputs.push("-loop", "1", "-t", "3.2", "-i", png);
      parts.push(`[${n}:v]fps=30,format=rgba,fade=t=out:st=2.8:d=0.4:alpha=1[ttl]`, `[${last}][ttl]overlay=0:${Math.round(H * 0.1)}:format=auto:eof_action=pass[wt]`);
      last = "wt";
      n++;
    }
    parts.push(`[${last}]format=yuv420p[outv]`);
    const out = path.join(tmp, "out.mp4");
    await ffmpeg(["-y", ...inputs, "-filter_complex", parts.join(";"), "-map", "[outv]", "-map", "[ca]", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", "-shortest", out]);
    // Into the studio as a video like any other.
    const mediaId = newId();
    const file = `${mediaId}.mp4`;
    fs.copyFileSync(out, path.join(dir(ws), file));
    const size = fs.statSync(out).size;
    db()
      .prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(mediaId, ws, "video", file, "video/mp4", size, c.title || v.name, "", JSON.stringify({ fromVideo: v.id, seconds: Math.round(mapped.duration), format: opts.format }), now());
    db().prepare("UPDATE video_clips SET status = 'done', media_id = ?, error = '' WHERE id = ?").run(mediaId, clipId);
    seen.end(true, { href: `/gallery?see=media:${mediaId}` });
    logActivity(ws, "studio", wsText(ws, "video.clipDone", { title: c.title || v.name }), { mediaId });
  } catch (e) {
    console.error("clip render:", (e as Error).message);
    seen.end(false, { error: errorForPerson(e, workspaceLocale(ws)) });
    db().prepare("UPDATE video_clips SET status = 'failed', error = ? WHERE id = ?").run((e as Error).message.slice(0, 300), clipId);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export const ClipInput = z.object({
  start: z.number().min(0),
  end: z.number().positive(),
  title: z.string().max(80).default(""),
  captions: z.boolean().default(true),
  cleanup: z.boolean().default(true),
  format: z.enum(["vertical", "square", "original"]).default("vertical"),
});

/** Queues a clip; it counts as one studio video of the month. */
export function startClip(ws: string, videoId: string, input: z.infer<typeof ClipInput>, { by }: { by?: string } = {}) {
  const v = getVideo(ws, videoId);
  if (!v) throw new UserError("err.notFound", undefined, 404);
  if (v.status !== "ready") throw new UserError("video.notReady", undefined, 409);
  assertMedia(ws);
  const start = Math.max(0, Math.min(input.start, v.duration));
  const end = Math.min(v.duration, Math.max(input.end, start + 1));
  if (end - start > CLIP_SECONDS) throw new UserError("video.clipTooLong", undefined, 400);
  const id = newId();
  db()
    .prepare("INSERT INTO video_clips (id, video_id, workspace_id, title, status, media_id, error, opts, created_at) VALUES (?,?,?,?,'working','','',?,?)")
    .run(id, videoId, ws, input.title.trim(), JSON.stringify({ ...input, start, end }), now());
  const on = begin(ws, { ...BOARD, id: `clip:${id}`, kind: "clips", title: input.title || v.name, by });
  void queue(() => heard(on.hear, () => renderClip(ws, id, on)));
  return id;
}

/** Where both are seen while they are made. */
const BOARD = { href: "/studio#video" };
/** Marks what goes on after a restart. */
const AGAIN = "again";
/**
 * At start-up: a video or a clip that a restart cut off goes on by itself, once, and under its own name on the board.
 * Cut off a second time (or left from days ago) it has failed, and does not stand there as "being made" for ever.
 */
export function resumeVideos() {
  type Cut = { id: string; ws: string; title: string; error: string; created_at: number };
  const cut = (checked: 0 | 1) => db().prepare("SELECT id, workspace_id AS ws, coalesce(nullif(auto, ''), name) AS title, error, created_at FROM videos WHERE status IN ('uploaded','transcribing') AND checked = ?").all(checked) as Cut[];
  let n = 0;
  const goOn = (table: "videos" | "video_clips", rows: Cut[], name: (id: string) => string, kind: "video" | "moments" | "clips", work: (c: Cut, seen: OnBoard) => Promise<void>) => {
    for (const c of rows) {
      const old = now() - c.created_at > 864e5;
      if (old || c.error === AGAIN) db().prepare(`UPDATE ${table} SET status = 'failed', error = 'interrupted' WHERE id = ?`).run(c.id);
      if (old) continue;
      const seen = begin(c.ws, { ...BOARD, id: name(c.id), kind, title: c.title });
      if (c.error === AGAIN) {
        seen.end(false, { error: wsText(c.ws, "now.cut") });
        continue;
      }
      db().prepare(`UPDATE ${table} SET error = ? WHERE id = ?`).run(AGAIN, c.id);
      void queue(() => heard(seen.hear, () => work(c, seen)));
      n++;
    }
  };
  goOn("videos", cut(0), (id) => `video:${id}`, "video", (c, seen) => transcribe(c.ws, c.id, seen));
  goOn("videos", cut(1), (id) => `moments:${id}`, "moments", (c, seen) => pick(c.ws, c.id, seen));
  goOn("video_clips", db().prepare("SELECT id, workspace_id AS ws, title, error, created_at FROM video_clips WHERE status = 'working'").all() as Cut[], (id) => `clip:${id}`, "clips", (c, seen) => renderClip(c.ws, c.id, seen));
  return n;
}
/** Only for tests: when everything that was asked for so far is through. */
export const videosDone = () => chain;

// ---- Scripts for the teleprompter ------------------------------------------------------------

const Script = z.object({
  title: z.string().describe("hook title for the top of the video, 2-6 words"),
  lines: z.array(z.string()).describe("the script as short spoken lines (one breath each, 4-12 words), in order"),
});

/**
 * A short video script in the owner's own voice, to read from the teleprompter: a hook in the first
 * line, one idea, a concrete detail, a simple invitation at the end. Spoken language, not writing.
 */
export async function writeScript(ws: string, topic: string, seconds: 30 | 45 | 60) {
  const locale = workspaceLocale(ws);
  const w = db().prepare("SELECT name, business_description, site_content FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string; site_content: string };
  let brief = "";
  try {
    const b = (JSON.parse(w.site_content || "{}") as { brief?: Record<string, string> }).brief ?? {};
    brief = Object.entries(b).filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`).join("\n");
  } catch {
    brief = "";
  }
  const words = Math.round(seconds * WORDS_A_SECOND);
  return generateStructured({
    workspaceId: ws,
    feature: "studio:script",
    schema: Script,
    system: `You write short vertical-video scripts (Reels/TikTok) for the owner of a small local business to read aloud from a teleprompter, in ${languageName(locale)}. Write exactly how this owner would SAY it to a friend: everyday spoken language, short sentences, first person, no marketing words, no emoji, no hashtags, no stage directions. The first line is a hook that makes a stranger stop scrolling (a surprising fact, a mistake people make, a question), and by the second line that stranger knows what this business does: most people are gone after three seconds. One idea only, with one concrete detail from the business information. End with a simple, low-pressure invitation. About ${words} words in total (${seconds} seconds). Never invent facts, prices or promises that are not in the information.${locale === "he" ? " Hebrew: speak in the owner's own gender if the information shows it; address the viewer in the plural." : ""}`,
    prompt: `Business: ${w.name}\n${w.business_description}\n${brief ? `The owner's own words:\n${brief}\n` : ""}\nTopic for this video: ${topic}`,
  });
}
