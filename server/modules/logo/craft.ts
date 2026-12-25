/**
 * The drawing of a name as a letterer sees it with a ruler in hand (25 Dec 2026: the ideas of the first real logo were
 * liked, its execution less). Every piece of it by itself: how heavy its strokes are, how far it stands from the next,
 * whether its corners are cut or round, where a curve breaks, and whether a small line under it stands on its edges.
 * Most of it is told and not judged: what is meant may differ, what is only nearly the same is a slip.
 */
import type { Shape } from "../../../shared/logo";
import type { Fault } from "../atelier/browser";

type XY = [number, number];
type Seg = { from: XY; to: XY; /** The way it leaves, the way it arrives. */ out: XY; in: XY; curve: boolean; long: number };
export type Corner = { at: XY; turn: number; /** Into the ink (a notch) rather than out of it. */ inner: boolean; curve: boolean };
export type Piece = { box: [number, number, number, number]; stroke: number; ink: number; cut: number; round: number; small: boolean };
export type Craft = { pieces: Piece[]; gaps: { a: number; b: number; gap: number; at: XY }[]; corners: Corner[]; scale: number };

/** The outlines of a path, piece by piece; what is too short to be meant is passed over. */
function outlines(d: string, least: number): Seg[][] {
  const all: Seg[][] = [];
  let cur: Seg[] = [], p: XY = [0, 0], first: XY = [0, 0];
  const len = (a: XY, b: XY) => Math.hypot(b[0] - a[0], b[1] - a[1]), dir = (...q: XY[]): XY => { for (let i = 1; i < q.length; i++) { const l = len(q[0], q[i]); if (l > 1e-3) return [(q[i][0] - q[0][0]) / l, (q[i][1] - q[0][1]) / l]; } return [0, 0]; };
  const add = (to: XY, ...c: XY[]) => {
    const long = len(p, to);
    if (long > 1e-3) { const back = dir(to, ...[...c].reverse(), p); cur.push({ from: p, to, out: dir(p, ...c, to), in: [-back[0], -back[1]], curve: c.length > 0, long }); }
    p = to;
  };
  const end = () => { if (cur.length > 1) all.push(cur.filter((s) => s.long >= least || s.curve && s.long >= least / 2)); cur = []; };
  for (const [, v, args] of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    const n = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number), at = (i: number): XY => [n[i], n[i + 1]];
    if (v === "M") { end(); p = first = at(0); }
    else if (v === "Z") { add(first); end(); }
    else for (let i = 0, step = v === "L" ? 2 : v === "Q" ? 4 : 6; i + step <= n.length; i += step) add(at(i + step - 2), ...(v === "L" ? [] : v === "Q" ? [at(i)] : [at(i), at(i + 2)]));
  }
  end();
  return all.filter((s) => s.length > 1);
}

/** How far every point is from the nearest one that is not `on`, along a chamfer: near enough to the true distance. */
function depth(on: Uint8Array, W: number, H: number) {
  const D = new Float32Array(W * H), q = Math.SQRT2;
  for (let i = 0; i < D.length; i++) D[i] = on[i] ? 1e6 : 0;
  const pass = (y0: number, y1: number, s: 1 | -1) => {
    for (let y = y0; y !== y1; y += s) for (let k = 0; k < W; k++) {
      const x = s > 0 ? k : W - 1 - k, i = y * W + x;
      if (!D[i]) continue;
      const py = y - s, a = x - s >= 0 && x - s < W ? D[i - s] + 1 : 1, up = py >= 0 && py < H;
      const b = up ? D[py * W + x] + 1 : 1, c = up && x > 0 ? D[py * W + x - 1] + q : q, e = up && x < W - 1 ? D[py * W + x + 1] + q : q;
      D[i] = Math.min(D[i], a, b, c, e);
    }
  };
  pass(0, H, 1); pass(H - 1, -1, -1);
  return D;
}

/** Measures a drawing, each once. Numbers are in the drawing's own units. */
export function measure(s: Shape): Promise<Craft> {
  const had = known.get(s.one) ?? ruler(s);
  known.delete(s.one);
  known.set(s.one, had);
  had.catch(() => known.delete(s.one));
  if (known.size > 40) known.delete(known.keys().next().value!);
  return had;
}
const known = new Map<string, Promise<Craft>>();
async function ruler(s: Shape): Promise<Craft> {
  const sharp = (await import("sharp")).default, [bx, by, bw, bh] = s.box, k = 640 / Math.max(bw, bh), m = 4, W = Math.ceil(bw * k) + 2 * m, H = Math.ceil(bh * k) + 2 * m;
  const raw = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fff"/><path transform="translate(${m - bx * k} ${m - by * k}) scale(${k})" fill-rule="evenodd" d="${s.one}"/></svg>`)).greyscale().raw().toBuffer();
  const on = Uint8Array.from(raw, (v) => (v < 128 ? 1 : 0)), D = depth(on, W, H), of = new Int16Array(W * H).fill(-1), to = (x: number, y: number): XY => [bx + (x - m) / k, by + (y - m) / k];
  const pieces: Piece[] = [], walk: number[] = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || of[i] >= 0) continue;
    const id = pieces.length, ridge: number[] = [];
    let x0 = W, y0 = H, x1 = 0, y1 = 0, ink = 0;
    of[i] = id; walk.push(i);
    while (walk.length) {
      const j = walk.pop()!, x = j % W, y = (j / W) | 0;
      ink++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      if (D[j] >= D[j - 1] && D[j] >= D[j + 1] && D[j] >= D[j - W] && D[j] >= D[j + W]) ridge.push(D[j]);
      for (const n of [j - 1, j + 1, j - W, j + W]) if (on[n] && of[n] < 0) { of[n] = id; walk.push(n); }
    }
    ridge.sort((a, b) => a - b);
    // The upper half: the ends and corners of a stroke have ridges of their own, all of them thinner.
    const stroke = (2 * (ridge[Math.floor(ridge.length * 0.7)] ?? 0) - 1) / k, [l, t] = to(x0, y0), [r, b] = to(x1 + 1, y1 + 1);
    pieces.push({ box: [l, t, r, b], stroke, ink: ink / k / k, cut: 0, round: 0, small: false });
  }
  const tall = Math.max(...pieces.map((p) => p.box[3] - p.box[1]));
  for (const p of pieces) p.small = p.box[3] - p.box[1] < tall * 0.42;
  // Corners: where the outline turns at once. Counted for the piece they lie on.
  const corners: Corner[] = [], least = Math.max(bw, bh) * 0.004;
  const near = ([x, y]: XY) => { const X = Math.round((x - bx) * k + m), Y = Math.round((y - by) * k + m); for (let r = 0; r < 4; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const i = (Y + dy) * W + X + dx; if (of[i] >= 0) return of[i]; } return -1; };
  const inkAt = ([x, y]: XY) => on[Math.round((y - by) * k + m) * W + Math.round((x - bx) * k + m)] ?? 0;
  for (const o of outlines(s.one, least)) o.forEach((a, i) => {
    const b = o[(i + 1) % o.length], cross = a.in[0] * b.out[1] - a.in[1] * b.out[0], turn = Math.abs((Math.atan2(cross, a.in[0] * b.out[0] + a.in[1] * b.out[1]) * 180) / Math.PI), at = b.from;
    if (Math.hypot(a.to[0] - at[0], a.to[1] - at[1]) > least * 2) return;
    // Which side the turn goes to is ink for an outer corner and ground for a notch.
    const w: XY = [b.out[0] - a.in[0], b.out[1] - a.in[1]], l = Math.hypot(...w) || 1, e = 3.5 / k, inner = !inkAt([at[0] + (w[0] / l) * e, at[1] + (w[1] / l) * e]);
    const p = pieces[near(at)];
    if (turn > 4) corners.push({ at, turn, inner, curve: a.curve || b.curve });
    if (p && !inner && turn > 40) p.cut++;
    if (p && !inner && a.curve && turn < 12) p.round++;
  });
  // The shortest way from one piece to the next: every point of the ground learns which piece is nearest, and where two of them meet is the gap.
  const gaps: Craft["gaps"] = [], big = (i: number) => i >= 0 && !pieces[i].small, who = Int16Array.from(of, (v) => (big(v) ? v : -1)), F = Float32Array.from(who, (v) => (v >= 0 ? 0 : 1e6)), q = Math.SQRT2;
  const spread = (y0: number, y1: number, s: 1 | -1) => {
    for (let y = y0; y !== y1; y += s) for (let e = 1; e < W - 1; e++) {
      const x = s > 0 ? e : W - 1 - e, i = y * W + x;
      if (!F[i]) continue;
      for (const [n, by] of [[i - s, 1], [i - s * W, 1], [i - s * W - 1, q], [i - s * W + 1, q]] as const) if (F[n] + by < F[i]) { F[i] = F[n] + by; who[i] = who[n]; }
    }
  };
  spread(1, H - 1, 1); spread(H - 2, 0, -1);
  const meets = new Map<number, { gap: number; at: number }>();
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    for (const n of [i + 1, i + W]) if (who[i] !== who[n] && who[i] >= 0 && who[n] >= 0) {
      const key = Math.min(who[i], who[n]) * 4096 + Math.max(who[i], who[n]), gap = F[i] + F[n], had = meets.get(key);
      if (!had || gap < had.gap) meets.set(key, { gap, at: i });
    }
  }
  for (const [key, { gap, at }] of meets) {
    const a = Math.floor(key / 4096), b = key % 4096, p = pieces[a], z = pieces[b], [l, r] = p.box[0] < z.box[0] ? [p, z] : [z, p];
    if (Math.min(p.box[3], z.box[3]) - Math.max(p.box[1], z.box[1]) < 0.3 * Math.min(p.box[3] - p.box[1], z.box[3] - z.box[1])) continue;
    // One inside the other is a picture in a letter, not its neighbour. Nor is one that has something else between.
    if (r.box[2] < l.box[2] || pieces.some((x) => x !== p && x !== z && x.box[0] >= l.box[2] - 1 && x.box[2] <= r.box[0] + 1 && Math.min(x.box[3], p.box[3]) - Math.max(x.box[1], p.box[1]) > 0.3 * (x.box[3] - x.box[1]))) continue;
    gaps.push({ a, b, gap: gap / k, at: to(at % W, (at / W) | 0) });
  }
  gaps.sort((x, y) => x.at[0] - y.at[0]);
  return { pieces, gaps, corners, scale: Math.max(bw, bh) };
}

const R = Math.round, spot = ([x, y]: XY) => `${R(x)},${R(y)}`, mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1] ?? 0;
type Box = [number, number, number, number];
/** What is told to the designer, and what of it is a slip. `what`: the name or the mark. `rows`: the lines of small letters, as they were set (left, top, right, bottom). `known`: what somebody else drew, a typeface or the mark itself: its corners are not looked at here. */
export function craftOf(c: Craft, o: { what: "name" | "mark"; rows?: Box[]; known?: Box[]; /** The mark, where it stands in the name. */ sign?: Box[]; /** Between two words, where more white is meant. */ words?: Box[] }): { says: string; faults: Fault[] } {
  const { rows = [], known = [], sign = [], words = [] } = o, within = (b: Box, x: Box) => b[0] >= x[0] - 2 && b[2] <= x[2] + 2 && b[1] >= x[1] - 2 && b[3] <= x[3] + 2;
  const faults: Fault[] = [], add = (level: Fault["level"], what: string) => void faults.push({ level, what }), big = c.pieces.filter((p) => !p.small && p.stroke > 0), says: string[] = [];
  if (o.what === "name" && big.length > 1) says.push(`${c.pieces.length} pieces that do not touch each other`);
  if (o.what === "name" && big.length > 1) {
    const s = mid(big.map((p) => p.stroke)), high = mid(big.map((p) => p.box[3] - p.box[1])), odd = big.filter((p) => !sign.some((x) => within(p.box, x)) && p.box[3] - p.box[1] > high * 0.62 && (p.stroke / s > 1.33 || p.stroke / s < 0.72));
    says.push(`strokes about ${R(s)} thick${odd.length ? `, but ${odd.map((p) => `${R(p.stroke)} in the piece at ${R(p.box[0])} to ${R(p.box[2])}`).join(", ")}` : ", all alike"}`);
    if (odd.length) add("note", `the name: not one weight. ${odd.map((p) => `the piece at x ${R(p.box[0])} to ${R(p.box[2])} has strokes of about ${R(p.stroke)}`).join("; ")}, the others ${R(s)}. A letter you drew beside letters of a typeface has their weight, or is clearly another thing`);
    const cut = big.filter((p) => p.cut >= 4 && p.round <= 1), soft = big.filter((p) => p.round >= 3 && p.cut <= 1);
    if (cut.length && soft.length) add("note", `the name: two tempers. Corners are cut at x ${cut.map((p) => R(p.box[0])).join(", ")} and round at x ${soft.map((p) => R(p.box[0])).join(", ")}. One hand draws them all: give both the same corner`);
  }
  // Line by line: two lines of different size have gaps of their own.
  const lines: Craft["gaps"][] = [], middle = (x: Craft["gaps"][number]) => (c.pieces[x.a].box[1] + c.pieces[x.a].box[3] + c.pieces[x.b].box[1] + c.pieces[x.b].box[3]) / 4;
  const usual = mid(c.gaps.map((x) => x.gap));
  for (const x of c.gaps) {
    // What is inside the sign is the sign's own.
    if (sign.some((s) => within(c.pieces[x.a].box, s) && within(c.pieces[x.b].box, s))) continue;
    // A sign beside the name stands further off than the letters from each other, and so does the next word.
    if ((x.gap > usual && sign.some((s) => within(c.pieces[x.a].box, s) !== within(c.pieces[x.b].box, s))) || words.some((s) => x.at[0] >= s[0] && x.at[0] <= s[2] && x.at[1] >= s[1] - 4 && x.at[1] <= s[3] + 4)) continue;
    const l = lines.find((y) => Math.abs(middle(y[0]) - middle(x)) < (c.pieces[x.a].box[3] - c.pieces[x.a].box[1]) * 0.4); if (l) l.push(x); else lines.push([x]);
  }
  for (const line of o.what === "name" ? lines.filter((x) => x.length > 1) : []) {
    const g = mid(line.map((x) => x.gap)), odd = line.filter((x) => x.gap > g * 1.5 && x.gap - g > c.scale * 0.006 || x.gap < g * 0.6 && g - x.gap > c.scale * 0.004);
    says.push(`gaps ${line.map((x) => `${R(x.gap)} at ${spot(x.at)}`).join(", ")}`);
    if (odd.length) add(odd.some((x) => x.gap < g * 0.45 || x.gap > g * 2.2) ? "fix" : "note", `the name: the gaps are not one gap. Mostly ${R(g)}, but ${odd.map((x) => `${R(x.gap)} at ${spot(x.at)}`).join(", ")}. Move the letters (even="${R(g)}" does it for you) until the space between them looks the same everywhere`);
  }
  // A curve that breaks a little: neither smooth nor a corner. In small letters nobody sees it.
  const lies = (q: XY) => !known.some((b) => q[0] >= b[0] - 1 && q[0] <= b[2] + 1 && q[1] >= b[1] - 1 && q[1] <= b[3] + 1) && big.some((p) => q[0] >= p.box[0] - 1 && q[0] <= p.box[2] + 1 && q[1] >= p.box[1] - 1 && q[1] <= p.box[3] + 1);
  const dents = c.corners.filter((x) => x.curve && x.turn > 7 && x.turn < 28 && lies(x.at)), notches = c.corners.filter((x) => x.curve && x.inner && x.turn >= 28 && x.turn < 150 && lies(x.at));
  if (dents.length) add(dents.length > 5 ? "note" : "fix", `the ${o.what}: a curve breaks at ${dents.slice(0, 5).map((x) => spot(x.at)).join(", ")}${dents.length > 5 ? ` and ${dents.length - 5} more places` : ""}: it turns by ${R(Math.min(...dents.map((x) => x.turn)))} to ${R(Math.max(...dents.map((x) => x.turn)))} degrees there. Let the curve arrive in the direction in which the next piece leaves, or make it a clear corner`);
  if (notches.length && big.some((p) => p.round >= 3)) add("note", `the ${o.what}: a round shape meets a straight one in a hard notch at ${notches.slice(0, 6).map((x) => spot(x.at)).join(", ")}. Where everything else is round, a stem grows out of a bowl with a curve of its own (a fillet of half a stroke: <g joint="…"> around it), or it is cut off on purpose`);
  // A small line stands on the edges of the large one, or clearly not.
  if (big.length) {
    const edges = [...new Set(big.flatMap((p) => [p.box[0], p.box[2]]))], left = Math.min(...big.map((p) => p.box[0])), right = Math.max(...big.map((p) => p.box[2])), w = right - left;
    for (const r of rows) {
      const off = ([["left", r[0]], ["right", r[2]]] as const).map(([side, x]) => { const e = edges.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a)); return { side, by: x - e, e }; });
      says.push(`the small line reaches from ${R(r[0])} to ${R(r[2])}, the large letters from ${R(left)} to ${R(right)}`);
      const slip = off.filter((o) => Math.abs(o.by) > w * 0.004 && Math.abs(o.by) < w * 0.06), centred = Math.abs((r[0] + r[2]) / 2 - (left + right) / 2) < w * 0.008;
      if (slip.length && !centred) add("fix", `the name: the small line nearly stands on an edge of the name and misses it: ${slip.map((o) => `its ${o.side} end is ${R(Math.abs(o.by))} ${o.by > 0 ? "right" : "left"} of ${R(o.e)}`).join(", ")}. Bring it to that line exactly: fit="${R(left)} ${R(right)}" sets it from edge to edge, or x with anchor`);
      const high = r[3] - r[1], total = Math.max(...c.pieces.map((p) => p.box[2])) - Math.min(...c.pieces.map((p) => p.box[0]));
      if (high / total < 0.042) add("note", `the name: the small line is ${R(high)} high in a logo ${R(total)} wide; under ${R(total * 0.042)} nobody reads it on a card or a phone. Larger, or two lines`);
      const under = c.pieces.filter((p) => !p.small && p.box[1] < r[1] && p.box[3] > r[1] + high * 0.3), tight = under.map((p) => ({ p, d: Math.max(p.box[0] - r[2], r[0] - p.box[2]) })).filter((x) => x.d >= 0 && x.d < high * 0.55);
      if (tight.length) add("note", `the name: the small line is pressed against the piece at x ${tight.map((x) => R(x.p.box[0])).join(", ")}: only ${R(Math.min(...tight.map((x) => x.d)))} between them. Give it the height of its own letters, or let that piece end above it`);
    }
  }
  return { says: says.join("; "), faults };
}
