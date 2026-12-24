/**
 * How far everything in a photograph is from whoever took it: a small picture in grey, light for near. With it the stage
 * moves its camera into a flat photograph, throws what is far out of focus and stands letters behind whoever is in front.
 * A small model (Depth Anything V2 Small, Apache-2.0) works it out here, at no cost; where it is not installed a photo is
 * simply flat.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ENV } from "../../env";

export const DEPTH_MODEL = { file: "depth-anything-v2-small-fp16.onnx", bytes: 49_642_442, sha256: "2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04", source: "huggingface.co/onnx-community/depth-anything-v2-small", revision: "4472b7362082ad9968fee890ca0f1e5aca36b93d", licence: "Apache-2.0" } as const;
const at = () => path.join(process.env.DEPTH_MODEL_DIR || path.join(ENV.dataDir, "models", "depth"), DEPTH_MODEL.file);

type Out = { data: Float32Array; dims: readonly number[] };
type Session = { inputNames: readonly string[]; run(feeds: Record<string, unknown>): Promise<Record<string, Out>>; release?: () => Promise<void> };
/** Installed beside the product, not with it (Dockerfile): it may not be there. */
type Ort = { InferenceSession: { create(file: string, o: Record<string, unknown>): Promise<Session> }; Tensor: new (t: string, d: Float32Array, dims: number[]) => unknown };
type Model = { ort: Ort; s: Session } | null;
let ready: Promise<Model> | null = null, queue: Promise<unknown> = Promise.resolve(), idle: NodeJS.Timeout | undefined;
async function model(): Promise<Model> {
  const f = at();
  if (!fs.existsSync(f) || fs.statSync(f).size !== DEPTH_MODEL.bytes) return null;
  const h = crypto.createHash("sha256").update(await fs.promises.readFile(f)).digest("hex");
  if (h !== DEPTH_MODEL.sha256) return console.warn("[reel] the depth model is not the pinned file: not used"), null;
  try {
    const mod = "onnxruntime-node", ort = (await import(/* @vite-ignore */ mod)) as unknown as Ort;
    return { ort, s: await ort.InferenceSession.create(f, { intraOpNumThreads: 4 }) };
  } catch (e) {
    return console.warn("[reel] depth:", (e as Error).message), null;
  }
}

/** A grey picture as large as the model sees, or null where there is no model. One at a time. */
export function depthOf(picture: Buffer): Promise<Buffer | null> {
  const job = queue.then(async () => {
    clearTimeout(idle);
    const m = await (ready ??= model());
    if (!m) return null;
    const sharp = (await import("sharp")).default, up = await sharp(picture).rotate().flatten({ background: "#888888" }).toColourspace("srgb").toBuffer({ resolveWithObject: true });
    const k = 700 / Math.max(up.info.width, up.info.height), w = Math.max(14, Math.round((up.info.width * k) / 14) * 14), h = Math.max(14, Math.round((up.info.height * k) / 14) * 14);
    const px = await sharp(up.data).resize(w, h, { fit: "fill" }).removeAlpha().raw().toBuffer(), d = new Float32Array(3 * w * h), mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
    for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) d[c * w * h + i] = (px[i * 3 + c] / 255 - mean[c]) / std[c];
    const o = Object.values(await m.s.run({ [m.s.inputNames[0]]: new m.ort.Tensor("float32", d, [1, 3, h, w]) }))[0], [oh, ow] = o.dims.slice(-2), v = o.data;
    const q = Float32Array.from(v).sort(), lo = q[Math.floor(q.length * 0.005)], hi = q[Math.floor(q.length * 0.995)], g = Buffer.alloc(ow * oh);
    for (let i = 0; i < g.length; i++) g[i] = Math.max(0, Math.min(255, ((v[i] - lo) / (hi - lo || 1)) * 255));
    // Not held while nobody films: it goes after two idle minutes.
    idle = setTimeout(() => ((ready = null), void m.s.release?.()), 120_000);
    idle.unref();
    return await sharp(g, { raw: { width: ow, height: oh, channels: 1 } }).png().toBuffer();
  });
  queue = job.catch(() => {});
  return job.catch((e) => (console.warn("[reel] depth:", (e as Error).message), null));
}
export const canDepth = () => fs.existsSync(at());
