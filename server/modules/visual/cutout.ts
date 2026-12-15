/**
 * 7D.4 separating an object from its background, locally, on the CPU.
 *
 * Two ways:
 * 1. key: for a product shot on a plain background (white sweep, coloured paper). The background colour
 *    is read from the edges and flooded inwards; no model, about 100 ms. It fails honestly on busy
 *    backgrounds (it says so and does not return a cut-out).
 * 2. model: an ONNX segmentation model (BiRefNet-lite by default) through onnxruntime-node. Nothing is
 *    loaded until the first cut-out; the model file must already be on disk and match its pinned hash
 *    (it is never downloaded by this code); one job at a time; refused when free memory is too low; the
 *    session is released after an idle minute. Until the runtime and the model are installed (that needs
 *    the owner's approval: size and licence in docs/agents-audit/7d4/background-removal-licenses.md) the
 *    answer is "awaiting install", never a fake cut-out.
 *
 * Every cut-out is graded on its edges. A mask with many unsure pixels along the edge (hair, glass,
 * smoke, a background the same colour as the object) is returned as "rough" with the reason: it is
 * never presented as exact.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ENV } from "../../env";
import { getAsset, putAsset, type AssetMeta } from "./assets";

const sharpLib = async () => (await import("sharp")).default;

export type SamQuality = { score: number; stability: number; boxFill: number; holesFilled?: number; reasons: string[]; perf: { loadMs: number; encodeMs: number; decodeMs: number; cpuMs: number; peakRssMb: number; cachedEmbedding: boolean } };
export type EdgeGrade = { grade: "clean" | "acceptable" | "rough" | "failed"; unsure: number; coverage: number; touchesEdge: boolean; reasons: string[] };
export type CutoutResult =
  | { status: "ok"; asset: AssetMeta; mask: AssetMeta; method: "key" | "model" | "shape" | "sam"; model?: string; ms: number; edges: EdgeGrade; quality?: SamQuality }
  | { status: "rough"; asset: AssetMeta; mask: AssetMeta; method: "key" | "model" | "shape" | "sam"; model?: string; ms: number; edges: EdgeGrade; quality?: SamQuality }
  | { status: "failed"; reason: string; ms: number; edges?: EdgeGrade }
  | { status: "awaiting_install"; need: string; sizeMb: number; licence: string };

/** Grade a soft mask (0-255, one channel). */
export function gradeMask(mask: Uint8Array, w: number, h: number): EdgeGrade {
  let fg = 0, unsure = 0, edge = 0;
  let touches = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = mask[y * w + x];
      if (v > 127) fg++;
      if (v > 25 && v < 230) unsure++;
      if (v > 127 && x + 1 < w && mask[y * w + x + 1] <= 127) edge++;
      if (v > 127 && y + 1 < h && mask[(y + 1) * w + x] <= 127) edge++;
      if (v > 127 && (x === 0 || y === 0 || x === w - 1 || y === h - 1)) touches = true;
    }
  }
  const coverage = fg / (w * h);
  // Unsure pixels per pixel of outline: a crisp object has a 1-3 px soft rim; hair/glass/smoke far more.
  const rim = edge ? unsure / edge : 0;
  const reasons: string[] = [];
  if (coverage < 0.01) reasons.push("almost nothing was found");
  if (coverage > 0.97) reasons.push("almost everything was kept: the background was not separated");
  if (rim > 6) reasons.push(`soft, uncertain edges (${rim.toFixed(1)} unsure px per edge px): hair, fur, glass, smoke or a background close to the object's colour`);
  if (touches) reasons.push("the object touches the picture's edge (it may be cut off)");
  const grade: EdgeGrade["grade"] = coverage < 0.01 || coverage > 0.97 ? "failed" : rim > 6 ? "rough" : rim > 3 || touches ? "acceptable" : "clean";
  return { grade, unsure: Math.round(rim * 10) / 10, coverage: Math.round(coverage * 1000) / 1000, touchesEdge: touches, reasons };
}

export async function finish(ws: string, srcId: string, rgb: Buffer, w: number, h: number, mask: Uint8Array, method: "key" | "model" | "shape" | "sam", t0: number, model?: string): Promise<CutoutResult> {
  const sharp = await sharpLib();
  const edges = gradeMask(mask, w, h);
  if (edges.grade === "failed") return { status: "failed", reason: edges.reasons.join("; "), ms: Math.round(performance.now() - t0), edges };
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = rgb[i * 3];
    rgba[i * 4 + 1] = rgb[i * 3 + 1];
    rgba[i * 4 + 2] = rgb[i * 3 + 2];
    rgba[i * 4 + 3] = mask[i];
  }
  // Trim to the object (keeps placement simple) and remember the box in the source.
  const full = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
  const trimmed = await sharp(full).trim({ threshold: 1 }).png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
  const box = { x: -(trimmed.info.trimOffsetLeft ?? 0), y: -(trimmed.info.trimOffsetTop ?? 0), w: trimmed.info.width, h: trimmed.info.height };
  const maskPng = await sharp(Buffer.from(mask), { raw: { width: w, height: h, channels: 1 } }).toColourspace("b-w").png().toBuffer();
  const op = { name: "cutout", params: { method, model: model ?? null, box } };
  const maskAsset = await putAsset(ws, maskPng, { origin: "cutout", parents: [srcId], op: { name: "cutout_mask", params: op.params }, note: `mask (${edges.grade})` });
  const asset = await putAsset(ws, trimmed.data, {
    origin: "cutout",
    parents: [srcId],
    op,
    protected: [{ x: 0, y: 0, w: box.w, h: box.h, label: "object as photographed" }],
    note: `cut-out, edges ${edges.grade}${edges.reasons.length ? ": " + edges.reasons.join("; ") : ""}`,
  });
  return { status: edges.grade === "rough" ? "rough" : "ok", asset, mask: maskAsset, method, model, ms: Math.round(performance.now() - t0), edges };
}

/** Plain-background separation: flood the background colour in from the edges. */
export async function keyCutout(ws: string, assetId: string, opts: { tolerance?: number; soft?: number } = {}): Promise<CutoutResult> {
  const t0 = performance.now();
  const src = getAsset(ws, assetId);
  if (!src) return { status: "failed", reason: "picture not found in this business", ms: 0 };
  const sharp = await sharpLib();
  const { data, info } = await sharp(src.data).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height;
  // Background colour = median of the border pixels; if the border itself is busy, refuse.
  const border: number[][] = [];
  for (let x = 0; x < w; x += 2) border.push([...data.subarray(x * 3, x * 3 + 3)], [...data.subarray(((h - 1) * w + x) * 3, ((h - 1) * w + x) * 3 + 3)]);
  for (let y = 0; y < h; y += 2) border.push([...data.subarray(y * w * 3, y * w * 3 + 3)], [...data.subarray((y * w + w - 1) * 3, (y * w + w - 1) * 3 + 3)]);
  const med = [0, 1, 2].map((c) => border.map((p) => p[c]).sort((a, b) => a - b)[Math.floor(border.length / 2)]);
  const dist = (i: number) => Math.hypot(data[i * 3] - med[0], data[i * 3 + 1] - med[1], data[i * 3 + 2] - med[2]);
  const spread = border.filter((p) => Math.hypot(p[0] - med[0], p[1] - med[1], p[2] - med[2]) > 40).length / border.length;
  if (spread > 0.25) return { status: "failed", reason: `the background is not plain (${Math.round(spread * 100)}% of the border differs): this needs the segmentation model`, ms: Math.round(performance.now() - t0) };
  const tol = opts.tolerance ?? 38, soft = opts.soft ?? 18;
  const bg = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const i = stack.pop()!;
    if (bg[i] || dist(i) > tol) continue;
    bg[i] = 1;
    const x = i % w, y = (i - x) / w;
    if (x > 0) stack.push(i - 1);
    if (x < w - 1) stack.push(i + 1);
    if (y > 0) stack.push(i - w);
    if (y < h - 1) stack.push(i + w);
  }
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = bg[i] ? 0 : 255;
  // Soften the rim by colour distance (anti-aliased edges keep their partial cover).
  for (let i = 0; i < w * h; i++) {
    if (!bg[i]) continue;
    const x = i % w;
    const nb = (x > 0 && !bg[i - 1]) || (x < w - 1 && !bg[i + 1]) || (i >= w && !bg[i - w]) || (i + w < w * h && !bg[i + w]);
    if (nb) mask[i] = Math.max(0, Math.min(255, Math.round(((dist(i) - (tol - soft)) / soft) * 255)));
  }
  return finish(ws, assetId, data, w, h, mask, "key", t0);
}

/**
 * Shape cut-out, free and general: the designer looks at the photo and says which simple shape holds the
 * object (a plate or pizza is an ellipse, a box or book a rectangle, a phone or card a rounded rectangle)
 * and where it is, in percent of the picture. The mask is drawn in code. It suits objects whose outline IS
 * that shape; anything irregular (a person, a plant, a bottle) needs the segmentation model.
 */
export const SHAPES = ["ellipse", "rect", "rounded"] as const;
export type ShapeSpec = { shape: (typeof SHAPES)[number]; box: { x: number; y: number; w: number; h: number }; feather?: number; radius?: number };
export async function shapeCutout(ws: string, assetId: string, spec: ShapeSpec): Promise<CutoutResult> {
  const t0 = performance.now();
  const src = getAsset(ws, assetId);
  if (!src) return { status: "failed", reason: "picture not found in this business", ms: 0 };
  const b = spec.box;
  if (![b.x, b.y, b.w, b.h].every((v) => Number.isFinite(v)) || b.w <= 2 || b.h <= 2 || b.w > 200 || b.h > 200) return { status: "failed", reason: "the box must be in percent of the picture (x, y, w, h)", ms: 0 };
  const sharp = await sharpLib();
  const { data, info } = await sharp(src.data).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height;
  const X = (b.x / 100) * w, Y = (b.y / 100) * h, W = (b.w / 100) * w, H = (b.h / 100) * h;
  const f = Math.max(0, Math.min(40, spec.feather ?? 1.5));
  const r = spec.shape === "rounded" ? Math.min(W, H) * Math.max(0, Math.min(0.5, (spec.radius ?? 12) / 100)) : 0;
  // Signed distance (px, negative inside) to the shape's outline, then a soft rim of f px.
  const sd = (px: number, py: number) => {
    if (spec.shape === "ellipse") {
      const cx = X + W / 2, cy = Y + H / 2, rx = W / 2, ry = H / 2;
      const k = Math.hypot((px - cx) / rx, (py - cy) / ry);
      return (k - 1) * Math.min(rx, ry);
    }
    const cx = X + W / 2, cy = Y + H / 2;
    const qx = Math.abs(px - cx) - (W / 2 - r), qy = Math.abs(py - cy) - (H / 2 - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = sd(x + 0.5, y + 0.5);
    mask[y * w + x] = f ? Math.round(255 * Math.max(0, Math.min(1, 0.5 - d / f))) : d <= 0 ? 255 : 0;
  }
  const res = await finish(ws, assetId, data, w, h, mask, "shape", t0);
  if (res.status === "ok" || res.status === "rough") {
    // A drawn shape is exact by construction: the grade speaks only of where the shape meets the frame.
    const touches = res.edges.touchesEdge;
    return { ...res, status: "ok", edges: { ...res.edges, grade: touches ? "acceptable" : "clean", reasons: touches ? ["the shape runs past the picture's edge: that side is cut straight; let it bleed off the canvas"] : [] } };
  }
  return res;
}

// ---- model path --------------------------------------------------------------------------------

export const MODELS = {
  "birefnet-lite": {
    file: "BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx",
    bytes: 224_005_088,
    sha256: process.env.BIREFNET_LITE_SHA256 ?? "", // pinned when the file is approved and fetched
    input: 1024,
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
    licence: "code MIT; weights MIT per the model card (to confirm); trained on DIS5K (research-only data terms: legal check pending)",
    memMb: 1500,
  },
} as const;
export type ModelName = keyof typeof MODELS;

type Session = { run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array; dims: number[] }>>; inputNames: string[]; release?: () => Promise<void> };
type Runtime = { InferenceSession: { create(file: string, o: Record<string, unknown>): Promise<Session> }; Tensor: new (t: string, d: Float32Array, dims: number[]) => unknown };

let runtimeLoader: () => Promise<Runtime | null> = async () => {
  try {
    const mod = "onnxruntime-node";
    return (await import(/* @vite-ignore */ mod)) as unknown as Runtime;
  } catch {
    return null;
  }
};
/** Tests swap the runtime for a fake one. */
export function setRuntimeLoader(f: () => Promise<Runtime | null>) {
  runtimeLoader = f;
  sessions.clear();
}

const sessions = new Map<string, { s: Promise<Session>; timer?: NodeJS.Timeout }>();
let busy: Promise<unknown> = Promise.resolve();
export const modelPath = (name: ModelName) => path.join(ENV.dataDir, "models", MODELS[name].file);

async function verifyFile(name: ModelName) {
  const m = MODELS[name];
  const f = modelPath(name);
  if (!fs.existsSync(f)) return `the model file is not installed (${m.file}, ${Math.round(m.bytes / 1e6)} MB)`;
  const st = fs.statSync(f);
  if (st.size !== m.bytes) return `the model file has the wrong size (${st.size} bytes, expected ${m.bytes}): not used`;
  if (!m.sha256) return "the model file's hash is not pinned yet: not used";
  const h = crypto.createHash("sha256");
  await new Promise<void>((ok, bad) => fs.createReadStream(f).on("data", (c) => h.update(c)).on("end", () => ok()).on("error", bad));
  if (h.digest("hex") !== m.sha256) return "the model file does not match its pinned hash: not used";
  return null;
}

async function session(name: ModelName, rt: Runtime) {
  let e = sessions.get(name);
  if (!e) {
    e = { s: rt.InferenceSession.create(modelPath(name), { executionProviders: ["cpu"], intraOpNumThreads: Math.max(1, Math.min(4, os.cpus().length - 1)), graphOptimizationLevel: "all" }) };
    e.s.catch(() => sessions.delete(name));
    sessions.set(name, e);
  }
  if (e.timer) clearTimeout(e.timer);
  e.timer = setTimeout(async () => {
    sessions.delete(name);
    (await e!.s.catch(() => null))?.release?.().catch(() => {});
  }, 60_000);
  e.timer.unref();
  return e.s;
}

export async function modelCutout(ws: string, assetId: string, name: ModelName = "birefnet-lite", opts: { skipVerify?: boolean } = {}): Promise<CutoutResult> {
  const m = MODELS[name];
  const rt = await runtimeLoader();
  if (!rt) return { status: "awaiting_install", need: "onnxruntime-node (MIT, CPU build ~48 MB on Linux) and the model file", sizeMb: Math.round(m.bytes / 1e6) + 48, licence: m.licence };
  if (!opts.skipVerify) {
    const bad = await verifyFile(name);
    if (bad) return { status: "awaiting_install", need: bad, sizeMb: Math.round(m.bytes / 1e6), licence: m.licence };
  }
  if (os.freemem() / 1e6 < m.memMb * 0.8) return { status: "failed", reason: `not enough free memory now (${Math.round(os.freemem() / 1e6)} MB free, ~${m.memMb} MB needed): try again later`, ms: 0 };
  const job = busy.then(async () => {
    const t0 = performance.now();
    const src = getAsset(ws, assetId);
    if (!src) return { status: "failed", reason: "picture not found in this business", ms: 0 } as CutoutResult;
    const sharp = await sharpLib();
    const { data: rgb, info } = await sharp(src.data).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const S = m.input;
    const small = await sharp(src.data).removeAlpha().resize(S, S, { fit: "fill" }).raw().toBuffer();
    const t = new Float32Array(3 * S * S);
    for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) t[c * S * S + i] = (small[i * 3 + c] / 255 - m.mean[c]) / m.std[c];
    const s = await session(name, rt);
    const out = await s.run({ [s.inputNames[0]]: new rt.Tensor("float32", t, [1, 3, S, S]) });
    const o = Object.values(out).at(-1)!;
    const prob = new Uint8Array(S * S);
    for (let i = 0; i < S * S; i++) {
      const v = o.data[i];
      const p = v < 0 || v > 1 ? 1 / (1 + Math.exp(-v)) : v; // logits or probabilities
      prob[i] = Math.round(p * 255);
    }
    const full = await sharp(Buffer.from(prob), { raw: { width: S, height: S, channels: 1 } }).resize(info.width, info.height, { fit: "fill", kernel: "lanczos3" }).extractChannel(0).raw().toBuffer();
    return finish(ws, assetId, rgb, info.width, info.height, new Uint8Array(full), "model", t0, name);
  });
  busy = job.catch(() => {});
  try {
    return await job;
  } catch (e) {
    return { status: "failed", reason: `the model failed: ${(e as Error).message.slice(0, 200)}`, ms: 0 };
  }
}

/**
 * Plain background first (free, fast). On a busy background: SAM 2.1 tiny when the designer gives the
 * object's box (and SAM is installed), else the older full-image model path (awaiting install).
 * SAM_DISABLED=1 turns the SAM path off (back to the previous behaviour) without touching anything else.
 */
export async function cutout(ws: string, assetId: string, opts: { box?: { x: number; y: number; w: number; h: number }; points?: { x: number; y: number; keep: boolean }[]; grow?: number; feather?: number } = {}): Promise<CutoutResult> {
  const k = await keyCutout(ws, assetId);
  if (k.status === "ok") return k;
  if (opts.box && process.env.SAM_DISABLED !== "1") {
    const { samCutout } = await import("./sam");
    const s = await samCutout(ws, assetId, { box: opts.box, points: opts.points, grow: opts.grow, feather: opts.feather });
    if (s.status !== "awaiting_install") return s;
  }
  const m = await modelCutout(ws, assetId);
  if (m.status === "awaiting_install" && k.status === "rough") return k;
  return m;
}
