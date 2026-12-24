/**
 * Tamar track T2: four free measurements of a rendered piece (T3 JUDGMENT §1), no model call, tens of ms.
 * They turn "look at your own work" into numbers she reads in the fix step. They are computed by code from the
 * render alone, so they do not depend on the critic.
 *
 *  feedText      the smallest text, and the smallest information text (digits, currency, %), on the canvas and as
 *                seen in a 390 px wide phone feed. Reported against BOTH minimums: techCheck's FORMAT_SPECS (22 px
 *                post/portrait, 28 px story/reel; unchanged) and the school's 28 px (domains 01 and 25). Raising
 *                techCheck's minimum is the owner's decision: nothing here changes a check.
 *  focal         greyscale: the focal element's luminance against a ring around it, and whether the highest
 *                local-contrast cell of the picture lies inside the focal element.
 *  blur          blur at about 14 px on a 1080 frame (school: visual_hierarchy, "blur and thumbnail tests"), then
 *                rank the elements by visual weight (sqrt of area share x contrast with their ring). Does the order
 *                she declared (focal > offer > brand) survive?
 *  textCover     the share of the canvas covered by text boxes.
 */
import { FORMAT_SPECS, type DesignFormat } from "../../modules/design/techCheck";

export type MLayer = { id: string; kind: string; box: [number, number, number, number]; size?: number; text?: string; protected?: boolean };
export type Intent = { focal?: string; offer?: string; brand?: string };
export const FEED_W = 390;
export const SCHOOL_MIN_TEXT = 28;
const INFO = /\d|₪|€|\$|%/;
const WORK_W = 270;
const BLUR_AT_1080 = 14;

type Px = { id: string; px: number; feedPx: number };
export type Measures = {
  canvas: { w: number; h: number };
  feedText: { smallest: Px | null; smallestInfo: Px | null; techMin: number; schoolMin: number };
  focal: { id: string | null; ringDelta: number | null; peakInFocal: boolean | null };
  blur: { order: { id: string; weight: number }[]; intended: string[]; keepsOrder: boolean | null };
  textCover: number;
};

/** Top-level layers of a layer document as boxes (a group counts as one box). Text sizes after autofix win. */
export function layersOf(doc: unknown, typeSizes: Record<string, number> = {}): MLayer[] {
  const d = (doc ?? {}) as { layers?: Record<string, unknown>[] };
  const out: MLayer[] = [];
  for (const l of Array.isArray(d.layers) ? d.layers : []) {
    if (!l || typeof l !== "object" || l.hidden) continue;
    const raw = Array.isArray(l.box) && l.box.length === 4 ? (l.box as unknown[]) : [l.x, l.y, l.w, l.h];
    const box = raw.map((n) => Number(n ?? 0));
    if (box.some((n) => !Number.isFinite(n))) continue;
    const id = String(l.id ?? "");
    const text = typeof l.text === "string" ? l.text : Array.isArray(l.runs) ? (l.runs as { text?: string }[]).map((r) => r.text ?? "").join("") : undefined;
    out.push({ id, kind: String(l.kind ?? ""), box: box as MLayer["box"], size: typeSizes[id] ?? (typeof l.size === "number" ? l.size : undefined), text, protected: l.protected === true });
  }
  return out;
}
/** "Type as set: w 150px 1 line(s); h 42px 2 line(s)." from a compose / revise result: the sizes after autofix. */
export function typeSizesFrom(out: string): Record<string, number> {
  const m = /Type as set: (.*?)\.(?:\n|$| Fixed| Product| Not drawn)/.exec(out);
  const sizes: Record<string, number> = {};
  for (const part of (m?.[1] ?? "").split("; ")) {
    const x = /^(\S+) (\d+(?:\.\d+)?)px/.exec(part.trim());
    if (x) sizes[x[1]] = Number(x[2]);
  }
  return sizes;
}

export async function measureRender(png: Buffer, o: { format: DesignFormat; layers: MLayer[]; intent?: Intent }): Promise<Measures> {
  const sharp = (await import("sharp")).default;
  const meta = await sharp(png).metadata();
  const W = meta.width ?? FORMAT_SPECS[o.format].w;
  const H = meta.height ?? FORMAT_SPECS[o.format].h;
  const k = WORK_W / W;
  const w = WORK_W;
  const h = Math.max(1, Math.round(H * k));
  const base = () => sharp(png).flatten({ background: "#ffffff" }).greyscale().resize(w, h, { fit: "fill" });
  const grey = await base().raw().toBuffer();
  // 14 px of blur on a 1080-wide frame, at the work scale.
  const blurred = await base().blur(Math.max(0.3, (BLUR_AT_1080 * WORK_W) / 1080)).raw().toBuffer();
  const ch = Math.max(1, Math.round(grey.length / (w * h)));
  const at = (buf: Buffer, x: number, y: number) => buf[(y * w + x) * ch];
  const rect = (b: MLayer["box"]) => {
    const x0 = Math.max(0, Math.floor(b[0] * k)), y0 = Math.max(0, Math.floor(b[1] * k));
    const x1 = Math.min(w, Math.ceil((b[0] + b[2]) * k)), y1 = Math.min(h, Math.ceil((b[1] + b[3]) * k));
    return { x0, y0, x1, y1, ok: x1 > x0 && y1 > y0 };
  };
  type R = ReturnType<typeof rect>;
  const inside = (buf: Buffer, r: R) => {
    let s = 0, n = 0;
    for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) (s += at(buf, x, y)), n++;
    return n ? s / n : null;
  };
  const ring = (buf: Buffer, r: R) => {
    const mx = Math.max(2, Math.round((r.x1 - r.x0) * 0.2)), my = Math.max(2, Math.round((r.y1 - r.y0) * 0.2));
    const X0 = Math.max(0, r.x0 - mx), Y0 = Math.max(0, r.y0 - my), X1 = Math.min(w, r.x1 + mx), Y1 = Math.min(h, r.y1 + my);
    let s = 0, n = 0;
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) if (x < r.x0 || x >= r.x1 || y < r.y0 || y >= r.y1) (s += at(buf, x, y)), n++;
    return n ? s / n : null;
  };

  // 1. feed text size (the format's own scale: a canvas drawn at another size is normalised)
  const spec = FORMAT_SPECS[o.format];
  const texts = o.layers.filter((l) => l.kind === "text" && typeof l.size === "number" && (l.text ?? "").trim());
  const px = (l: MLayer): Px => ({ id: l.id, px: Math.round((l.size! * spec.w) / W), feedPx: Math.round(((l.size! * FEED_W) / W) * 10) / 10 });
  const smallest = (ls: MLayer[]) => (ls.length ? px(ls.reduce((a, b) => (b.size! < a.size! ? b : a))) : null);
  const feedText = { smallest: smallest(texts), smallestInfo: smallest(texts.filter((l) => INFO.test(l.text ?? ""))), techMin: spec.minText, schoolMin: SCHOOL_MIN_TEXT };

  // Candidate masses: every layer that is not a full-bleed background.
  const area = (l: MLayer) => Math.max(0, l.box[2]) * Math.max(0, l.box[3]);
  const masses = o.layers.filter((l) => area(l) > 0 && area(l) < W * H * 0.9 && rect(l.box).ok);
  const biggest = (ls: MLayer[]) => [...ls].sort((a, b) => area(b) - area(a))[0];

  // 2. focal contrast
  const focalL = (o.intent?.focal ? masses.find((l) => l.id === o.intent!.focal) : undefined) ?? masses.find((l) => l.protected) ?? biggest(masses.filter((l) => l.kind === "image")) ?? biggest(masses) ?? null;
  let focal: Measures["focal"] = { id: null, ringDelta: null, peakInFocal: null };
  if (focalL) {
    const r = rect(focalL.box);
    const a = inside(grey, r), b = ring(grey, r);
    const cell = Math.max(4, Math.round(w / 12));
    let best = { v: -1, cx: 0, cy: 0 };
    for (let y = 0; y + cell <= h; y += cell)
      for (let x = 0; x + cell <= w; x += cell) {
        let s = 0, s2 = 0;
        for (let yy = y; yy < y + cell; yy++)
          for (let xx = x; xx < x + cell; xx++) {
            const v = at(grey, xx, yy);
            s += v;
            s2 += v * v;
          }
        const n = cell * cell;
        const sd = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
        if (sd > best.v) best = { v: sd, cx: x + cell / 2, cy: y + cell / 2 };
      }
    focal = { id: focalL.id, ringDelta: a != null && b != null ? Math.round((Math.abs(a - b) / 255) * 100) / 100 : null, peakInFocal: best.cx >= r.x0 && best.cx < r.x1 && best.cy >= r.y0 && best.cy < r.y1 };
  }

  // 3. blur test
  const weights = masses
    .map((l) => {
      const r = rect(l.box);
      const a = inside(blurred, r), b = ring(blurred, r);
      return { id: l.id, weight: a == null || b == null ? 0 : Math.round(Math.sqrt(area(l) / (W * H)) * (Math.abs(a - b) / 255) * 1000) / 1000 };
    })
    .sort((x, y) => y.weight - x.weight);
  const intended = [o.intent?.focal, o.intent?.offer, o.intent?.brand].filter((x): x is string => !!x && weights.some((m) => m.id === x));
  let keepsOrder: boolean | null = null;
  if (intended.length >= 2) {
    const ws = intended.map((id) => weights.find((m) => m.id === id)!.weight);
    keepsOrder = ws.every((v, i) => i === 0 || ws[i - 1] >= v);
  }

  // 4. text cover (union of text boxes on the work grid)
  const occ = new Uint8Array(w * h);
  for (const l of o.layers.filter((x) => x.kind === "text")) {
    const r = rect(l.box);
    if (r.ok) for (let y = r.y0; y < r.y1; y++) occ.fill(1, y * w + r.x0, y * w + r.x1);
  }
  let covered = 0;
  for (const v of occ) covered += v;
  return { canvas: { w: W, h: H }, feedText, focal, blur: { order: weights.slice(0, 5), intended, keepsOrder }, textCover: Math.round((covered / (w * h)) * 100) / 100 };
}

/** The measurements as one short paragraph for her fix step (English, like the rest of the product prompt). */
export function measuresText(m: Measures): string {
  const t = m.feedText;
  const line = (x: Px | null, what: string) =>
    x ? `${what} "${x.id}": ${x.px}px on the canvas, about ${x.feedPx}px in a ${FEED_W}px phone feed (the format's check ${t.techMin}px${x.px < t.techMin ? ": UNDER it" : ": passes"}; the school's minimum ${t.schoolMin}px${x.px < t.schoolMin ? ": under it" : ": passes"})` : "";
  return [
    "Measured by code on your render (free, no model; numbers, not taste):",
    [line(t.smallest, "- smallest text"), line(t.smallestInfo, "- smallest price or number")].filter(Boolean).join("\n") || "- no sized text found",
    m.focal.id ? `- focal element "${m.focal.id}": luminance difference with its surroundings ${m.focal.ringDelta}; the highest-contrast spot of the picture is ${m.focal.peakInFocal ? "inside" : "OUTSIDE"} it` : "- no focal element found",
    `- blur test (about 14px on 1080): heaviest masses ${m.blur.order.slice(0, 3).map((x) => `${x.id} ${x.weight}`).join(", ") || "none"}${m.blur.intended.length >= 2 ? `; your declared order ${m.blur.intended.join(" > ")} ${m.blur.keepsOrder ? "survives" : "does NOT survive"}` : "; no reading order was declared, so it cannot be checked"}`,
    `- text covers ${Math.round(m.textCover * 100)}% of the canvas`,
  ].join("\n");
}
