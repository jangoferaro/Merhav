import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { ffmpegPath } from "./video";
import { ENV } from "../../env";

/**
 * Sound design for the studio's films. With ElevenLabs connected, each sound is made once by its
 * sound-effects model (cleared for commercial use on paid plans), levelled and kept on disk for every
 * film after; without it (or if that fails) the sound is synthesized here (no samples, no licences): the pop of a
 * message arriving, the soft clicks of someone typing, the swoosh of an answer sent, and a low hit
 * with a bell when the closing line lands. Placed on the film's own timeline and mixed over its music.
 */

export type SfxKind = "pop" | "type" | "sent" | "hit" | "cut" | "land" | "press";
/** `sig`: the business's own sonic signature (see `signature`), keyed by `seed`. */
export type SfxEvent = { t: number; kind: SfxKind } | { t: number; kind: "sig"; seed: string };

/**
 * The business's sonic signature, after Antfood's sonic logos: three or four notes, always the same for
 * one business and different from the next, played on the end card of every film it makes, so its
 * films are recognised by ear as well as by eye. Made from the business's id (a stable hash): the
 * notes from a major pentatonic scale (never a sour interval over any music), a rhythm, and a voice
 * (a mallet, a soft bell or a plucked string). Synthesized here, so it costs nothing and never changes.
 */
export function signature(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const pick = (n: number) => {
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return h % n;
  };
  const scale = [0, 2, 4, 7, 9, 12, 14, 16]; // pentatonic over an octave and a bit
  const root = [60, 62, 65, 67][pick(4)]; // C, D, F or G, middle register
  const rhythms = [[0, 0.16, 0.32, 0.56], [0, 0.12, 0.36, 0.48], [0, 0.24, 0.36, 0.6], [0, 0.18, 0.27, 0.54]];
  const at = rhythms[pick(rhythms.length)];
  // A melodic shape (steps and small leaps, as a jingle sings) that lands on the root or the fifth.
  const shapes = [[0, 2, 3], [0, 1, 2, 3], [4, 2, 3, 5], [2, 4, 5], [5, 4, 2, 3], [0, 3, 5], [1, 2, 4, 5], [4, 3, 2, 0], [2, 1, 3, 5], [3, 4, 5], [5, 3, 4, 3], [0, 2, 1, 3]];
  const shape = shapes[pick(shapes.length)];
  const notes = shape.map((d) => scale[d]);
  const voice = (["mallet", "bell", "pluck"] as const)[pick(3)];
  return { root, notes: notes.map((n, i) => ({ t: at[i], midi: root + n })), voice };
}

function signatureExpr(seed: string) {
  const { notes, voice } = signature(seed);
  const tone = (f: number, t0: number) => {
    const t = `(t-${t0.toFixed(3)})`;
    const env = `exp(-${voice === "bell" ? 3.5 : voice === "pluck" ? 7 : 5.5}*${t})*(1-exp(-400*${t}))*gte(t,${t0.toFixed(3)})`;
    const partials = voice === "bell" ? `sin(2*PI*${f}*${t})+0.35*sin(2*PI*${(f * 2.76).toFixed(2)}*${t})+0.18*sin(2*PI*${(f * 5.4).toFixed(2)}*${t})` : voice === "pluck" ? `sin(2*PI*${f}*${t})+0.5*sin(2*PI*${f * 2}*${t})*exp(-6*${t})+0.25*sin(2*PI*${f * 3}*${t})*exp(-9*${t})` : `sin(2*PI*${f}*${t})+0.25*sin(2*PI*${(f * 3.99).toFixed(2)}*${t})*exp(-10*${t})`;
    return `0.75*(${partials})*${env}`;
  };
  const hz = (m: number) => (440 * Math.pow(2, (m - 69) / 12)).toFixed(2);
  return notes.map((n) => tone(Number(hz(n.midi)), n.t)).join("+");
}

// ffmpeg aevalsrc expressions: short tones with fast attacks and exponential decays.
const RECIPES: Record<SfxKind, { seconds: number; expr: string; volume: number }> = {
  // Two quick rising notes (C6, E6), like a message landing.
  pop: { seconds: 0.26, expr: "0.6*sin(2*PI*1046.5*t)*exp(-28*t)*lt(t,0.09)+0.6*sin(2*PI*1318.5*(t-0.08))*exp(-22*(t-0.08))*gte(t,0.08)", volume: 0.55 },
  // Soft keyboard ticks: filtered noise bursts every 120 ms.
  type: { seconds: 1.2, expr: "0.5*(random(0)*2-1)*exp(-260*mod(t,0.12))*lt(mod(t,0.12),0.03)", volume: 0.22 },
  // An airy upward glide.
  sent: { seconds: 0.3, expr: "0.5*sin(2*PI*(520*t+900*t*t))*exp(-12*t)*(1-exp(-120*t))", volume: 0.4 },
  // A short air swoosh on a hard cut.
  cut: { seconds: 0.3, expr: "0.55*(random(0)*2-1)*sin(PI*t/0.3)*sin(PI*t/0.3)", volume: 0.3 },
  // A soft, low landing as an object settles.
  land: { seconds: 0.4, expr: "0.9*sin(2*PI*(120*t-70*t*t))*exp(-13*t)*(1-exp(-300*t))", volume: 0.5 },
  // A short, dry press: a low thump with a click on contact (a stamp or a die meeting its surface).
  press: { seconds: 0.35, expr: "0.95*sin(2*PI*(96*t-60*t*t))*exp(-21*t)*(1-exp(-900*t))+0.35*(random(0)*2-1)*exp(-150*t)", volume: 0.6 },
  // A low thump with a bell over it, for the line that closes the film.
  hit: { seconds: 1.6, expr: "0.9*sin(2*PI*62*t)*exp(-9*t)+0.35*sin(2*PI*1568*t)*exp(-3.2*t)+0.18*sin(2*PI*2349*t)*exp(-4*t)", volume: 0.6 },
};

function ff(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(ffmpegPath(), args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err = (err + d).slice(-3000)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed (${code}): ${err.split("\n").slice(-4).join(" ")}`))));
  });
}

// What each sound is, for the sound-effects model, and how long.
// `volume`: these come levelled at -16 LUFS, louder than the synthesized ones, so each sits lower.
const PROMPTS: Record<SfxKind, { text: string; seconds: number; volume: number }> = {
  pop: { text: "Short soft bubbly pop of a chat message arriving, clean modern phone notification, very short, no music", seconds: 0.5, volume: 0.35 },
  type: { text: "A few soft quiet taps on a smartphone glass keyboard, light and close, no clicks of a mechanical keyboard", seconds: 1.2, volume: 0.22 },
  sent: { text: "Quick airy swoosh of a message being sent, clean modern UI sound", seconds: 0.5, volume: 0.3 },
  hit: { text: "Deep warm cinematic bass impact with a short bright shimmering bell tail, a premium logo reveal", seconds: 2, volume: 0.5 },
  cut: { text: "Fast short whoosh transition, a clean air swipe between two shots", seconds: 0.5, volume: 0.28 },
  land: { text: "Soft low thud of a small object landing on a padded table, subtle and satisfying", seconds: 0.5, volume: 0.4 },
  press: { text: "A single firm press of a hand stamp onto paper, a short dry thump with a tiny click, no echo", seconds: 0.5, volume: 0.45 },
};

/** The ElevenLabs version of a sound, made once and levelled (-16 LUFS), or null to synthesize. */
async function elevenSound(kind: SfxKind): Promise<string | null> {
  if (!process.env.ELEVENLABS_API_KEY || process.env.STUDIO_SFX === "synth" || process.env.VITEST) return null;
  const keep = path.join(ENV.dataDir, "sfx");
  const file = path.join(keep, `v1-${kind}.wav`);
  if (fs.existsSync(file)) return file;
  try {
    const r = PROMPTS[kind];
    const res = await fetch("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128", {
      method: "POST",
      headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ text: r.text, model_id: "eleven_text_to_sound_v3", duration_seconds: r.seconds, prompt_influence: 0.6 }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
    fs.mkdirSync(keep, { recursive: true });
    const mp3 = path.join(keep, `v1-${kind}.mp3`);
    fs.writeFileSync(mp3, Buffer.from(await res.arrayBuffer()));
    await ff(["-y", "-i", mp3, "-af", "loudnorm=I=-16:TP=-1.5,aformat=sample_rates=44100", file]);
    fs.rmSync(mp3, { force: true });
    return file;
  } catch (e) {
    console.warn(`sfx ${kind}: ElevenLabs failed, synthesized instead:`, (e as Error).message);
    return null;
  }
}

const dir = path.join(os.tmpdir(), "studio-sfx");
const made = new Map<string, Promise<{ file: string; volume: number }>>();

/** The signature as a WAV, made once per business per process. */
function sigSound(seed: string) {
  const key = `sig-${seed}`;
  if (!made.has(key)) {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${key.replace(/[^\w-]/g, "")}.wav`);
    const p = ff(["-y", "-f", "lavfi", "-i", `aevalsrc=${signatureExpr(seed).replace(/,/g, "\\,")}:s=44100:d=2.2`, "-af", "highpass=f=80,lowpass=f=8000,aecho=0.8:0.5:90:0.25", file]).then(() => ({ file, volume: 1 }));
    p.catch(() => made.delete(key));
    made.set(key, p);
  }
  return made.get(key)!;
}
/** The sound as a WAV file and the level to mix it at, made once per process. */
function sound(kind: SfxKind) {
  if (!made.has(kind)) {
    const r = RECIPES[kind];
    const file = path.join(dir, `${kind}.wav`);
    fs.mkdirSync(dir, { recursive: true });
    const synth = () => ff(["-y", "-f", "lavfi", "-i", `aevalsrc=${r.expr.replace(/,/g, "\\,")}:s=44100:d=${r.seconds}`, "-af", "highpass=f=40,lowpass=f=9000", file]).then(() => ({ file, volume: r.volume }));
    const p = elevenSound(kind).then((f) => (f ? { file: f, volume: PROMPTS[kind].volume } : synth()));
    p.catch(() => made.delete(kind));
    made.set(kind, p);
  }
  return made.get(kind)!;
}

/** Mixes the sounds into `video` at their times (over its music when it has one) and writes `out`. */
export async function mixSfx(video: string, events: SfxEvent[], out: string, seconds: number, hasAudio: boolean) {
  if (!events.length) return fs.copyFileSync(video, out);
  const files = await Promise.all(events.map((e) => (e.kind === "sig" ? sigSound(e.seed) : sound(e.kind))));
  const inputs = files.flatMap((f) => ["-i", f.file]);
  const parts = events.map((e, i) => {
    const ms = Math.max(0, Math.round(e.t * 1000));
    return `[${i + 1}:a]volume=${files[i].volume},adelay=${ms}|${ms},apad[s${i}]`;
  });
  const labels = events.map((_, i) => `[s${i}]`).join("");
  const bed = hasAudio ? "[0:a]volume=0.8[bed];" : "";
  const mix = `${bed}${parts.join(";")};${hasAudio ? "[bed]" : ""}${labels}amix=inputs=${events.length + (hasAudio ? 1 : 0)}:duration=longest:normalize=0,alimiter=limit=0.95,atrim=0:${seconds.toFixed(2)}[a]`;
  await ff(["-y", "-i", video, ...inputs, "-filter_complex", mix, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-movflags", "+faststart", "-t", seconds.toFixed(2), out]);
}
