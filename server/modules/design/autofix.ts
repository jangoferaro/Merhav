/**
 * 7D.4: technical fixes in code, without a model call (first measured in the E1 experiment, staging).
 *
 * Takes the body HTML a model wrote and the findings of the product's own technical check, and fixes only what has
 * one right answer:
 *   - legibility (T5): text under the 32px target is raised to it, or to the 28px minimum when the target does not
 *     fit (sizes are set so the text reads at that size after its transforms); what still fails is reported;
 *   - contrast: the text colour is changed to the first of (the spec's ink, near black, near white) that passes;
 *   - overflow: text that runs out of the canvas, is cut by its box or sits in the side margin is made 8% smaller,
 *     up to five times;
 *   - T22 price_split: a price whose number and currency wrapped onto two lines is kept on one line (nowrap).
 * Everything else (overlap, a price, Hebrew direction, a missing picture) is a design decision: it is returned as
 * not fixed, for one model round. After every change the page is measured again by the same check the product uses.
 */
import { chromium, type Browser } from "playwright-core";
import { inspectPage, fontCss } from "../studio/render";
import { techCheck, FORMAT_SPECS, type DesignFormat, type DesignIntent, type TechFinding } from "./techCheck";
import { fontsFor } from "./fonts";
import { roleOf, ROLE_GAP, TOUCH_CSS, FEED_CSS_WIDTH } from "../visual/textSpacing";
import { readThresholds, essentialWhy, decorativeMark } from "./readability";
import { textRolesOf } from "../visual/layers";
import { db } from "../../db";
import type { Profile } from "../../../shared/profile";
import type { LayerDocT, LayerT } from "../visual/layers";
import type { Inspection, InspectRun, Box } from "../studio/render";


const page = (market: "he" | "it", format: DesignFormat, body: string) => {
  const s = FORMAT_SPECS[format];
  return `<!doctype html><html lang="${market}" dir="${market === "he" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>${fontCss(market)}${fontsFor(body)}html,body{margin:0;width:${s.w}px;height:${s.h}px;overflow:hidden}</style></head><body>${body}</body></html>`;
};

export async function measure(market: "he" | "it", format: DesignFormat, body: string, profile?: Profile, extra: { intent?: DesignIntent; ownerText?: string } = {}) {
  const s = FORMAT_SPECS[format];
  const ins = await inspectPage(page(market, format, body), s.w, s.h);
  return { ins, tech: techCheck(ins, { w: s.w, h: s.h }, format, { profile, ...extra }) };
}

const LOCAL = new Set(["legibility", "contrast", "overflow", "price_split"]);
export const localKind = (f: TechFinding) => LOCAL.has(f.check);
const snippet = (f: TechFinding) => (f.detail.match(/^"([^"]*)"/)?.[1] ?? "").trim();

let browser: Browser | null = null;
async function edit(market: "he" | "it", format: DesignFormat, body: string, changes: { text: string; css: Record<string, string>; shrink?: number; wrap?: boolean }[]) {
  browser ??= await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--font-render-hinting=none"] });
  const s = FORMAT_SPECS[format];
  const p = await browser.newPage({ viewport: { width: s.w, height: s.h } });
  try {
    await p.setContent(page(market, format, body), { waitUntil: "load" });
    const done = await p.evaluate((cs) => {
      const hits: string[] = [];
      for (const c of cs) {
        const want = c.text.replace(/\s+/g, " ").trim();
        if (!want) continue;
        // T22: the price's own characters (number, spaces, currency) wrapped in one unbreakable span.
        if (c.wrap) {
          const re = new RegExp(want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[\\s\\u00a0]*"));
          const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          for (let n = tw.nextNode() as Text | null; n; n = tw.nextNode() as Text | null) {
            const m = re.exec(n.textContent ?? "");
            if (!m || !n.parentNode) continue;
            const mid = n.splitText(m.index);
            mid.splitText(m[0].length);
            const sp = document.createElement("span");
            sp.style.whiteSpace = "nowrap";
            mid.parentNode!.insertBefore(sp, mid);
            sp.appendChild(mid);
            hits.push(want);
            break;
          }
          continue;
        }
        // The deepest element whose text holds the snippet.
        let best: HTMLElement | null = null;
        for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
          if ((el.textContent ?? "").replace(/\s+/g, " ").includes(want) && !Array.from(el.children).some((k) => (k.textContent ?? "").replace(/\s+/g, " ").includes(want))) best = el;
        }
        if (!best) continue;
        for (const [k, v] of Object.entries(c.css)) best.style.setProperty(k, v);
        if (c.shrink) best.style.setProperty("font-size", `${parseFloat(getComputedStyle(best).fontSize) * c.shrink}px`);
        hits.push(want);
      }
      return { body: document.body.innerHTML, hits };
    }, changes);
    return done;
  } finally {
    await p.close();
  }
}

export async function closeFixer() {
  await browser?.close();
  browser = null;
}

/** Up to `rounds` passes of measure → fix → measure. Never calls a model. */
export async function localFix(market: "he" | "it", format: DesignFormat, body: string, opts: { profile?: Profile; ink?: string; rounds?: number; intent?: DesignIntent; ownerText?: string } = {}) {
  const s = FORMAT_SPECS[format];
  const applied: string[] = [];
  let html = body;
  let { tech, ins } = await measure(market, format, html, opts.profile, { intent: opts.intent, ownerText: opts.ownerText });
  const tried = new Map<string, number>();
  for (let i = 0; i < (opts.rounds ?? 6); i++) {
    const todo = tech.filter(localKind);
    if (!todo.length) break;
    const changes: { text: string; css: Record<string, string>; shrink?: number; wrap?: boolean }[] = [];
    for (const f of todo) {
      const text = snippet(f);
      const key = `${f.check}:${text}`;
      const n = tried.get(key) ?? 0;
      tried.set(key, n + 1);
      if (f.check === "legibility" && n < 2) {
        // T5: raise to the 32px target first, the 28px minimum if the target did not fit; the size is set so the text
        // reads at that size after its transforms (font size × measured effective/font ratio).
        const run = ins.runs.find((x) => x.text.replace(/\s+/g, " ").includes(text) && text);
        const want = n === 0 ? s.targetText : s.minText;
        if (run && (run.eff ?? run.size) < want - 0.25) changes.push({ text, css: { "font-size": `${Math.ceil((run.size * want) / (run.eff ?? run.size))}px` } });
      }
      else if (f.check === "contrast") {
        const inks = [opts.ink, "#141414", "#FAFAF7"].filter(Boolean) as string[];
        if (n < inks.length) changes.push({ text, css: { color: inks[n] } });
      } else if (f.check === "overflow" && n < 5) changes.push({ text, css: {}, shrink: 0.92 });
      else if (f.check === "price_split" && n < 1) changes.push({ text, css: {}, wrap: true });
    }
    if (!changes.length) break;
    const r = await edit(market, format, html, changes);
    if (!r.hits.length) break;
    html = r.body;
    applied.push(...changes.filter((c) => r.hits.includes(c.text.replace(/\s+/g, " ").trim())).map((c) => `${c.wrap ? "kept on one line" : c.shrink ? "smaller" : Object.entries(c.css).map(([k, v]) => `${k}:${v}`)[0]} "${c.text}"`));
    ({ tech, ins } = await measure(market, format, html, opts.profile, { intent: opts.intent, ownerText: opts.ownerText }));
  }
  return { html, applied, tech, left: tech.filter((f) => !localKind(f) || f.severity === "block") };
}

// ---- 7D.5: the same fixes on a layer document (compose_layers / revise_layers) ------------------------------


type TextL = Extract<LayerT, { kind: "text" }>;
type GroupL = Extract<LayerT, { kind: "group" }>;
export type FixRound = { round: number; tried: string[]; kept: string[]; blocksBefore: number; warnsBefore: number; blocksAfter: number; warnsAfter: number };
export type DocFix = { doc: LayerDocT; applied: string[]; rounds: FixRound[]; stopped: string; ins: Inspection; tech: TechFinding[] };

const lum = (hex: string) => {
  const m = hex.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const union = (bs: Box[]): Box => ({ x0: Math.min(...bs.map((b) => b.x0)), x1: Math.max(...bs.map((b) => b.x1)), y0: Math.min(...bs.map((b) => b.y0)), y1: Math.max(...bs.map((b) => b.y1)) });
const meetsBox = (a: Box, b: Box) => {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 1 && h > Math.min(a.y1 - a.y0, b.y1 - b.y0) * 0.33;
};
const score = (t: TechFinding[]) => ({ blocks: t.filter((f) => f.severity === "block").length, warns: t.filter((f) => f.severity === "warn").length });
const sig = (t: TechFinding[]) => t.map((f) => `${f.severity}:${f.check}:${f.detail.replace(/\d+(\.\d+)?/g, "#")}`).sort().join("|");

/** Every layer with the group that holds it (null at the top) and its offset on the canvas. */
function walk(layers: LayerT[], fn: (l: LayerT, parent: GroupL | null, ox: number, oy: number) => void, parent: GroupL | null = null, ox = 0, oy = 0) {
  for (const l of layers) {
    fn(l, parent, ox, oy);
    if (l.kind === "group") walk(l.children, fn, l, ox + l.x, oy + l.y);
  }
}

/**
 * Children of a group written in canvas coordinates (7D.4 run, Scorza: the tag's card at [560,28] inside a
 * group at [560,28], so everything was drawn twice as far). When every child that lies outside the group's
 * own box would fit inside it once the group's offset is taken away, the offset is taken away.
 */
export function relativeGroupChildren(doc: LayerDocT): string[] {
  const notes: string[] = [];
  walk(doc.layers, (l) => {
    if (l.kind !== "group" || !l.children.length || (l.x === 0 && l.y === 0)) return;
    const outside = l.children.filter((c) => c.x + c.w > l.w + 1 || c.y + c.h > l.h + 1);
    if (!outside.length) return;
    const fits = l.children.every((c) => c.x >= l.x - 1 && c.y >= l.y - 1 && c.x - l.x + c.w <= l.w + 1 && c.y - l.y + c.h <= l.h + 1);
    if (!fits) return;
    for (const c of l.children) { c.x -= l.x; c.y -= l.y; }
    notes.push(`${l.id}: children were in canvas coordinates; moved into the group's own (minus ${Math.round(l.x)},${Math.round(l.y)})`);
  });
  return notes;
}

/**
 * Up to three passes of measure → fix → measure on a layer document, in code, without a model call and
 * outside the designer's round quota. Fixes only what has one right answer, keeping the hierarchy:
 *   - type under the format's minimum is raised to the minimum;
 *   - type that overflows its box or the canvas is scaled to fit, never below max(minimum, 75% of the size
 *     the designer chose): a headline stays a headline; at the floor, the box is widened or moved inside;
 *   - a text box in the side margin is moved inside it (or narrowed to the live area);
 *   - two text blocks on top of each other: the lower one moves down (or the upper one up) when there is room;
 *   - contrast: the text colour becomes the brand ink, near black or near white, whichever is opposite to it;
 *   - group children in canvas coordinates are made relative to the group.
 * A pass is kept only if it lowers the blocking findings (or the warnings, at equal blocks); it stops when
 * a pass changes nothing, does not improve, or brings back the same findings.
 */
/** The business's name (the brand on the ad), for telling the brand apart from other text. */
export function brandNameOf(ws: string): string | undefined {
  try {
    return (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name?: string } | undefined)?.name || undefined;
  } catch {
    return undefined;
  }
}

export async function fixDoc(ws: string, input: LayerDocT, format: DesignFormat, opts: { profile?: Profile; ownerText?: string; ink?: string; rounds?: number; brandName?: string } = {}): Promise<DocFix> {
  const { compile, checkIntent, FIT_AND_PROBE } = await import("../visual/layers");
  const spec = FORMAT_SPECS[format];
  const W = input.width, H = input.height, k = W / spec.w, m = spec.margin * k;
  // T5: the readability gate's minimum and target, scaled to this canvas (narrow side), in canvas px.
  const th = readThresholds(spec.w, spec.h);
  const minT = th.min * k, targetT = th.target * k;
  let doc = structuredClone(input);
  const applied: string[] = [...relativeGroupChildren(doc)];
  const orig = new Map<string, number>();
  walk(doc.layers, (l) => { if (l.kind === "text") orig.set(l.id, l.size); });
  const measureDoc = async (d: LayerDocT) => {
    const ins = await inspectPage(compile(ws, d).html, W, H, { prepare: FIT_AND_PROBE });
    return { ins, tech: techCheck(ins, { w: W, h: H }, format, { profile: opts.profile, intent: checkIntent(d), ownerText: opts.ownerText, brandName: opts.brandName ?? brandNameOf(ws) }) };
  };
  let cur = await measureDoc(doc);
  const rounds: FixRound[] = [];
  const seen = new Set([sig(cur.tech)]);
  const tries = new Map<string, number>();
  let stopped = "nothing to fix";
  const better = (a: { blocks: number; warns: number }, b: { blocks: number; warns: number }) => a.blocks < b.blocks || (a.blocks === b.blocks && a.warns < b.warns);
  const triedChanges = new Set<string>();
  for (let r = 0; r < (opts.rounds ?? 3); r++) {
    const s0 = score(cur.tech);
    if (!s0.blocks && !cur.tech.some((f) => localKind(f))) { stopped = s0.warns ? "only findings that are design decisions are left" : "clean"; break; }
    const next = structuredClone(doc);
    const changes = planDocFixes(next, cur.ins, { W, H, m, minT, targetT, orig, ink: opts.ink, tries, brandName: opts.brandName ?? brandNameOf(ws), safeTop: spec.safeTop * k, safeBottom: spec.safeBottom * k });
    if (!changes.length) { stopped = "no fix with one right answer is left (the rest is the designer's call)"; break; }
    if (changes.every((ch) => triedChanges.has(ch.what))) { stopped = "the same fixes came back without helping"; break; }
    changes.forEach((ch) => triedChanges.add(ch.what));
    // All together first; if that does not help, one by one, keeping each that helps (a bad move never
    // takes a good one down with it).
    let got = await measureDoc(next);
    let kept: string[] = changes.map((ch) => ch.what);
    let base = doc;
    if (!better(score(got.tech), s0)) {
      kept = [];
      let best = cur;
      for (const ch of changes) {
        const trial = structuredClone(base);
        ch.apply(trial);
        const t = await measureDoc(trial);
        if (better(score(t.tech), score(best.tech))) { base = trial; best = t; kept.push(ch.what); }
      }
      got = best;
    } else base = next;
    const s1 = score(got.tech);
    rounds.push({ round: r + 1, tried: changes.map((ch) => ch.what), kept, blocksBefore: s0.blocks, warnsBefore: s0.warns, blocksAfter: s1.blocks, warnsAfter: s1.warns });
    if (!kept.length) { stopped = `pass ${r + 1}: no change improved the check`; continue; }
    doc = base;
    cur = got;
    applied.push(...kept);
    if (seen.has(sig(got.tech))) { stopped = "the same findings came back"; break; }
    seen.add(sig(got.tech));
    stopped = r + 1 === (opts.rounds ?? 3) ? `${opts.rounds ?? 3} passes done` : "improved";
  }
  return { doc, applied, rounds, stopped, ins: cur.ins, tech: cur.tech };
}

type Change = { what: string; apply: (d: LayerDocT) => void };
function layerIn(d: LayerDocT, id: string): LayerT | null {
  let hit: LayerT | null = null;
  walk(d.layers, (l) => { if (l.id === id) hit = l; });
  return hit;
}
const rgbLum = (css: string) => {
  const m = css.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/);
  if (!m) return lum(css);
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => Number(v) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

/** The changes to try, each one a closure on a document (applied to `doc` at once as the batch). */
function planDocFixes(doc: LayerDocT, ins: Inspection, c: { W: number; H: number; m: number; minT: number; targetT: number; orig: Map<string, number>; ink?: string; tries: Map<string, number>; brandName?: string; safeTop?: number; safeBottom?: number }): Change[] {
  const out: Change[] = [];
  const add = (what: string, fn: (l: TextL) => void, id: string) => {
    const apply = (d: LayerDocT) => { const l = layerIn(d, id); if (l && l.kind === "text") fn(l); };
    apply(doc);
    out.push({ what, apply });
  };
  const intent = doc.intent;
  const free = (id: string) => !intent.breaksFrame.includes(id);
  const runsOf = new Map<string, InspectRun[]>();
  for (const r of ins.runs) if (r.layer) runsOf.set(r.layer, [...(runsOf.get(r.layer) ?? []), r]);
  const texts: { l: TextL; parent: GroupL | null; ox: number; oy: number; ink: Box; box: Box; runs: InspectRun[] }[] = [];
  walk(doc.layers, (l, parent, ox, oy) => {
    if (l.kind !== "text" || l.hidden) return;
    const runs = (runsOf.get(l.id) ?? []).filter((x) => !x.inArt);
    if (runs.length) texts.push({ l: structuredClone(l), parent, ox, oy, ink: union(runs.map((x) => x.ink ?? x.flat ?? x.box)), box: union(runs.map((x) => x.flat ?? x.box)), runs });
  });
  const touched = new Set<string>();
  const n = (key: string) => { const v = c.tries.get(key) ?? 0; c.tries.set(key, v + 1); return v; };
  const rctx = { roles: textRolesOf(doc), lowContrast: intent.lowContrast, brandName: c.brandName };
  /** Effective size per font px of a layer (its scale, its group's, fitting): the gate measures after transforms. */
  const ratioOf = (runs: InspectRun[]) => { const r = runs.find((x) => x.eff != null && x.size > 0); return r ? r.eff! / r.size : 1; };
  for (const t of texts) {
    const { l } = t;
    const s = ratioOf(t.runs) || 1;
    const floor = Math.max(c.minT / s, 0.75 * (c.orig.get(l.id) ?? l.size));
    // Legibility (T5): meaningful text under the 32px target is raised to it; if that did not fit (the pass was not
    // kept), the next pass raises it to the 28px minimum; what still fails is left for the designer (reported).
    const meaningful = t.runs.filter((x) => essentialWhy(x, rctx) || !decorativeMark(x, rctx));
    const effMin = meaningful.length ? Math.min(...meaningful.map((x) => x.eff ?? x.size)) : Infinity;
    if (l.fit === "none" && effMin < c.targetT - 0.5) {
      const tryN = n(`leg:${l.id}`);
      const want = tryN === 0 ? c.targetT : tryN === 1 ? c.minT : 0;
      if (want && effMin < want - 0.5) {
        const need = want / s;
        add(`${l.id}: type raised so it reads at ${Math.round(want)}px, the ${want === c.targetT ? "target" : "minimum"} (was ${Math.round(effMin)}px)`, (x) => { x.size = Math.max(x.size, Math.ceil(need)); if (x.runs) for (const r of x.runs) if (r.size != null && r.size < need) r.size = Math.ceil(need); }, l.id);
        touched.add(l.id);
        continue;
      }
    }
    // Overflow: out of the canvas, cut by its box, or wider/taller than its box.
    const boxAbs = { y1: t.oy + l.y + l.h };
    const outCanvas = free(l.id) && (t.box.x0 < -1 || t.box.y0 < -1 || t.box.x1 > c.W + 1 || t.box.y1 > c.H + 1);
    // Wider than its own box only counts when it also leaves the live area (else the type just sets loose).
    const spills = t.runs.some((x) => x.host && (x.box.y1 > x.host.y1 + x.size * 0.35 || x.box.y0 < x.host.y0 - x.size * 0.35));
    const clipped = spills || t.runs.some((x) => x.clipped) || (!t.parent && t.box.x1 - t.box.x0 > l.w + 2 && (t.box.x0 < c.m - 1 || t.box.x1 > c.W - c.m + 1));
    if ((outCanvas || clipped) && l.fit === "none") {
      const fw = l.w / Math.max(1, t.box.x1 - t.box.x0), fh = spills || t.runs.some((x) => x.clipped) ? l.h / Math.max(1, t.box.y1 - t.box.y0) : 1;
      const size = Math.max(floor, Math.floor(l.size * Math.min(0.95, Math.min(fw, fh) * 0.98)));
      if (size < l.size - 0.5) {
        const k = size / l.size;
        add(`${l.id}: ${Math.round(l.size)}→${size}px to fit its box (floor ${Math.round(floor)}px keeps the hierarchy)`, (x) => { x.size = size; if (x.runs) for (const r of x.runs) if (r.size != null) r.size = Math.max(c.minT / s, Math.round(r.size * k)); }, l.id);
        touched.add(l.id);
      } else {
        // At the floor: give the box room instead (taller first, then wider within the live area).
        const needH = t.box.y1 - t.box.y0 - l.h;
        const live = c.W - 2 * c.m;
        if (!t.parent && needH > 0 && c.H - c.m - boxAbs.y1 >= needH + 4 && n(`h:${l.id}`) === 0) add(`${l.id}: box ${Math.ceil(needH + 4)}px taller (type already at its floor)`, (x) => { x.h += Math.ceil(needH + 4); }, l.id);
        else if (!t.parent && l.w < live && n(`w:${l.id}`) === 0) { const nx = Math.max(c.m, Math.min(l.x, c.W - c.m - live)); add(`${l.id}: box widened to the live area (${Math.round(l.w)}→${Math.round(live)}px)`, (x) => { x.x = nx; x.w = live; }, l.id); }
      }
    }
    // Side margin: move the box inside, or narrow it to the live area.
    if (free(l.id) && !t.parent && (t.box.x0 < c.m - 1 || t.box.x1 > c.W - c.m + 1)) {
      const live = c.W - 2 * c.m;
      const over = Math.max(0, c.m - t.box.x0) - Math.max(0, t.box.x1 - (c.W - c.m));
      if (l.w <= live) {
        const nx = Math.max(c.m, Math.min(l.x + over, c.W - c.m - l.w));
        if (Math.abs(nx - l.x) > 0.5) add(`${l.id}: moved inside the ${Math.round(c.m)}px margin (x ${Math.round(l.x)}→${Math.round(nx)})`, (x) => { x.x = nx; }, l.id);
      } else add(`${l.id}: box narrowed to the live area (${Math.round(l.w)}→${Math.round(live)}px)`, (x) => { x.x = c.m; x.w = live; }, l.id);
    }
    // Contrast: the ink (brand, near black, near white) that reads best on what is really under the text.
    // T5: a decorative mark does not exempt price, terms, brand or call to action.
    if (typeof l.fill === "string" && ((!intent.lowContrast.includes(l.id) && !intent.textBehind.includes(l.id)) || t.runs.some((x) => essentialWhy(x, rctx)))) {
      const low = t.runs.find((x): x is InspectRun & { contrast: number } => { if (x.contrast == null) return false; const e = x.eff ?? x.size; const large = e >= 48 || (e >= 36 && x.weight >= 700); return x.contrast < (large ? 3 : 4.5); });
      const Lt = low ? rgbLum(low.color) : null;
      if (low && Lt != null) {
        const le = low.eff ?? low.size;
        const need = le >= 48 || (le >= 36 && low.weight >= 700) ? 3 : 4.5;
        // The background's luminance, from the measured ratio: darker than light text, lighter than dark text.
        const Lb = Lt > 0.18 ? Math.max(0, (Lt + 0.05) / low.contrast - 0.05) : Math.min(1, low.contrast * (Lt + 0.05) - 0.05);
        const options = [c.ink, "#141414", "#FAFAF7", "#FFFFFF", "#000000"].filter((v): v is string => !!v && lum(v) != null);
        // Keep the designer's polarity (light type stays light) when a light/dark ink of the same side passes.
        // In order of preference (brand ink, soft black, soft white, then pure): the first that passes on the
        // designer's side (light/dark), else the first that passes, else the strongest.
        const ranked = options.map((v) => ({ v, r: ratio(lum(v)!, Lb), same: lum(v)! > 0.4 === Lt > 0.4 }));
        const best = ranked.find((o) => o.same && o.r >= need) ?? ranked.find((o) => o.r >= need) ?? [...ranked].sort((a, b) => b.r - a.r)[0];
        if (best && best.r > low.contrast + 0.3 && best.v.toLowerCase() !== l.fill.toLowerCase())
          add(`${l.id}: colour ${l.fill}→${best.v} (contrast ${low.contrast}:1 → about ${best.r.toFixed(1)}:1, needs ${need}:1)`, (x) => { x.fill = best.v; if (x.runs) for (const r of x.runs) if (r.color) r.color = best.v; }, l.id);
      }
    }
  }
  // T22: price, terms, brand or call to action under a story's interface (the gate blocks it): a top-level text box is
  // moved into the safe area when its text fits there, once; a pass is kept only if the check improves (a move that
  // lands on other text is dropped). Grouped text and type that breaks the frame on purpose stay the designer's call.
  if (c.safeTop) {
    const top = c.safeTop, bottom = c.H - (c.safeBottom ?? 0), pad = Math.round(8 * (c.W / 1080));
    for (const t of texts) {
      const { l } = t;
      if (t.parent || !free(l.id) || touched.has(l.id) || !t.runs.some((x) => essentialWhy(x, rctx))) continue;
      // The line boxes (what the gate measures for the interface), not only the letters.
      const bx = { y0: Math.min(t.box.y0, t.ink.y0), y1: Math.max(t.box.y1, t.ink.y1) };
      if (!(bx.y0 < top - 0.5 || bx.y1 > bottom + 0.5) || bx.y1 - bx.y0 + 2 * pad > bottom - top) continue;
      const dy = bx.y0 < top ? Math.ceil(top - bx.y0 + pad) : -Math.ceil(bx.y1 - bottom + pad);
      if (l.y + dy < 0 || l.y + dy + l.h > c.H || n(`safe:${l.id}`) > 0) continue;
      add(`${l.id}: moved ${Math.abs(dy)}px ${dy > 0 ? "down" : "up"} out of the story's interface (safe area ${Math.round(top)}-${Math.round(bottom)}px)`, (x) => { x.y += dy; }, l.id);
      touched.add(l.id);
    }
  }
  // Overlap between two text blocks: move the lower one down, else the upper one up, else make the
  // larger type smaller (within its floor).
  // The same room the spacing check asks for (textSpacing): a pair that overlaps, or sits one above the
  // other closer than reads as separate in a phone feed, is moved apart to that room. Lockups are left alone.
  const meetsBoxes = (a: (typeof texts)[number], b: (typeof texts)[number]) => meetsBox(a.ink, b.ink);
  const touchingPx = TOUCH_CSS * (c.W / FEED_CSS_WIDTH);
  const locked = (a: string, b: string) => (intent.lockups ?? []).some((g) => g.includes(a) && g.includes(b));
  const roomFor = (a: (typeof texts)[number], b: (typeof texts)[number]) => {
    const ra = roleOf({ id: a.l.id, text: a.l.text ?? "", size: a.l.size, ink: a.ink }), rb = roleOf({ id: b.l.id, text: b.l.text ?? "", size: b.l.size, ink: b.ink });
    return Math.max((ra !== rb || ra !== "message" ? ROLE_GAP.separate : ROLE_GAP.message) * Math.min(a.l.size, b.l.size), touchingPx);
  };
  const tooClose = (a: (typeof texts)[number], b: (typeof texts)[number]) => {
    const w = Math.min(a.ink.x1, b.ink.x1) - Math.max(a.ink.x0, b.ink.x0);
    const gap = Math.max(a.ink.y0, b.ink.y0) - Math.min(a.ink.y1, b.ink.y1);
    return w > 1 && gap >= 0 && gap < touchingPx && !locked(a.l.id, b.l.id);
  };
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      if (a.parent !== b.parent || !(meetsBoxes(a, b) || tooClose(a, b))) continue;
      const [up, low] = a.ink.y0 <= b.ink.y0 ? [a, b] : [b, a];
      const shift = Math.ceil(up.ink.y1 - low.ink.y0 + Math.max(8 * (c.W / 1080), locked(a.l.id, b.l.id) ? 0 : roomFor(a, b)));
      const bottom = up.parent ? up.parent.h : c.H - c.m;
      const top = up.parent ? 0 : c.m;
      const big = up.l.size >= low.l.size ? up : low;
      const bs = ratioOf(big.runs) || 1;
      const floor = Math.max(c.minT / bs, 0.75 * (c.orig.get(big.l.id) ?? big.l.size));
      // One remedy per pass, a different one each pass: move the lower block, move the upper one, make the
      // larger type smaller (within its floor).
      const remedies: (() => boolean)[] = [
        () => { if (touched.has(low.l.id) || low.l.y + low.l.h + shift > bottom + 0.5) return false; add(`${low.l.id}: moved ${shift}px down off "${up.l.id}"`, (x) => { x.y += shift; }, low.l.id); touched.add(low.l.id); return true; },
        () => { if (touched.has(up.l.id) || up.l.y - shift < top - 0.5) return false; add(`${up.l.id}: moved ${shift}px up off "${low.l.id}"`, (x) => { x.y -= shift; }, up.l.id); touched.add(up.l.id); return true; },
        () => {
          const size = Math.max(floor, Math.floor(big.l.size * 0.86));
          if (touched.has(big.l.id) || size >= big.l.size - 0.5) return false;
          const k = size / big.l.size;
          add(`${big.l.id}: ${Math.round(big.l.size)}→${size}px so it no longer touches "${(big === up ? low : up).l.id}" (floor ${Math.round(floor)}px)`, (x) => { x.size = size; if (x.runs) for (const r of x.runs) if (r.size != null) r.size = Math.max(c.minT / bs, Math.round(r.size * k)); }, big.l.id);
          touched.add(big.l.id);
          return true;
        },
      ];
      const key = `ov:${up.l.id}:${low.l.id}`;
      for (let tries = 0; tries < remedies.length; tries++) if (remedies[n(key) % remedies.length]()) break;
    }
  return out;
}
