/**
 * 7D.4 SAM 2.1 tiny (Meta, Apache-2.0 checkpoints; ONNX int8 export by onnx-community, pinned revision)
 * for separating an object from a busy background, locally on the CPU, at no cost per picture.
 *
 * - Loaded only on the first cut-out that needs it: never at server start, never on a GPU.
 * - One job at a time (queued), refused when free memory is low, released after an idle minute.
 * - The designer gives the object's box (in % of the picture) and may add keep/remove points to correct
 *   the mask; the picture's embedding is cached while the session lives, so a correction costs ~0.1 s.
 * - Every result reports the model's own score, a stability check, how much of the box it filled, and the
 *   edge grade. A weak result is returned as "rough" with the reasons: it is never presented as exact.
 * - The model files must already be on disk (SAM_MODEL_DIR) and match their pinned sizes and hashes:
 *   this code never downloads anything. Missing files or runtime answer "awaiting install".
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ENV } from "../../env";
import { getAsset } from "./assets";
import { finish, type CutoutResult, type SamQuality } from "./cutout";

export const SAM_MODEL = {
  name: "sam2.1-hiera-tiny (int8 ONNX)",
  source: "huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX",
  revision: "b9034919d2d898944252ac8984061e0efa48ed21",
  licence: "checkpoints and code Apache-2.0 (facebookresearch/sam2 README); ONNX export Apache-2.0 (model card)",
  files: {
    "vision_encoder_int8.onnx": { bytes: 440_423, sha256: "d848e08b747ba44ee59b31246988528d5ecc67d1e1c0a2f5c08395c86d92176f" },
    "vision_encoder_int8.onnx_data": { bytes: 52_573_088, sha256: "4359d45f8aafcbc69f945e714af7fb06b74b24c753b5af86b6a230ecd0e737bc" },
    "prompt_encoder_mask_decoder_int8.onnx": { bytes: 289_885, sha256: "e53727dc441a3c8716dd4a606d5bbf920e33e7545d1a6ff843c9fb804c7d19b6" },
    "prompt_encoder_mask_decoder_int8.onnx_data": { bytes: 8_662_016, sha256: "fdb3179a32388267a944a416c0f992c77a138b69a4bfd94f0bbf7089430d7489" },
  },
  input: 1024,
  mean: [0.485, 0.456, 0.406],
  std: [0.229, 0.224, 0.225],
  /** Peak resident memory measured for one job (encoder + decoder + a 1.5 MP photo): ~1.0 GB. */
  memMb: 1000,
} as const;

const dir = () => process.env.SAM_MODEL_DIR || path.join(ENV.dataDir, "models", "sam2.1-tiny-int8");

type Tensor = { data: Float32Array; dims: number[] };
type Session = { run(feeds: Record<string, unknown>): Promise<Record<string, Tensor>>; release?: () => Promise<void> };
type Runtime = { InferenceSession: { create(file: string, o: Record<string, unknown>): Promise<Session> }; Tensor: new (t: string, d: Float32Array | BigInt64Array, dims: number[]) => unknown };

let runtimeLoader: () => Promise<Runtime | null> = async () => {
  try {
    const mod = "onnxruntime-node";
    return (await import(/* @vite-ignore */ mod)) as unknown as Runtime;
  } catch {
    return null;
  }
};
/** Whether the runtime cut_out would use loads here (the studio status asks the same loader, never a second check). */
export const samRuntimeReady = async () => !!(await runtimeLoader());
/** Tests swap the runtime for a fake one. */
export const setSamRuntime = (f: () => Promise<Runtime | null>, o: { filesOk?: boolean } = {}) => {
  runtimeLoader = f;
  drop();
  verified = o.filesOk ? Promise.resolve(null) : null;
};

let verified: Promise<string | null> | null = null;
/** null when every file is present with its pinned size and hash; else why not. Checked once per process. */
export function samFilesProblem(opts: { skipHash?: boolean } = {}): Promise<string | null> {
  if (verified && !opts.skipHash) return verified;
  const p = (async () => {
    for (const [f, m] of Object.entries(SAM_MODEL.files)) {
      const file = path.join(dir(), f);
      if (!fs.existsSync(file)) return `the SAM model file ${f} is not installed`;
      if (fs.statSync(file).size !== m.bytes) return `the SAM model file ${f} has the wrong size: not used`;
      if (opts.skipHash) continue;
      const h = crypto.createHash("sha256");
      await new Promise<void>((ok, bad) => fs.createReadStream(file).on("data", (c) => h.update(c)).on("end", () => ok()).on("error", bad));
      if (h.digest("hex") !== m.sha256) return `the SAM model file ${f} does not match its pinned hash: not used`;
    }
    return null;
  })();
  if (!opts.skipHash) verified = p;
  return p;
}

type Loaded = { rt: Runtime; enc: Session; dec: Session; timer?: NodeJS.Timeout };
let state: Loaded | null = null;
let loading: Promise<Loaded> | null = null;
let cache: { key: string; emb: Record<string, Tensor> } | null = null;
let queue: Promise<unknown> = Promise.resolve();

function drop() {
  const s = state;
  state = null;
  loading = null;
  cache = null;
  if (s) {
    if (s.timer) clearTimeout(s.timer);
    void s.enc.release?.().catch(() => {});
    void s.dec.release?.().catch(() => {});
  }
}
/** For tests and for freeing memory on demand. */
export const releaseSam = drop;
export const samLoaded = () => !!state;

const threads = () => Math.max(1, Math.min(Number(process.env.SAM_THREADS) || 2, os.cpus().length - 1 || 1));

async function load(rt: Runtime) {
  if (state) return state;
  if (!loading) {
    loading = (async () => {
      const o = { executionProviders: ["cpu"], intraOpNumThreads: threads(), interOpNumThreads: 1, graphOptimizationLevel: "all" };
      const [enc, dec] = await Promise.all([rt.InferenceSession.create(path.join(dir(), "vision_encoder_int8.onnx"), o), rt.InferenceSession.create(path.join(dir(), "prompt_encoder_mask_decoder_int8.onnx"), o)]);
      const s: Loaded = { rt, enc, dec };
      state = s;
      return s;
    })();
    const l = loading;
    l.catch(() => (loading = null));
    return l;
  }
  return loading;
}

function idle() {
  if (!state) return;
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(drop, Number(process.env.SAM_IDLE_MS) || 60_000);
  state.timer.unref();
}

export type SamPrompt = {
  /** The object's box, in % of the picture (it may run a little past the edges). */
  box: { x: number; y: number; w: number; h: number };
  /** Corrections: keep:true = "this belongs to the object", keep:false = "this does not". In % of the picture. */
  points?: { x: number; y: number; keep: boolean }[];
  /** Grow (+) or shrink (-) the mask by whole pixels, after the model. */
  grow?: number;
  /** Soften the edge (px). */
  feather?: number;
  /** Fill small holes inside the object (default on). */
  fillHoles?: boolean;
};

const sigmoid = (v: number) => 1 / (1 + Math.exp(-v));

type Refused = Extract<CutoutResult, { status: "awaiting_install" | "failed" }>;
/** The runtime, or why this cannot be done here and now. */
async function runtime(b: SamPrompt["box"]): Promise<{ rt: Runtime } | { no: Refused }> {
  const rt = await runtimeLoader();
  const need = `onnxruntime-node (MIT, ~48 MB) and ${SAM_MODEL.name} (~62 MB)`;
  if (!rt) return { no: { status: "awaiting_install", need, sizeMb: 110, licence: SAM_MODEL.licence } };
  const bad = await samFilesProblem();
  if (bad) return { no: { status: "awaiting_install", need: bad, sizeMb: 62, licence: SAM_MODEL.licence } };
  if (![b.x, b.y, b.w, b.h].every(Number.isFinite) || b.w < 1 || b.h < 1 || b.w > 120 || b.h > 120) return { no: { status: "failed", reason: "the box must be in % of the picture (x, y, w, h)", ms: 0 } };
  const freeMb = os.freemem() / 1e6;
  if (!state && freeMb < SAM_MODEL.memMb * 0.9) return { no: { status: "failed", reason: `not enough free memory now (${Math.round(freeMb)} MB free, ~${SAM_MODEL.memMb} MB needed): try again later, or use a shape cut-out`, ms: 0 } };
  return { rt };
}

/** `logits`: over 0 is the object, under 0 is not, and near 0 the model does not know; mw x mh of them for the whole picture. */
export type SamOutline = { logits: Float32Array; mw: number; mh: number; score: number; stability: number };

/** The picture, the box and the points go in; the best of the model's candidate outlines comes out, as it drew it. */
async function read(rt: Runtime, picture: Buffer, key: string, p: Pick<SamPrompt, "box" | "points">): Promise<SamOutline & { wasLoaded: boolean; cached: boolean; tLoad: number; tEnc: number; tDec: number }> {
  const sharp = (await import("sharp")).default, S = SAM_MODEL.input, b = p.box;
  const wasLoaded = !!state;
  const st = (await load(rt))!;
  const tLoad = performance.now();
  let cached = true;
  if (cache?.key !== key) {
    cached = false;
    const px = await sharp(picture).removeAlpha().resize(S, S, { fit: "fill" }).raw().toBuffer();
    const t = new Float32Array(3 * S * S);
    for (let i = 0; i < S * S; i++) for (let c = 0; c < 3; c++) t[c * S * S + i] = (px[i * 3 + c] / 255 - SAM_MODEL.mean[c]) / SAM_MODEL.std[c];
    cache = { key, emb: await st.enc.run({ pixel_values: new rt.Tensor("float32", t, [1, 3, S, S]) }) };
  }
  const tEnc = performance.now();
  const sx = (S / 100), sy = (S / 100);
  const box = Float32Array.from([b.x * sx, b.y * sy, (b.x + b.w) * sx, (b.y + b.h) * sy].map((v) => Math.max(0, Math.min(S, v))));
  const pts = p.points ?? [];
  const out = await st.dec.run({
    input_boxes: new rt.Tensor("float32", box, [1, 1, 4]),
    input_points: new rt.Tensor("float32", Float32Array.from(pts.flatMap((q) => [q.x * sx, q.y * sy])), [1, 1, pts.length, 2]),
    input_labels: new rt.Tensor("int64", BigInt64Array.from(pts.map((q) => (q.keep ? 1n : 0n))), [1, 1, pts.length]),
    "image_embeddings.0": cache.emb["image_embeddings.0"],
    "image_embeddings.1": cache.emb["image_embeddings.1"],
    "image_embeddings.2": cache.emb["image_embeddings.2"],
  });
  const tDec = performance.now();
  // Pick among the model's candidate masks: its own score times stability (how little the mask moves
  // when the threshold moves): a mask that only exists at one exact threshold is not trusted.
  const pm = out.pred_masks, mh = pm.dims.at(-2)!, mw = pm.dims.at(-1)!, n = mh * mw, k = pm.dims.at(-3)!;
  const iou = Array.from(out.iou_scores.data);
  let best = 0, bestVal = -1, bestStab = 0;
  for (let m = 0; m < k; m++) {
    let hi = 0, lo = 0;
    for (let i = 0; i < n; i++) {
      const v = pm.data[m * n + i];
      if (v > 1) hi++;
      if (v > -1) lo++;
    }
    const stab = lo ? hi / lo : 0;
    const val = iou[m] * stab;
    if (val > bestVal) (bestVal = val), (best = m), (bestStab = stab);
  }
  return { logits: Float32Array.from(pm.data.subarray(best * n, (best + 1) * n)), mw, mh, score: iou[best], stability: bestStab, wasLoaded, cached, tLoad, tEnc, tDec };
}

/** The outline alone, for whoever makes an edge of it in another way (the site's designer: atelier/lift.ts). `key` names the picture, so that a correction of the same one is quick. */
export async function samOutline(picture: Buffer, key: string, p: Pick<SamPrompt, "box" | "points">): Promise<SamOutline | { why: string }> {
  const r = await runtime(p.box);
  if ("no" in r) return { why: r.no.status === "failed" ? r.no.reason : r.no.need };
  const job = queue.then(() => read(r.rt, picture, key, p).finally(idle));
  queue = job.catch(() => {});
  return job.catch((e) => ({ why: `the model failed: ${(e as Error).message.slice(0, 200)}` }));
}

export async function samCutout(ws: string, assetId: string, p: SamPrompt): Promise<CutoutResult> {
  const b = p.box, ready = await runtime(b);
  if ("no" in ready) return ready.no;
  const { rt } = ready;

  const job = queue.then(async (): Promise<CutoutResult> => {
    const t0 = performance.now();
    const c0 = process.cpuUsage();
    let peak = process.memoryUsage().rss;
    const iv = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 25);
    try {
      const src = getAsset(ws, assetId);
      if (!src) return { status: "failed", reason: "picture not found in this business", ms: 0 };
      const sharp = (await import("sharp")).default;
      const { data: rgb, info } = await sharp(src.data).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const W = info.width, H = info.height;
      const { logits: drawn, mw, mh, score, stability, wasLoaded, cached, tLoad, tEnc, tDec } = await read(rt, src.data, `${ws}/${assetId}`, p), n = mw * mh;
      // Up-sample the logits (not a hard mask) to the photo, then a soft edge of about 1 px.
      const logits = Buffer.alloc(n);
      for (let i = 0; i < n; i++) logits[i] = Math.max(0, Math.min(255, Math.round(128 + drawn[i] * 16)));
      const up = await sharp(logits, { raw: { width: mw, height: mh, channels: 1 } }).resize(W, H, { fit: "fill", kernel: "cubic" }).extractChannel(0).raw().toBuffer();
      let mask: Uint8Array = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++) mask[i] = Math.round(255 * sigmoid(((up[i] - 128) / 16) * 4));
      const holes = p.fillHoles === false ? 0 : fillHoles(mask, W, H);
      if (p.grow) mask = await morph(mask, W, H, Math.round(p.grow));
      if (p.feather) mask = new Uint8Array(await sharp(Buffer.from(mask), { raw: { width: W, height: H, channels: 1 } }).blur(Math.max(0.3, Math.min(40, p.feather))).extractChannel(0).raw().toBuffer());
      // How much of the box the mask fills, and whether it runs into the box's sides.
      const bx0 = Math.floor((b.x / 100) * W), by0 = Math.floor((b.y / 100) * H), bx1 = Math.ceil(((b.x + b.w) / 100) * W), by1 = Math.ceil(((b.y + b.h) / 100) * H);
      let inBox = 0, outBox = 0, side = 0, sideLen = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const on = mask[y * W + x] > 127;
        const inside = x >= bx0 && x < bx1 && y >= by0 && y < by1;
        if (on && inside) inBox++;
        if (on && !inside) outBox++;
        if (inside && (x === bx0 || x === bx1 - 1 || y === by0 || y === by1 - 1) && x > 0 && y > 0 && x < W - 1 && y < H - 1) {
          sideLen++;
          if (on) side++;
        }
      }
      const boxArea = Math.max(1, (Math.min(bx1, W) - Math.max(bx0, 0)) * (Math.min(by1, H) - Math.max(by0, 0)));
      const fill = inBox / boxArea;
      const reasons: string[] = [];
      if (score < 0.8) reasons.push(`the model is unsure of this object (score ${score.toFixed(2)})`);
      if (stability < 0.85) reasons.push(`the outline is unstable (${Math.round(stability * 100)}%): parts may be missing or extra`);
      if (fill < 0.15) reasons.push("the mask fills little of the box: the box may be too loose, or the wrong object was found");
      if (outBox > inBox * 0.05) reasons.push("part of the mask spills outside the box");
      let rim = 0;
      for (let x = 0; x < W; x++) rim += (mask[x] > 127 ? 1 : 0) + (mask[(H - 1) * W + x] > 127 ? 1 : 0);
      for (let y = 1; y < H - 1; y++) rim += (mask[y * W] > 127 ? 1 : 0) + (mask[y * W + W - 1] > 127 ? 1 : 0);
      if (rim / (2 * (W + H - 2)) > 0.4) reasons.push("the mask covers most of the picture's border: it probably took the background, not the object. Mark the object with a keep point or a tighter box");
      if (sideLen && side / sideLen > 0.2) reasons.push("the mask runs into the box's sides: the object may be larger than the box");
      clearInterval(iv);
      const c = process.cpuUsage(c0);
      const quality: SamQuality = {
        score: Math.round(score * 1000) / 1000,
        stability: Math.round(stability * 1000) / 1000,
        boxFill: Math.round(fill * 1000) / 1000,
        holesFilled: holes,
        reasons,
        perf: { loadMs: wasLoaded ? 0 : Math.round(tLoad - t0), encodeMs: Math.round(tEnc - tLoad), decodeMs: Math.round(tDec - tEnc), cpuMs: Math.round((c.user + c.system) / 1000), peakRssMb: Math.round(peak / 1e6), cachedEmbedding: cached },
      };
      const r = await finish(ws, assetId, rgb, W, H, mask, "sam", t0, SAM_MODEL.name);
      if (r.status !== "ok" && r.status !== "rough") return r.status === "failed" ? { ...r, reason: [r.reason, ...reasons].join("; ") } : r;
      const weak = reasons.length > 0;
      const status: "ok" | "rough" = weak || r.status === "rough" ? "rough" : "ok";
      return { ...r, status, quality, edges: { ...r.edges, reasons: [...r.edges.reasons, ...reasons] } };
    } finally {
      clearInterval(iv);
      idle();
    }
  });
  queue = job.catch(() => {});
  try {
    return await job;
  } catch (e) {
    return { status: "failed", reason: `SAM failed: ${(e as Error).message.slice(0, 200)}`, ms: 0 };
  }
}

/** Fill small enclosed holes (speckles inside the object) in place; holes larger than 0.5% of the object stay (a mug handle). Returns how many were filled. */
export function fillHoles(m: Uint8Array, W: number, H: number): number {
  const seen = new Uint8Array(W * H);
  let fg = 0;
  for (let i = 0; i < W * H; i++) if (m[i] > 127) fg++;
  const max = Math.max(16, fg * 0.005);
  const stack: number[] = [];
  let filled = 0;
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || m[s] > 127) continue;
    const comp: number[] = [];
    let border = false;
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      comp.push(i);
      const x = i % W, y = (i / W) | 0;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) border = true;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
        if (j >= 0 && !seen[j] && m[j] <= 127) { seen[j] = 1; stack.push(j); }
      }
    }
    if (!border && comp.length <= max) {
      for (const i of comp) m[i] = 255;
      filled++;
    }
  }
  return filled;
}

/** Grow (r > 0) or shrink (r < 0) a mask by r pixels (square neighbourhood, two passes). */
async function morph(m: Uint8Array, W: number, H: number, r: number): Promise<Uint8Array> {
  const R = Math.min(30, Math.abs(r));
  if (!R) return m;
  const pick = r > 0 ? Math.max : Math.min;
  const tmp = new Uint8Array(W * H), out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = m[y * W + x];
    for (let d = -R; d <= R; d++) { const xx = x + d; if (xx >= 0 && xx < W) v = pick(v, m[y * W + xx]); }
    tmp[y * W + x] = v;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = tmp[y * W + x];
    for (let d = -R; d <= R; d++) { const yy = y + d; if (yy >= 0 && yy < H) v = pick(v, tmp[yy * W + x]); }
    out[y * W + x] = v;
  }
  return out;
}
