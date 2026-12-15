/**
 * 7D.4 product preservation. The real product (as photographed, cut out) goes into a design as a
 * protected layer: our engine may move, scale and light around it, never redraw it. After every
 * composition this check compares the product's own pixels in the final picture with the cut-out, pixel
 * by pixel, and says how much changed and where: recoloured, covered by another layer, or distorted.
 * An AI-made environment never touches the product: the original is laid back on top, then checked.
 */
import { getAsset } from "./assets";
import type { LayerDocT, LayerT } from "./layers";

export type PreserveReport = {
  layer: string;
  assetId: string;
  verdict: "unchanged" | "minor" | "changed" | "cannot_verify";
  changedPct: number; // share of the product's solid pixels that moved more than the threshold
  meanDiff: number; // mean colour distance (0-441)
  p95Diff: number;
  worst: { x: number; y: number; w: number; h: number; changedPct: number }[]; // tiles with the most change, in canvas px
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

export async function checkLayer(ws: string, finalPng: Buffer, l: Extract<LayerT, { kind: "image" }>, canvas: { w: number; h: number }): Promise<PreserveReport> {
  const base = { layer: l.id, assetId: l.assetId, changedPct: 0, meanDiff: 0, p95Diff: 0, worst: [] as PreserveReport["worst"] };
  if (l.rotate % 360 !== 0 || l.flip !== "none" || l.scale !== 1 || l.fit === "cover")
    return { ...base, verdict: "cannot_verify", note: "the product is turned, flipped, scaled or cropped by cover: the pixel check needs it upright and whole" };
  const src = getAsset(ws, l.assetId);
  if (!src) return { ...base, verdict: "cannot_verify", note: "the product picture is missing" };
  const sharp = await sharpLib();
  const p = placed(l, src.meta.width, src.meta.height);
  const x0 = Math.round(p.x), y0 = Math.round(p.y), w = Math.round(p.w), h = Math.round(p.h);
  if (x0 < 0 || y0 < 0 || x0 + w > canvas.w || y0 + h > canvas.h) return { ...base, verdict: "cannot_verify", note: "part of the product is outside the picture" };
  // Both sides softened a little: the browser and libvips resample with different filters, which alone
  // moves thin details (small type) by a pixel; a real change (recolour, cover, redraw) survives the blur.
  const refSized = await sharp(src.data).ensureAlpha().resize(w, h, { fit: "fill", kernel: "lanczos3" }).png().toBuffer();
  const ref = await sharp(refSized).blur(1.2).raw().toBuffer();
  const alpha = await sharp(refSized).extractChannel(3).raw().toBuffer();
  for (let i = 0; i < w * h; i++) ref[i * 4 + 3] = alpha[i];
  // The browser may place the product half a pixel away from our rounding: take the best of 3x3 offsets.
  const finAll = await sharp(finalPng).removeAlpha().blur(1.2).raw().toBuffer();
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
  const tiles = new Map<string, { n: number; c: number }>();
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      // Only the product's solid inside (its anti-aliased rim mixes with the new background by design).
      if (ref[i * 4 + 3] < 250 || ref[(i - 1) * 4 + 3] < 250 || ref[(i + 1) * 4 + 3] < 250 || ref[(i - w) * 4 + 3] < 250 || ref[(i + w) * 4 + 3] < 250) continue;
      const d = Math.hypot(ref[i * 4] - fin[i * 3], ref[i * 4 + 1] - fin[i * 3 + 1], ref[i * 4 + 2] - fin[i * 3 + 2]);
      diffs.push(d);
      const k = `${Math.floor(x / T)},${Math.floor(y / T)}`;
      const t = tiles.get(k) ?? { n: 0, c: 0 };
      t.n++;
      if (d > 30) t.c++;
      tiles.set(k, t);
    }
  }
  if (diffs.length < 50) return { ...base, verdict: "cannot_verify", note: "the product has almost no solid pixels at this size" };
  const changed = diffs.filter((d) => d > 30).length / diffs.length;
  diffs.sort((a, b) => a - b);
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
  const note =
    verdict === "unchanged"
      ? "the product's pixels are as photographed"
      : verdict === "minor"
        ? "small differences (resampling, a soft shadow edge): look at the marked tiles"
        : "the product looks different from the photograph: covered by another layer or recoloured. Not for publishing until the owner approves.";
  return { ...base, verdict, changedPct: Math.round(changed * 1000) / 10, meanDiff: Math.round(mean * 10) / 10, p95Diff: Math.round(diffs[Math.floor(diffs.length * 0.95)]), worst, note };
}

/** Every protected image layer of a document, checked against the final picture. */
export async function checkDoc(ws: string, finalPng: Buffer, doc: LayerDocT): Promise<PreserveReport[]> {
  const out: PreserveReport[] = [];
  const walk = async (ls: LayerT[], dx: number, dy: number) => {
    for (const l of ls) {
      if (l.kind === "group") await walk(l.children, dx + l.x, dy + l.y);
      else if (l.kind === "image" && l.protected && !l.hidden) out.push(await checkLayer(ws, finalPng, { ...l, x: l.x + dx, y: l.y + dy }, { w: doc.width, h: doc.height }));
    }
  };
  await walk(doc.layers, 0, 0);
  return out;
}
