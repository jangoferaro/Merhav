/**
 * What a photographer does at the desk after the shot: crop, straighten, light, colour, a stain covered with a clean
 * piece from beside it, a leftover taken off a cut-out. Nothing new is drawn and nothing is paid for.
 *
 * The two designers of the rehearsal did this by hand to almost every picture they used; without it, every small flaw
 * is another picture to pay for.
 */
import { aside } from "./cutOut";

/** [left, top, width, height], each from 0 to 1, of the picture as it is before this touch. */
export type Box = [number, number, number, number];
type Point = [number, number];
export type Touch = {
  crop?: Box;
  /** The corners of something flat that was seen at an angle: top left, top right, bottom right, bottom left. */
  corners?: [Point, Point, Point, Point];
  /** Degrees, clockwise. */
  turn?: number;
  mirror?: boolean;
  /** -100 to 100. */
  light?: number;
  contrast?: number;
  colour?: number;
  warmth?: number;
  /** Light, contrast, colour and warmth only here, with a soft edge. */
  only?: Box;
  /** A clean piece laid over a flaw, in the light of the place it covers. */
  cover?: { flaw: Box; with: Point }[];
  /** What a cut-out left behind. */
  erase?: Box[];
  /** 0 to 100. */
  sharpen?: number;
  grain?: number;
};
export type Touched = { ok: true; webp: Buffer; w: number; h: number } | { ok: false; why: string };

export async function retouch(picture: Buffer, t: Touch, o: { cut?: boolean; xmp?: string; long?: number } = {}): Promise<Touched> {
  const sharp = (await import("sharp")).default;
  const { data, info } = await sharp(picture).rotate().toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const r = await aside(develop, { data: new Uint8Array(data), W: info.width, H: info.height, t, cut: !!o.cut });
  if (!r.ok) return r;
  let s = sharp(Buffer.from(r.rgba), { raw: { width: r.w, height: r.h, channels: 4 } });
  if (!o.cut) s = s.removeAlpha();
  s = s.resize({ width: o.long ?? 2560, height: o.long ?? 2560, fit: "inside", withoutEnlargement: true });
  const done = await (o.xmp ? s.withXmp(o.xmp) : s).webp({ quality: 86, alphaQuality: 92, effort: 5 }).toBuffer({ resolveWithObject: true });
  return { ok: true, webp: done.data, w: done.info.width, h: done.info.height };
}

type Developed = { ok: true; rgba: Uint8Array; w: number; h: number } | { ok: false; why: string };

/** Arithmetic, run aside: nothing in it comes from outside. */
function develop({ data, W, H, t, cut }: { data: Uint8Array; W: number; H: number; t: Touch; cut: boolean }): Developed {
  const cl = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = (x: number) => { const v = cl(x); return v * v * (3 - 2 * v); };
  const box = (b: number[]) => { const x = cl(b[0]) * W, y = cl(b[1]) * H; return { x, y, w: Math.max(2, Math.min(W - x, b[2] * W)), h: Math.max(2, Math.min(H - y, b[3] * H)) }; };
  /** 1 inside the box, 0 outside, with an edge `f` pixels wide on either side of its line. A side on the picture's own edge has none. */
  const inside = (b: { x: number; y: number; w: number; h: number }, f: number) => {
    const far = 1e9, l = b.x <= 1 ? -far : b.x, r = b.x + b.w >= W - 1 ? far : b.x + b.w, u = b.y <= 1 ? -far : b.y, d = b.y + b.h >= H - 1 ? far : b.y + b.h;
    return (x: number, y: number) => smooth((Math.min(x - l, r - x) / f + 1) / 2) * smooth((Math.min(y - u, d - y) / f + 1) / 2);
  };
  const N = W * H, I = new Float32Array(N * 4);
  for (let i = 0; i < N * 4; i++) I[i] = data[i] / 255;

  // A clean piece over a flaw: its grain, in the colour of what stands around the flaw.
  for (const c of t.cover ?? []) {
    const b = box(c.flaw), f = Math.max(2, Math.min(b.w, b.h) * 0.16), dx = Math.round(cl(c.with[0]) * W - b.x), dy = Math.round(cl(c.with[1]) * H - b.y);
    const x0 = Math.max(0, Math.floor(b.x - f)), x1 = Math.min(W - 1, Math.ceil(b.x + b.w + f)), y0 = Math.max(0, Math.floor(b.y - f)), y1 = Math.min(H - 1, Math.ceil(b.y + b.h + f));
    if (x0 + dx < 0 || x1 + dx >= W || y0 + dy < 0 || y1 + dy >= H) return { ok: false, why: "the clean piece would reach over the edge of the picture: take it from further inside" };
    const at = inside(b, f), was = I.slice(), side = [0, 0, 0, 0].map(() => [0, 0, 0, 0]);
    // The difference between here and there at the four sides, carried across.
    const rim = (n: number, x: number, y: number) => { const p = (y * W + x) * 4, q = ((y + dy) * W + x + dx) * 4; for (let k = 0; k < 3; k++) side[n][k] += was[p + k] - was[q + k]; side[n][3]++; };
    for (let x = x0; x <= x1; x++) for (let k = 0; k < 3; k++) { rim(0, x, Math.min(y1, y0 + k)); rim(1, x, Math.max(y0, y1 - k)); }
    for (let y = y0; y <= y1; y++) for (let k = 0; k < 3; k++) { rim(2, Math.min(x1, x0 + k), y); rim(3, Math.max(x0, x1 - k), y); }
    for (const s of side) for (let k = 0; k < 3; k++) s[k] /= s[3] || 1;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const m = at(x + 0.5, y + 0.5);
      if (m <= 0) continue;
      const p = (y * W + x) * 4, q = ((y + dy) * W + x + dx) * 4, u = (x - x0) / Math.max(1, x1 - x0), v = (y - y0) / Math.max(1, y1 - y0);
      for (let k = 0; k < 3; k++) I[p + k] = was[p + k] * (1 - m) + cl(was[q + k] + ((side[0][k] * (1 - v) + side[1][k] * v) + (side[2][k] * (1 - u) + side[3][k] * u)) / 2) * m;
      I[p + 3] = was[p + 3] * (1 - m) + was[q + 3] * m;
    }
  }
  for (const e of t.erase ?? []) {
    const at = inside(box(e), Math.max(1.5, Math.min(W, H) * 0.003));
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) I[(y * W + x) * 4 + 3] *= 1 - at(x + 0.5, y + 0.5);
  }

  const [light, contrast, colour, warmth] = [t.light, t.contrast, t.colour, t.warmth].map((v) => cl((v ?? 0) / 100, -1, 1));
  if (light || contrast || colour || warmth) {
    const b = t.only && box(t.only), at = b ? inside(b, Math.max(3, Math.min(b.w, b.h) * 0.3)) : () => 1, g = 2 ** -light;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const m = at(x + 0.5, y + 0.5);
      if (m <= 0) continue;
      const p = (y * W + x) * 4, lum = 0.3 * I[p] + 0.59 * I[p + 1] + 0.11 * I[p + 2];
      // Light opens the dark tones and leaves white white, as a lamp in the room would.
      let l = Math.pow(Math.max(lum, 1e-4), g);
      l = contrast > 0 ? l * (1 - contrast) + smooth(l) * contrast : l + (0.5 - l) * -contrast * 0.6;
      const gain = l / Math.max(lum, 1e-4), v = [0, 0, 0];
      for (let k = 0; k < 3; k++) v[k] = l + (I[p + k] * gain - l) * (1 + colour);
      v[0] *= 1 + 0.2 * warmth;
      v[2] *= 1 - 0.24 * warmth;
      for (let k = 0; k < 3; k++) I[p + k] = I[p + k] * (1 - m) + cl(v[k]) * m;
    }
  }

  // Where each point of the new picture comes from, in one step, so that nothing is made soft twice.
  let w = W, h = H, from = (x: number, y: number): [number, number] => [x, y];
  if (t.corners) {
    const c = t.corners.map(([x, y]) => [cl(x) * W, cl(y) * H]), len = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    w = Math.round((len(c[0], c[1]) + len(c[3], c[2])) / 2);
    h = Math.round((len(c[0], c[3]) + len(c[1], c[2])) / 2);
    const turnAt = (a: number[], b: number[], d: number[]) => (b[0] - a[0]) * (d[1] - b[1]) - (b[1] - a[1]) * (d[0] - b[0]);
    if (w < 40 || h < 40 || [0, 1, 2, 3].some((i) => turnAt(c[i], c[(i + 1) % 4], c[(i + 2) % 4]) <= 0)) return { ok: false, why: "these corners are not a surface: give the top left, the top right, the bottom right and the bottom left one" };
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = c, dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, det = dx1 * dy2 - dx2 * dy1;
    const gg = (sx * dy2 - dx2 * sy) / det, hh = (dx1 * sy - sx * dy1) / det, a = x1 - x0 + gg * x1, b = x3 - x0 + hh * x3, d = y1 - y0 + gg * y1, e = y3 - y0 + hh * y3;
    const [cw, ch] = [w, h];
    from = (x, y) => { const u = x / cw, v = y / ch, z = gg * u + hh * v + 1; return [(a * u + b * v + x0) / z, (d * u + e * v + y0) / z]; };
  } else if (t.crop) {
    const b = box(t.crop), [x0, y0] = [Math.round(b.x), Math.round(b.y)];
    [w, h] = [Math.min(W - x0, Math.round(b.w)), Math.min(H - y0, Math.round(b.h))];
    if (w < 40 || h < 40) return { ok: false, why: "that piece is too small to use" };
    from = (x, y) => [x + x0, y + y0];
  }
  const turn = (((t.turn ?? 0) % 360) + 360) % 360;
  if (turn) {
    const r = (turn * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), [ac, as] = [Math.abs(c), Math.abs(s)], [iw, ih] = [w, h], before = from;
    if (turn % 90 === 0) [w, h] = turn % 180 ? [ih, iw] : [iw, ih];
    else if (cut) [w, h] = [Math.ceil(iw * ac + ih * as), Math.ceil(iw * as + ih * ac)];
    else {
      // A photograph keeps the largest upright piece without empty corners.
      const long = Math.max(iw, ih), short = Math.min(iw, ih);
      if (short <= 2 * as * ac * long || Math.abs(as - ac) < 1e-9) { const k = short / 2; [w, h] = iw >= ih ? [k / as, k / ac] : [k / ac, k / as]; }
      else { const q = ac * ac - as * as; [w, h] = [(iw * ac - ih * as) / q, (ih * ac - iw * as) / q]; }
      [w, h] = [Math.floor(w), Math.floor(h)];
    }
    const [ow, oh] = [w, h];
    from = (x, y) => { const px = x - ow / 2, py = y - oh / 2; return before(px * c + py * s + iw / 2, -px * s + py * c + ih / 2); };
  }
  if (t.mirror) { const before = from, ow = w; from = (x, y) => before(ow - x, y); }

  let out = I;
  if (t.corners || t.crop || turn || t.mirror) {
    out = new Float32Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let [sx, sy] = from(x + 0.5, y + 0.5);
      sx -= 0.5;
      sy -= 0.5;
      const off = sx < -1 || sy < -1 || sx > W || sy > H, x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0, o = (y * w + x) * 4;
      if (off && cut) continue;
      let al = 0;
      for (const [ix, iy, q] of [[x0, y0, (1 - fx) * (1 - fy)], [x0 + 1, y0, fx * (1 - fy)], [x0, y0 + 1, (1 - fx) * fy], [x0 + 1, y0 + 1, fx * fy]] as const) {
        if (!q) continue;
        const p = (cl(iy, 0, H - 1) * W + cl(ix, 0, W - 1)) * 4, z = q * I[p + 3];
        for (let k = 0; k < 3; k++) out[o + k] += I[p + k] * z;
        al += z;
      }
      if (al > 0) for (let k = 0; k < 3; k++) out[o + k] /= al;
      out[o + 3] = al;
    }
  }

  const sharpen = cl((t.sharpen ?? 0) / 100), grain = cl((t.grain ?? 0) / 100), n = w * h;
  if (sharpen || grain) {
    const L = new Float32Array(n), S = new Float32Array(n), K = [0.0625, 0.25, 0.375, 0.25, 0.0625];
    for (let i = 0; i < n; i++) L[i] = 0.3 * out[i * 4] + 0.59 * out[i * 4 + 1] + 0.11 * out[i * 4 + 2];
    if (sharpen) {
      const M = new Float32Array(n);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let k = -2; k <= 2; k++) v += K[k + 2] * L[y * w + cl(x + k, 0, w - 1)]; M[y * w + x] = v; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let k = -2; k <= 2; k++) v += K[k + 2] * M[cl(y + k, 0, h - 1) * w + x]; S[y * w + x] = v; }
    }
    let seed = 7;
    const any = () => { seed = (seed + 0x6d2b79f5) | 0; let v = Math.imul(seed ^ (seed >>> 15), 1 | seed); v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v; return ((v ^ (v >>> 14)) >>> 0) / 4294967296; };
    for (let i = 0; i < n; i++) {
      const edge = sharpen ? cl(L[i] - S[i], -0.12, 0.12) * sharpen * 2.2 : 0, noise = grain ? (any() + any() + any() - 1.5) * grain * 0.16 * (1 - (2 * L[i] - 1) ** 2 * 0.7) : 0;
      for (let k = 0; k < 3; k++) out[i * 4 + k] = cl(out[i * 4 + k] + edge + noise);
    }
  }

  // A cut-out is only as large as what is left of it.
  let [x0, y0, x1, y1] = [0, 0, w - 1, h - 1];
  if (cut) {
    [x0, y0, x1, y1] = [w, h, -1, -1];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (out[(y * w + x) * 4 + 3] > 0.06) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    if (x1 < x0) return { ok: false, why: "nothing would be left of it" };
  }
  const ow = x1 - x0 + 1, oh = y1 - y0 + 1, rgba = new Uint8Array(ow * oh * 4);
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) for (let k = 0; k < 4; k++) rgba[(y * ow + x) * 4 + k] = Math.round(cl(out[((y + y0) * w + x + x0) * 4 + k]) * 255);
  return { ok: true, rgba, w: ow, h: oh };
}
