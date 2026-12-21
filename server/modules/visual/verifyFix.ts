/**
 * 7D.10 part 3: did the fix really happen? Measured on the render, in code, after every revise_layers.
 *
 * The 7D.9 Harsit fix asked to move the band to y 900 and the type 30 px up; the render kept them where they were
 * (a schema slip dropped every box change) and nothing noticed: Tamar never saw her render and the critic was not
 * told what was asked. Every objective part of a change (where a layer is, its size, its type size, whether it
 * was removed or added, its words, its effects, overlaps between texts) is checked here against what was drawn.
 * Subjective parts (is it more beautiful, more appetising) stay with the critic, who is given these results.
 */
import type { LayerChangeT, LayerDocT, Probe } from "./layers";
import { textSpacing, type TextBlock } from "./textSpacing";

export type FixCheck = { layer: string; what: string; asked: string; drawn: string; ok: boolean };
export type FixReport = { checks: FixCheck[]; applied: number; notApplied: number; text: string };

type Box = { x0: number; x1: number; y0: number; y1: number };
type AnyLayer = Record<string, unknown> & { id: string; kind?: string; children?: AnyLayer[] };
const TOL = 2;

function flat(list: AnyLayer[] | undefined, out = new Map<string, AnyLayer>()) {
  for (const l of list ?? []) {
    out.set(l.id, l);
    if (Array.isArray(l.children)) flat(l.children, out);
  }
  return out;
}
const r = (n: unknown) => Math.round(Number(n));
const area = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
const inter = (a: Box, b: Box): Box => ({ x0: Math.max(a.x0, b.x0), x1: Math.min(a.x1, b.x1), y0: Math.max(a.y0, b.y0), y1: Math.min(a.y1, b.y1) });

/** The geometry a `set` asks for (box wins over x/y/w/h, as the engine reads it). */
function askedGeometry(set: Record<string, unknown>): Partial<Record<"x" | "y" | "w" | "h", number>> {
  const out: Partial<Record<"x" | "y" | "w" | "h", number>> = {};
  for (const k of ["x", "y", "w", "h"] as const) if (typeof set[k] === "number") out[k] = set[k] as number;
  const b = set.box;
  if (Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === "number")) [out.x, out.y, out.w, out.h] = b as number[];
  return out;
}

/** The text blocks of a render: ink and type size from the probe, words from the document. */
export function probeBlocks(p: Probe, layers: Map<string, AnyLayer>): TextBlock[] {
  const words = (l: AnyLayer | undefined) => (typeof l?.text === "string" ? l.text : Array.isArray(l?.runs) ? (l!.runs as { text?: string }[]).map((r) => r.text ?? "").join("") : "");
  return p.layers.filter((l) => l.text).map((l) => ({ id: l.id, text: words(layers.get(l.id)), size: l.text!.size, ink: l.text!.glyph ?? l.text!.ink }));
}

/** Text ink overlaps between text layers (px²), from the probe. */
export function textOverlaps(p: Probe): Map<string, number> {
  const t = p.layers.filter((l) => l.text);
  const out = new Map<string, number>();
  for (let i = 0; i < t.length; i++)
    for (let j = i + 1; j < t.length; j++) {
      const a = area(inter(t[i].text!.ink, t[j].text!.ink));
      if (a > 0) out.set(`${t[i].id}×${t[j].id}`, a);
    }
  return out;
}

/**
 * Compare what the changes asked for with what was drawn.
 * before/after: the documents as drawn (after the code's own automatic fixes), and their probes.
 * notes: what the engine said it could not draw (Composed.notes).
 */
export function verifyChanges(o: { before: LayerDocT; beforeProbe?: Probe | null; changes: LayerChangeT[]; after: LayerDocT; afterProbe: Probe; notes?: string[]; autofixed?: string[]; brandName?: string }): FixReport {
  const checks: FixCheck[] = [];
  const A = flat(o.after.layers as unknown as AnyLayer[]);
  const B = flat(o.before.layers as unknown as AnyLayer[]);
  const probeOf = (p: Probe | null | undefined, id: string) => p?.layers.find((l) => l.id === id) ?? null;
  for (const c of o.changes) {
    if ("set" in c) {
      const id = c.set.id;
      const now = A.get(id);
      if (!now) {
        checks.push({ layer: id, what: "exists", asked: "changed", drawn: "not in the drawn document", ok: false });
        continue;
      }
      const g = askedGeometry(c.set);
      for (const [k, v] of Object.entries(g)) {
        const got = Number(now[k]);
        checks.push({ layer: id, what: k, asked: String(r(v)), drawn: String(r(got)), ok: Math.abs(got - v) <= TOL });
      }
      for (const k of ["rotate", "scale", "opacity"] as const)
        if (typeof c.set[k] === "number") checks.push({ layer: id, what: k, asked: String(c.set[k]), drawn: String(now[k]), ok: Math.abs(Number(now[k]) - Number(c.set[k])) < 1e-6 });
      if (typeof c.set.text === "string") checks.push({ layer: id, what: "words", asked: String(c.set.text).slice(0, 60), drawn: String(now.text ?? "").slice(0, 60), ok: now.text === c.set.text });
      if (typeof c.set.size === "number") {
        const set = probeOf(o.afterProbe, id)?.text?.size;
        const was = probeOf(o.beforeProbe, id)?.text?.size;
        // Type is fitted to its box: a bigger size that the box cannot hold is set smaller. The question that matters
        // is whether the type grew (or shrank) the way it was asked, measured as set.
        const wanted = was != null ? Math.sign(c.set.size - was) : 0;
        const moved = was != null && set != null ? Math.sign(Math.round(set) - Math.round(was)) : 0;
        checks.push({ layer: id, what: "type size", asked: `${r(c.set.size)}px${was != null ? ` (was set at ${r(was)}px)` : ""}`, drawn: set != null ? `${r(set)}px` : "not measured", ok: set != null && (wanted === 0 ? Math.abs(set - c.set.size) <= TOL : moved === wanted) });
      }
      if (Array.isArray(c.set.effects)) {
        const types = (c.set.effects as { type?: string }[]).map((e) => e.type).filter(Boolean) as string[];
        const drawn = ((now.effects as { type: string }[]) ?? []).map((e) => e.type);
        const silent = (o.notes ?? []).filter((n) => n.startsWith(`${id}:`));
        checks.push({ layer: id, what: "effects", asked: types.join(", ") || "none", drawn: `${drawn.join(", ") || "none"}${silent.length ? ` (${silent.join("; ")})` : ""}`, ok: types.every((t) => drawn.includes(t)) && !silent.length });
      }
      // The pixels: where the layer's box really is on the canvas (transforms included).
      const pb = probeOf(o.afterProbe, id);
      if (pb && Object.keys(g).length && !now.rotate) {
        const want = { x0: Number(now.x), y0: Number(now.y) };
        checks.push({ layer: id, what: "on the canvas", asked: `top-left ${r(want.x0)},${r(want.y0)}`, drawn: `top-left ${r(pb.box.x0)},${r(pb.box.y0)}`, ok: Math.abs(pb.box.x0 - want.x0) <= TOL + 1 && Math.abs(pb.box.y0 - want.y0) <= TOL + 1 });
      }
    } else if ("remove" in c) {
      checks.push({ layer: c.remove, what: "removed", asked: "removed", drawn: A.has(c.remove) ? "still there" : "removed", ok: !A.has(c.remove) });
    } else if ("add" in c) {
      const id = c.add.id;
      checks.push({ layer: id, what: "added", asked: "added", drawn: A.has(id) ? (probeOf(o.afterProbe, id) ? "drawn" : "in the document") : "missing", ok: A.has(id) });
    } else if ("move" in c) {
      const ids = (o.after.layers as unknown as AnyLayer[]).map((l) => l.id);
      const i = ids.indexOf(c.move);
      const ok = c.after === null ? i === 0 : i > 0 && ids[i - 1] === c.after;
      checks.push({ layer: c.move, what: "order", asked: c.after === null ? "at the bottom" : `above ${c.after}`, drawn: i < 0 ? "missing" : i === 0 ? "at the bottom" : `above ${ids[i - 1]}`, ok });
    } else if ("doc" in c && typeof c.doc.background === "string") {
      checks.push({ layer: "(document)", what: "background", asked: c.doc.background, drawn: JSON.stringify(o.after.background), ok: JSON.stringify(o.after.background) === JSON.stringify(c.doc.background) });
    }
  }
  // Overlaps between texts: a fix must not create one; one it removed is reported as done.
  if (o.beforeProbe) {
    const was = textOverlaps(o.beforeProbe);
    const now = textOverlaps(o.afterProbe);
    for (const [k, a] of now) if (!was.has(k) && a > 25) checks.push({ layer: k, what: "text overlap", asked: "none (not asked for)", drawn: `${a} px² new overlap`, ok: false });
    for (const [k, a] of was) if (!now.has(k)) checks.push({ layer: k, what: "text overlap", asked: "removed", drawn: `gone (was ${a} px²)`, ok: true });
  }
  // 7D.11: room between separate text blocks: a fix must not squeeze two of them together (Harsit: brand and
  // call to action went from 25 px to 5 px apart when the type moved up).
  if (o.beforeProbe) {
    const lock = (d: LayerDocT) => ((d.intent as { lockups?: string[][] } | undefined)?.lockups ?? []);
    const was = new Map(textSpacing(probeBlocks(o.beforeProbe, B), { canvasW: o.beforeProbe.width, brandName: o.brandName, lockups: lock(o.before) }).map((f) => [`${f.a}|${f.b}`, f]));
    for (const f of textSpacing(probeBlocks(o.afterProbe, A), { canvasW: o.afterProbe.width, brandName: o.brandName, lockups: lock(o.after) })) {
      const before = was.get(`${f.a}|${f.b}`);
      if (!before || f.gap < before.gap - TOL) checks.push({ layer: `${f.a}×${f.b}`, what: "text spacing", asked: before ? `${before.gap}px (already tight)` : `at least ${f.need}px (not asked to change)`, drawn: `${f.gap}px apart${f.severity === "block" ? ": reads as touching in a phone feed" : ""}`, ok: false });
    }
  }
  // A layer the fix did not touch must not have moved (an automatic fix may move it; it is said, not hidden).
  const touched = new Set(o.changes.flatMap((c) => ("set" in c ? [c.set.id] : "remove" in c ? [c.remove] : "add" in c ? [c.add.id] : "move" in c ? [c.move] : [])));
  for (const [id, now] of A) {
    const was = B.get(id);
    if (!was || touched.has(id)) continue;
    const moved = (["x", "y", "w", "h"] as const).filter((k) => Math.abs(Number(now[k]) - Number(was[k])) > TOL);
    if (moved.length) checks.push({ layer: id, what: "untouched layer", asked: "unchanged", drawn: `${moved.map((k) => `${k} ${r(was[k])}→${r(now[k])}`).join(", ")}${o.autofixed?.length ? " (by the automatic fix)" : ""}`, ok: false });
  }
  const notApplied = checks.filter((c) => !c.ok).length;
  const text = checks.length
    ? [
        `Measured after the fix (code, on the render): ${checks.length - notApplied} of ${checks.length} checks as asked.`,
        ...checks.filter((c) => !c.ok).map((c) => `- NOT AS ASKED ${c.layer} ${c.what}: asked ${c.asked}, drawn ${c.drawn}`),
        ...checks.filter((c) => c.ok).slice(0, 20).map((c) => `- ok ${c.layer} ${c.what}: ${c.drawn}`),
      ].join("\n")
    : "Measured after the fix: the changes have no measurable part (judged by eye only).";
  return { checks, applied: checks.length - notApplied, notApplied, text };
}

/** What one fix asked and what came of it, for the comparison and the evidence (kept per piece, in memory). */
export type FixRecord = { subject: string; beforeMediaId: string; afterMediaId: string; rationale: string; fixType?: string; report: FixReport };
const records = new Map<string, FixRecord[]>();
const key = (ws: string, subject: string) => `${ws}|${subject.trim().toLocaleLowerCase()}`;
export function recordFix(ws: string, r: FixRecord) {
  const k = key(ws, r.subject);
  records.set(k, [...(records.get(k) ?? []), r]);
}
export function fixesOf(ws: string, subject: string): FixRecord[] {
  return records.get(key(ws, subject)) ?? [];
}
export function lastFixFor(ws: string, afterMediaId: string): FixRecord | null {
  for (const [k, list] of records) if (k.startsWith(`${ws}|`)) for (const r of list) if (r.afterMediaId === afterMediaId) return r;
  return null;
}
