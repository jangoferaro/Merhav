/**
 * What a piece of music does and when, read from the file: its tempo to a hundredth, where its beats fall, where it
 * breaks out, how loud each bar is. The one who composed it was asked for all this, but a film is cut on what is
 * there. Nobody listens here, so everything is measured.
 */
import { spawn } from "node:child_process";
import { ffmpegPath } from "../studio/video";

export type Track = {
  id: string; says: string; bpm: number; first: number;
  /** The second at which it breaks out, or null when it goes evenly. */
  drop: number | null;
  end: number; loud: number; bars: number[];
  /** How much stronger it is on its beats than between them: under FIRM there is no beat to cut on. */
  grip: number;
};
export const FIRM = 1.5;

const RATE = 48_000, SIZE = 1024, HOP = 240, FPS = RATE / HOP;

/** The file as numbers, both sides as one. */
function samples(file: string): Promise<Float32Array> {
  return new Promise((ok, no) => {
    const p = spawn(ffmpegPath(), ["-i", file, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "f32le", "pipe:1"], { stdio: ["ignore", "pipe", "pipe"] }), got: Buffer[] = [];
    let said = "";
    p.stdout.on("data", (d: Buffer) => got.push(d));
    p.stderr.on("data", (d) => (said = (said + d).slice(-2000)));
    p.on("error", no).on("close", (c) => {
      const b = Buffer.concat(got);
      return c === 0 && b.length ? ok(new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)))) : no(new Error(`no sound in it (${c}): ${said.split("\n").slice(-3).join(" ")}`));
    });
  });
}

/** In place, length a power of two. */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j], im[i], im[j]] = [re[j], re[i], im[j], im[i]];
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, half = len >> 1;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k);
      for (let i = k; i < n; i += len) {
        const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c;
        re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y;
      }
    }
  }
}
const at99 = (a: Float64Array) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.99)] || 1;

/** Where something is struck, two hundred times a second; what is struck low counts more. */
function strikes(m: Float32Array): Float64Array {
  const frames = Math.ceil(m.length / HOP), full = new Float64Array(frames), low = new Float64Array(frames), win = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  let was = new Float64Array(SIZE / 2 + 1), is = new Float64Array(SIZE / 2 + 1);
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < SIZE; i++) re[i] = (m[f * HOP - SIZE / 2 + i] ?? 0) * win[i];
    im.fill(0);
    fft(re, im);
    for (let q = 0; q <= SIZE / 2; q++) {
      is[q] = Math.log1p(4 * Math.hypot(re[q], im[q]));
      const up = f ? is[q] - was[q] : 0;
      if (up > 0) (full[f] += up), (q * RATE) / SIZE < 160 && (low[f] += up);
    }
    [was, is] = [is, was];
  }
  const over = (a: Float64Array) => a.map((x, i) => { let s = 0; for (let k = -12; k <= 12; k++) s += a[i + k] ?? 0; return Math.max(0, x - s / 25); });
  const a = over(full), b = over(low), ta = at99(a), tb = at99(b), o = a.map((x, i) => Math.min(2.3, x / ta + (1.3 * b[i]) / tb));
  return o.map((x, i) => Math.max(x, 0.8 * Math.max(o[i - 1] ?? 0, o[i + 1] ?? 0)));
}

const range = (a: number, b: number, step: number) => Array.from({ length: Math.max(0, Math.floor((b - a) / step + 1e-6) + 1) }, (_, i) => a + i * step);
const best = <T>(all: T[], how: (x: T) => number): [number, T] => all.reduce<[number, T]>((w, x) => { const s = how(x); return s > w[0] ? [s, x] : w; }, [-Infinity, all[0]]);

/** `bpm`: the tempo it was asked for. `opens`: the second at which it was asked to break out; without it that moment is looked for, null when it was asked to go evenly. */
export async function measure(file: string, o: { bpm: number; opens?: number | null }): Promise<Omit<Track, "id" | "says" | "loud">> {
  const m = await samples(file), sum = new Float64Array(m.length + 1);
  for (let i = 0; i < m.length; i++) sum[i + 1] = sum[i] + m[i] * m[i];
  const db = (a: number, b: number) => {
    const i = Math.min(m.length, Math.max(0, Math.round(a * RATE))), j = Math.min(m.length, Math.max(i + 1, Math.round(b * RATE)));
    return 10 * Math.log10(Math.max(0, sum[j] - sum[i]) / Math.max(1, j - i) + 1e-12);
  };
  const long = m.length / RATE, tenths = range(0, long - 0.1, 0.1), loudest = Math.max(...tenths.map((t) => db(t, t + 0.1)));
  if (loudest < -60) throw new Error("it is silent");
  const end = Math.min(long, tenths.filter((t) => db(t, t + 0.1) > loudest - 34).pop()! + 0.1);
  const hit = strikes(m), on = (t: number) => hit[Math.min(hit.length - 1, Math.max(0, Math.round(t * FPS)))];
  let drop: number | null = null;
  if (o.opens !== null) {
    // Loud and stays so: the two seconds before against the four after.
    const [rise, at] = best(o.opens === undefined ? range(3, end - 6, 0.1) : range(Math.max(1, o.opens - 1), Math.min(end - 1.5, o.opens + 1), 0.1), (t) => db(t, Math.min(end, t + 4)) - db(Math.max(0, t - 2), t));
    if (rise > (o.opens === undefined ? 5 : 2.5)) drop = best(range(Math.max(0, at - 0.6), at + 0.6, 1 / FPS), (t) => on(t) * (1 + Math.max(0, db(t, t + 0.25) - db(t - 0.25, t)) / 6))[1];
  }
  const lo = drop ?? 0;
  const fits = ([b, ph]: [number, number]) => {
    const step = 60 / b, n = Math.floor((end - ph) / step);
    let s = 0;
    for (let k = 0; k < n; k++) s += on(ph + k * step) + 0.25 * on(ph + (k + 0.5) * step);
    return n > 0 ? s / n : 0;
  };
  const near = range(o.bpm * 0.94, o.bpm * 1.06, 0.05);
  let found: [number, [number, number]];
  if (drop !== null) found = best(near.flatMap((b) => [-0.01, 0, 0.01].map((d): [number, number] => [b, drop! + d])), fits);
  else {
    found = best(near.filter((_, i) => i % 2 === 0).flatMap((b) => range(0, 60 / b, 0.01).map((p): [number, number] => [b, p])), fits);
    const [b, p] = found[1];
    found = best(range(b - 0.15, b + 0.16, 0.025).flatMap((x) => range(Math.max(0, p - 0.02), p + 0.021, 0.005).map((y): [number, number] => [x, y])), fits);
  }
  const [s, [bpm, ph]] = found, bar = 240 / bpm, first = drop === null ? ph : ph % bar, part = hit.subarray(Math.round(lo * FPS), Math.round(end * FPS)), usual = part.reduce((a, x) => a + x, 0) / Math.max(1, part.length);
  const r = (x: number, n: number) => Number(x.toFixed(n));
  return { bpm: r(bpm, 2), first: r(first, 3), drop: drop === null ? null : r(ph, 3), end: r(end, 2), bars: Array.from({ length: Math.max(1, Math.floor((end - first) / bar)) }, (_, k) => r(db(first + bar * k, first + bar * (k + 1)), 1)), grip: r(s / (usual || 1), 2) };
}
