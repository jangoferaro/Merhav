/**
 * Takes a subject off the flat coloured backdrop it was drawn on, hair included, without a model: a colour-difference
 * key against the backdrop itself. The designer asks for the picture on the very colour it will stand on, so even what
 * is left of the backdrop between two hairs is the page's own colour.
 *
 * Works on plain, clearly coloured backdrops only (that is what the picture tool asks for); when the sides of the
 * picture are not one flat colour it says so and gives nothing back.
 */
import { Worker } from "node:worker_threads";

/**
 * Runs a function in a thread of its own, so that nobody's request waits for its arithmetic. The function travels as
 * text: it may use nothing from outside itself.
 */
export function aside<I, O>(fn: (input: I) => O, input: I): Promise<O> {
  // Our bundler names inner functions with a helper that is not there.
  const code = `globalThis.__name = (f) => f; const { parentPort, workerData } = require("node:worker_threads"); parentPort.postMessage((${fn.toString()})(workerData));`;
  return new Promise((ok, no) => {
    const w = new Worker(code, { eval: true, workerData: input, execArgv: [] });
    w.once("message", ok).once("error", no).once("exit", (c) => c && no(new Error(`the work on the picture stopped (${c})`)));
  });
}

export type Cut = { ok: true; webp: Buffer; w: number; h: number; backdrop: string; share: number; /** Out of an ordinary photograph (lift.ts): how much of it is only half there. */ doubt?: number; /** And where it stood in it: [left, top, width, height], from 0 to 1. */ at?: [number, number, number, number]; notes: string[] } | { ok: false; why: string };

type Lifted = { ok: true; rgba: Uint8Array; box: { left: number; top: number; width: number; height: number }; backdrop: string; share: number; notes: string[] } | { ok: false; why: string };

export async function cutOut(picture: Buffer, wide = 1400, xmp = ""): Promise<Cut> {
  const sharp = (await import("sharp")).default;
  const { data, info } = await sharp(picture).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const r = await aside(lift, { data: new Uint8Array(data), W: info.width, H: info.height });
  if (!r.ok) return r;
  const cut = sharp(Buffer.from(r.rgba), { raw: { width: info.width, height: info.height, channels: 4 } }).extract(r.box).resize({ width: Math.min(wide, r.box.width), withoutEnlargement: true });
  const done = await (xmp ? cut.withXmp(xmp) : cut).webp({ quality: 88, alphaQuality: 92, effort: 5 }).toBuffer({ resolveWithObject: true });
  return { ok: true, webp: done.data, w: done.info.width, h: done.info.height, backdrop: r.backdrop, share: r.share, notes: r.notes };
}

/** A few seconds of arithmetic, run aside: nothing in it comes from outside. */
function lift({ data, W, H }: { data: Uint8Array; W: number; H: number }): Lifted {
  const cl = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

  /** Three passes of a moving average: close enough to a soft blur, and quick. */
  function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
    const r = Math.max(1, Math.round(sigma * 0.94)), n = 2 * r + 1;
    let a = src, b: Float32Array = new Float32Array(src.length);
    for (let p = 0; p < 3; p++) {
      for (let y = 0; y < h; y++) {
        let s = 0;
        const o = y * w;
        for (let x = -r; x <= r; x++) s += a[o + cl(x, 0, w - 1)];
        for (let x = 0; x < w; x++) {
          b[o + x] = s / n;
          s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
        }
      }
      const c = new Float32Array(src.length);
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let y = -r; y <= r; y++) s += b[cl(y, 0, h - 1) * w + x];
        for (let y = 0; y < h; y++) {
          c[y * w + x] = s / n;
          s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
        }
      }
      a = c;
    }
    return a;
  }
  /** The highest (or lowest) value around each point. */
  function spread(src: Float32Array, w: number, h: number, r: number, high: boolean): Float32Array {
    const pick = high ? Math.max : Math.min, one = new Float32Array(src.length), out = new Float32Array(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = src[y * w + x];
      for (let k = -r; k <= r; k++) v = pick(v, src[y * w + cl(x + k, 0, w - 1)]);
      one[y * w + x] = v;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = one[y * w + x];
      for (let k = -r; k <= r; k++) v = pick(v, one[cl(y + k, 0, h - 1) * w + x]);
      out[y * w + x] = v;
    }
    return out;
  }
  const N = W * H;
  const I = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) I[i] = data[i] / 255;

  // The backdrop, row by row, from the empty strips at both sides: it is never quite the same colour everywhere.
  const strip = Math.max(4, Math.round(W * 0.045));
  const side = (from: number) => {
    const rows = new Float32Array(H * 3), v = new Array<number>(strip);
    for (let y = 0; y < H; y++) for (let c = 0; c < 3; c++) {
      for (let k = 0; k < strip; k++) v[k] = I[(y * W + from + k) * 3 + c];
      rows[y * 3 + c] = v.sort((a, b) => a - b)[strip >> 1];
    }
    const out = new Float32Array(H * 3);
    for (let y = 0; y < H; y++) for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let k = -4; k <= 4; k++) s += rows[cl(y + k, 0, H - 1) * 3 + c];
      out[y * 3 + c] = s / 9;
    }
    return out;
  };
  const [Lf, Rt] = [side(0), side(W - strip)];
  const mean = (a: Float32Array) => [0, 1, 2].map((c) => { let s = 0; for (let y = 0; y < H; y++) s += a[y * 3 + c]; return s / H; });
  const [ml, mr] = [mean(Lf), mean(Rt)];
  const hex = (v: number[]) => `#${v.map((x) => Math.round(cl(x) * 255).toString(16).padStart(2, "0")).join("")}`;
  const colour = [0, 1, 2].map((c) => (ml[c] + mr[c]) / 2), sat = Math.max(...colour) - Math.min(...colour);
  // How even the sides are: a subject that reaches a side, or a room behind it, shows here.
  let odd = 0;
  for (let y = 0; y < H; y++) for (const [s, m] of [[Lf, ml], [Rt, mr]] as const) if (Math.hypot(s[y * 3] - m[0], s[y * 3 + 1] - m[1], s[y * 3 + 2] - m[2]) > 0.2) odd++;
  if (sat < 0.16) return { ok: false, why: `the backdrop is ${hex(colour)}, too grey to tell from the subject: ask for a clear colour` };
  if (odd > H * 0.5 || Math.hypot(ml[0] - mr[0], ml[1] - mr[1], ml[2] - mr[2]) > 0.32) return { ok: false, why: "there is something other than one flat colour at the sides of the picture: the subject must stand alone, with empty backdrop left and right of it" };

  let a: Float32Array = new Float32Array(N);
  const B = new Float32Array(N * 3), D = new Float32Array(N * 3), dn = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, t = x / (W - 1);
    for (let c = 0; c < 3; c++) B[i * 3 + c] = Lf[y * 3 + c] * (1 - t) + Rt[y * 3 + c] * t;
    const m = (B[i * 3] + B[i * 3 + 1] + B[i * 3 + 2]) / 3, im = (I[i * 3] + I[i * 3 + 1] + I[i * 3 + 2]) / 3;
    let n = 0, k = 0, dist = 0;
    for (let c = 0; c < 3; c++) {
      const d = (D[i * 3 + c] = B[i * 3 + c] - m);
      n += d * d;
      k += (I[i * 3 + c] - im) * d;
      dist += (I[i * 3 + c] - B[i * 3 + c]) ** 2;
    }
    dn[i] = n = Math.max(n, 1e-4);
    dist = Math.sqrt(dist);
    let v = 1 - cl((k / n - 0.42) / 0.48);
    v = Math.max(v, cl((dist - 0.16) / 0.22));
    a[i] = v * cl((dist - 0.035) / 0.05);
  }
  // Holes inside the subject that no edge leads to are the subject.
  const hard = new Float32Array(N);
  for (let i = 0; i < N; i++) hard[i] = a[i] > 0.59 ? 1 : 0;
  const core = spread(spread(hard, W, H, 4, true), W, H, 4, false), out = new Uint8Array(N), todo: number[] = [];
  for (let x = 0; x < W; x++) todo.push(x);
  for (let y = 0; y < H; y++) todo.push(y * W, y * W + W - 1);
  while (todo.length) {
    const i = todo.pop()!;
    if (out[i] || core[i]) continue;
    out[i] = 1;
    const x = i % W;
    if (x) todo.push(i - 1);
    if (x < W - 1) todo.push(i + 1);
    if (i >= W) todo.push(i - W);
    if (i < N - W) todo.push(i + W);
  }
  const solid = new Float32Array(N);
  for (let i = 0; i < N; i++) solid[i] = out[i] ? 0 : 1;
  const inside = blur(spread(solid, W, H, 7, false), W, H, 3);
  for (let i = 0; i < N; i++) a[i] = Math.max(a[i], inside[i]);
  // Crumbs that belong to nothing.
  const near = blur(a, W, H, 9);
  for (let i = 0; i < N; i++) a[i] *= cl((near[i] - 0.02) / 0.05);

  // The backdrop's colour comes out of the hair, and never leaves its opposite behind.
  const F = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const q = a[i], f = [0, 0, 0];
    for (let c = 0; c < 3; c++) f[c] = q > 0.02 ? cl((I[i * 3 + c] - (1 - q) * B[i * 3 + c]) / q) : I[i * 3 + c];
    const m = (f[0] + f[1] + f[2]) / 3;
    let over = 0;
    for (let c = 0; c < 3; c++) over += (f[c] - m) * D[i * 3 + c];
    over = Math.min(0, over / dn[i]);
    // Only at the edge: inside, the subject may well be of the opposite colour.
    const edge = 1 - cl((inside[i] - 0.3) / 0.6);
    for (let c = 0; c < 3; c++) F[i * 3 + c] = cl(f[c] - over * D[i * 3 + c] * edge);
  }
  // Thin edges take their colour from just inside, so no rim is drawn around the subject.
  const sure = new Float32Array(N);
  for (let i = 0; i < N; i++) sure[i] = cl((a[i] - 0.55) / 0.4);
  const weight = blur(sure, W, H, 5);
  const rgba = new Uint8Array(N * 4);
  for (let c = 0; c < 3; c++) {
    const ch = new Float32Array(N);
    for (let i = 0; i < N; i++) ch[i] = F[i * 3 + c] * sure[i];
    const soft = blur(ch, W, H, 5);
    for (let i = 0; i < N; i++) {
      const g = cl(weight[i] / 0.12) * (1 - sure[i]) * 0.75, v = F[i * 3 + c] * (1 - g) + (soft[i] / Math.max(weight[i], 0.02)) * g;
      rgba[i * 4 + c] = Math.round(cl(v) * 255);
    }
  }
  let kept = 0, x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let i = 0; i < N; i++) {
    const q = Math.round(cl(a[i]) * 255);
    rgba[i * 4 + 3] = q;
    if (q > 100) kept++;
    if (q > 24) {
      const x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const share = kept / N;
  if (share < 0.01) return { ok: false, why: "nothing stands out from the backdrop" };
  if (share > 0.94) return { ok: false, why: "the backdrop could not be told from the subject" };
  const notes: string[] = [];
  /** The subject itself reaches this edge, not only the last of its shadow. */
  const cut = (at: (k: number) => number, long: number) => {
    let n = 0;
    for (let k = 0; k < long; k++) if (rgba[at(k) * 4 + 3] > 140) n++;
    return n > long * 0.012;
  };
  if (y1 >= H - 3 && cut((x) => (H - 2) * W + x, W)) notes.push("the subject is cut by the bottom of the picture: stand it on an edge of the page (the bottom of the screen, the top of a block of colour), never in the open");
  if ((x0 <= 2 && cut((y) => y * W + 1, H)) || (x1 >= W - 3 && cut((y) => y * W + W - 2, H))) notes.push("the subject is cut by a side of the picture");
  if (y0 <= 2 && cut((x) => W + x, W)) notes.push("the subject is cut by the top of the picture");
  const m = Math.round(Math.max(W, H) * 0.008), [left, top] = [Math.max(0, x0 - m), Math.max(0, y0 - m)];
  const box = { left, top, width: Math.min(W, x1 + m) - left, height: Math.min(H, y1 + (y1 >= H - 3 ? 1 : m)) - top };
  return { ok: true, rgba, box, backdrop: hex(colour), share: Math.round(share * 100) / 100, notes };
}
