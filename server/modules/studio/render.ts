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
