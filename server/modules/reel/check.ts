/**
 * What a viewer would stumble on in a film, found by code: words that pass before they are read, that stand behind
 * something or hardly differ from what is behind them, that the phone's own buttons lie over; a first frame with nothing
 * on it, seconds in which nothing moves, a number nobody gave us, an end without a name. Taste is not judged here.
 */
import type { Fault } from "../atelier/browser";
import type { Facts } from "../atelier/page";
import { effects, type Weighed } from "./sound";
import type { Moment, Told } from "./screen";

export type Watched = { told: Told; moments: Moment[]; /** Each sound against the music (sound.ts, against). */ sounds?: Weighed[] };
/** Where the platforms lay nothing of their own over a film (of 1080 by 1920). */
export const SAFE = { left: 40, right: 1040, top: 130, bottom: 1600 };
/** How long a line has to stand whole before a stranger has read it. */
export const readIn = (text: string) => (text.trim().length < 3 ? 0.4 : 1) * Math.max(0.6, 0.35 + text.split(/\s+/).filter(Boolean).length * 0.27);

const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const s1 = (n: number) => `${n.toFixed(1)} s`;
const mid = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;

export function judge({ told, moments, sounds }: Watched, o: { facts: Facts; /** Everything a number may come from, beside the facts: what the owner wrote. */ given: string; scored: boolean }): Fault[] {
  const out: Fault[] = [], step = moments.length > 1 ? moments[1].t - moments[0].t : 0.1, end = told.seconds, f = o.facts;
  const fix = (what: string) => void out.push({ level: "fix", what }), stop = (what: string) => void out.push({ level: "stop", what }), note = (what: string) => void out.push({ level: "note", what });

  // Each line, and the stretches in which it stands whole.
  const lines = new Map<string, { runs: { from: number; to: number; at: (Moment["seen"][number] & { t: number })[] }[]; ever: boolean }>();
  moments.forEach((m, i) => {
    for (const w of m.seen) {
      const l = lines.get(w.text) ?? { runs: [], ever: false };
      l.ever = true;
      if (w.whole) {
        const last = l.runs.at(-1);
        if (last && m.t - last.to < step * 1.6 && i) (last.to = m.t), last.at.push({ ...w, t: m.t });
        else l.runs.push({ from: m.t, to: m.t, at: [{ ...w, t: m.t }] });
      }
      lines.set(w.text, l);
    }
  });
  for (const [text, l] of lines) {
    const q = `"${text}"`, best = [...l.runs].sort((a, b) => b.to - b.from - (a.to - a.from))[0], need = readIn(text);
    if (!best) {
      (text.trim().length > 1 ? fix : note)(`${q} never stands whole: it leaves before it has arrived`);
      continue;
    }
    const long = best.to - best.from + step;
    if (long < need * 0.9) (long < need * 0.5 ? stop : fix)(`${q} stands whole for ${s1(long)} (from ${s1(best.from)}): a stranger needs ${s1(need)} to read it`);
    const seen = best.at.filter((w) => !w.inLayer), hidden = mid(seen.map((w) => w.hidden ?? 0)), pale = mid(seen.map((w) => w.pale ?? 0)), weak = mid(seen.map((w) => w.weak ?? 0)), w = best.at[Math.floor(best.at.length / 2)];
    if (hidden > 0.3) (hidden > 0.6 ? stop : fix)(`${q} (${s1(best.from)}): ${Math.round(hidden * 100)}% of it is covered, or cannot be told from what is behind it. Behind a subject a word stays readable when the subject takes less than a quarter of it, and never its middle letters`);
    if (pale > 0.42) (pale > 0.75 ? stop : fix)(`${q} (${s1(best.from)}): ${Math.round(pale * 100)}% of it hardly differs from what is behind it. Another colour, a shade under it, or a quieter place`);
    if (pale <= 0.42 && weak >= 0.12) (weak >= 0.25 ? fix : note)(`${q} (${s1(best.from)}): some of its letters drown in what is behind them, while the others stand`);
    if (w.h < 38) fix(`${q}: its letters are ${w.h} high of 1920: on a phone nobody reads them (from 38 on, better 60)`);
    if (!w.inLayer) {
      // A word on its way in or out may cross an edge; one that rests there may not.
      const rests = (bad: (b: [number, number, number, number]) => boolean) => {
        const at = best.at.filter((x) => bad(x.box));
        return at.length * step > Math.max(0.28, 0.4 * long) ? s1(at[0].t) : "";
      };
      const cut = rests(([x0, , x1]) => x0 < -4 || x1 > 1084), near = rests(([x0, , x1]) => x0 < SAFE.left - 12 || x1 > SAFE.right + 12), under = rests(([, y0, , y1]) => y0 < SAFE.top || y1 > SAFE.bottom);
      if (cut) fix(`${q} (${cut}) is cut by the edge of the screen`);
      else if (near) note(`${q} (${near}) nearly touches the edge`);
      if (under) fix(`${q} (${under}) stands where the platform lays its own buttons and text: keep words between ${SAFE.top} and ${SAFE.bottom} from the top`);
    }
  }
  const crossed = new Set<string>();
  for (const m of moments) {
    const w = m.seen.filter((x) => x.whole && !x.inLayer);
    for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) {
      const [a, b] = [w[i], w[j]], key = [a.text, b.text].sort().join("\n"), over = Math.max(0, Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0])) * Math.max(0, Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]));
      const less = Math.min(...[a, b].map((x) => (x.box[2] - x.box[0]) * (x.box[3] - x.box[1])));
      if (a.text === b.text || crossed.has(key) || over < less * 0.12 || (a.hidden ?? 0) > 0.6 || (b.hidden ?? 0) > 0.6) continue;
      crossed.add(key);
      fix(`"${a.text}" and "${b.text}" lie over each other at ${s1(m.t)}`);
    }
  }

  // The first frame is the film's cover, and most people see nothing else.
  const spread = (l: number[]) => Math.sqrt(l.reduce((s, v) => s + (v - l.reduce((a, b) => a + b, 0) / l.length) ** 2, 0) / l.length), first = moments[0];
  if (first && spread(first.light) < 7) fix("the first frame is nearly empty: it is the film's cover, and what stops a thumb");
  if (!moments.some((m) => m.t < 0.75 && m.seen.length)) fix("no word in the first moment: without sound nobody knows what this is about");

  // Movement, light, and what hurts the eyes.
  const change = moments.slice(1).map((m, i) => m.light.reduce((s, v, k) => s + Math.abs(v - moments[i].light[k]), 0) / m.light.length);
  for (let i = 0; i < change.length; i++) {
    let j = i;
    while (j < change.length && change[j] < 0.12) j++;
    if ((j - i) * step > 1.3) ((j - i) * step > 2.4 ? fix : note)(`nothing moves from ${s1(moments[i].t)} to ${s1(moments[j].t)}`);
    i = j;
  }
  // A cut from rest to rest: the eye stops with the one picture and has to start again with the next.
  const cuts = change.flatMap((v, i) => (i > 1 && i < change.length - 2 && v > 9 && v > 5 * Math.max(change[i - 1], change[i + 1], 0.4) ? [i] : [])), dead = cuts.filter((i) => Math.max(change[i - 1], change[i - 2]) < 0.35 && Math.max(change[i + 1], change[i + 2]) < 0.35);
  if (dead.length) (dead.length > 1 && dead.length > cuts.length / 3 ? fix : note)(`${dead.length > 1 ? "dead cuts" : "a dead cut"} at ${dead.map((i) => s1(moments[i + 1].t)).join(", ")}: it rests before it and rests after it. Cut while something is under way, and let the next picture come in already moving, the same way`);
  const mean = moments.map((m) => m.light.reduce((a, b) => a + b, 0) / m.light.length), swings: number[] = [];
  let way = 0, from = mean[0];
  mean.forEach((v, i) => {
    if (Math.abs(v - from) > 26 && Math.sign(v - from) !== way) (way = Math.sign(v - from)), swings.push(moments[i].t), (from = v);
    else if (way && Math.sign(v - from) === way) from = v;
  });
  if (swings.some((t, i) => (swings[i + 5] ?? Infinity) - t < 1)) stop("the whole screen flashes more than three times in one second: that can make people ill");
  const dark = moments.filter((m, i) => mean[i] < 7 && m.t > 0.2 && m.t < end - 0.8 && !m.seen.length);
  if (dark.length * step > 0.8) fix(`the screen is black for ${s1(dark.length * step)}, from ${s1(dark[0].t)}`);

  // What it says. Words drawn by the film's own hand are read, though nobody can measure them.
  const hand = told.byHand ?? [];
  if (hand.length) note(`written by your own hand (canvas2d), so nobody measured it: ${hand.map((x) => `"${x}"`).join(", ")}. Look yourself: is it large enough, does it stand whole long enough, is it clear of the platform's buttons`);
  const all = [...lines.keys(), ...hand], words = all.join(" ").split(/\s+/).filter(Boolean).length;
  if (words > end * 2) fix(`${words} words in ${end} seconds: nobody reads that much while watching. Say it with the picture`);
  const known = new Set([f.name, f.phone, f.address, f.area, f.hours, o.given, ...f.services.flatMap((x) => [x.name, x.price, x.duration, x.notes])].flatMap((x) => String(x).replace(/[,.](?=\d{3}\b)/g, "").match(/\d+/g) ?? [])), phone = f.phone.replace(/\D/g, "");
  for (const text of all) for (const n of text.replace(/[,.](?=\d{3}\b)/g, "").match(/\d+/g) ?? []) if (!known.has(n) && !(phone && phone.includes(n) && n.length > 2)) stop(`"${text}": nobody told us ${n}. Every number in a film is one the owner gave`);
  const last = new Set(moments.filter((m) => m.t > end - 3.2).flatMap((m) => m.seen.filter((w) => w.whole).map((w) => flat(w.text)))), name = flat(f.name), whole = [...last].join(" ");
  if (name && !name.split(" ").every((w) => whole.includes(w))) fix(`the end does not say whose film this is: "${f.name}" stands whole in the last three seconds`);
  if (last.size < 2) fix("the end does not say what to do now (write to us, come by, call): one short line beside the name");

  // What is heard.
  if (!o.scored) fix("there is no music under it yet (score)");
  for (const [at, id] of told.sounds) {
    if (!effects().some((e) => e.id === id)) stop(`there is no sound called "${id}"`);
    else if (!(at >= 0 && at <= end)) fix(`the sound "${id}" comes at ${at} s, outside the film`);
  }
  if (told.sounds.length > end * 1.6) fix(`${told.sounds.length} sounds in ${end} seconds: the music is no longer heard. Keep those that belong to something seen`);
  for (const x of sounds ?? []) {
    if (x.over < -14) fix(`the sound "${x.id}" at ${s1(x.at)} is ${-x.over} dB under the music: nobody hears it. Louder, or let the music breathe there, or leave it out`);
    else if (x.out > 7) fix(`the sound "${x.id}" at ${s1(x.at)} is ${x.out} dB louder than the music where it is loudest: it jumps out of the film. Quieter`);
  }
  const slow = Math.max(...moments.map((m) => m.ms));
  if (slow > 2500) fix(`a frame at ${s1(moments.find((m) => m.ms === slow)!.t)} takes far too long to draw: fewer layers, or a lighter shader`);
  const rank = { stop: 0, fix: 1, note: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
