/**
 * 7D.4 product preservation. The real product (as photographed, cut out) goes into a design as a
 * protected layer: our engine may move, scale and light around it, never redraw it. After every
 * composition this check compares the product's own pixels in the final picture with the cut-out, pixel
 * by pixel, and says how much changed and where: recoloured, covered by another layer, or distorted.
 * An AI-made environment never touches the product: the original is laid back on top, then checked.
 *
 * 7D.5: when the layer is turned, flipped, scaled or cropped by cover, the reference is the same layer
 * drawn alone by the same engine with the same transforms and mask (not a refusal). Every difference is
 * also sorted: light/colour only (edges where they were) or structural (edges added, moved or gone).
 * And the product picture itself is traced back to the photograph through its saved steps: light and
 * colour steps that were declared are allowed; anything else that changed the product is named.
 */
import { getAsset, lineage, type AssetMeta } from "./assets";
import type { LayerDocT, LayerT } from "./layers";

/** none: no real difference. light_colour: the same edges, other light or colours. structural: edges added, moved or gone. */
export type ChangeKind = "none" | "light_colour" | "structural";

export type PreserveReport = {
  layer: string;
  assetId: string;
  verdict: "unchanged" | "minor" | "changed" | "cannot_verify";
  changedPct: number; // share of the product's solid pixels that moved more than the threshold
  meanDiff: number; // mean colour distance (0-441)
  p95Diff: number;
  worst: { x: number; y: number; w: number; h: number; changedPct: number }[]; // tiles with the most change, in canvas px
  note: string;
  /** What kind of difference it is (none when unchanged or minor). */
  change?: ChangeKind;
  /** 0-1: how well the product's edges in the final match the reference (1 = the same drawing). */
  edgeMatch?: number;
  /** direct: compared with the product picture placed as is. replayed: with the layer drawn alone, same transforms and mask. */
  method?: "direct" | "replayed";
  /** How the product picture was made from the photograph, and whether that is allowed. */
  source?: SourceReport;
};

/** How a picture step changes a product. */
export type StepKind = "geometry" | "light_colour" | "finish" | "structural" | "ai" | "unknown";
const STEP_KIND: Record<string, StepKind> = {
  crop: "geometry", smart_crop: "geometry", aspect: "geometry", resize: "geometry", extend: "geometry", mask: "geometry", format: "geometry", cutout: "geometry", opacity: "geometry",
  drop_shadow: "geometry", reflection: "geometry", // drawn around the product, on a larger canvas
  exposure: "light_colour", brightness: "light_colour", contrast: "light_colour", saturation: "light_colour", hue: "light_colour", color_balance: "light_colour", temperature: "light_colour", selective_color: "light_colour", vignette: "light_colour",
  sharpen: "finish", grain: "finish",
  blur: "structural",
  generate: "ai", ai_edit: "ai",
};
export const stepKind = (m: Pick<AssetMeta, "origin" | "op">): StepKind => (m.origin === "generated" || m.origin === "edit_ai" ? "ai" : (STEP_KIND[m.op?.name ?? ""] ?? "unknown"));

export type SourceReport = {
  /** The steps from the photograph to the product picture, oldest first. */
  chain: { op: string; kind: StepKind }[];
  verdict: "as_photographed" | "light_colour_allowed" | "light_colour_undeclared" | "structural" | "cannot_verify";
  edgeMatch?: number;
  changedPct?: number;
  note: string;
};

const sharpLib = async () => (await import("sharp")).default;

/** Where an image layer's picture is actually drawn inside its box (object-fit contain / cover / fill / none). */
export function placed(l: Extract<LayerT, { kind: "image" }>, iw: number, ih: number) {
  let w = l.w, h = l.h;
  if (l.fit === "contain") {
    const s = Math.min(l.w / iw, l.h / ih);
    w = iw * s; h = ih * s;
  } else if (l.fit === "cover") {
    const s = Math.max(l.w / iw, l.h / ih);
    w = iw * s; h = ih * s;
  } else if (l.fit === "none") {
    w = iw; h = ih;
  }
  return { x: l.x + (l.w - w) * (l.focal.x / 100), y: l.y + (l.h - h) * (l.focal.y / 100), w, h };
}

/** Edge strength per pixel (the largest of the three channels' gradients), on an RGB(A) buffer. */
function edges(buf: Buffer, w: number, h: number, ch: number): Float32Array {
  const e = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      let m = 0;
      for (let c = 0; c < 3; c++) {
        const gx = buf[(i + 1) * ch + c] - buf[(i - 1) * ch + c];
        const gy = buf[(i + w) * ch + c] - buf[(i - w) * ch + c];
        m = Math.max(m, Math.abs(gx) + Math.abs(gy));
      }
      e[i] = m;
    }
  return e;
}

/** Pearson correlation of the two edge maps over the given pixels: 1 = the same drawing, whatever the colours. */
function edgeCorr(a: Float32Array, b: Float32Array, idx: number[]): number {
  if (idx.length < 50) return 1;
  let sa = 0, sb = 0;
  for (const i of idx) { sa += a[i]; sb += b[i]; }
  const ma = sa / idx.length, mb = sb / idx.length;
  let cov = 0, va = 0, vb = 0;
  for (const i of idx) {
    const da = a[i] - ma, db = b[i] - mb;
    cov += da * db; va += da * da; vb += db * db;
  }
  if (va < 1e-6 && vb < 1e-6) return 1; // both flat: nothing drawn, nothing redrawn
  if (va < 1e-6 || vb < 1e-6) return 0;
  return cov / Math.sqrt(va * vb);
}
/** Below this the edges of the product are no longer the photograph's: something was drawn over it or redrawn. */
const EDGE_SAME = 0.85;

type Stats = { verdict: PreserveReport["verdict"]; changedPct: number; meanDiff: number; p95Diff: number; worst: PreserveReport["worst"]; change: ChangeKind; edgeMatch: number; solid: number };

/**
 * Compare a reference (RGBA, w x h, the product as it should look, already softened) with the same box of
 * the final (RGB, softened, whole canvas) at x0,y0. Only the product's solid inside counts.
 */
function compareBox(ref: Buffer, finAll: Buffer, x0: number, y0: number, w: number, h: number, canvas: { w: number; h: number }): Stats {
  // The browser may place the product half a pixel away from our rounding: take the best of 3x3 offsets.
  const at = (ox: number, oy: number) => {
    const b = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) {
      const sy = Math.min(canvas.h - 1, Math.max(0, y0 + y + oy));
      for (let x = 0; x < w; x++) {
        const sx = Math.min(canvas.w - 1, Math.max(0, x0 + x + ox));
        finAll.copy(b, (y * w + x) * 3, (sy * canvas.w + sx) * 3, (sy * canvas.w + sx) * 3 + 3);
      }
    }
    return b;
  };
  let fin = at(0, 0), best = Infinity;
  for (const oy of [-1, 0, 1]) for (const ox of [-1, 0, 1]) {
    const c = at(ox, oy);
    let sum = 0;
    for (let i = 0; i < w * h; i += 7) if (ref[i * 4 + 3] >= 250) sum += Math.abs(ref[i * 4] - c[i * 3]) + Math.abs(ref[i * 4 + 1] - c[i * 3 + 1]) + Math.abs(ref[i * 4 + 2] - c[i * 3 + 2]);
    if (sum < best) { best = sum; fin = c; }
  }
  const T = 32;
  const diffs: number[] = [];
  const idx: number[] = [];
  const tiles = new Map<string, { n: number; c: number }>();
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      // Only the product's solid inside (its anti-aliased rim mixes with the new background by design).
      if (ref[i * 4 + 3] < 250 || ref[(i - 1) * 4 + 3] < 250 || ref[(i + 1) * 4 + 3] < 250 || ref[(i - w) * 4 + 3] < 250 || ref[(i + w) * 4 + 3] < 250) continue;
      const d = Math.hypot(ref[i * 4] - fin[i * 3], ref[i * 4 + 1] - fin[i * 3 + 1], ref[i * 4 + 2] - fin[i * 3 + 2]);
      diffs.push(d);
      idx.push(i);
      const k = `${Math.floor(x / T)},${Math.floor(y / T)}`;
      const t = tiles.get(k) ?? { n: 0, c: 0 };
      t.n++;
      if (d > 30) t.c++;
      tiles.set(k, t);
    }
  }
  if (diffs.length < 50) return { verdict: "cannot_verify", changedPct: 0, meanDiff: 0, p95Diff: 0, worst: [], change: "none", edgeMatch: 1, solid: diffs.length };
  const changed = diffs.filter((d) => d > 30).length / diffs.length;
  const sorted = [...diffs].sort((a, b) => a - b);
  const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
  const worst = [...tiles.entries()]
    .filter(([, t]) => t.n > 20 && t.c / t.n > 0.2)
    .sort((a, b) => b[1].c / b[1].n - a[1].c / a[1].n)
    .slice(0, 5)
    .map(([k, t]) => {
      const [tx, ty] = k.split(",").map(Number);
      return { x: x0 + tx * T, y: y0 + ty * T, w: T, h: T, changedPct: Math.round((t.c / t.n) * 100) };
    });
  // Resampling in two different engines alone gives ~1-2% of pixels over the threshold, spread thinly;
  // a real change (recolour, cover, redraw) is dense in some tiles or large overall.
  const dense = worst.some((t) => t.changedPct >= 50);
  const verdict = changed > 0.05 || mean > 12 || dense ? "changed" : changed > 0.02 || mean > 6 || worst.length ? "minor" : "unchanged";
  // Light/colour vs structure: the same edges in the same places means the drawing is the photograph's.
  const edgeMatch = edgeCorr(edges(ref, w, h, 4), edges(fin, w, h, 3), idx);
  const change: ChangeKind = verdict !== "changed" ? "none" : edgeMatch >= EDGE_SAME ? "light_colour" : "structural";
  return { verdict, changedPct: Math.round(changed * 1000) / 10, meanDiff: Math.round(mean * 10) / 10, p95Diff: Math.round(sorted[Math.floor(sorted.length * 0.95)]), worst, change, edgeMatch: Math.round(edgeMatch * 100) / 100, solid: diffs.length };
}

/** Softened RGBA of a picture, with its own (unsoftened) alpha kept: the reference side of a comparison. */
async function softRef(png: Buffer): Promise<Buffer> {
  const sharp = await sharpLib();
  const ref = await sharp(png).ensureAlpha().blur(1.2).raw().toBuffer();
  const alpha = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer();
  for (let i = 0; i < alpha.length; i++) ref[i * 4 + 3] = alpha[i];
  return ref;
}

const NOTES = {
  unchanged: "the product's pixels are as photographed",
  minor: "small differences (resampling, a soft shadow edge): look at the marked tiles",
  light_colour: "the product's light or colours differ from the photograph (its edges are where they were): something tints or lights it. Not for publishing until the owner approves.",
  structural: "the product looks different from the photograph: covered by another layer, redrawn or distorted. Not for publishing until the owner approves.",
};

/** Draws one protected layer alone, in place, on transparency (same transforms and mask as in the design). */
export type SoloRenderer = () => Promise<Buffer>;

export async function checkLayer(ws: string, finalPng: Buffer, l: Extract<LayerT, { kind: "image" }>, canvas: { w: number; h: number }, opts: { solo?: SoloRenderer; transformed?: boolean } = {}): Promise<PreserveReport> {
  const base = { layer: l.id, assetId: l.assetId, changedPct: 0, meanDiff: 0, p95Diff: 0, worst: [] as PreserveReport["worst"] };
  const src = getAsset(ws, l.assetId);
  if (!src) return { ...base, verdict: "cannot_verify", note: "the product picture is missing" };
  const sharp = await sharpLib();
  const source = await traceSource(ws, l.assetId);
  const transformed = opts.transformed || l.rotate % 360 !== 0 || l.flip !== "none" || l.scale !== 1 || l.fit === "cover";
  // Both sides softened a little: the browser and libvips resample with different filters, which alone
  // moves thin details (small type) by a pixel; a real change (recolour, cover, redraw) survives the blur.
  const finAll = await sharp(finalPng).removeAlpha().blur(1.2).raw().toBuffer();
  let ref: Buffer, x0: number, y0: number, w: number, h: number, method: "direct" | "replayed";
  let outside = false;
  if (transformed) {
    if (!opts.solo) return { ...base, verdict: "cannot_verify", note: "the product is turned, flipped, scaled or cropped by cover, and the layer could not be drawn alone to compare", method: "replayed", source };
    // The same engine draws the layer alone with the same transforms and mask: that is the reference.
    const solo = await opts.solo();
    const a = await sharp(solo).ensureAlpha().extractChannel(3).raw().toBuffer();
    let bx0 = canvas.w, by0 = canvas.h, bx1 = -1, by1 = -1;
    for (let y = 0; y < canvas.h; y++) for (let x = 0; x < canvas.w; x++) if (a[y * canvas.w + x] > 0) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
    if (bx1 < 0) return { ...base, verdict: "cannot_verify", note: "the product is not visible in the picture", method: "replayed", source };
    x0 = bx0; y0 = by0; w = bx1 - bx0 + 1; h = by1 - by0 + 1;
    ref = await softRef(await sharp(solo).extract({ left: x0, top: y0, width: w, height: h }).png().toBuffer());
    method = "replayed";
    const p = placed(l, src.meta.width, src.meta.height);
    outside = p.x < 0 || p.y < 0 || p.x + p.w > canvas.w || p.y + p.h > canvas.h;
  } else {
    const p = placed(l, src.meta.width, src.meta.height);
    x0 = Math.round(p.x); y0 = Math.round(p.y); w = Math.round(p.w); h = Math.round(p.h);
    if (x0 < 0 || y0 < 0 || x0 + w > canvas.w || y0 + h > canvas.h) return { ...base, verdict: "cannot_verify", note: "part of the product is outside the picture", method: "direct", source };
    ref = await softRef(await sharp(src.data).ensureAlpha().resize(w, h, { fit: "fill", kernel: "lanczos3" }).png().toBuffer());
    method = "direct";
  }
  const s = compareBox(ref, finAll, x0, y0, w, h, canvas);
  if (s.verdict === "cannot_verify") return { ...base, verdict: "cannot_verify", note: "the product has almost no solid pixels at this size", method, source };
  const note = (s.verdict === "changed" ? NOTES[s.change === "light_colour" ? "light_colour" : "structural"] : NOTES[s.verdict]) + (outside ? " (only the part inside the picture was checked)" : "");
  return { ...base, verdict: s.verdict, changedPct: s.changedPct, meanDiff: s.meanDiff, p95Diff: s.p95Diff, worst: s.worst, note, change: s.change, edgeMatch: s.edgeMatch, method, source };
}

/**
 * The product picture traced back to the photograph through its saved steps. The photograph is replayed
 * through every step except the light/colour and structural ones, then compared with the product picture:
 * what remains must be light/colour only (allowed when a light/colour step was declared). An AI step, or one that
 * cannot be replayed, is cannot_verify: no claim either way.
 */
export async function traceSource(ws: string, assetId: string): Promise<SourceReport> {
  const all = lineage(ws, assetId);
  const me = all[all.length - 1];
  if (!me) return { chain: [], verdict: "cannot_verify", note: "the product picture is missing" };
  // The main line: from this picture back through its first parent to the photograph.
  const byId = new Map(all.map((m) => [m.id, m]));
  const line: AssetMeta[] = [];
  for (let m: AssetMeta | undefined = me; m; m = m.parents.length ? byId.get(m.parents[0]) : undefined) line.unshift(m);
  const root = line[0];
  const steps = line.slice(1);
  const chain = steps.map((m) => ({ op: m.op?.name ?? m.origin, kind: stepKind(m) }));
  if (root.origin !== "upload" && root.origin !== "fixture") return { chain: [{ op: root.op?.name ?? root.origin, kind: stepKind(root) }, ...chain], verdict: "cannot_verify", note: root.origin === "generated" ? "an AI-made picture: there is no photograph to compare with" : "the picture's origin is not a photograph" };
  if (!steps.length) return { chain, verdict: "as_photographed", note: "the photograph itself, unedited" };
  const bad = chain.find((c) => c.kind === "ai" || c.kind === "unknown");
  if (bad) return { chain, verdict: "cannot_verify", note: bad.kind === "ai" ? `an AI step (${bad.op}) redrew the picture: it cannot be replayed from the photograph` : `the step "${bad.op}" cannot be replayed` };
  const sharp = await sharpLib();
  const { applyOp } = await import("./ops");
  let cur = getAsset(ws, root.id)?.data;
  if (!cur) return { chain, verdict: "cannot_verify", note: "the photograph is missing" };
  try {
    for (const m of steps) {
      const k = stepKind(m);
      // Not replayed: light/colour (the one thing allowed to differ) and structural steps (so they show).
      if (k === "light_colour" || k === "structural") continue;
      if (m.op!.name === "cutout") {
        const b = (m.op!.params as { box: { x: number; y: number; w: number; h: number } }).box;
        const own = getAsset(ws, m.id)!;
        // The cut-out's own shape (its alpha) on the replayed photograph, in the same box.
        const rgb: Buffer = await sharp(cur).removeAlpha().extract({ left: b.x, top: b.y, width: b.w, height: b.h }).png().toBuffer();
        cur = await sharp(rgb).joinChannel(await sharp(own.data).ensureAlpha().extractChannel(3).png().toBuffer()).png().toBuffer();
        continue;
      }
      cur = (await applyOp(cur, { op: m.op!.name, params: m.op!.params } as never, ws)) as Buffer;
    }
  } catch (e) {
    return { chain, verdict: "cannot_verify", note: `the steps could not be replayed: ${(e as Error).message}` };
  }
  const own = getAsset(ws, assetId)!;
  const meta = await sharp(cur).metadata();
  if (meta.width !== own.meta.width || meta.height !== own.meta.height) return { chain, verdict: "cannot_verify", note: `the replayed picture is ${meta.width}x${meta.height}, the product picture ${own.meta.width}x${own.meta.height}` };
  const w = own.meta.width, h = own.meta.height;
  const ref = await softRef(cur);
  const fin = await sharp(own.data).removeAlpha().blur(1.2).raw().toBuffer();
  const s = compareBox(ref, fin, 0, 0, w, h, { w, h });
  const declared = chain.some((c) => c.kind === "light_colour");
  if (s.verdict === "cannot_verify") return { chain, verdict: "cannot_verify", note: "the product has almost no solid pixels" };
  if (s.verdict !== "changed") return { chain, verdict: declared ? "light_colour_allowed" : "as_photographed", edgeMatch: s.edgeMatch, changedPct: s.changedPct, note: declared ? "only declared light/colour steps; the product's drawing is the photograph's" : "the product is the photograph (placed, cropped or cut out only)" };
  if (s.change === "light_colour")
    return declared
      ? { chain, verdict: "light_colour_allowed", edgeMatch: s.edgeMatch, changedPct: s.changedPct, note: `light/colour changed by declared steps (${chain.filter((c) => c.kind === "light_colour").map((c) => c.op).join(", ")}); the edges are the photograph's` }
      : { chain, verdict: "light_colour_undeclared", edgeMatch: s.edgeMatch, changedPct: s.changedPct, note: "the light or colours differ from the photograph and no step declares it" };
  return { chain, verdict: "structural", edgeMatch: s.edgeMatch, changedPct: s.changedPct, note: `the product's drawing differs from the photograph (edges match ${Math.round(s.edgeMatch * 100)}%)${chain.some((c) => c.kind === "structural") ? `: ${chain.filter((c) => c.kind === "structural").map((c) => c.op).join(", ")}` : ""}` };
}

/** A document with only the path to one layer: the layer drawn alone, inside the same groups, without its effects (shadows are not the product). */
function soloDoc(doc: LayerDocT, path: LayerT[]): LayerDocT {
  const build = (i: number): LayerT => {
    const l = path[i];
    if (i === path.length - 1) return { ...l, effects: [] } as LayerT;
    return { ...(l as Extract<LayerT, { kind: "group" }>), children: [build(i + 1)] } as LayerT;
  };
  return { ...doc, layers: [build(0)] };
}

/** Every protected image layer of a document, checked against the final picture. */
export async function checkDoc(ws: string, finalPng: Buffer, doc: LayerDocT): Promise<PreserveReport[]> {
  const out: PreserveReport[] = [];
  const walk = async (ls: LayerT[], dx: number, dy: number, path: LayerT[], groupMoved: boolean) => {
    for (const l of ls) {
      if (l.hidden) continue;
      if (l.kind === "group") await walk(l.children, dx + l.x, dy + l.y, [...path, l], groupMoved || l.rotate % 360 !== 0 || l.scale !== 1 || l.flip !== "none");
      else if (l.kind === "image" && l.protected) {
        const solo: SoloRenderer = async () => {
          const { compile } = await import("./layers");
          const { renderProbed } = await import("../studio/render");
          const d = soloDoc(doc, [...path, l]);
          const { html } = compile(ws, d, d.layers[0].id);
          return (await renderProbed<null>(html, doc.width, doc.height, "null", { transparent: true })).image;
        };
        out.push(await checkLayer(ws, finalPng, { ...l, x: l.x + dx, y: l.y + dy }, { w: doc.width, h: doc.height }, { solo, transformed: groupMoved }));
      }
    }
  };
  await walk(doc.layers, 0, 0, [], false);
  return out;
}

/** One line per protected product for the critic and the owner: what was checked and what it found. */
export function preservationText(rs: PreserveReport[]): string {
  return rs
    .map((r) => {
      const src = r.source ? ` · from the photograph: ${r.source.verdict.replace(/_/g, " ")}${r.source.chain.length ? ` (${r.source.chain.map((c) => c.op).join(" → ")})` : ""}` : "";
      const kind = r.change && r.change !== "none" ? ` · ${r.change.replace("_", "/")}` : "";
      return `- ${r.layer}: ${r.verdict}${kind}${r.verdict === "cannot_verify" ? "" : ` (${r.changedPct}% of its pixels, edges ${Math.round((r.edgeMatch ?? 1) * 100)}%)`}, checked ${r.method === "replayed" ? "with the same transforms replayed" : "directly"}${src}. ${r.note}`;
    })
    .join("\n");
}

/** The last product check of each rendered picture (by media id), for the critic that looks at it next. */
const lastCheck = new Map<string, string>();
export const rememberPreservation = (ws: string, mediaId: string, rs: PreserveReport[]) => {
  if (rs.length) lastCheck.set(`${ws}:${mediaId}`, preservationText(rs));
};
export const preservationFor = (ws: string, mediaId: string) => lastCheck.get(`${ws}:${mediaId}`);
