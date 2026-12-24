/**
 * What a film sounds like. Both shelves are ours and cost nothing for a film: music made ahead of time on our own
 * machine (sound/music.json: its tempo, its bars and the moment it breaks out were measured from the files, so a film is
 * cut on them to the hundredth), and recorded effects (sound/sfx.json, CC0). Where the director wants the great moment,
 * the music is laid so that its own great moment falls there. The mix ends at the loudness the platforms play at.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { ffmpegPath } from "../studio/video";
import type { Beats, Cue } from "./screen";

export type Track = { id: string; says: string; bpm: number; first: number; /** The second at which it breaks out, or null when it goes evenly. */ drop: number | null; end: number; loud: number; bars: number[] };
export type Effect = { id: string; kind: string; says: string; seconds: number; /** The moment in it that has to meet the picture. */ sync: number; lufs: number };
/** The music of a film: which track, from which second of it, where it falls silent for a breath, and where it is heard as if through a wall. */
export type Score = { track: string; from: number; hush: [number, number][]; muffle?: [number, number][] };

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "sound");
const read = <T>(f: string): T[] => (fs.existsSync(path.join(DIR, f)) ? (JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) as T[]) : []);
let shelves: { tracks: Track[]; effects: Effect[] } | null = null;
const shelf = () => (shelves ??= { tracks: read<Track>("music.json"), effects: read<Effect>("sfx.json") });
export const tracks = () => shelf().tracks;
export const effects = () => shelf().effects;
export const trackOf = (id: string) => tracks().find((t) => t.id === id);

/** Its shape in words a director reads at a glance. */
export function sayTrack(t: Track) {
  const step = 240 / t.bpm, most = Math.max(...t.bars), shape = t.bars.map((b) => "▁▂▃▄▅▆▇█"[Math.max(0, Math.min(7, Math.round(7 + (b - most) / 3.2)))]).join("");
  return `${t.id}: ${t.says} ${Math.round(t.bpm)} beats a minute, a bar is ${step.toFixed(2)} s, ${Math.floor(t.end)} s long. ${t.drop ? `It breaks out at ${t.drop.toFixed(1)} s.` : "It goes evenly, without breaking out."} ${shape}`;
}

/** Lays a track under a film. `lands`: the second of the film in which the track breaks out. */
export function lay(id: string, seconds: number, o: { lands?: number; from?: number; hush?: [number, number][]; muffle?: [number, number][] } = {}): { score: Score; beats: Beats; told: string } | { why: string } {
  const t = trackOf(id);
  if (!t) return { why: `there is no "${id}". There are: ${tracks().map((x) => x.id).join(", ")}` };
  let from = o.from ?? t.first;
  if (o.lands !== undefined) {
    if (!t.drop) return { why: `${id} goes evenly: it has no moment in which it breaks out. Take another one, or lay it with \`from\`.` };
    from = t.drop - o.lands;
    if (from < 0) return { why: `${id} breaks out after ${t.drop.toFixed(1)} s, so that moment cannot come later than there in the film.` };
  }
  if (from + seconds > t.end + 0.3) return { why: `${id} ends after ${(t.end - from).toFixed(1)} s from there, and the film is ${seconds} s long. ${t.drop ? `Its great moment can come at ${Math.max(0, seconds + t.drop - t.end).toFixed(1)} s of the film at the earliest.` : "Begin earlier in it."}` };
  const step = 60 / t.bpm, anchor = t.drop ?? t.first, first = (((anchor - from) % (4 * step)) + 4 * step) % (4 * step), beats = { first: first > 4 * step - 0.02 ? 0 : first, step, drop: t.drop && t.drop >= from - 1e-6 ? t.drop - from : null };
  const bars = Array.from({ length: 99 }, (_, k) => beats.first + k * 4 * step).filter((x) => x < seconds).map((x) => x.toFixed(2));
  return { score: { track: id, from, hush: o.hush ?? [], ...(o.muffle?.length ? { muffle: o.muffle } : {}) }, beats: { first: Number(beats.first.toFixed(4)), step: Number(step.toFixed(5)), drop: beats.drop === null ? null : Number(beats.drop.toFixed(4)) }, told: `A beat every ${step.toFixed(3)} s. Bars open at ${bars.join(", ")} s: bar(0) is ${bars[0]}.${beats.drop !== null ? ` It breaks out at ${beats.drop.toFixed(2)} s: drop().` : ""}${(["hush", "muffle"] as const).map((k) => (o[k]?.length ? ` ${k === "hush" ? "Silent" : "As through a wall"} from ${o[k]!.map(([a, b]) => `${a} to ${b} s`).join(", ")}.` : "")).join("")}` };
}

const run = (args: string[]) =>
  new Promise<string>((ok, no) => {
    const p = spawn(ffmpegPath(), args, { stdio: ["ignore", "ignore", "pipe"] });
    let said = "";
    p.stderr.on("data", (d) => (said = (said + d).slice(-20_000)));
    p.on("error", no).on("close", (c) => (c === 0 ? ok(said) : no(new Error(`ffmpeg failed (${c}): ${said.split("\n").slice(-4).join(" ")}`))));
  });

/** The loudness phones and platforms play at, and the highest peak a compressed file survives. */
export const LOUD = { lufs: -14, peak: -1.5 };
/** Music and effects as one track, then laid under the silent film. */
export async function mix(silent: string, out: string, seconds: number, score: Score | null, cues: Cue[]): Promise<{ lufs: number; peak: number }> {
  const inputs: string[] = [], lines: string[] = [], names: string[] = [], add = (file: string) => (inputs.push("-i", file), inputs.length / 2 - 1);
  const t = score && trackOf(score.track);
  if (score && t) {
    const n = add(path.join(DIR, "music", `${t.id}.ogg`)), hush = score.hush.map(([a, b]) => `(1-clip((t-${a.toFixed(3)})/0.05,0,1)*clip((${b.toFixed(3)}-t)/0.012,0,1))`).join("*");
    // Through a wall only the lows come. It closes slowly and opens at once.
    const wall = (score.muffle ?? []).map(([a, b]) => `clip((t-${a.toFixed(3)})/0.25,0,1)*clip((${b.toFixed(3)}-t)/0.03,0,1)`).join("+"), whole = `[${n}:a]atrim=${score.from.toFixed(4)}:${(score.from + seconds).toFixed(4)},asetpts=PTS-STARTPTS,aresample=48000,volume=${(-15 - t.loud).toFixed(2)}dB,asetnsamples=256`;
    if (wall) lines.push(`${whole},asplit[m0][m1]`, `[m0]volume='1-min(1,${wall})':eval=frame[m2]`, `[m1]lowpass=f=320,lowpass=f=420,volume=3dB,volume='min(1,${wall})':eval=frame[m3]`);
    lines.push(`${wall ? "[m2][m3]amix=inputs=2:normalize=0,asetnsamples=256" : whole}${hush ? `,volume='${hush}':eval=frame` : ""},afade=t=in:d=0.02,afade=t=out:st=${(seconds - 0.9).toFixed(3)}:d=0.9[m]`);
    names.push("[m]");
  }
  for (const [at, id, gain] of cues) {
    const e = effects().find((x) => x.id === id);
    if (!e) continue;
    const n = add(path.join(DIR, "sfx", `${id}.ogg`)), start = at - e.sync, cut = Math.max(0, -start), k = names.length;
    lines.push(`[${n}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=start=${cut.toFixed(4)},asetpts=PTS-STARTPTS,volume=${Math.max(0, Math.min(3, gain)).toFixed(2)},adelay=${Math.round(Math.max(0, start) * 48000)}S:all=1[e${k}]`);
    names.push(`[e${k}]`);
  }
  if (!names.length) {
    await run(["-y", "-i", silent, "-c", "copy", out]);
    return { lufs: -99, peak: -99 };
  }
  const wav = `${out}.wav`;
  try {
    await run(["-y", ...inputs, "-filter_complex", `${lines.join(";")};${names.join("")}amix=inputs=${names.length}:duration=longest:normalize=0,atrim=0:${seconds},asetpts=PTS-STARTPTS,apad=whole_dur=${seconds}[a]`, "-map", "[a]", "-ar", "48000", "-ac", "2", "-c:a", "pcm_f32le", wav]);
    // Twice: the limiter takes a little of the loudness away again.
    let up = LOUD.lufs - (await loudness(wav)).lufs;
    // The highest point of a wave lies between two samples: it is held at four times as many.
    const shape = (g: number, top = LOUD.peak) => `volume=${g.toFixed(2)}dB,aresample=192000,alimiter=limit=${(10 ** (top / 20)).toFixed(3)}:attack=2:release=60:level=disabled,aresample=48000`;
    const once = await loudness(wav, shape(up));
    up += Math.max(-1, Math.min(2, LOUD.lufs - once.lufs));
    const lay = (top?: number) => run(["-y", "-i", silent, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-af", shape(up, top), "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", String(seconds), "-movflags", "+faststart", out]);
    await lay();
    const got = await loudness(out);
    if (got.peak <= -0.8) return got;
    // Squeezing the file raised some of them again: a little lower, once.
    await lay(LOUD.peak - (got.peak + 1.2));
    return await loudness(out);
  } finally {
    fs.rmSync(wav, { force: true });
  }
}
export type Weighed = { at: number; id: string; over: number; out: number };
/** How loud a file is, twenty times a second (in dB): all of it, or what the small speaker of a phone gives back. */
async function curve(file: string, from: number, seconds: number, gain: number, phone = false): Promise<number[]> {
  const said = await run(["-ss", from.toFixed(3), "-t", seconds.toFixed(3), "-i", file, "-vn", "-ac", "1", "-ar", "24000", "-af", `volume=${gain.toFixed(2)}dB,${phone ? "highpass=f=450,highpass=f=450," : ""}asetnsamples=1200,astats=metadata=1:reset=1:measure_perchannel=none:measure_overall=RMS_level,ametadata=mode=print:file=pipe\\\\:2`, "-f", "null", "-"]);
  return [...said.matchAll(/RMS_level=(-?[\d.]+|-inf)/g)].map((m) => (m[1] === "-inf" ? -90 : Math.max(-90, Number(m[1]))));
}
/** For whoever cannot hear: each sound against the music at its moment (over), and against the music where it is loudest (out), in dB. */
export async function against(seconds: number, score: Score | null, cues: Cue[]): Promise<Weighed[]> {
  const t = score && trackOf(score.track);
  if (!score || !t) return [];
  const still = (at: number) => score.hush.some(([a, b]) => at >= a && at < b - 0.03), known = cues.flatMap(([at, id, gain]) => { const e = effects().find((x) => x.id === id); return e && at >= 0 && at < seconds ? [{ at, e, gain }] : []; });
  const over = async (phone: boolean) => {
    const music = await curve(path.join(DIR, "music", `${t.id}.ogg`), score.from, seconds, -15 - t.loud, phone), loudest = [...music].sort((a, b) => b - a)[Math.floor(music.length / 10)] ?? -20;
    return Promise.all(known.map(async ({ at, e, gain }) => {
      const top = Math.max(-90, ...(await curve(path.join(DIR, "sfx", `${e.id}.ogg`), Math.max(0, e.sync - 0.1), 0.35, 20 * Math.log10(Math.max(0.001, Math.min(3, gain))), phone)));
      const near = music.slice(Math.max(0, Math.floor((at - 0.1) * 20)), Math.ceil((at + 0.25) * 20)).filter((_, i) => !still(at - 0.1 + i / 20));
      return [top - (near.length ? near.reduce((a, b) => a + b, 0) / near.length : -40), top - loudest];
    }));
  };
  // A deep hit is felt in the lows, cloth and air are heard above them: the better of the two counts.
  const [all, small] = await Promise.all([over(false), over(true)]);
  return known.map(({ at, e }, i) => ({ at, id: e.id, over: Math.round(Math.max(all[i][0], small[i][0])), out: Math.round(all[i][1]) }));
}
/** As the platforms measure it: how loud it is on the whole, and its highest peak. */
export async function loudness(file: string, first = ""): Promise<{ lufs: number; peak: number }> {
  const said = (await run(["-i", file, "-vn", "-af", `${first ? `${first},` : ""}ebur128=peak=true:framelog=quiet`, "-f", "null", "-"])).split("Summary:").pop()!;
  return { lufs: Number(/I:\s*(-?[\d.]+)/.exec(said)?.[1] ?? -99), peak: Number(/Peak:\s*(-?[\d.]+)/.exec(said)?.[1] ?? -99) };
}
