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
      // Playwright's own handlers would keep a server that was asked to stop running for as long as a browser is open.
      handleSIGTERM: false,
      handleSIGINT: false,
      handleSIGHUP: false,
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

/** Work that needs the browser itself (the delivery check opens a real page in it): in the same queue as the renders, and never holding it for longer than `ms`. */
export function withBrowser<T>(work: (b: Browser) => Promise<T>, ms: number): Promise<T> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("browser: took too long")), ms)));
    try {
      return await Promise.race([work(b), late]);
    } finally {
      clearTimeout(timer);
    }
  });
  chain = job.catch(() => {});
  return job;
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
 * Round 3 (CREATIVE_FREEDOM only): the same render as renderPng, plus what the page measured about itself
 * (window.__probe: templates.ts keepScript, the text layers' boxes and a price swap's fit). renderPng is unchanged.
 */
export function renderPngProbe(html: string, width: number, height: number): Promise<{ png: Buffer; probe: unknown }> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    const page = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    try {
      await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      await page.evaluate(() => (window as unknown as { __keep?: Promise<unknown> }).__keep);
      const png = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width, height } });
      const probe = await page.evaluate(() => (window as unknown as { __probe?: unknown }).__probe ?? null);
      return { png, probe };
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

// ---- Frame-numbered films (the vector kit) ---------------------------------------------------

/** A marked part of a frame (`data-ad`): its box (solid parts only, no shadows), the box of its letters, its words, how visible it is, and whether its font is the one asked for. */
export type Mark = { role: string; text: string; box: Box; ink: Box | null; opacity: number; font: boolean };
export type Box = { x0: number; x1: number; y0: number; y1: number };

// Runs in the page as plain source (a bundler would add helpers the page does not have).
const PLACE_AND_MEASURE = `async (markup, measure) => {
  const main = document.querySelector("main");
  main.innerHTML = markup;
  await document.fonts.ready;
  if (!measure) return [];
  const box = (r) => ({ x0: r.left, x1: r.right, y0: r.top, y1: r.bottom });
  const out = [];
  for (const el of main.querySelectorAll("[data-ad]")) {
    let a = 1;
    for (let e = el; e && e !== main; e = e.parentElement) { const o = e.getAttribute && e.getAttribute("opacity"); if (o !== null && o !== undefined) a *= Number(o); }
    const texts = [...el.querySelectorAll("text")];
    // The solid parts only: shadows and parts drawn invisible do not cover anything.
    let solid = null;
    {
      for (const s of el.querySelectorAll("rect,ellipse,circle,path")) {
        if ((s.getAttribute("fill") || "").includes("shadow")) continue;
        let o = 1;
        for (let e = s; e && e !== el; e = e.parentElement) { const v = e.getAttribute("opacity"); if (v !== null) o *= Number(v); }
        if (o < 0.05) continue;
        const r = s.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        solid = solid ? { x0: Math.min(solid.x0, r.left), x1: Math.max(solid.x1, r.right), y0: Math.min(solid.y0, r.top), y1: Math.max(solid.y1, r.bottom) } : box(r);
      }
    }
    let ink = null;
    for (const t of texts) { const r = t.getBoundingClientRect(); ink = ink ? { x0: Math.min(ink.x0, r.left), x1: Math.max(ink.x1, r.right), y0: Math.min(ink.y0, r.top), y1: Math.max(ink.y1, r.bottom) } : box(r); }
    const font = texts.every((t) => { const fam = (t.getAttribute("font-family") || "").split(",")[0].trim(); const w = t.getAttribute("font-weight") || "400"; return document.fonts.check(w + " 40px " + JSON.stringify(fam), t.textContent || ""); });
    out.push({ role: el.dataset.ad, text: texts.map((t) => t.textContent).join(" ").trim(), box: solid ?? box(el.getBoundingClientRect()), ink, opacity: +a.toFixed(3), font });
  }
  return out;
}`;

const framePage = (head: string) => `<!doctype html><meta charset="utf-8"><style>${head}body{margin:0;overflow:hidden}svg{display:block}</style><main></main>`;

/**
 * A film drawn frame by frame from a function of the frame number (an SVG per frame), piped to
 * ffmpeg as H.264, in the same one-at-a-time queue as every render. With `measure`, the marked parts
 * of every frame are returned too, for the frame check.
 */
export function renderFrameFilm(o: { frame: (f: number) => string; width: number; height: number; count: number; outFile: string; fps?: number; head?: string; measure?: boolean }): Promise<Mark[][]> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    const page = await b.newPage({ viewport: { width: o.width, height: o.height }, deviceScaleFactor: 1 });
    const { spawn } = await import("node:child_process");
    const { ffmpegPath } = await import("./video");
    const ff = spawn(ffmpegPath(), ["-y", "-f", "image2pipe", "-framerate", String(o.fps ?? 30), "-c:v", "png", "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-movflags", "+faststart", o.outFile], { stdio: ["pipe", "ignore", "pipe"] });
    let err = "";
    ff.stderr.on("data", (d) => (err = (err + d).slice(-3000)));
    const done = new Promise<void>((resolve, reject) => {
      ff.on("error", reject);
      ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed (${code}): ${err.split("\n").slice(-4).join(" ")}`))));
    });
    try {
      await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent(framePage(o.head ?? ""), { waitUntil: "load" });
      const marks: Mark[][] = [];
      for (let f = 0; f < o.count; f++) {
        marks.push((await page.evaluate(`(${PLACE_AND_MEASURE})(${JSON.stringify(o.frame(f))}, ${!!o.measure})`)) as Mark[]);
        const shot = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: o.width, height: o.height } });
        if (!ff.stdin.write(shot)) await new Promise((r) => ff.stdin.once("drain", r));
      }
      ff.stdin.end();
      await done;
      return marks;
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

/** Still frames (JPEG) of a frame-numbered film, with the marked parts of each, for a critic or a check. */
export function renderFrameStills(o: { frame: (f: number) => string; width: number; height: number; frames: number[]; head?: string; scale?: number; png?: boolean }): Promise<{ images: Buffer[]; marks: Mark[][] }> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    const page = await b.newPage({ viewport: { width: o.width, height: o.height }, deviceScaleFactor: o.scale ?? 0.5 });
    try {
      await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent(framePage(o.head ?? ""), { waitUntil: "load" });
      const images: Buffer[] = [];
      const marks: Mark[][] = [];
      for (const f of o.frames) {
        marks.push((await page.evaluate(`(${PLACE_AND_MEASURE})(${JSON.stringify(o.frame(f))}, true)`)) as Mark[]);
        images.push(await page.screenshot(o.png ? { type: "png", clip: { x: 0, y: 0, width: o.width, height: o.height } } : { type: "jpeg", quality: 85, clip: { x: 0, y: 0, width: o.width, height: o.height } }));
      }
      return { images, marks };
    } finally {
      await page.close();
    }
  });
  chain = job.catch(() => {});
  return job;
}

type Stage = Window & { ready?: number; broke?: string; D?: number; FPS?: number; draw?: (t: number) => void; spilled?: () => string[] };
/** A page that draws any moment it is asked for (`draw(t)`, modules/styles/stage): open and ready. */
async function openStage(b: Browser, html: string, scale = 1) {
  const page = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: scale });
  await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
  await page.setContent(html, { waitUntil: "load" });
  await page.waitForFunction(() => (window as Stage).ready || (window as Stage).broke, undefined, { timeout: 30_000 });
  const s = await page.evaluate(() => { const w = window as Stage; return { broke: w.broke ?? "", seconds: w.D ?? 0, fps: w.FPS ?? 30, spilled: w.spilled?.() ?? [] }; });
  if (s.broke) throw new Error(`stage: ${s.broke}`);
  return { page, ...s, shot: async (t: number) => (await page.evaluate((x) => (window as Stage).draw!(x), t), page.screenshot({ type: "jpeg", quality: 93, clip: { x: 0, y: 0, width: 1080, height: 1920 } })) };
}
/** The whole of it as a video, 30 pictures a second; a few pages side by side draw it, so nobody waits long behind it. */
export function renderStage(html: string, outFile: string): Promise<{ seconds: number; spilled: string[] }> {
  return withBrowser(async (b) => {
    const { spawn } = await import("node:child_process"), { ffmpegPath } = await import("./video"), first = await openStage(b, html), pages = [first];
    try {
      for (let i = 1; i < 3; i++) pages.push(await openStage(b, html));
      const n = Math.round(first.seconds * first.fps), shots = new Map<number, Promise<Buffer>>();
      const ff = spawn(ffmpegPath(), ["-y", "-f", "image2pipe", "-framerate", String(first.fps), "-c:v", "mjpeg", "-i", "-", "-vf", "fps=30,scale=in_range=pc:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "fast", "-crf", "19", "-maxrate", "12M", "-bufsize", "24M", "-movflags", "+faststart", outFile], { stdio: ["pipe", "ignore", "pipe"] });
      let err = "";
      ff.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
      ff.stdin.on("error", () => {});
      const done = new Promise<void>((yes, no) => (ff.on("error", no), ff.on("close", (c) => (c === 0 ? yes() : no(new Error(`ffmpeg failed (${c}): ${err.split("\n").slice(-4).join(" ")}`))))));
      done.catch(() => {});
      try {
        const lane = pages.map(() => Promise.resolve() as Promise<unknown>);
        const ask = (f: number) => { const l = f % pages.length, s = lane[l].then(() => pages[l].shot(f / first.fps)); s.catch(() => {}); lane[l] = s.catch(() => {}); shots.set(f, s); };
        for (let f = 0; f < n; f++) {
          for (let k = f; k < Math.min(n, f + 2 * pages.length); k++) if (!shots.has(k)) ask(k);
          const s = await shots.get(f)!;
          shots.delete(f);
          if (!ff.stdin.write(s)) await Promise.race([new Promise((r) => ff.stdin.once("drain", r)), done]);
        }
        ff.stdin.end();
        await done;
      } catch (e) {
        ff.kill("SIGKILL");
        throw e;
      }
      return { seconds: n / first.fps, spilled: first.spilled };
    } finally {
      await Promise.all(pages.map((p) => p.page.close().catch(() => {})));
    }
  }, 240_000);
}
export function stageStills(html: string, at: number[], scale = 0.5): Promise<{ seconds: number; spilled: string[]; images: Buffer[] }> {
  return withBrowser(async (b) => {
    const s = await openStage(b, html, scale), images: Buffer[] = [];
    try {
      for (const k of at) images.push(await s.shot(k * (s.seconds - 0.04)));
      return { seconds: s.seconds, spilled: s.spilled, images };
    } finally {
      await s.page.close();
    }
  }, 120_000);
}

/** Every run of text on a designed page (a post, a slide): its words, its box, its font, and whether a box cuts it. */
export type TextRun = { text: string; box: Box; family: string; font: boolean; clipped: boolean };
const MEASURE_TEXT = `() => {
  const out = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = n.textContent.trim();
    const el = n.parentElement;
    if (!text || !el || el.closest("script,style")) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue;
    const g = document.createRange(); g.selectNodeContents(n);
    const r = g.getBoundingClientRect();
    if (!r.width) continue;
    const family = cs.fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "");
    let clipped = false;
    for (let e = el; e && e !== document.body; e = e.parentElement) { const s = getComputedStyle(e); if (s.overflow !== "visible") { const b = e.getBoundingClientRect(); if (r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1) clipped = true; } }
    out.push({ text, box: { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }, family, font: document.fonts.check(cs.fontWeight + " 40px " + JSON.stringify(family), text), clipped });
  }
  return out;
}`;

/** The text runs of a designed page and a picture of it, in the render queue. */
export function measureText(html: string, width: number, height: number): Promise<{ runs: TextRun[]; image: Buffer }> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    const page = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 0.5 });
    try {
      await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const runs = (await page.evaluate(`(${MEASURE_TEXT})()`)) as TextRun[];
      return { runs, image: await page.screenshot({ type: "jpeg", quality: 85, clip: { x: 0, y: 0, width, height } }) };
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

const WORD_WIDTHS = `async (family, weight, words) => {
  await document.fonts.load(weight + " 100px " + JSON.stringify(family), words.join(" ") || "א");
  await document.fonts.ready;
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "4000"); svg.setAttribute("height", "200");
  document.querySelector("main").replaceChildren(svg);
  const out = [];
  for (const w of words) {
    const t = document.createElementNS(ns, "text");
    t.setAttribute("x", "0"); t.setAttribute("y", "150"); t.setAttribute("font-family", family); t.setAttribute("font-size", "100"); t.setAttribute("font-weight", String(weight));
    t.setAttribute("direction", "rtl"); t.setAttribute("unicode-bidi", "embed");
    t.textContent = w;
    svg.appendChild(t);
    out.push(t.getComputedTextLength());
  }
  // The line box the frame check measures (ascent above the baseline, whole height), at 100 px.
  const probe = svg.lastChild;
  const r = probe ? probe.getBoundingClientRect() : null;
  const s = svg.getBoundingClientRect();
  return { widths: out, loaded: document.fonts.check(weight + " 100px " + JSON.stringify(family), words.join(" ") || "א"), asc: r ? 150 - (r.top - s.top) : 100, box: r ? r.height : 140 };
}`;

/**
 * The width of each string at 100 px in a font of the page's head (the same SVG text the films draw),
 * so copy can be set to fit before a frame is drawn. In the render queue.
 */
export function measureWords(head: string, family: string, weight: number, words: string[]): Promise<{ widths: number[]; loaded: boolean; asc: number; box: number }> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    const page = await b.newPage({ viewport: { width: 400, height: 200 }, deviceScaleFactor: 1 });
    try {
      await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent(framePage(head), { waitUntil: "load" });
      return (await page.evaluate(`(${WORD_WIDTHS})(${JSON.stringify(family)}, ${Number(weight)}, ${JSON.stringify(words)})`)) as { widths: number[]; loaded: boolean; asc: number; box: number };
    } finally {
      await page.close();
    }
  });
  chain = job.catch(() => {});
  return job;
}

// ---- 7D.2: a designed page inspected as the viewer sees it -------------------------------------

/**
 * T5 readability: `eff` is the type size the viewer really gets, in page px: the computed font size times every
 * transform on the way to the page (CSS transform and scale of the element and all its ancestors, CSS zoom; for
 * SVG text the screen matrix, which also holds the viewBox). The smaller singular value of the matrix is used, so
 * a squeeze in one direction counts. `xh` is the letters' own body height as a share of the font size, measured in
 * the font drawn ("x" for Latin, "ה" for Hebrew). `lead` is the line height as a share of the font size (null for
 * "normal"); `lines` the lines the text takes. `wght` is the weight actually drawn (a variable wght axis wins).
 */
export type Readable = { eff?: number; xh?: number | null; lead?: number | null; lines?: number; wght?: number; trole?: string };
export type InspectRun = TextRun & Readable & { color: string; size: number; weight: number; dir: string; contrast: number | null; el: number; inLogo: boolean; blend: boolean; visualLtr: string; flat: Box; ink?: Box; inArt: boolean; layer?: string; host?: Box | null };
export type InspectImg = { box: Box; natural: { w: number; h: number }; scale: number; role: string };
/** T22: `rows` are the same characters grouped by line by vertical overlap (not by the centre), so a price set in two
 *  sizes on one baseline ("420" large, "₪" small) is one row, while two lines of one paragraph are two. */
export type BidiBlock = { layer: string; logical: string; lines: string[]; rows?: string[] };
export type Inspection = { runs: InspectRun[]; images: InspectImg[]; logo: Box | null; image: Buffer; bidi?: BidiBlock[] };

const INSPECT = `() => {
  const out = [], els = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = n.textContent.trim();
    const el = n.parentElement;
    if (!text || !el || el.closest("script,style")) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue;
    const g = document.createRange(); g.selectNodeContents(n);
    const r = g.getBoundingClientRect();
    if (!r.width) continue;
    const family = cs.fontFamily.split(",")[0].trim().replace(/^["']|["']$/g, "");
    let clipped = false;
    for (let e = el; e && e !== document.body; e = e.parentElement) { const s = getComputedStyle(e); if (s.overflow !== "visible") { const b = e.getBoundingClientRect(); if (r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1) clipped = true; } }
    let k = els.indexOf(el); if (k < 0) { els.push(el); k = els.length - 1; }
    // The characters as the eye reads them on screen, left to right (to catch bidi faults like 13:00–09:00).
    const chars = []; const t0 = n.textContent;
    for (let i = 0; i < t0.length; i++) { const cr = document.createRange(); cr.setStart(n, i); cr.setEnd(n, i + 1); const b = cr.getBoundingClientRect(); if (b.width) chars.push([b.left, t0[i]]); }
    const visualLtr = chars.sort((a, b) => a[0] - b[0]).map((c) => c[1]).join("");
    // T5: the effective size after every transform (see Readable).
    const smin = (m) => { const p = m.a * m.a + m.b * m.b + m.c * m.c + m.d * m.d, det = Math.abs(m.a * m.d - m.b * m.c); return Math.sqrt(Math.max(0, (p - Math.sqrt(Math.max(0, p * p - 4 * det * det))) / 2)); };
    let eff = parseFloat(cs.fontSize);
    if (el instanceof SVGGraphicsElement && el.getScreenCTM()) eff = eff * smin(el.getScreenCTM());
    else { let M = new DOMMatrix(); let z = 1; for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.transform && s.transform !== "none") M = new DOMMatrix(s.transform).multiply(M); if (s.scale && s.scale !== "none") { const v = s.scale.split(" ").map(Number); M = new DOMMatrix().scale(v[0], v.length > 1 ? v[1] : v[0]).multiply(M); } const zz = Number(s.zoom); if (zz && zz !== 1) z *= zz; } eff = eff * smin(M) * z; }
    let xh = null; try { const cv0 = document.createElement("canvas").getContext("2d"); cv0.font = cs.fontStyle + " " + cs.fontWeight + " 100px " + cs.fontFamily; const ref = /[\u0590-\u05FF]/.test(text) ? "\u05D4" : "x"; const a0 = cv0.measureText(ref).actualBoundingBoxAscent; if (isFinite(a0) && a0 > 0) xh = Math.round(a0) / 100; } catch (e) {}
    const lh = parseFloat(cs.lineHeight); const lead = isFinite(lh) && parseFloat(cs.fontSize) > 0 ? Math.round((lh / parseFloat(cs.fontSize)) * 100) / 100 : null;
    const vs = (cs.fontVariationSettings || "").match(/["']wght["']\\s+([\\d.]+)/); const wght = vs ? Number(vs[1]) : Number(cs.fontWeight) || 400;
    let lines = 0, bot = -1e9; for (const c of [...g.getClientRects()].filter((c) => c.height > 0).sort((a, b) => a.top - b.top)) { if (c.top >= bot - 2) { lines++; bot = c.bottom; } else bot = Math.max(bot, c.bottom); }
    out.push({ eff: Math.round(eff * 100) / 100, xh, lead, lines: Math.max(1, lines), wght, text, box: { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }, family, font: document.fonts.check(cs.fontWeight + " 40px " + JSON.stringify(family), text), clipped, color: cs.color, size: el instanceof SVGElement ? r.height / 1.25 : parseFloat(cs.fontSize), weight: Number(cs.fontWeight) || 400, dir: cs.direction, contrast: null, el: k, visualLtr, inLogo: !!el.closest("[data-role=logo]"), inArt: !!el.closest("[data-role=art]"), trole: (el.closest("[data-text-role]") || { dataset: {} }).dataset.textRole || "", layer: (el.closest("[data-layer]") || { dataset: {} }).dataset.layer || "", host: (() => { const h = el.closest("[data-layer]"); if (!h || h.dataset.kind !== "text") return null; const b = h.getBoundingClientRect(); return { x0: b.left, x1: b.right, y0: b.top, y1: b.bottom }; })(), blend: (() => { for (let e = el; e; e = e.parentElement) { if (getComputedStyle(e).mixBlendMode !== "normal") return true; } return false; })() });
  }
  // 7D.5 bidi: each text block's characters as they stand on screen, line by line, left to right, beside
  // its logical text, so a Latin word or a price that the eye sees broken ("4,MP") is caught.
  const groups = new Map(); const w3 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w3.nextNode(); n; n = w3.nextNode()) {
    const el = n.parentElement; if (!el || el.closest("script,style") || !n.textContent.trim()) continue;
    let host = el.closest("[data-layer]");
    if (!host) { host = el; while (host.parentElement && host.parentElement !== document.body && getComputedStyle(host).display.startsWith("inline")) host = host.parentElement; }
    let g = groups.get(host); if (!g) { g = { layer: (host.dataset && host.dataset.layer) || "", logical: host.innerText || host.textContent || "", chars: [] }; groups.set(host, g); }
    const t0 = n.textContent;
    for (let i = 0; i < t0.length; i++) { const cr = document.createRange(); cr.setStart(n, i); cr.setEnd(n, i + 1); const b = cr.getBoundingClientRect(); if (b.width) g.chars.push([b.left, (b.top + b.bottom) / 2, b.height, t0[i]]); }
  }
  const bidi = [...groups.values()].map((g) => { const cs = g.chars.sort((a, b) => a[1] - b[1]); const lines = []; let cur = null; for (const c of cs) { if (!cur || c[1] - cur.y > c[2] * 0.5) { cur = { y: c[1], c: [] }; lines.push(cur); } cur.c.push(c); } const rows = []; for (const c of [...g.chars].sort((a, b) => (a[1] - a[2] / 2) - (b[1] - b[2] / 2))) { const t = c[1] - c[2] / 2, b = c[1] + c[2] / 2; const r = rows.find((x) => Math.min(x.b, b) - Math.max(x.t, t) > 0.6 * Math.min(x.b - x.t, b - t)); if (r) { r.c.push(c); r.t = Math.min(r.t, t); r.b = Math.max(r.b, b); } else rows.push({ t, b, c: [c] }); } return { layer: g.layer, logical: g.logical, lines: lines.map((l) => l.c.sort((a, b) => a[0] - b[0]).map((c) => c[3]).join("")), rows: rows.sort((a, b) => a.t - b.t).map((r) => r.c.sort((a, b) => a[0] - b[0]).map((c) => c[3]).join("")) }; });
  // Overlaps are judged with every transform removed: a rotated block's bounding box is not where its letters are.
  const nodes = []; const w2 = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w2.nextNode(); n; n = w2.nextNode()) { const t = n.textContent.trim(); const el = n.parentElement; if (!t || !el || el.closest("script,style")) continue; const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) continue; const g = document.createRange(); g.selectNodeContents(n); if (!g.getBoundingClientRect().width) continue; nodes.push(n); }
  const flatStyle = document.createElement("style"); flatStyle.textContent = "*{transform:none!important;rotate:none!important}"; document.head.appendChild(flatStyle);
  // 7D.5: the letters' own height, not the line box: a 150px numeral's box reaches far below its baseline
  // (room for descenders it does not have), which is not an overlap with the line underneath.
  const cv = document.createElement("canvas").getContext("2d");
  nodes.forEach((n, i) => { const g = document.createRange(); g.selectNodeContents(n); const r = g.getBoundingClientRect(); if (!out[i]) return; out[i].flat = { x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
    try { const cs = getComputedStyle(n.parentElement); cv.font = cs.fontStyle + " " + cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily; const m = cv.measureText(n.textContent.trim()); const a = m.fontBoundingBoxAscent - m.actualBoundingBoxAscent, d = m.fontBoundingBoxDescent - m.actualBoundingBoxDescent; const lead = Math.max(0, (r.height / Math.max(1, g.getClientRects().length) - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2); if (isFinite(a) && isFinite(d)) out[i].ink = { x0: r.left, x1: r.right, y0: r.top + Math.max(0, a + lead), y1: r.bottom - Math.max(0, d + lead) }; } catch (e) {} });
  flatStyle.remove();
  const images = [...document.querySelectorAll("img")].map((i) => { const b = i.getBoundingClientRect(); return { box: { x0: b.left, x1: b.right, y0: b.top, y1: b.bottom }, natural: { w: i.naturalWidth, h: i.naturalHeight }, scale: i.naturalWidth ? b.width / i.naturalWidth : 0, role: i.dataset.role || "" }; });
  const lg = document.querySelector("[data-role=logo]");
  const lb = lg ? lg.getBoundingClientRect() : null;
  return { runs: out, images, bidi, logo: lb ? { x0: lb.left, x1: lb.right, y0: lb.top, y1: lb.bottom } : null };
}`;

/** Worst-case text contrast: each run's colour against the 10th-percentile background under it (text hidden). */
const CONTRAST = `async ({ png, full, runs }) => {
  const load = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = s; });
  const img = await load(png), fim = await load(full);
  const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  const x = c.getContext("2d"); x.drawImage(img, 0, 0);
  const c2 = document.createElement("canvas"); c2.width = img.width; c2.height = img.height;
  const x2 = c2.getContext("2d"); x2.drawImage(fim, 0, 0);
  const sx = img.width / innerWidth, sy = img.height / innerHeight;
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const L = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return runs.map((t) => {
    const m = t.color.match(/[\\d.]+/g); if (!m) return null;
    let tl = L(+m[0], +m[1], +m[2]);
    const x0 = Math.max(0, Math.floor(t.box.x0 * sx)), y0 = Math.max(0, Math.floor(t.box.y0 * sy));
    const w = Math.min(c.width - x0, Math.ceil((t.box.x1 - t.box.x0) * sx)), h = Math.min(c.height - y0, Math.ceil((t.box.y1 - t.box.y0) * sy));
    if (w < 1 || h < 1) return null;
    const d = x.getImageData(x0, y0, w, h).data, f = x2.getImageData(x0, y0, w, h).data, rs = [];
    // With a blend mode the ink is not the CSS colour: take the median luminance of the pixels the text changed.
    if (t.blend) {
      const ink = [];
      for (let i = 0; i < w * h; i++) { const dd = Math.abs(d[i * 4] - f[i * 4]) + Math.abs(d[i * 4 + 1] - f[i * 4 + 1]) + Math.abs(d[i * 4 + 2] - f[i * 4 + 2]); if (dd > 60) ink.push(L(f[i * 4], f[i * 4 + 1], f[i * 4 + 2])); }
      if (ink.length > 20) { ink.sort((a, b) => a - b); tl = ink[Math.floor(ink.length / 2)]; }
    }
    const step = Math.max(1, Math.floor((w * h) / 4000));
    for (let i = 0; i < w * h; i += step) { const bl = L(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); rs.push((Math.max(tl, bl) + 0.05) / (Math.min(tl, bl) + 0.05)); }
    rs.sort((a, b) => a - b);
    return rs[Math.floor(rs.length * 0.1)];
  });
}`;

/** Text, images and logo of a designed page with real measures, and a picture of it. Offline: no network. */
export function inspectPage(html: string, width: number, height: number, opts: { prepare?: string } = {}): Promise<Inspection> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    const page = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    try {
      await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      // T5: OUR fit script (a layer document's fit:width|box), run first, so the text is measured at the size it is
      // drawn at in the delivered picture, not at the size written before fitting.
      if (opts.prepare) await page.evaluate(opts.prepare);
      const got = (await page.evaluate(`(${INSPECT})()`)) as Omit<Inspection, "image">;
      const image = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width, height } });
      const style = await page.addStyleTag({ content: "*{color:transparent!important;-webkit-text-fill-color:transparent!important;-webkit-text-stroke:0!important;text-shadow:none!important;caret-color:transparent!important}" });
      const bare = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width, height } });
      await style.evaluate((n) => (n as unknown as { remove(): void }).remove());
      const cs = (await page.evaluate(`(${CONTRAST})(${JSON.stringify({ png: `data:image/png;base64,${bare.toString("base64")}`, full: `data:image/png;base64,${image.toString("base64")}`, runs: got.runs })})`)) as (number | null)[];
      got.runs.forEach((r, i) => (r.contrast = cs[i] == null ? null : Math.round(cs[i]! * 100) / 100));
      return { ...got, image };
    } finally {
      await page.close();
    }
  });
  chain = job.catch(() => {});
  return job;
}

/**
 * 7D.4: render a page and run one of OUR scripts in it first (never page-supplied code): the script fits
 * and measures after every font has loaded, then the screenshot is taken. Offline, in the render queue.
 */
export function renderProbed<T>(html: string, width: number, height: number, script: string, opts: { transparent?: boolean; scale?: number } = {}): Promise<{ image: Buffer; probe: T }> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    const page = await b.newPage({ viewport: { width, height }, deviceScaleFactor: opts.scale ?? 1 });
    try {
      await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent(html, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const probe = (await page.evaluate(script)) as T;
      const image = await page.screenshot({ type: "png", omitBackground: !!opts.transparent, clip: { x: 0, y: 0, width, height } });
      return { image, probe };
    } finally {
      await page.close();
    }
  });
  chain = job.catch(() => {});
  return job;
}

/**
 * 7D.4: a layered design set in motion by our engine (never by an AI model): the page is loaded once and
 * each frame only moves its layers (translate, rotate, scale, opacity per [data-layer]), so pictures are
 * decoded once. Frames go to ffmpeg as H.264. Offline, in the render queue.
 */
export type LayerPose = { dx: number; dy: number; rot: number; sx: number; sy: number; opacity: number };
const POSE_FRAME = `(poses) => { for (const [id, p] of Object.entries(poses)) { const e = document.querySelector('[data-layer="' + id + '"]'); if (!e) continue; if (e.dataset.op === undefined) e.dataset.op = getComputedStyle(e).opacity; e.style.translate = p.dx + "px " + p.dy + "px"; e.style.rotate = p.rot + "deg"; e.style.scale = p.sx + " " + p.sy; e.style.opacity = String(p.opacity * Number(e.dataset.op)); } }`;
export function renderPosedFilm(o: { html: string; width: number; height: number; frames: Record<string, LayerPose>[]; outFile?: string; fps?: number; stills?: number[] }): Promise<{ stills: Buffer[] }> {
  const job = chain.then(async () => {
    const b = await getBrowser();
    const page = await b.newPage({ viewport: { width: o.width, height: o.height }, deviceScaleFactor: 1 });
    const { spawn } = await import("node:child_process");
    const { ffmpegPath } = await import("./video");
    const ff = o.outFile ? spawn(ffmpegPath(), ["-y", "-f", "image2pipe", "-framerate", String(o.fps ?? 30), "-c:v", "png", "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-movflags", "+faststart", o.outFile], { stdio: ["pipe", "ignore", "pipe"] }) : null;
    let err = "";
    ff?.stderr?.on("data", (d) => (err = (err + d).slice(-3000)));
    const done = ff
      ? new Promise<void>((resolve, reject) => {
          ff.on("error", reject);
          ff.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed (${code}): ${err.split("\n").slice(-4).join(" ")}`))));
        })
      : Promise.resolve();
    const stills: Buffer[] = [];
    try {
      await page.route("**", (r) => (/^(data|blob|about):/.test(r.request().url()) ? r.continue() : r.abort()));
      await page.setContent(o.html, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      for (let f = 0; f < o.frames.length; f++) {
        await page.evaluate(`(${POSE_FRAME})(${JSON.stringify(o.frames[f])})`);
        const want = o.stills?.includes(f);
        if (!ff && !want) continue;
        const shot = await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: o.width, height: o.height } });
        if (want) stills.push(shot);
        if (ff && !ff.stdin!.write(shot)) await new Promise((r) => ff.stdin!.once("drain", r));
      }
      ff?.stdin?.end();
      await done;
      return { stills };
    } catch (e) {
      ff?.kill("SIGKILL");
      throw e;
    } finally {
      await page.close();
    }
  });
  chain = job.catch(() => {});
  return job;
}
