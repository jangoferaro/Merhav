/**
 * The music of a film, written for it alone: the director says how it sounds and how many bars each part has, Eleven
 * Music writes it, and what came back is measured (measure.ts), so the film is cut on what is really there. It is heard
 * inside this business's film and nowhere else: their terms allow that, and forbid making a shelf of it for others.
 */
import { BudgetDenied, release, reserve, settle, holdUnknown } from "../economy/budget";
import { cleanBrief, composeParts, getTrack, keepTrack, MusicRefused, trackPath, type Part } from "../studio/music";
import { measure, type Track } from "./measure";
import { loudness } from "./sound";

/** What they take for a minute, in dollars (elevenlabs.io/pricing/api, December 2026). */
const MINUTE = () => Number(process.env.REEL_MUSIC_MINUTE_USD) || 0.15;
/** Pieces one film may have written, those that failed included. */
export const PIECES = () => Number(process.env.REEL_PIECES) || 3;

export type Ask = { name: string; bpm: number; sound: string[]; never: string[]; parts: { name: string; bars: number; plays: string[]; never?: string[]; opens?: boolean }[] };
export type Written = { ok: true; track: Track; asked: number | null } | { ok: false; why: string };

const VOICES = ["vocals", "singing", "lyrics", "spoken word", "choir", "vocal chops"];
const words = (all: string[]) => [...new Set(all.map((x) => cleanBrief(x)).filter(Boolean))].slice(0, 40);
export const secondsOfAsk = (a: Ask) => a.parts.reduce((n, p) => n + p.bars, 0) * (240 / a.bpm);
/** Where the music breaks out, as it was asked for. */
export function opensAt(a: Ask): number | null {
  const i = a.parts.findIndex((p) => p.opens);
  return i < 1 ? null : a.parts.slice(0, i).reduce((n, p) => n + p.bars, 0) * (240 / a.bpm);
}
/** What it is told: the first part sets the genre for all of it, so the whole sound stands there. */
export const partsOf = (a: Ask): Part[] =>
  a.parts.map((p, i) => ({
    text: `[${p.name.replace(/[[\]{}\n]/g, " ").trim().slice(0, 60) || `Part ${i + 1}`}]`,
    duration_ms: Math.round(p.bars * (240_000 / a.bpm)),
    positive_styles: [...(i ? [] : words(a.sound)), ...words(p.plays), `${a.bpm} BPM`, "4/4", "instrumental only"],
    negative_styles: [...VOICES, ...words([...a.never, ...(p.never ?? [])])],
  }));
/** Why it cannot be asked for like this, or nothing. */
export function wrongIn(a: Ask): string {
  const bar = 240 / a.bpm, short = a.parts.find((p) => p.bars * bar < 3), all = secondsOfAsk(a), opens = a.parts.filter((p) => p.opens).length;
  if (short) return `"${short.name}" is ${(short.bars * bar).toFixed(1)} s long: a part takes 3 s at least (${Math.ceil(3 / bar)} bars at this tempo).`;
  if (all > 45) return `it is ${all.toFixed(0)} s long. A film needs its own length and a bar or two to ring out.`;
  if (opens > 1 || a.parts[0].opens) return "exactly one part opens, and there is something before it.";
  return "";
}

type Writer = (ws: string, a: Ask) => Promise<Written>;
export const compose: Writer = async (ws, a) => {
  const long = secondsOfAsk(a), usd = Math.ceil(long) / 60 * MINUTE(), held = reserve({ ws, kind: "other", what: `film music: ${a.name}`, model: "eleven-music", estUsd: usd });
  if (!held.ok) return { ok: false, why: "there is no money left for music in this film. Go on with what you have." };
  let mp3: Buffer;
  try {
    mp3 = await composeParts(partsOf(a));
  } catch (e) {
    const said = (e as Error).message;
    console.error("[film] music:", ws, said);
    if (!(e instanceof MusicRefused)) {
      holdUnknown(held.id, said);
      return { ok: false, why: "the composer did not answer. Ask once more; if it fails again, make the film stand on its sounds." };
    }
    release(held.id, said, "rejected");
    if (/music 429/.test(said)) return { ok: false, why: "the composer is busy. Go on with something else and ask again in a while." };
    return /bad_(prompt|composition_plan)/.test(said) ? { ok: false, why: "the composer refuses these words: something in them reads like an artist, a song or a label. Say what is heard: instruments, rhythm, room." } : { ok: false, why: "there is no composer at the moment. Make the film stand on its sounds." };
  }
  settle(held.id, usd, `${long.toFixed(1)} s`);
  try {
    const opens = opensAt(a), id = keepTrack(ws, mp3, words([...a.sound]).join(", "), long), file = trackPath(getTrack(ws, id)!);
    const [m, l] = await Promise.all([measure(file, { bpm: a.bpm, opens }), loudness(file)]);
    return { ok: true, asked: opens, track: { ...m, id, says: a.sound.join(", "), loud: l.lufs } };
  } catch (e) {
    console.error("[film] music that came back:", ws, (e as Error).message);
    return { ok: false, why: "what came back cannot be used: it is silent or broken. Ask once more." };
  }
};
