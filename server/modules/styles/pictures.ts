/**
 * The pictures of a film in a style. A thing is taken out of its photograph by the model that does it for the pages
 * (atelier/lift.ts); a person by one made for people, that keeps every hair (MODNet, Apache-2.0). Both run here and cost
 * nothing. Where neither is installed, or it did not work out, the photograph stays whole: every style can stand that.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ENV } from "../../env";
import { canLift, liftOut } from "../atelier/lift";

export const PERSON_MODEL = { file: "modnet.onnx", bytes: 25_888_640, sha256: "07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9", source: "huggingface.co/Xenova/modnet", revision: "fa2fa546052fba4c08921230a26cc69a333fca12", licence: "Apache-2.0" } as const;
const at = () => path.join(process.env.PERSON_MODEL_DIR || path.join(ENV.dataDir, "models", "person"), PERSON_MODEL.file);
type Box = [number, number, number, number];
/** Their picture point by point, and which part of the photograph it is. */
type Someone = { rgba: Buffer; w: number; h: number; part: Box };
type Out = { data: Float32Array; dims: readonly number[] };
type Session = { run(feeds: Record<string, unknown>): Promise<Record<string, Out>>; release?: () => Promise<void> };
type Ort = { InferenceSession: { create(file: string, o: Record<string, unknown>): Promise<Session> }; Tensor: new (t: string, d: Float32Array, dims: number[]) => unknown };
/** The person without what was behind them, or null where the model is not. Somebody small in a wide picture is looked at from near: hands get lost otherwise. */
async function person(picture: Buffer, box: Box | null): Promise<Someone | null> {
  const f = at();
  if (!fs.existsSync(f) || fs.statSync(f).size !== PERSON_MODEL.bytes || crypto.createHash("sha256").update(await fs.promises.readFile(f)).digest("hex") !== PERSON_MODEL.sha256) return null;
  const mod = "onnxruntime-node", ort = (await import(/* @vite-ignore */ mod)) as unknown as Ort, sharp = (await import("sharp")).default;
  let from = await sharp(picture).rotate().removeAlpha().toBuffer(), part: Box = [0, 0, 1, 1];
  if (box) {
    const m = await sharp(from).metadata(), W = m.width!, H = m.height!, side = (at: number, size: number, all: number) => { const a = Math.max(0, Math.floor((at - size * 0.22) * all)), b = Math.min(all, Math.ceil((at + size * 1.22) * all)); return [a, Math.max(1, b - a)]; };
    const [left, width] = side(box[0], box[2], W), [top, height] = side(box[1], box[3], H);
    if (width > 64 && height > 64) (part = [left / W, top / H, width / W, height / H]), (from = await sharp(from).extract({ left, top, width, height }).toBuffer());
  }
  const { data: rgb, info } = await sharp(from).toColourspace("srgb").resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  const k = 640 / Math.min(info.width, info.height), w = Math.max(32, Math.round((info.width * k) / 32) * 32), h = Math.max(32, Math.round((info.height * k) / 32) * 32), raw = { width: info.width, height: info.height, channels: 3 as const };
  const px = await sharp(rgb, { raw }).resize(w, h, { fit: "fill" }).raw().toBuffer(), d = new Float32Array(3 * w * h);
  for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) d[c * w * h + i] = px[i * 3 + c] / 127.5 - 1;
  const s = await ort.InferenceSession.create(f, { intraOpNumThreads: 4 });
  try {
    const o = Object.values(await s.run({ input: new ort.Tensor("float32", d, [1, 3, h, w]) }))[0], g = Buffer.alloc(w * h);
    for (let i = 0; i < g.length; i++) g[i] = Math.max(0, Math.min(255, Math.round(o.data[i] * 255)));
    const a = await sharp(g, { raw: { width: w, height: h, channels: 1 } }).resize(info.width, info.height, { fit: "fill", kernel: "cubic" }).toColourspace("b-w").raw().toBuffer(), out = Buffer.alloc(info.width * info.height * 4);
    for (let i = 0; i < a.length; i++) (out[i * 4] = rgb[i * 3]), (out[i * 4 + 1] = rgb[i * 3 + 1]), (out[i * 4 + 2] = rgb[i * 3 + 2]), (out[i * 4 + 3] = a[i]);
    return { rgba: out, w: info.width, h: info.height, part };
  } finally {
    await s.release?.();
  }
}

/** The one keeps every hair but takes along what the person leans on, the other sees where they end but roughly: only what both of them see stays, a little beyond the outline of the second. */
async function both(p: Someone, c: { webp: Buffer; at: Box }) {
  const sharp = (await import("sharp")).default, k = 400 / Math.max(p.w, p.h), w = Math.round(p.w * k), h = Math.round(p.h * k), [l, t, bw, bh] = [((c.at[0] - p.part[0]) / p.part[2]) * w, ((c.at[1] - p.part[1]) / p.part[3]) * h, (c.at[2] / p.part[2]) * w, (c.at[3] / p.part[3]) * h].map(Math.round);
  const a = await sharp(c.webp).ensureAlpha().extractChannel(3).resize(Math.max(1, bw), Math.max(1, bh), { fit: "fill" }).raw().toBuffer(), m = Buffer.alloc(w * h);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (y + t >= 0 && y + t < h && x + l >= 0 && x + l < w) m[(y + t) * w + x + l] = a[y * bw + x] > 60 ? 255 : 0;
  const wide = await sharp(m, { raw: { width: w, height: h, channels: 1 } }).blur(4).linear(5, 0).resize(p.w, p.h, { fit: "fill" }).toColourspace("b-w").raw().toBuffer();
  let had = 0, left = 0;
  for (let i = 0; i < wide.length; i++) (had += p.rgba[i * 4 + 3]), (left += Math.min(p.rgba[i * 4 + 3], wide[i]));
  // They do not speak of the same person.
  if (left < had * 0.6) return;
  for (let i = 0; i < wide.length; i++) p.rgba[i * 4 + 3] = Math.min(p.rgba[i * 4 + 3], wide[i]);
}

/** Only the thing itself: specks that came along are gone, and so is the empty room around it. Null when hardly anything is left. */
export async function tidy(cut: Buffer): Promise<Buffer | null> {
  const sharp = (await import("sharp")).default, { data, info } = await sharp(cut).ensureAlpha().raw().toBuffer({ resolveWithObject: true }), { width: W, height: H } = info, n = 160, k = n / Math.max(W, H), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const a = await sharp(data, { raw: info }).extractChannel(3).resize(w, h, { fit: "fill" }).raw().toBuffer(), of = new Int32Array(w * h), size = [0];
  for (let i = 0; i < w * h; i++) {
    if (a[i] < 40 || of[i]) continue;
    const id = size.push(0) - 1, way = [i];
    of[i] = id;
    while (way.length) {
      const j = way.pop()!, x = j % w;
      size[id]++;
      for (const q of [x ? j - 1 : -1, x < w - 1 ? j + 1 : -1, j - w, j + w]) if (q >= 0 && q < w * h && a[q] >= 40 && !of[q]) (of[q] = id), way.push(q);
    }
  }
  const large = Math.max(...size), keep = (i: number) => of[i] && size[of[i]] >= large * 0.06;
  if (large < w * h * 0.02) return null;
  let [l, t, r, b] = [w, h, -1, -1];
  for (let i = 0; i < w * h; i++) if (keep(i)) { const x = i % w, y = (i / w) | 0; (l = Math.min(l, x)), (r = Math.max(r, x)), (t = Math.min(t, y)), (b = Math.max(b, y)); }
  // Soft edges reach a little further than what is counted here.
  const near = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let dy = -2; dy <= 2 && !near[y * w + x]; dy++) for (let dx = -2; dx <= 2; dx++) if (y + dy >= 0 && y + dy < h && x + dx >= 0 && x + dx < w && keep((y + dy) * w + x + dx)) { near[y * w + x] = 1; break; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!near[Math.min(h - 1, (y * k) | 0) * w + Math.min(w - 1, (x * k) | 0)]) data[(y * W + x) * 4 + 3] = 0;
  const L = Math.max(0, Math.floor((l - 1) / k)), T = Math.max(0, Math.floor((t - 1) / k)), R = Math.min(W, Math.ceil((r + 2) / k)), B = Math.min(H, Math.ceil((b + 2) / k));
  return await sharp(data, { raw: info }).extract({ left: L, top: T, width: R - L, height: B - T }).webp({ quality: 90, alphaQuality: 94 }).toBuffer();
}

/** Taken out of its background, or null: then the photograph stays as it is. `box`: where it stands in it, each from 0 to 1. */
export async function cutOut(picture: Buffer, key: string, o: { person: boolean; box: [number, number, number, number] | null }): Promise<Buffer | null> {
  try {
    const it = o.person ? await person(picture, o.box) : null;
    // Nobody said where a thing is in it: it is a picture of a place, and a guess would cut a hole in it.
    const c = o.box && (await canLift()) ? await liftOut(picture, key, { box: o.box }, 1500) : null;
    if (it) {
      if (c?.ok && c.at) await both(it, { webp: c.webp, at: c.at });
      return await tidy(await (await import("sharp")).default(it.rgba, { raw: { width: it.w, height: it.h, channels: 4 } }).png({ compressionLevel: 2 }).toBuffer());
    }
    if (!c) return null;
    if (!c.ok || (c.doubt ?? 0) > 0.3) return console.log(`[style] left whole: ${c.ok ? "its outline was guessed" : c.why}`), null;
    return await tidy(c.webp);
  } catch (e) {
    console.warn("[style] cut:", (e as Error).message);
    return null;
  }
}
