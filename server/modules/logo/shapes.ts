/**
 * What the designer writes (a small, strict kind of SVG with a <letters> of its own) becomes what a logo is made of:
 * closed outlines, few points, every line drawn out into a shape, every hole a real hole. So the same drawing goes on
 * any ground, into print and onto a cutter, and nothing in it can carry anything but a shape.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import { FONTS, type FontId } from "../../../shared/brandkit";
import type { Shape } from "../../../shared/logo";
import { outline } from "./letters";

// ---- The engine that cuts (Skia's path operations) ----

type P = {
  op: (o: P, how: unknown) => P | null; simplify: () => P | null; copy: () => P; delete: () => void;
  stroke: (o: { width: number; join: unknown; cap: unknown; miter_limit?: number }) => P | null;
  transform: (...m: number[]) => P; setFillType: (t: unknown) => void; computeTightBounds: () => { fLeft: number; fTop: number; fRight: number; fBottom: number }; toCmds: () => number[][];
};
type Kit = { FromSVGString: (d: string) => P | null; NewPath: () => P; PathOp: Record<"UNION" | "DIFFERENCE" | "INTERSECT", unknown>; FillType: Record<"WINDING" | "EVENODD", unknown>; StrokeJoin: Record<"MITER" | "ROUND" | "BEVEL", unknown>; StrokeCap: Record<"BUTT" | "ROUND" | "SQUARE", unknown> };
let kit: Promise<Kit> | null = null;
export const cutter = () =>
  (kit ??= (async () => {
    const need = createRequire(import.meta.url), EVENTS = ["uncaughtException", "unhandledRejection"] as const, before = EVENTS.map((e) => process.listeners(e as "uncaughtException"));
    const load = need("pathkit-wasm/bin/pathkit.js") as (o: object) => Promise<Kit>;
    const k = await load({ wasmBinary: fs.readFileSync(need.resolve("pathkit-wasm/bin/pathkit.wasm")) });
    // It sets itself up as the one who ends the whole program at any fault anywhere: that is not its business.
    EVENTS.forEach((e, i) => process.listeners(e as "uncaughtException").filter((l) => !before[i].includes(l)).forEach((l) => process.off(e, l)));
    return k;
  })().catch((e) => { kit = null; throw e; }));

// ---- Reading what was written ----

type Node = { tag: string; at: Record<string, string>; kids: Node[]; text: string };
const ATTRS: Record<string, string> = {
  svg: "xmlns viewBox", g: "", path: "d", rect: "x y width height rx ry", circle: "cx cy r", ellipse: "cx cy rx ry", line: "x1 y1 x2 y2", polyline: "points", polygon: "points",
  letters: "face weight size x y anchor gap skip shift", mark: "x y size",
};
const COMMON = "id fill stroke stroke-width stroke-linecap stroke-linejoin fill-rule grow clear transform".split(" ");
export class Unreadable extends Error {}
const no = (s: string): never => { throw new Unreadable(s); };
function read(src: string): Node {
  const s = src.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?[\s\S]*?\?>/g, "").trim(), root: Node = { tag: "", at: {}, kids: [], text: "" }, stack = [root];
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf("<", i), top = stack[stack.length - 1];
    if (lt < 0 || lt > i) {
      const t = s.slice(i, lt < 0 ? s.length : lt);
      if (t.trim()) top.tag === "letters" ? (top.text += t) : no(`text outside <letters>: "${t.trim().slice(0, 30)}"`);
      if (lt < 0) break;
      i = lt;
    }
    const m = /^<(\/?)([a-zA-Z]+)((?:\s+[\w:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/.exec(s.slice(i)) ?? no(`cannot be read from here: ${s.slice(i, i + 60)}`);
    i += m[0].length;
    const [, end, tag, raw, self] = m;
    if (end) { if (stack.length < 2 || top.tag !== tag) no(`</${tag}> closes nothing`); stack.pop(); continue; }
    if (!(tag in ATTRS)) no(`<${tag}> is not part of a logo. There are: ${Object.keys(ATTRS).join(", ")}`);
    const at: Record<string, string> = {}, ok = [...ATTRS[tag].split(" "), ...COMMON];
    for (const a of raw.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) { if (!ok.includes(a[1])) no(`${a[1]} is not known on <${tag}>`); at[a[1]] = a[2] ?? a[3]; }
    const n: Node = { tag, at, kids: [], text: "" };
    top.kids.push(n);
    if (!self) stack.push(n);
  }
  if (stack.length > 1) no(`<${stack[stack.length - 1].tag}> is not closed`);
  return root.kids.length === 1 && root.kids[0].tag === "svg" ? root.kids[0] : no("one <svg> with a viewBox, and everything in it");
}
const unesc = (s: string) => s.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, e: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" })[e]!);
const nums = (s: string) => (s.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);
const num = (n: Node, k: string, d?: number) => { const v = n.at[k]; if (v === undefined) return d ?? no(`<${n.tag}> needs ${k}`); const x = Number(v); return Number.isFinite(x) ? x : no(`${k}="${v}" on <${n.tag}> is not a number`); };

type M = [number, number, number, number, number, number];
const by = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
function matrix(t = ""): M {
  let m: M = [1, 0, 0, 1, 0, 0];
  if (t.replace(/(\w+)\s*\([^)]*\)/g, "").replace(/[\s,]/g, "")) no(`transform="${t}" cannot be read`);
  for (const [, how, v] of t.matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const a = nums(v), rad = ((a[0] ?? 0) * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
    const x: M =
      how === "translate" ? [1, 0, 0, 1, a[0], a[1] ?? 0] : how === "scale" ? [a[0], 0, 0, a[1] ?? a[0], 0, 0] : how === "skewX" ? [1, 0, Math.tan(rad), 1, 0, 0] : how === "skewY" ? [1, Math.tan(rad), 0, 1, 0, 0]
      : how === "matrix" && a.length === 6 ? (a as M) : how === "rotate" ? by(by([1, 0, 0, 1, a[1] ?? 0, a[2] ?? 0], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -(a[1] ?? 0), -(a[2] ?? 0)]) : no(`transform ${how} is not known`);
    m = by(m, x);
  }
  return m;
}

// ---- Drawing it out ----

const round = (n: number) => String(+n.toFixed(2));
/** Outlines with few points: a piece of a circle stays one curve. */
function written(p: P) {
  let x = 0, y = 0, out = "";
  const w = (...a: number[]) => a.map(round).join(" ");
  for (const [v, ...a] of p.toCmds()) {
    if (v === 0) out += `M${w(...a)}`;
    else if (v === 1) out += `L${w(...a)}`;
    else if (v === 2) out += `Q${w(...a)}`;
    else if (v === 3) { const [cx, cy, ex, ey, q] = a, k = (4 * q) / (3 * (1 + q)); out += `C${w(x + (cx - x) * k, y + (cy - y) * k, ex + (cx - ex) * k, ey + (cy - ey) * k, ex, ey)}`; }
    else if (v === 4) out += `C${w(...a)}`;
    else out += "Z";
    if (v < 5) [x, y] = v === 3 ? [a[2], a[3]] : a.slice(-2);
  }
  return out;
}
export type Placed = { text: string; face: FontId; weight: number; skip: number[]; box: [number, number, number, number][] };
/** `shape` is what is kept; `letters` says where each letter came to stand; `inks` what it is painted with; `view` the frame it was drawn in. */
export type Compiled = { shape: Shape; letters: Placed[]; inks: Set<string>; view: [number, number, number, number]; usesMark: boolean };
const INKS = ["main", "accent", "both", "spark", "ground", "none"], BY_NAME = new Map(Object.entries(FONTS).flatMap(([id, f]) => [[id, id], [f.name.toLowerCase(), id]] as [string, FontId][]));

export async function compile(src: string, mark?: Shape): Promise<Compiled> {
  if (src.length > 24_000) no("this drawing is too long for a logo: fewer, larger shapes");
  const K = await cutter(), svg = read(src), view = nums(svg.at.viewBox ?? "") as Compiled["view"];
  if (view.length !== 4 || !(view[2] > 0 && view[3] > 0)) no('the <svg> needs a viewBox="x y width height"');
  const layers: { ink: Shape["parts"][number][0]; p: P }[] = [], letters: Placed[] = [], inks = new Set<string>(), one = K.NewPath();
  let usesMark = false;
  const op = (a: P, b: P, how: "UNION" | "DIFFERENCE") => { if (!a.op(b, K.PathOp[how])) no("two shapes here cannot be joined: move one of them a hair, or draw it more simply"); };
  /** What is laid down now lies over all that came before it. */
  const lay = (p: P, ink: string, o: { grow: number; clear: number; join: unknown }) => {
    if (!p.simplify()) no("a shape here crosses itself in a way that cannot be cleaned: draw it more simply");
    const rim = (by: number, join: unknown) => { const r = p.copy(); if (!r.stroke({ width: by * 2, join, cap: K.StrokeCap.BUTT, miter_limit: 6 })) no("a shape here has no outline to work on"); return r; };
    if (o.grow) { const r = rim(Math.abs(o.grow), o.join); op(p, r, o.grow > 0 ? "UNION" : "DIFFERENCE"); r.delete(); }
    if (o.clear > 0 && ink !== "ground") { const r = rim(o.clear, K.StrokeJoin.MITER); op(r, p, "UNION"); for (const l of layers) op(l.p, r, "DIFFERENCE"); op(one, r, "DIFFERENCE"); r.delete(); }
    inks.add(ink);
    if (ink === "ground") { for (const l of layers) op(l.p, p, "DIFFERENCE"); op(one, p, "DIFFERENCE"); return; }
    const as = ink === "main" || ink === "both" ? ink : "accent", top = layers[layers.length - 1];
    if (top?.ink === as) op(top.p, p, "UNION");
    else layers.push({ ink: as, p: p.copy() });
    op(one, p, ink === "spark" || ink === "both" ? "DIFFERENCE" : "UNION");
  };
  const walk = (n: Node, m0: M, st0: Record<string, string>) => {
    const m = by(m0, matrix(n.at.transform)), st = { ...st0 };
    for (const k of COMMON) if (n.at[k] !== undefined && k !== "transform" && k !== "id") st[k] = n.at[k];
    for (const k of ["fill", "stroke"]) if (st[k] !== undefined && !INKS.includes(st[k])) no(`${k}="${st[k]}": a logo is painted with ${INKS.join(", ")}. The colours themselves are said beside the drawing`);
    if (n.tag === "svg" || n.tag === "g") return n.kids.forEach((k) => walk(k, m, st));
    if (n.kids.length) no(`<${n.tag}> holds nothing`);
    const put = (d: string, more: M = [1, 0, 0, 1, 0, 0]) => {
      const t = by(m, more), full: [number, number, number, number, number, number, number, number, number] = [t[0], t[2], t[4], t[1], t[3], t[5], 0, 0, 1];
      const path = () => K.FromSVGString(d) ?? no(`d="${d.slice(0, 40)}…" cannot be read`);
      const said = (k: string) => { const v = Number(st[k] ?? 0); return Number.isFinite(v) ? v : no(`${k}="${st[k]}" is not a number`); };
      const how = { grow: said("grow"), clear: said("clear"), join: K.StrokeJoin[(st["stroke-linejoin"] ?? "miter").toUpperCase() as "MITER"] ?? K.StrokeJoin.MITER };
      const fill = st.fill ?? "main", stroke = st.stroke ?? "none", w = Number(st["stroke-width"] ?? 1);
      if (fill !== "none" && n.tag !== "line") {
        const p = path();
        if (st["fill-rule"] === "evenodd") p.setFillType(K.FillType.EVENODD);
        p.transform(...full);
        lay(p, fill, how);
        p.delete();
      }
      if (stroke !== "none") {
        const p = path();
        if (!(w > 0) || !p.stroke({ width: w, miter_limit: 8, join: K.StrokeJoin[(st["stroke-linejoin"] ?? "miter").toUpperCase() as "MITER"] ?? no("stroke-linejoin is miter, round or bevel"), cap: K.StrokeCap[(st["stroke-linecap"] ?? "butt").toUpperCase() as "BUTT"] ?? no("stroke-linecap is butt, round or square") })) no("a line here has no width");
        p.transform(...full);
        lay(p, stroke, { ...how, grow: 0 });
        p.delete();
      }
    };
    switch (n.tag) {
      case "path": return put(n.at.d ?? no("<path> needs d"));
      case "polygon": case "polyline": case "line": {
        const a = n.tag === "line" ? ["x1", "y1", "x2", "y2"].map((k) => num(n, k)) : nums(n.at.points ?? "");
        if (a.length < 4 || a.length % 2) no(`<${n.tag}> needs points`);
        return put(`M${a.slice(0, 2).join(" ")}L${a.slice(2).join(" ")}${n.tag === "polygon" ? "Z" : ""}`);
      }
      case "circle": case "ellipse": {
        const [cx, cy, rx, ry] = [num(n, "cx", 0), num(n, "cy", 0), num(n, n.tag === "circle" ? "r" : "rx"), num(n, n.tag === "circle" ? "r" : "ry")];
        return put(`M${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}Z`);
      }
      case "rect": {
        const [x, y, w, h] = [num(n, "x", 0), num(n, "y", 0), num(n, "width"), num(n, "height")], a = Math.min(num(n, "rx", num(n, "ry", 0)), w / 2), b = Math.min(num(n, "ry", num(n, "rx", 0)), h / 2), c = (X: number, Y: number) => (a && b ? `A${a} ${b} 0 0 1 ${X} ${Y}` : "");
        return put(`M${x + a} ${y}H${x + w - a}${c(x + w, y + b)}V${y + h - b}${c(x + w - a, y + h)}H${x + a}${c(x, y + h - b)}V${y + b}${c(x + a, y)}Z`);
      }
      case "mark": {
        if (!mark) return no("<mark> stands only in the drawing of the name");
        const [bx, by0, bw, bh] = mark.box, k = num(n, "size") / Math.max(bw, bh), t = by(m, [k, 0, 0, k, num(n, "x", 0) - bx * k, num(n, "y", 0) - by0 * k]);
        usesMark = true;
        const path = (d: string) => { const p = K.FromSVGString(d) ?? no("the mark is empty"); p.setFillType(K.FillType.EVENODD); p.transform(t[0], t[2], t[4], t[1], t[3], t[5], 0, 0, 1); return p; };
        for (const [ink, d] of mark.parts) { inks.add(ink); layers.push({ ink, p: path(d) }); }
        const o = path(mark.one);
        op(one, o, "UNION");
        o.delete();
        return;
      }
      case "letters": {
        const text = unesc(n.text).trim(), face = BY_NAME.get((n.at.face ?? "").trim().toLowerCase()) ?? no(`face="${n.at.face ?? ""}": there is no such typeface here (see_letters shows them)`), weight = num(n, "weight", 700);
        if (!text) no("<letters> holds the letters: <letters …>name</letters>");
        const o = outline({ text, face, weight, size: num(n, "size"), gap: num(n, "gap", 0) }), skip = nums(n.at.skip ?? "");
        const shift = new Map((n.at.shift ?? "").split(/\s+/).filter(Boolean).map((x) => { const [i, d] = x.split(":"), [dx, dy] = nums(d ?? ""); return [Number(i), [dx ?? 0, dy ?? 0]] as const; }));
        const a = n.at.anchor ?? "start", x0 = num(n, "x", 0) - (a === "middle" ? o.width / 2 : a === "end" ? o.width : a === "start" ? 0 : no("anchor is start, middle or end")), y0 = num(n, "y", 0), box: Placed["box"] = [];
        for (const g of o.glyphs) {
          const [dx, dy] = shift.get(g.at) ?? [0, 0];
          box.push([x0 + g.box[0] + dx, y0 + g.box[1] + dy, x0 + g.box[2] + dx, y0 + g.box[3] + dy]);
          if (!skip.includes(g.at)) put(g.d, [1, 0, 0, 1, x0 + g.x + dx, y0 + dy]);
        }
        letters.push({ text, face, weight, skip, box });
      }
    }
  };
  walk(svg, [1, 0, 0, 1, 0, 0], {});
  const all = K.NewPath();
  for (const l of layers) op(all, l.p, "UNION");
  const b = all.computeTightBounds(), d = written(one);
  const shape: Shape = { box: [b.fLeft, b.fTop, b.fRight - b.fLeft, b.fBottom - b.fTop].map((v) => +v.toFixed(2)) as Shape["box"], parts: layers.map((l) => [l.ink, written(l.p)] as Shape["parts"][number]).filter(([, x]) => x), one: d };
  for (const l of layers) l.p.delete();
  all.delete(); one.delete();
  if (!shape.parts.length || !(shape.box[2] > 0 && shape.box[3] > 0)) no("nothing is left to see: everything was painted with ground, or lies nowhere");
  if (shape.parts.length > 12) no("too many layers of colour: a logo needs two or three");
  return { shape, letters, inks, view, usesMark };
}
