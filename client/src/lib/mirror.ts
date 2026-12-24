/**
 * Some phones write the film the other way round than their camera showed it. Nobody should have to notice: a few small
 * stills are kept while filming, and held against the same moments of the file, as they are and as in a mirror.
 */
const W = 48, H = 64;
type Still = { at: number; px: Uint8ClampedArray };

function small(v: HTMLVideoElement) {
  const c = document.createElement("canvas");
  [c.width, c.height] = [W, H];
  const x = c.getContext("2d", { willReadFrequently: true });
  if (!x || !v.videoWidth) return null;
  x.drawImage(v, 0, 0, W, H);
  return x.getImageData(0, 0, W, H).data;
}

/** From the moment the recorder runs. Call what it returns to stop. */
export function keepStills(v: HTMLVideoElement | null) {
  const got: Still[] = [], began = performance.now();
  const id = window.setInterval(() => {
    const px = v && small(v);
    if (px) got.push({ at: (performance.now() - began) / 1000, px });
    if (got.length >= 5) window.clearInterval(id);
  }, 700);
  return () => (window.clearInterval(id), got);
}

const apart = (a: Uint8ClampedArray, b: Uint8ClampedArray, turned: boolean) => {
  let sum = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, j = (y * W + (turned ? W - 1 - x : x)) * 4;
      sum += Math.abs(a[i] - b[j]) + Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i + 2] - b[j + 2]);
    }
  return sum / (W * H * 3);
};
/** Only when it is plain: a picture that looks the same both ways, or one that could not be read, says nothing. */
export function isMirror(pairs: [Uint8ClampedArray, Uint8ClampedArray][]) {
  const mean = (turned: boolean) => pairs.reduce((n, [a, b]) => n + apart(a, b, turned), 0) / (pairs.length || 1);
  const same = mean(false), mirror = mean(true);
  return same - mirror > 2 && mirror < same * 0.7;
}

/** Never more than a few seconds, and never an error: then the file is taken as it is. */
export async function writtenMirrored(url: string, stills: Still[]): Promise<boolean> {
  const v = document.createElement("video");
  Object.assign(v, { muted: true, playsInline: true, preload: "auto" });
  const over = new Promise<false>((r) => window.setTimeout(() => r(false), 3000));
  const on = (what: string) => new Promise((r) => v.addEventListener(what, r, { once: true }));
  const look = async () => {
    const ready = on("loadeddata");
    v.src = url;
    v.load();
    await ready;
    const pairs: [Uint8ClampedArray, Uint8ClampedArray][] = [];
    for (const s of stills) {
      const there = on("seeked");
      v.currentTime = s.at;
      await there;
      const px = small(v);
      if (px) pairs.push([s.px, px]);
    }
    return isMirror(pairs);
  };
  try {
    return stills.length ? await Promise.race([look(), over]) : false;
  } catch {
    return false;
  } finally {
    v.removeAttribute("src");
    v.load();
  }
}
