import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { Browser } from "playwright-core";

/**
 * Renders HTML to PNG in headless Chromium: real text shaping, right-to-left, line wrapping and
 * CSS layout, which plain SVG renderers get wrong for Hebrew. One browser, reused, closed when
 * idle; renders run one at a time.
 */
const require = createRequire(import.meta.url);
let browser: Promise<Browser> | null = null;
let idleTimer: NodeJS.Timeout | null = null;
let chain: Promise<unknown> = Promise.resolve();

async function getBrowser() {
  if (!browser) {
    const { chromium } = await import("playwright-core");
    browser = chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || undefined,
      args: ["--no-sandbox", "--font-render-hinting=none"],
    });
    // A failed launch must not stick: the next render tries again.
    browser.catch(() => (browser = null));
  }
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    const b = browser;
    browser = null;
    (await b)?.close().catch(() => {});
  }, 120_000);
  idleTimer.unref();
  return browser;
}

export function renderPng(html: string, width: number, height: number, opts: { transparent?: boolean } = {}): Promise<Buffer> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    const page = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    try {
      // Everything the page needs is inside it (fonts and photos as data: addresses): nothing else
      // loads, so a business's text can never make the renderer reach out.
      await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      return await page.screenshot({ type: "png", omitBackground: !!opts.transparent, clip: { x: 0, y: 0, width, height } });
    } finally {
      await page.close();
    }
  });
  chain = job.catch(() => {});
  return job;
}

/**
 * A designed page whose CSS animations are the film: each frame is the page with every animation
 * stopped at that moment (exact timing, no dropped frames), piped to ffmpeg as H.264.
 */
export function renderAnimation(html: string, width: number, height: number, seconds: number, outFile: string, fps = 30): Promise<void> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    const page = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    const { spawn } = await import("node:child_process");
    const { ffmpegPath } = await import("./video");
    const ff = spawn(ffmpegPath(), ["-y", "-f", "image2pipe", "-framerate", String(fps), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "19", "-movflags", "+faststart", outFile], { stdio: ["pipe", "ignore", "pipe"] });
    let err = "";
    ff.stderr.on("data", (d) => (err = (err + d).slice(-3000)));
    const done = new Promise<void>((resolve, reject) => {
      ff.on("error", reject);
      ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed (${code}): ${err.split("\n").slice(-4).join(" ")}`))));
    });
    try {
      await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      // A page may need a last measure once its fonts are in (fitting a word to the frame).
      await page.evaluate(() => (window as unknown as { __ready?: () => unknown }).__ready?.());
      for (let f = 0; f < Math.round(seconds * fps); f++) {
        await page.evaluate((t) => {
          for (const a of document.getAnimations()) {
            a.pause();
            a.currentTime = t;
          }
        }, (f / fps) * 1000);
        const shot = await page.screenshot({ type: "jpeg", quality: 92, clip: { x: 0, y: 0, width, height } });
        if (!ff.stdin.write(shot)) await new Promise((r) => ff.stdin.once("drain", r));
      }
      ff.stdin.end();
      await done;
    } catch (e) {
      ff.kill("SIGKILL");
      throw e;
    } finally {
      await page.close();
    }
  });
  chain = job.catch(() => {});
  return job;
}

/** Still frames of an animated page at the given seconds, for a critic to look at (JPEG). */
export function renderFrames(html: string, width: number, height: number, times: number[], scale = 0.5): Promise<Buffer[]> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    const page = await b.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
    try {
      await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => (window as unknown as { __ready?: () => unknown }).__ready?.());
      const out: Buffer[] = [];
      for (const t of times) {
        await page.evaluate((ms) => {
          for (const a of document.getAnimations()) {
            a.pause();
            a.currentTime = ms;
          }
        }, t * 1000);
        out.push(await page.screenshot({ type: "jpeg", quality: 82, clip: { x: 0, y: 0, width, height } }));
      }
      return out;
    } finally {
      await page.close();
    }
  });
  chain = job.catch(() => {});
  return job;
}

// ---- Fonts, embedded so the page needs no network ------------------------------

const fontCache = new Map<string, string>();
function fontData(pkg: string, file: string) {
  const key = `${pkg}/${file}`;
  if (!fontCache.has(key)) {
    const dir = path.dirname(require.resolve(`${pkg}/package.json`));
    fontCache.set(key, fs.readFileSync(path.join(dir, "files", file)).toString("base64"));
  }
  return fontCache.get(key)!;
}

const face = (family: string, weight: number, pkg: string, file: string, range?: string) =>
  `@font-face{font-family:"${family}";font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${fontData(pkg, file)}) format("woff2");${range ? `unicode-range:${range};` : ""}}`;

/** @font-face rules for the market: Heebo for Hebrew; Manrope (headings) + Inter for Italian. */
export function fontCss(market: "he" | "it") {
  if (market === "he") {
    return [400, 700, 800]
      .flatMap((w) => [
        face("Body", w, "@fontsource/heebo", `heebo-hebrew-${w}-normal.woff2`, "U+0590-05FF,U+20AA,U+25CC,U+FB1D-FB4F"),
        face("Body", w, "@fontsource/heebo", `heebo-latin-${w}-normal.woff2`),
        face("Display", w, "@fontsource/heebo", `heebo-hebrew-${w}-normal.woff2`, "U+0590-05FF,U+20AA,U+25CC,U+FB1D-FB4F"),
        face("Display", w, "@fontsource/heebo", `heebo-latin-${w}-normal.woff2`),
      ])
      .join("");
  }
  return [
    ...[700, 800].map((w) => face("Display", w, "@fontsource/manrope", `manrope-latin-${w}-normal.woff2`)),
    ...[400, 600].map((w) => face("Body", w, "@fontsource/inter", `inter-latin-${w}-normal.woff2`)),
  ].join("");
}
