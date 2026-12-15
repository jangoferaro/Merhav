/**
 * 7D.4 is this photo good enough to sell with? Free, local, about 100 ms. Measures what can be measured
 * (size, sharpness, exposure, colour cast, noise, tilt of the horizon is NOT measured) and says it in plain
 * words with what to do: fix locally, ask the owner for another photo, or plan an AI edit. The designer
 * still looks at the picture itself: this only catches the technical faults a model's eye misses.
 */
import { getAsset } from "./assets";

export type PhotoFinding = { check: string; verdict: "good" | "weak" | "bad"; detail: string; fix: "none" | "local" | "reshoot" | "ai_edit" };
export type PhotoReport = { width: number; height: number; usable: "yes" | "with_fixes" | "no"; findings: PhotoFinding[]; measures: Record<string, number> };

export async function inspectPhoto(ws: string, assetId: string, target: { w: number; h: number } = { w: 1080, h: 1350 }): Promise<PhotoReport | null> {
  const a = getAsset(ws, assetId);
  if (!a) return null;
  const sharp = (await import("sharp")).default;
  const meta = await sharp(a.data).metadata();
  const W = meta.width!, H = meta.height!;
  // Work on a 512 px copy: measures are relative and this keeps it fast.
  const k = Math.min(1, 512 / Math.max(W, H));
  const { data, info } = await sharp(a.data).removeAlpha().resize(Math.round(W * k), Math.round(H * k)).raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height, n = w * h;
  const L = new Float32Array(n);
  let sr = 0, sg = 0, sb = 0, clipHi = 0, clipLo = 0, sl = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 3], g = data[i * 3 + 1], b = data[i * 3 + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    L[i] = l; sl += l; sr += r; sg += g; sb += b;
    if (l > 250) clipHi++;
    if (l < 5) clipLo++;
  }
  const mean = sl / n;
  // Sharpness: variance of the Laplacian (higher = more fine detail). Noise: median absolute deviation of it in flat areas.
  const lap: number[] = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    lap.push(4 * L[i] - L[i - 1] - L[i + 1] - L[i - w] - L[i + w]);
  }
  const lm = lap.reduce((s, v) => s + v, 0) / lap.length;
  const sharpness = lap.reduce((s, v) => s + (v - lm) ** 2, 0) / lap.length;
  // Noise at the photo's own resolution (scaling down hides grain): Immerkær's estimate on a central crop.
  const cw = Math.min(W, 600), ch = Math.min(H, 600);
  const crop = await sharp(a.data).removeAlpha().extract({ left: Math.floor((W - cw) / 2), top: Math.floor((H - ch) / 2), width: cw, height: ch }).greyscale().raw().toBuffer();
  let acc = 0;
  for (let y = 1; y < ch - 1; y++) for (let x = 1; x < cw - 1; x++) {
    const p0 = (yy: number, xx: number) => crop[yy * cw + xx];
    acc += Math.abs(p0(y - 1, x - 1) - 2 * p0(y - 1, x) + p0(y - 1, x + 1) - 2 * p0(y, x - 1) + 4 * p0(y, x) - 2 * p0(y, x + 1) + p0(y + 1, x - 1) - 2 * p0(y + 1, x) + p0(y + 1, x + 1));
  }
  const noise = (Math.sqrt(Math.PI / 2) * acc) / (6 * (cw - 2) * (ch - 2));
  const avg = (sr + sg + sb) / 3 / n;
  const cast = { r: sr / n - avg, g: sg / n - avg, b: sb / n - avg };
  const castMax = Math.max(Math.abs(cast.r), Math.abs(cast.g), Math.abs(cast.b));
  const f: PhotoFinding[] = [];
  const scale = Math.max(target.w / W, target.h / H);
  f.push(scale > 1.5 ? { check: "size", verdict: "bad", detail: `${W}x${H}: it would be enlarged ${scale.toFixed(1)}x for ${target.w}x${target.h}, and will look soft`, fix: "reshoot" }
    : scale > 1.05 ? { check: "size", verdict: "weak", detail: `${W}x${H}: slightly enlarged (${scale.toFixed(2)}x)`, fix: "none" }
    : { check: "size", verdict: "good", detail: `${W}x${H}`, fix: "none" });
  f.push(sharpness < 40 ? { check: "sharpness", verdict: "bad", detail: "blurred or out of focus: sharpening will not bring the detail back", fix: "reshoot" }
    : sharpness < 120 ? { check: "sharpness", verdict: "weak", detail: "a little soft: mild sharpening helps", fix: "local" }
    : { check: "sharpness", verdict: "good", detail: "sharp", fix: "none" });
  const hiPct = (clipHi / n) * 100, loPct = (clipLo / n) * 100;
  f.push(mean < 70 || loPct > 12 ? { check: "exposure", verdict: mean < 45 ? "bad" : "weak", detail: `dark (average ${Math.round(mean)}/255, ${loPct.toFixed(0)}% pure black): fine if the mood is meant to be low-key`, fix: mean < 45 ? "reshoot" : "local" }
    : mean > 200 || hiPct > 8 ? { check: "exposure", verdict: hiPct > 20 ? "bad" : "weak", detail: `bright (average ${Math.round(mean)}/255, ${hiPct.toFixed(0)}% burnt white): burnt areas cannot be recovered`, fix: hiPct > 20 ? "reshoot" : "local" }
    : { check: "exposure", verdict: "good", detail: `balanced (average ${Math.round(mean)}/255)`, fix: "none" });
  const castName = cast.b > 0 && Math.abs(cast.b) === castMax ? "blue" : cast.r > 0 && Math.abs(cast.r) === castMax ? "red/orange" : cast.g > 0 && Math.abs(cast.g) === castMax ? "green" : cast.b < 0 ? "yellow" : "magenta";
  f.push(castMax > 18 ? { check: "colour", verdict: "weak", detail: `a ${castName} cast (${Math.round(castMax)} levels): check whether it is the light or the subject's own colour before correcting`, fix: "local" }
    : { check: "colour", verdict: "good", detail: "no strong cast", fix: "none" });
  f.push(noise > 6 ? { check: "noise", verdict: noise > 10 ? "bad" : "weak", detail: "grainy (low light): smoothing loses detail", fix: noise > 10 ? "reshoot" : "local" }
    : { check: "noise", verdict: "good", detail: "clean", fix: "none" });
  const bad = f.filter((x) => x.verdict === "bad").length, weak = f.filter((x) => x.verdict === "weak").length;
  return { width: W, height: H, usable: bad ? "no" : weak ? "with_fixes" : "yes", findings: f, measures: { sharpness: Math.round(sharpness), noise: Math.round(noise * 10) / 10, mean: Math.round(mean), clipHiPct: Math.round(hiPct * 10) / 10, clipLoPct: Math.round(loPct * 10) / 10, castMax: Math.round(castMax) } };
}
