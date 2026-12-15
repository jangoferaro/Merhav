/**
 * 7D.4 E1: technical fixes in code, without a model call.
 *
 * Takes the body HTML a model wrote and the findings of the product's own technical check, and fixes only what has
 * one right answer:
 *   - legibility: text under the format's minimum size is raised to the minimum;
 *   - contrast: the text colour is changed to the first of (the spec's ink, near black, near white) that passes;
 *   - overflow: text that runs out of the canvas, is cut by its box or sits in the side margin is made 8% smaller,
 *     up to five times.
 * Everything else (overlap, a price, Hebrew direction, a missing picture) is a design decision: it is returned as
 * not fixed, for one model round. After every change the page is measured again by the same check the product uses.
 */
import { chromium, type Browser } from "playwright-core";
import { inspectPage, fontCss } from "../../../server/modules/studio/render";
import { techCheck, FORMAT_SPECS, type DesignFormat, type TechFinding } from "../../../server/modules/design/techCheck";
import { fontsFor } from "../../../server/modules/design/fonts";
import type { Profile } from "../../../shared/profile";

export const page = (market: "he" | "it", format: DesignFormat, body: string) => {
  const s = FORMAT_SPECS[format];
  return `<!doctype html><html lang="${market}" dir="${market === "he" ? "rtl" : "ltr"}"><head><meta charset="utf-8"><style>${fontCss(market)}${fontsFor(body)}html,body{margin:0;width:${s.w}px;height:${s.h}px;overflow:hidden}</style></head><body>${body}</body></html>`;
};

export async function measure(market: "he" | "it", format: DesignFormat, body: string, profile?: Profile) {
  const s = FORMAT_SPECS[format];
  const ins = await inspectPage(page(market, format, body), s.w, s.h);
  return { ins, tech: techCheck(ins, { w: s.w, h: s.h }, format, { profile }) };
}

const LOCAL = new Set(["legibility", "contrast", "overflow"]);
export const localKind = (f: TechFinding) => LOCAL.has(f.check);
const snippet = (f: TechFinding) => (f.detail.match(/^"([^"]*)"/)?.[1] ?? "").trim();

let browser: Browser | null = null;
async function edit(market: "he" | "it", format: DesignFormat, body: string, changes: { text: string; css: Record<string, string>; shrink?: number }[]) {
  browser ??= await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ["--no-sandbox", "--font-render-hinting=none", "--disable-dev-shm-usage", "--single-process", "--no-zygote", "--renderer-process-limit=1"] });
  const s = FORMAT_SPECS[format];
  const p = await browser.newPage({ viewport: { width: s.w, height: s.h } });
  try {
    await p.setContent(page(market, format, body), { waitUntil: "load" });
    const done = await p.evaluate((cs) => {
      const hits: string[] = [];
      for (const c of cs) {
        const want = c.text.replace(/\s+/g, " ").trim();
        if (!want) continue;
        // The deepest element whose text holds the snippet.
        let best: HTMLElement | null = null;
        for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
          if ((el.textContent ?? "").replace(/\s+/g, " ").includes(want) && !Array.from(el.children).some((k) => (k.textContent ?? "").replace(/\s+/g, " ").includes(want))) best = el;
        }
        if (!best) continue;
        for (const [k, v] of Object.entries(c.css)) best.style.setProperty(k, v);
        if (c.shrink) best.style.setProperty("font-size", `${parseFloat(getComputedStyle(best).fontSize) * c.shrink}px`);
        hits.push(want);
      }
      return { body: document.body.innerHTML, hits };
    }, changes);
    return done;
  } finally {
    await p.close();
  }
}

export async function closeFixer() {
  await browser?.close();
  browser = null;
}

/** Up to `rounds` passes of measure → fix → measure. Never calls a model. */
export async function localFix(market: "he" | "it", format: DesignFormat, body: string, opts: { profile?: Profile; ink?: string; rounds?: number } = {}) {
  const s = FORMAT_SPECS[format];
  const applied: string[] = [];
  let html = body;
  let { tech } = await measure(market, format, html, opts.profile);
  const tried = new Map<string, number>();
  for (let i = 0; i < (opts.rounds ?? 6); i++) {
    const todo = tech.filter(localKind);
    if (!todo.length) break;
    const changes: { text: string; css: Record<string, string>; shrink?: number }[] = [];
    for (const f of todo) {
      const text = snippet(f);
      const key = `${f.check}:${text}`;
      const n = tried.get(key) ?? 0;
      tried.set(key, n + 1);
      if (f.check === "legibility" && n === 0) changes.push({ text, css: { "font-size": `${s.minText}px` } });
      else if (f.check === "contrast") {
        const inks = [opts.ink, "#141414", "#FAFAF7"].filter(Boolean) as string[];
        if (n < inks.length) changes.push({ text, css: { color: inks[n] } });
      } else if (f.check === "overflow" && n < 5) changes.push({ text, css: {}, shrink: 0.92 });
    }
    if (!changes.length) break;
    const r = await edit(market, format, html, changes);
    if (!r.hits.length) break;
    html = r.body;
    applied.push(...changes.filter((c) => r.hits.includes(c.text.replace(/\s+/g, " ").trim())).map((c) => `${c.shrink ? "smaller" : Object.entries(c.css).map(([k, v]) => `${k}:${v}`)[0]} "${c.text}"`));
    tech = (await measure(market, format, html, opts.profile)).tech;
  }
  // The lab has little memory: never keep a second browser open next to the renderer's.
  await closeFixer();
  return { html, applied, tech, left: tech.filter((f) => !localKind(f) || f.severity === "block") };
}
