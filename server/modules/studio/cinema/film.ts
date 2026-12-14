/**
 * The cinema renderer (studio phase 6C): a scene that lives in a page (a 2D plate drawn by the
 * scene, then the WebGL compositor in browser/water.js) is played frame by frame, by frame number
 * and never by the clock, and encoded to an mp4. WebGL2 runs on the CPU (SwiftShader) in the same
 * headless Chromium the studio already uses: no GPU, no outside service.
 *
 * A scene is a script that defines `window.scene = { seconds, setup(ctx), frame(t) }`; `frame(t)`
 * draws the plate (and, on `octx`, an overlay kept clear of the water's effects) for time t and returns the compositor's settings for that moment.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
export const W = 1080;
export const H = 1920;
export const FPS = 30;

/** A font as an @font-face rule (the file is in the page, nothing is fetched). */
export function font(family: string, pkg: string, file: string, weight: number, range?: string) {
  const dir = path.dirname(require.resolve(`${pkg}/package.json`));
  const data = fs.readFileSync(path.join(dir, "files", file)).toString("base64");
  return `@font-face{font-family:"${family}";font-weight:${weight};src:url(data:font/woff2;base64,${data}) format("woff2");${range ? `unicode-range:${range};` : ""}}`;
}

export function page(o: { css: string; scene: string; fonts: string[] }) {
  const water = fs.readFileSync(path.join(here, "browser/water.js"), "utf8");
  return `<!doctype html><html><head><meta charset="utf-8"><style>${o.css}html,body{margin:0;background:#000}canvas{display:block}</style></head>
<body><canvas id="out" width="${W}" height="${H}"></canvas>
<script>${water}</script><script>${o.scene}</script>
<script>
window.ready = (async () => {
  for (const f of ${JSON.stringify(o.fonts)}) await document.fonts.load(f, "אבגדהוזחטיכךלמםנןסעפףצץקרשת 0123456789.,·");
  await document.fonts.ready;
  const plate = document.createElement("canvas"); plate.width = ${W}; plate.height = ${H};
  const ctx = plate.getContext("2d");
  const over = document.createElement("canvas"); over.width = ${W}; over.height = ${H};
  const octx = over.getContext("2d");
  const water = new Cinema.Water(document.getElementById("out"), plate, over);
  await scene.setup(ctx, water, octx);
  window.frameAt = (t) => { octx.clearRect(0, 0, ${W}, ${H}); const s = scene.frame(t); water.draw({ ...s, t }); return true; };
  return scene.seconds;
})();
</script></body></html>`;
}

async function browser() {
  const { chromium } = await import("playwright-core");
  return chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--font-render-hinting=none", "--enable-unsafe-swiftshader"] });
}

/** Renders the stills at the given seconds (PNG), for a contact sheet or a critic. */
export async function stills(html: string, times: number[], scale = 0.5): Promise<Buffer[]> {
  const b = await browser();
  try {
    const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: scale });
    await p.setContent(html, { waitUntil: "load" });
    await p.evaluate("window.ready");
    const out: Buffer[] = [];
    for (const t of times) {
      await p.evaluate(`frameAt(${t})`);
      out.push(await p.locator("#out").screenshot({ type: "png" }));
    }
    return out;
  } finally {
    await b.close();
  }
}

/** Plays the scene frame by frame into a silent mp4. Returns its length in seconds. */
export async function film(html: string, outFile: string, o: { onFrame?: (f: number, n: number) => void } = {}): Promise<number> {
  const b = await browser();
  const { ffmpegPath } = await import("../video");
  try {
    const p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    await p.setContent(html, { waitUntil: "load" });
    const seconds = (await p.evaluate("window.ready")) as number;
    const n = Math.round(seconds * FPS);
    const ff = spawn(ffmpegPath(), ["-y", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "17", "-preset", "medium", "-movflags", "+faststart", outFile], { stdio: ["pipe", "ignore", "pipe"] });
    let err = "";
    ff.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
    const done = new Promise<void>((res, rej) => ff.on("close", (c) => (c === 0 ? res() : rej(new Error(`ffmpeg ${c}: ${err.slice(-300)}`)))));
    for (let f = 0; f < n; f++) {
      const url = (await p.evaluate(`(frameAt(${f / FPS}), document.getElementById("out").toDataURL("image/jpeg", 0.93))`)) as string;
      const buf = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
      o.onFrame?.(f, n);
    }
    ff.stdin.end();
    await done;
    return seconds;
  } finally {
    await b.close();
  }
}
