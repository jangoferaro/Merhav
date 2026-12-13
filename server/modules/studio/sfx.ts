import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { ffmpegPath } from "./video";

/**
 * Sound design for the studio's films, synthesized here (no samples, no licences): the pop of a
 * message arriving, the soft clicks of someone typing, the swoosh of an answer sent, and a low hit
 * with a bell when the closing line lands. Placed on the film's own timeline and mixed over its music.
 */

export type SfxKind = "pop" | "type" | "sent" | "hit" | "cut" | "land";
export type SfxEvent = { t: number; kind: SfxKind };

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

const dir = path.join(os.tmpdir(), "studio-sfx");
const made = new Map<SfxKind, Promise<string>>();
/** The sound as a WAV file, made once per process. */
function sound(kind: SfxKind) {
  if (!made.has(kind)) {
    const r = RECIPES[kind];
    const file = path.join(dir, `${kind}.wav`);
    fs.mkdirSync(dir, { recursive: true });
    const p = ff(["-y", "-f", "lavfi", "-i", `aevalsrc=${r.expr.replace(/,/g, "\\,")}:s=44100:d=${r.seconds}`, "-af", "highpass=f=40,lowpass=f=9000", file]).then(() => file);
    p.catch(() => made.delete(kind));
    made.set(kind, p);
  }
  return made.get(kind)!;
}

/** Mixes the sounds into `video` at their times (over its music when it has one) and writes `out`. */
export async function mixSfx(video: string, events: SfxEvent[], out: string, seconds: number, hasAudio: boolean) {
  if (!events.length) return fs.copyFileSync(video, out);
  const files = await Promise.all(events.map((e) => sound(e.kind)));
  const inputs = files.flatMap((f) => ["-i", f]);
  const parts = events.map((e, i) => {
    const ms = Math.max(0, Math.round(e.t * 1000));
    return `[${i + 1}:a]volume=${RECIPES[e.kind].volume},adelay=${ms}|${ms},apad[s${i}]`;
  });
  const labels = events.map((_, i) => `[s${i}]`).join("");
  const bed = hasAudio ? "[0:a]volume=0.8[bed];" : "";
  const mix = `${bed}${parts.join(";")};${hasAudio ? "[bed]" : ""}${labels}amix=inputs=${events.length + (hasAudio ? 1 : 0)}:duration=longest:normalize=0,alimiter=limit=0.95,atrim=0:${seconds.toFixed(2)}[a]`;
  await ff(["-y", "-i", video, ...inputs, "-filter_complex", mix, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-movflags", "+faststart", "-t", seconds.toFixed(2), out]);
}
