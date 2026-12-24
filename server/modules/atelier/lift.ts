/**
 * Takes a real thing out of an ordinary photograph: what the owner sells, as they photographed it on a table, on the
 * floor, in front of whatever stood there. Nothing is drawn: every pixel that stays is the photograph's own, so whoever
 * orders the thing gets what they saw.
 *
 * Where it stands is said by whoever looks at the photograph (a box, and points on it or beside it). The outline comes
 * from a small model that runs here, on our own machine, at no cost for a picture (visual/sam.ts); it is drawn on a
 * coarse grid, so its edge is found again in the photograph itself, leaf by leaf, and what the old background left on the
 * edge is taken out of its colour. Where the model is not installed the tool is not offered (tools.ts).
 */
import { samFilesProblem, samOutline, samRuntimeReady, type SamOutline } from "../visual/sam";
import { aside, type Cut } from "./cutOut";

/** Everything from 0 to 1 of the picture: a box is [left, top, width, height], a point [left, top]. */
export type Where = { box: [number, number, number, number]; keep?: [number, number][]; leave?: [number, number][] };

/** How much of the thing may be only half there (leaves, hair, glass always are) before the designer is told to look again. */
const DOUBT = 0.15;

export const canLift = async () => (await samRuntimeReady()) && !(await samFilesProblem());

type Lifted = { ok: true; rgba: Uint8Array; box: { left: number; top: number; width: number; height: number }; share: number; cutBy: string[]; rough: number } | { ok: false; why: string };

/** `key` names the picture: another try on the same one with other points is quick. */
export async function liftOut(picture: Buffer, key: string, { box: [x, y, w, h], keep = [], leave = [] }: Where, wide = 1800, xmp = ""): Promise<Cut> {
  const sharp = (await import("sharp")).default, cl = (v: number) => Math.min(1, Math.max(0, v));
  const up = await sharp(picture).rotate().removeAlpha().toColourspace("srgb").toBuffer({ resolveWithObject: true });
  // The model looks at a square of a thousand pixels, so it is shown the thing and a little around it, not the whole room.
  const l = cl(x - w * 0.12), t = cl(y - h * 0.12), r = cl(x + w * 1.12), b = cl(y + h * 1.12);
  if (r - l < 0.03 || b - t < 0.03) return { ok: false, why: "the box is empty: [left, top, width, height], each from 0 to 1" };
  const part = { left: Math.floor(l * up.info.width), top: Math.floor(t * up.info.height), width: Math.min(up.info.width, Math.ceil((r - l) * up.info.width)), height: Math.min(up.info.height, Math.ceil((b - t) * up.info.height)) };
  part.width = Math.min(part.width, up.info.width - part.left);
  part.height = Math.min(part.height, up.info.height - part.top);
  const crop = await sharp(up.data).extract(part).resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 1 }).toBuffer();
  const at = ([px, py]: [number, number], on: boolean) => ({ x: (cl(px) - l) / (r - l) * 100, y: (cl(py) - t) / (b - t) * 100, keep: on });
  const inside = (p: { x: number; y: number }) => p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100;
  const [on, off] = [keep.map((p) => at(p, true)).filter(inside), leave.map((p) => at(p, false)).filter(inside)], all = [...on, ...off];
  const frame = { x: (cl(x) - l) / (r - l) * 100, y: (cl(y) - t) / (b - t) * 100, w: (cl(x + w) - cl(x)) / (r - l) * 100, h: (cl(y + h) - cl(y)) / (b - t) * 100 };
  // An answer to the same picture costs a tenth of a second, and one question alone wavers: asked with all the points, with the first few and with none, in the photograph and in its mirror image, the answers are laid over each other. What all of them see is there; a rim that one of them lost is held by the others.
  const mirror = await sharp(crop).flop().png({ compressionLevel: 1 }).toBuffer(), name = `${key}#${[l, t, r, b].map((v) => v.toFixed(4)).join()}`;
  const asked = [...new Set([14, 6, 4, 2, 0].map((k) => Math.min(k, Math.max(on.length, off.length))))], heard: { a: SamOutline; bad: number }[] = [];
  let why = "";
  for (const flip of [false, true]) for (const k of asked) {
    const x = (p: { x: number; y: number; keep: boolean }) => (flip ? { ...p, x: 100 - p.x } : p);
    const a = await samOutline(flip ? mirror : crop, flip ? `${name}~` : name, { box: flip ? { ...frame, x: 100 - frame.x - frame.w } : frame, points: [...on.slice(0, k), ...off.slice(0, k)].map(x) });
    if ("why" in a) { why = a.why; continue; }
    if (flip) for (let y = 0; y < a.mh; y++) a.logits.subarray(y * a.mw, (y + 1) * a.mw).reverse();
    let thing = 0, wavers = 0;
    for (const v of a.logits) (v > 0 && thing++), (Math.abs(v) < 2 && wavers++);
    const against = all.filter((p) => { const v = a.logits[Math.min(a.mh - 1, Math.floor((p.y / 100) * a.mh)) * a.mw + Math.min(a.mw - 1, Math.floor((p.x / 100) * a.mw))]; return p.keep ? v < 0 : v > 0; }).length;
    const bad = wavers / Math.max(1, thing) + (all.length ? (2 * against) / all.length : 0);
    heard.push({ a, bad });
  }
  const best = Math.min(...heard.map((h) => h.bad)), o = heard.length ? { ...heard[0].a, logits: new Float32Array(heard[0].a.logits.length) } : null;
  if (o) {
    const say = heard.map((h) => Math.exp((best - h.bad) * 2)), whole = say.reduce((a, b) => a + b, 0);
    heard.forEach((h, i) => { for (let j = 0; j < o.logits.length; j++) o.logits[j] += (Math.max(-9, Math.min(9, h.a.logits[j])) * say[i]) / whole; });
  }
  if (!o) return { ok: false, why };
  const { data, info } = await sharp(crop).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = await aside(edge, { rgb: new Uint8Array(data), W: info.width, H: info.height, logits: o.logits, mw: o.mw, mh: o.mh, said: all.map((p) => ({ x: p.x / 100, y: p.y / 100, keep: p.keep })) });
  if (!out.ok) return out;
  const cut = sharp(Buffer.from(out.rgba), { raw: { width: info.width, height: info.height, channels: 4 } }).extract(out.box).resize({ width: Math.min(wide, out.box.width), withoutEnlargement: true });
  const done = await (xmp ? cut.withXmp(xmp) : cut).webp({ quality: 90, alphaQuality: 94, effort: 5 }).toBuffer({ resolveWithObject: true });
  // Where the box itself is cut by the end of the photograph, so is the thing.
  const ends = { left: l === 0, top: t === 0, right: r === 1, bottom: b === 1 }, cutBy = out.cutBy.filter((s) => ends[s as keyof typeof ends]);
  return {
    ok: true, webp: done.data, w: done.info.width, h: done.info.height, backdrop: "", share: out.share, doubt: out.rough,
    at: [(part.left + (out.box.left * part.width) / info.width) / up.info.width, (part.top + (out.box.top * part.height) / info.height) / up.info.height, (out.box.width * part.width) / info.width / up.info.width, (out.box.height * part.height) / info.height / up.info.height],
    notes: [
      ...(out.rough > DOUBT ? ["A part of its outline was guessed. Look at it on the light ground and on the dark one: where a piece is missing or only half there put a `keep` point on it, where something else came along a `leave` point, and cut it out again under the same name, with the box and the points of before."] : []),
      ...(cutBy.length ? [`The photograph itself cuts it at the ${cutBy.join(" and the ")}: there it has to stand on an edge of the page, or be covered.`] : []),
    ],
  };
}

/** A few seconds of arithmetic, run aside: nothing in it comes from outside. */
function edge({ rgb, W, H, logits, mw, mh, said }: { rgb: Uint8Array; W: number; H: number; logits: Float32Array; mw: number; mh: number; said: { x: number; y: number; keep: boolean }[] }): Lifted {
  const n = W * H, cl = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  /** The mean around each point, up to the borders. */
  function mean(src: Float32Array, w: number, h: number, r: number): Float32Array {
    const a = new Float32Array(src.length), o = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      const at = y * w;
      let s = 0, c = 0;
      for (let x = 0; x <= Math.min(r, w - 1); x++) (s += src[at + x]), c++;
      for (let x = 0; x < w; x++) {
        a[at + x] = s / c;
        if (x + r + 1 < w) (s += src[at + x + r + 1]), c++;
        if (x - r >= 0) (s -= src[at + x - r]), c--;
      }
    }
    // Row by row, not column by column: memory is read in the order in which it lies.
    const s = new Float64Array(w);
    let c = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++, c++) for (let x = 0; x < w; x++) s[x] += a[y * w + x];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) o[y * w + x] = s[x] / c;
      if (y + r + 1 < h) { for (let x = 0; x < w; x++) s[x] += a[(y + r + 1) * w + x]; c++; }
      if (y - r >= 0) { for (let x = 0; x < w; x++) s[x] -= a[(y - r) * w + x]; c--; }
    }
    return o;
  }
  /** Reads a small map at the place of a point of a large one. */
  function wide(src: Float32Array, w: number, h: number, W2: number, H2: number): Float32Array {
    const o = new Float32Array(W2 * H2);
    for (let y = 0; y < H2; y++) {
      const fy = cl(((y + 0.5) * h) / H2 - 0.5, 0, h - 1), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ky = fy - y0;
      for (let x = 0; x < W2; x++) {
        const fx = cl(((x + 0.5) * w) / W2 - 0.5, 0, w - 1), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), kx = fx - x0;
        o[y * W2 + x] = (src[y0 * w + x0] * (1 - kx) + src[y0 * w + x1] * kx) * (1 - ky) + (src[y1 * w + x0] * (1 - kx) + src[y1 * w + x1] * kx) * ky;
      }
    }
    return o;
  }

  // 1. The outline. Between two squares of its grid the model wavers, so its answer is evened out before anything else.
  const calm = mean(mean(logits, mw, mh, 1), mw, mh, 1), soft = wide(calm, mw, mh, W, H), T = 6, tiles = T * T;
  const inner = Array.from({ length: tiles }, () => new Float32Array(4096)), outer = Array.from({ length: tiles }, () => new Float32Array(4096)), bin = new Uint16Array(n);
  let sure = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, at = Math.floor((y * T) / H) * T + Math.floor((x * T) / W), v = soft[i];
    bin[i] = ((rgb[i * 3] >> 4) << 8) | ((rgb[i * 3 + 1] >> 4) << 4) | (rgb[i * 3 + 2] >> 4);
    if (v > 0) sure++;
    if (v > 2.5) inner[at][bin[i]]++;
    else if (v < -2.5) outer[at][bin[i]]++;
  }
  if (sure < n * 0.004) return { ok: false, why: "nothing was found there: draw the box close around the thing, and put a keep point on it" };
  // Where it does not know, the colours say which side a point is on: those of the thing where it is sure, against those of what stands around it, in this part of the picture.
  /** A little of every colour goes to its neighbours, so that a shade seen once is not a law. */
  function blend(h0: Float32Array): Float32Array {
    let a = h0;
    for (const s of [256, 16, 1]) {
      const o = new Float32Array(4096);
      for (let k = 0; k < 4096; k++) {
        const c = Math.floor(k / s) % 16;
        o[k] = a[k] * 0.5 + (c ? a[k - s] : a[k]) * 0.25 + (c < 15 ? a[k + s] : a[k]) * 0.25;
      }
      a = o;
    }
    return a;
  }
  const around = (all: Float32Array[], tx: number, ty: number) => {
    const o = new Float32Array(4096);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const far = Math.max(Math.abs(x - tx), Math.abs(y - ty)), k = far <= 1 ? 1 : 0.06;
      for (let b = 0; b < 4096; b++) o[b] += all[y * T + x][b] * k;
    }
    const s = o.reduce((a, b) => a + b, 0) || 1, m = blend(o);
    for (let b = 0; b < 4096; b++) m[b] /= s;
    return m;
  };
  const odds = inner.map((_, k) => {
    const a = around(inner, k % T, Math.floor(k / T)), b = around(outer, k % T, Math.floor(k / T));
    for (let c = 0; c < 4096; c++) a[c] = cl(Math.log((a[c] + 2e-4) / (b[c] + 2e-4)), -3, 3);
    return a;
  });
  for (let y = 0; y < H; y++) {
    const fy = cl(((y + 0.5) * T) / H - 0.5, 0, T - 1), y0 = Math.floor(fy), y1 = Math.min(T - 1, y0 + 1), ky = fy - y0;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (soft[i] < 6 && soft[i] > -6) {
        const fx = cl(((x + 0.5) * T) / W - 0.5, 0, T - 1), x0 = Math.floor(fx), x1 = Math.min(T - 1, x0 + 1), kx = fx - x0, b = bin[i];
        const o = (odds[y0 * T + x0][b] * (1 - kx) + odds[y0 * T + x1][b] * kx) * (1 - ky) + (odds[y1 * T + x0][b] * (1 - kx) + odds[y1 * T + x1][b] * kx) * ky;
        // They may complete what the model half saw, and take away what it half doubted; they make no hole in what it saw (a pale branch before a pale sky).
        soft[i] += o > 0 ? o : soft[i] > 0 ? o * 0.12 : o * 0.9;
      }
    }
  }
  // Whoever looked at the photograph knows best: around each of their points, whatever has the colour of that place goes the way they said. What has to go, only as far as it hangs together: a pale stick behind a pale trunk takes nothing of the trunk with it.
  const reach = Math.round(Math.max(W, H) * 0.055), joined = new Uint8Array(n), line = new Int32Array(16 * reach * reach + 4);
  for (const q of said) {
    const cx = cl(Math.round(q.x * W), 2, W - 3), cy = cl(Math.round(q.y * H), 2, H - 3), own = [0, 0, 0];
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) for (let c = 0; c < 3; c++) own[c] += rgb[((cy + y) * W + cx + x) * 3 + c] / 25;
    const [xa, xb, ya, yb] = [Math.max(0, cx - 2 * reach), Math.min(W, cx + 2 * reach), Math.max(0, cy - 2 * reach), Math.min(H, cy + 2 * reach)];
    const unlike = (i: number) => ((rgb[i * 3] - own[0]) ** 2 + (rgb[i * 3 + 1] - own[1]) ** 2 + (rgb[i * 3 + 2] - own[2]) ** 2) / (2 * 26 * 26);
    let end = 0;
    if (!q.keep) {
      joined.fill(0);
      joined[(line[end++] = cy * W + cx)] = 1;
      for (let k = 0; k < end; k++) {
        const i = line[k], x = i % W, y = (i - x) / W;
        for (const j of [x > xa ? i - 1 : -1, x < xb - 1 ? i + 1 : -1, y > ya ? i - W : -1, y < yb - 1 ? i + W : -1]) if (j >= 0 && !joined[j] && unlike(j) < 2) (joined[j] = 1), (line[end++] = j);
      }
    }
    for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) {
      const i = y * W + x;
      if (q.keep || joined[i]) soft[i] += (q.keep ? 6 : -6) * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * reach * reach) - unlike(i));
    }
  }
  for (let i = 0; i < n; i++) soft[i] = 1 / (1 + Math.exp(-3 * soft[i]));

  // 2. Its edge, found again in the photograph (guided filter, He, Sun and Tang 2010, with the colours as the guide), on a smaller copy and laid over the large one.
  const s = Math.max(1, Math.round(Math.max(W, H) / 1000)), w = Math.ceil(W / s), h = Math.ceil(H / s), m = w * h;
  const I = [0, 1, 2].map(() => new Float32Array(m)), p = new Float32Array(m), cnt = new Float32Array(m);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, j = Math.floor(y / s) * w + Math.floor(x / s);
    for (let c = 0; c < 3; c++) I[c][j] += rgb[i * 3 + c] / 255;
    p[j] += soft[i];
    cnt[j]++;
  }
  for (let j = 0; j < m; j++) { for (let c = 0; c < 3; c++) I[c][j] /= cnt[j]; p[j] /= cnt[j]; }
  const rad = Math.max(3, Math.round((Math.max(w, h) / mw) * 2.2)), eps = 2e-5;
  const times = (a: Float32Array, b: Float32Array) => { const o = new Float32Array(m); for (let j = 0; j < m; j++) o[j] = a[j] * b[j]; return o; };
  const mI = I.map((c) => mean(c, w, h, rad)), mp = mean(p, w, h, rad), mIp = I.map((c) => mean(times(c, p), w, h, rad));
  const pairs = [[0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]].map(([a, b]) => mean(times(I[a], I[b]), w, h, rad));
  const A = [0, 1, 2].map(() => new Float32Array(m)), B = new Float32Array(m);
  for (let j = 0; j < m; j++) {
    const r0 = mI[0][j], g0 = mI[1][j], b0 = mI[2][j];
    const rr = pairs[0][j] - r0 * r0 + eps, rg = pairs[1][j] - r0 * g0, rb = pairs[2][j] - r0 * b0, gg = pairs[3][j] - g0 * g0 + eps, gb = pairs[4][j] - g0 * b0, bb = pairs[5][j] - b0 * b0 + eps;
    const c0 = gg * bb - gb * gb, c1 = gb * rb - rg * bb, c2 = rg * gb - gg * rb, det = rr * c0 + rg * c1 + rb * c2 || 1e-12;
    const u = mIp[0][j] - r0 * mp[j], v = mIp[1][j] - g0 * mp[j], q = mIp[2][j] - b0 * mp[j];
    A[0][j] = (c0 * u + c1 * v + c2 * q) / det;
    A[1][j] = (c1 * u + (rr * bb - rb * rb) * v + (rg * rb - rr * gb) * q) / det;
    A[2][j] = (c2 * u + (rg * rb - rr * gb) * v + (rr * gg - rg * rg) * q) / det;
    B[j] = mp[j] - A[0][j] * r0 - A[1][j] * g0 - A[2][j] * b0;
  }
  const [a0, a1, a2, b1] = [...A, B].map((c) => wide(mean(c, w, h, rad), w, h, W, H));
  // Deep inside it is whole and far outside there is nothing, whatever the colours say.
  const deep = wide(mean(p, w, h, rad), w, h, W, H), alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = cl((a0[i] * rgb[i * 3] + a1[i] * rgb[i * 3 + 1] + a2[i] * rgb[i * 3 + 2]) / 255 + b1[i], 0, 1), e = cl((v - 0.14) / 0.72, 0, 1), d = deep[i];
    alpha[i] = d > 0.985 ? 1 : d < 0.015 ? 0 : d > 0.94 ? Math.max(e, (d - 0.94) / 0.045) : d < 0.06 ? Math.min(e, (d - 0.015) / 0.045) : e;
  }

  // 3. Crumbs of the background that came along: whatever hangs on nothing goes.
  const seen = new Int32Array(n), sizes = [0], stack = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    if (seen[k] || alpha[k] < 0.2) continue;
    const id = sizes.length;
    let top = 0, size = 0;
    stack[top++] = k;
    seen[k] = id;
    while (top) {
      const i = stack[--top], x = i % W;
      size++;
      for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W < n ? i + W : -1]) if (j >= 0 && !seen[j] && alpha[j] >= 0.2) (seen[j] = id), (stack[top++] = j);
    }
    sizes.push(size);
  }
  const most = Math.max(...sizes);
  let x0 = W, x1 = -1, y0 = H, y1 = -1, on = 0, half = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!seen[i] || sizes[seen[i]] < most * 0.02) alpha[i] = 0;
    if (alpha[i] > 0.5) on++;
    if (alpha[i] > 0.1 && alpha[i] < 0.9) half++;
    if (alpha[i] > 0.06) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y));
  }
  if (x1 - x0 < 20 || y1 - y0 < 20) return { ok: false, why: "nothing was found there: draw the box close around the thing, and put a keep point on it" };

  // 4. At the edge a pixel holds a little of the old background. Its colour is worked out from the thing beside it (blur fusion, Forte 2021), first from afar and then from near.
  const own = [0, 1, 2].map((c) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = rgb[i * 3 + c]; return o; }), full = own.map((c) => c.slice());
  let back: Float32Array[] = own.map((c) => c.slice());
  for (const r of [Math.round(Math.max(W, H) / 28), Math.max(3, Math.round(Math.max(W, H) / 330))]) {
    const ma = mean(alpha, W, H, r), next: Float32Array[] = [];
    for (let c = 0; c < 3; c++) {
      const f = new Float32Array(n), g = new Float32Array(n);
      for (let i = 0; i < n; i++) (f[i] = own[c][i] * alpha[i]), (g[i] = back[c][i] * (1 - alpha[i]));
      const mf = mean(f, W, H, r), mg = mean(g, W, H, r);
      for (let i = 0; i < n; i++) {
        const F = mf[i] / (ma[i] + 1e-5), G = mg[i] / (1 - ma[i] + 1e-5), a = alpha[i];
        own[c][i] = a > 0.995 ? full[c][i] : cl(F + a * (full[c][i] - a * F - (1 - a) * G), 0, 255);
        g[i] = G;
      }
      next.push(g);
    }
    back = next;
  }
  const rgba = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) rgba[i * 4 + c] = own[c][i];
    rgba[i * 4 + 3] = Math.round(alpha[i] * 255);
  }
  const touches = (test: (k: number) => number, len: number) => { let c = 0; for (let k = 0; k < len; k++) if (alpha[test(k)] > 0.6) c++; return c > len * 0.02; };
  const cutBy = [touches((k) => k * W, H) && "left", touches((k) => k, W) && "top", touches((k) => k * W + W - 1, H) && "right", touches((k) => (H - 1) * W + k, W) && "bottom"].filter((v): v is string => !!v);
  return { ok: true, rgba, box: { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }, share: on / n, cutBy, rough: half / Math.max(1, on) };
}
