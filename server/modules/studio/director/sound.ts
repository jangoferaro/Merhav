/**
 * Story sounds for directed films (studio phase 6): the director asks for a sound at a moment
 * ("a short scared whimper of a small dog", at 0.35 s into the shot) and this finds it, in order:
 *
 * 1. The local recordings library: files the studio keeps (`SFX_LIBRARY_DIR`, with an index.json
 *    of { id, file, tags, license }). Real recordings, chosen by id.
 * 2. The built-in synthesized library: sounds drawn by formula with ffmpeg. Free and always there,
 *    but synthesized: a placeholder for a recording, never presented as one.
 * 3. An outside source, made from the director's own words (ElevenLabs sound effects), only when
 *    it is switched on (`STUDIO_SFX_EXTERNAL=on`) and a key is set. Off in phase 6: no paid calls.
 *
 * A sound that none of them can give is unavailable: the feasibility check stops the film before
 * it is drawn, so a story sound never goes missing without a word.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { ffmpegPath } from "../video";

type Recipe = { he: string; tags: string[]; seconds: number; expr: string; filter: string; volume: number };

/** The built-in sounds, by formula. Each one is a synthesized stand-in, labelled as such. */
export const SYNTH: Record<string, Recipe> = {
  whimper: { he: "יבבה של כלב", tags: ["dog", "fear", "whimper", "יבבה"], seconds: 0.75, expr: "0.5*sin(2*PI*(900*t-260*t*t)-8.6*cos(2*PI*7*t))*sin(PI*t/0.75)+0.18*sin(4*PI*(900*t-260*t*t))*sin(PI*t/0.75)", filter: "highpass=f=300,lowpass=f=5000", volume: 0.45 },
  bark: { he: "נביחה קצרה", tags: ["dog", "bark", "נביחה"], seconds: 0.3, expr: "0.6*(sin(2*PI*(520*t-900*t*t))+0.5*sin(4*PI*(520*t-900*t*t))+0.35*(random(0)*2-1))*exp(-13*t)*(1-exp(-400*t))", filter: "highpass=f=180,lowpass=f=4000", volume: 0.55 },
  sniff: { he: "רחרוח", tags: ["dog", "sniff", "רחרוח", "nose"], seconds: 0.32, expr: "(random(0)*2-1)*(lt(t,0.09)*sin(PI*t/0.09)+gte(t,0.17)*lt(t,0.26)*sin(PI*(t-0.17)/0.09))", filter: "highpass=f=1500,lowpass=f=6500", volume: 0.5 },
  sigh: { he: "אנחת רווחה", tags: ["sigh", "calm", "relief", "breath", "אנחה"], seconds: 1.1, expr: "(random(0)*2-1)*0.6*pow(sin(PI*t/1.1),2)", filter: "highpass=f=200,lowpass=f=1100", volume: 0.5 },
  rustle: { he: "רשרוש בד", tags: ["blanket", "cloth", "rustle", "רשרוש"], seconds: 0.6, expr: "(random(0)*2-1)*0.45*sin(PI*t/0.6)*(0.5+0.5*sin(2*PI*13*t))", filter: "highpass=f=1800,lowpass=f=7000", volume: 0.35 },
  pawsteps: { he: "צעדי כפות", tags: ["steps", "paws", "walk", "צעדים"], seconds: 0.9, expr: "0.8*sin(2*PI*170*mod(t,0.22))*exp(-38*mod(t,0.22))", filter: "lowpass=f=1500", volume: 0.4 },
  heartbeat: { he: "דופק", tags: ["heart", "fear", "tension", "דופק"], seconds: 1.0, expr: "0.9*sin(2*PI*55*t)*exp(-22*t)+0.7*sin(2*PI*50*(t-0.22))*exp(-22*(t-0.22))*gte(t,0.22)", filter: "lowpass=f=300", volume: 0.6 },
  splash: { he: "התזת מים", tags: ["water", "splash", "pool", "התזה"], seconds: 0.8, expr: "(random(0)*2-1)*exp(-6*t)*(1-exp(-200*t))", filter: "highpass=f=300,lowpass=f=5500", volume: 0.45 },
  bubbles: { he: "בועות", tags: ["water", "bubbles", "underwater", "בועות"], seconds: 1.0, expr: "0.4*sin(2*PI*(380+1100*mod(t*7,1))*mod(t*7,1)/7)*exp(-26*mod(t*7,1))", filter: "lowpass=f=3000", volume: 0.4 },
  water: { he: "מים מלקקים את הדופן", tags: ["water", "pool", "ambience", "מים"], seconds: 2.2, expr: "(random(0)*2-1)*0.4*(0.6+0.4*sin(2*PI*0.9*t))*sin(PI*t/2.2)", filter: "highpass=f=120,lowpass=f=900", volume: 0.4 },
  whoosh: { he: "משב אוויר", tags: ["move", "transition", "whoosh"], seconds: 0.45, expr: "0.55*(random(0)*2-1)*pow(sin(PI*t/0.45),2)", filter: "bandpass=f=1200:width_type=o:w=2", volume: 0.3 },
  chime: { he: "צליל פעמון רך", tags: ["end", "brand", "warm", "chime"], seconds: 1.8, expr: "0.4*sin(2*PI*1318.5*t)*exp(-3*t)+0.3*sin(2*PI*1975.5*t)*exp(-4*t)+0.25*sin(2*PI*659.3*t)*exp(-2*t)", filter: "lowpass=f=8000", volume: 0.45 },
  pop: { he: "פופ קטן", tags: ["appear", "pop"], seconds: 0.26, expr: "0.6*sin(2*PI*1046.5*t)*exp(-28*t)*lt(t,0.09)+0.6*sin(2*PI*1318.5*(t-0.08))*exp(-22*(t-0.08))*gte(t,0.08)", filter: "lowpass=f=9000", volume: 0.4 },
  knock: { he: "דפיקות בדלת", tags: ["door", "knock", "דפיקה"], seconds: 0.6, expr: "0.9*sin(2*PI*140*mod(t,0.16))*exp(-45*mod(t,0.16))*lt(t,0.48)", filter: "lowpass=f=1200", volume: 0.6 },
  click: { he: "קליק של מנעול", tags: ["lock", "key", "click", "מנעול"], seconds: 0.2, expr: "(random(0)*2-1)*exp(-120*t)+0.6*sin(2*PI*2500*t)*exp(-80*t)", filter: "highpass=f=800", volume: 0.5 },
  jingle: { he: "צלצול מפתחות", tags: ["keys", "jingle", "מפתחות"], seconds: 0.6, expr: "0.3*(sin(2*PI*3200*t)+sin(2*PI*4100*t)+sin(2*PI*5300*t))*exp(-8*mod(t,0.12))", filter: "highpass=f=1500", volume: 0.3 },
  ring: { he: "טלפון מצלצל", tags: ["phone", "ring", "call", "צלצול"], seconds: 1.0, expr: "0.35*sin(2*PI*1200*t)*(0.5+0.5*sin(2*PI*20*t))*lt(mod(t,1),0.6)", filter: "lowpass=f=5000", volume: 0.35 },
  tick: { he: "תקתוק שעון", tags: ["clock", "time", "wait", "tick"], seconds: 1.0, expr: "0.7*sin(2*PI*2200*mod(t,0.5))*exp(-90*mod(t,0.5))", filter: "highpass=f=600", volume: 0.35 },
};

type LibraryEntry = { id: string; file: string; tags: string[]; license: string };
/** The local recordings, from `SFX_LIBRARY_DIR/index.json`, if there is one. */
export function library(): LibraryEntry[] {
  const dir = process.env.SFX_LIBRARY_DIR;
  if (!dir) return [];
  try {
    const list = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")) as LibraryEntry[];
    return list.filter((e) => e && typeof e.id === "string" && typeof e.file === "string" && !e.file.includes("..") && fs.existsSync(path.join(dir, e.file))).map((e) => ({ ...e, file: path.join(dir, e.file) }));
  } catch {
    return [];
  }
}

/** Whether an outside source may make sounds from words (off unless switched on and keyed). */
export const externalReady = () => process.env.STUDIO_SFX_EXTERNAL === "on" && !!process.env.ELEVENLABS_API_KEY;

export type Source = "library" | "synth" | "external";
/** Where a sound would come from, or null when it cannot be had. */
export function sourceOf(sound: string): Source | null {
  if (library().some((e) => e.id === sound)) return "library";
  if (Object.hasOwn(SYNTH, sound)) return "synth";
  if (sound === "external" && externalReady()) return "external";
  return null;
}

/** The catalogue the director reads. */
export function soundCatalog() {
  const rec = library().map((e) => `- ${e.id} (recording): ${e.tags.join(", ")}`);
  const syn = Object.entries(SYNTH).map(([id, r]) => `- ${id} (synthesized): ${r.he}; ${r.tags.join(", ")}`);
  return [...rec, ...syn, externalReady() ? "- external: any other sound, made from your description" : "- external: not available (no outside source is on)"].join("\n");
}

function ff(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(ffmpegPath(), args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err = (err + d).slice(-3000)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed (${code}): ${err.split("\n").slice(-4).join(" ")}`))));
  });
}

const cache = path.join(os.tmpdir(), "studio-director-sfx");

/** The sound as a file and its level. Throws when it cannot be had (the feasibility check stops that earlier). */
export async function soundFile(sound: string, describe: string): Promise<{ file: string; level: number; source: Source }> {
  const rec = library().find((e) => e.id === sound);
  if (rec) return { file: rec.file, level: 0.7, source: "library" };
  fs.mkdirSync(cache, { recursive: true });
  const r = SYNTH[sound];
  if (r) {
    const file = path.join(cache, `${sound}.wav`);
    if (!fs.existsSync(file)) await ff(["-y", "-f", "lavfi", "-i", `aevalsrc=${r.expr.replace(/,/g, "\\,")}:s=44100:d=${r.seconds}`, "-af", r.filter, file]);
    return { file, level: r.volume, source: "synth" };
  }
  if (sound === "external" && externalReady()) {
    const file = path.join(cache, `ext-${crypto.createHash("sha256").update(describe).digest("hex").slice(0, 16)}.wav`);
    if (!fs.existsSync(file)) {
      const res = await fetch("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128", {
        method: "POST",
        headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "Content-Type": "application/json" },
        body: JSON.stringify({ text: describe, model_id: "eleven_text_to_sound_v3", duration_seconds: 2, prompt_influence: 0.6 }),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) throw new Error(`sound source: HTTP ${res.status}`);
      const mp3 = `${file}.mp3`;
      fs.writeFileSync(mp3, Buffer.from(await res.arrayBuffer()));
      await ff(["-y", "-i", mp3, "-af", "loudnorm=I=-16:TP=-1.5", file]);
      fs.rmSync(mp3, { force: true });
    }
    return { file, level: 0.5, source: "external" };
  }
  throw new Error(`sound unavailable: ${sound}`);
}

/** Lays the film's sounds over a silent video at their times, and writes `out`. */
export async function mixStory(video: string, events: { t: number; sound: string; describe: string; volume: number }[], out: string, seconds: number) {
  const files = await Promise.all(events.map((e) => soundFile(e.sound, e.describe)));
  const inputs = files.flatMap((f) => ["-i", f.file]);
  const parts = events.map((e, i) => {
    const ms = Math.max(0, Math.round(e.t * 1000));
    return `[${i + 1}:a]volume=${(files[i].level * e.volume * 1.4).toFixed(3)},adelay=${ms}|${ms},apad[s${i}]`;
  });
  const bed = `anullsrc=r=44100:cl=stereo,atrim=0:${seconds.toFixed(2)}[bed]`;
  const mix = `${bed};${parts.join(";")}${parts.length ? ";" : ""}[bed]${events.map((_, i) => `[s${i}]`).join("")}amix=inputs=${events.length + 1}:duration=first:normalize=0,alimiter=limit=0.95[a]`;
  await ff(["-y", "-i", video, ...inputs, "-filter_complex", mix, "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", "-t", seconds.toFixed(2), out]);
  return files.map((f, i) => ({ ...events[i], source: f.source }));
}
