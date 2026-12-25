/**
 * The designer's eyes, and the hands that try the page before anyone else does. The page is opened in a real browser
 * exactly as it will be served (the same locked document, the same headers), from memory: nothing goes out, nobody is
 * contacted. `film` photographs it the way a visitor scrolls it; `tryPage` goes over it on eight screens and says what a
 * visitor would stumble on: words that are never seen whole, or only for a moment, words that cannot be read on what is
 * behind them, scrolling under which nothing happens, a button nothing happens under, WhatsApp out of reach.
 */
import type { Browser, BrowserContext, Page } from "playwright-core";
import { brandFontFile } from "../brandkit";
import { withBrowser } from "../studio/render";
import { MAPS, assemble, byModel, forPhone, locked, onPage, waNumber, type Facts, type Files, type Picture } from "./page";

export type Work = { files: Files; facts: Facts; pictures: Picture[]; data: (name: string) => Buffer | null };
const HOME = "https://page.local";

export const SCREENS: Record<string, { width: number; height: number }> = {
  phone: { width: 390, height: 844 },
  "small phone": { width: 360, height: 640 },
  "phone on its side": { width: 844, height: 390 },
  tablet: { width: 820, height: 1180 },
  "tablet on its side": { width: 1024, height: 768 },
  laptop: { width: 1366, height: 650 },
  computer: { width: 1440, height: 900 },
  "big screen": { width: 1920, height: 1080 },
};
export function screenOf(s: string) {
  const m = /^(\d{3,4})\s*x\s*(\d{3,4})$/.exec(s.trim());
  return m ? { width: Number(m[1]), height: Number(m[2]) } : (SCREENS[s.trim().toLowerCase()] ?? null);
}

/** What the designer is told when their page takes the browser with it. */
export const HANGS = "the page stopped answering: something in your code never ends, or asks too much of the browser";
/** How long a page may take to answer whatever it is asked. */
export const PATIENCE = { ms: 20_000 };
/** What is asked of a page has an end, also when the page does not. */
function within<T>(ms: number, p: Promise<T>): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  p.catch(() => {});
  return Promise.race([p, new Promise<never>((_, no) => (t = setTimeout(() => no(new Error(HANGS)), ms)))]).finally(() => clearTimeout(t));
}
type Opens = Pick<Browser, "newContext">;
/** One piece of work in the shared browser. Whatever it opened is closed, also when nobody waits for it any more: a loop that never ends would otherwise go on turning. */
async function inBrowser<T>(ms: number, work: (b: Opens) => Promise<T>): Promise<T> {
  const mine: BrowserContext[] = [];
  try {
    return await withBrowser((b) => work({ newContext: async (o) => (mine.push(await b.newContext(o)), mine.at(-1)!) }), ms);
  } catch (e) {
    throw /took too long|goto: Timeout|screenshot: Timeout|has been closed|crashed/.test((e as Error).message) ? new Error(HANGS) : e;
  } finally {
    await Promise.all(mine.map((c) => within(5000, c.close()).catch(() => {})));
  }
}

export type Heard = { errors: string[]; outside: string[]; missing: string[]; bytes: number };
async function open(b: Opens, w: Work, view: { width: number; height: number }) {
  const heard: Heard = { errors: [], outside: [], missing: [], bytes: 0 };
  const touch = view.width < 1000, phone = view.width < 500;
  const ctx = await b.newContext({ viewport: view, hasTouch: touch, locale: w.facts.locale === "he" ? "he-IL" : "it-IT" });
  ctx.setDefaultTimeout(5000);
  // Our bundler names inner functions with a helper the page does not have.
  await ctx.addInitScript("window.__name ??= (f) => f");
  const html = assemble(w.files, w.facts, w.pictures, { img: (n) => `/img/${n}` });
  await ctx.route("**", async (r) => {
    const u = r.request().url();
    if (/^(data|blob|about):/.test(u)) return r.continue();
    const { origin, pathname } = new URL(u);
    if (origin !== HOME) {
      heard.outside.push(u);
      return r.abort();
    }
    if (pathname === "/") return r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", headers: { "content-security-policy": locked(HOME) }, body: html });
    const [, kind, a, f] = pathname.split("/").map(decodeURIComponent);
    const whole = kind === "img" ? w.data(a) : kind === "brand-fonts" && f ? brandFontFile(a, f) : null;
    const body = whole && phone && kind === "img" ? await forPhone(whole) : whole;
    if (!body) {
      heard.missing.push(pathname);
      return r.fulfill({ status: 404, body: "" });
    }
    heard.bytes += body.length;
    return r.fulfill({ status: 200, contentType: kind === "img" ? (phone ? "image/webp" : (w.pictures.find((p) => p.name === a)?.mime ?? "image/webp")) : "font/woff2", headers: { "access-control-allow-origin": "*" }, body });
  });
  const page = await ctx.newPage(), ask = page.evaluate.bind(page) as (...a: unknown[]) => Promise<unknown>;
  page.evaluate = ((...a: unknown[]) => within(PATIENCE.ms, ask(...a))) as typeof page.evaluate;
  page.on("pageerror", (e) => heard.errors.push(e.message.split("\n")[0]));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && heard.errors.push(m.text().slice(0, 200)));
  await page.goto(`${HOME}/`, { waitUntil: "load", timeout: PATIENCE.ms });
  await page.evaluate(() => document.fonts.ready.then(() => null));
  return { ctx, page, heard, html };
}

/** Pictures load when they are reached: a photograph waits for those on the screen, a little while. */
const pictured = (page: Page) =>
  page.evaluate(() =>
    Promise.race([
      Promise.all([...document.images].filter((i) => !i.complete && i.getBoundingClientRect().top < innerHeight * 1.2 && i.getBoundingClientRect().bottom > -innerHeight * 0.2).map((i) => new Promise((ok) => (i.addEventListener("load", ok), i.addEventListener("error", ok))))),
      new Promise((ok) => setTimeout(ok, 2500)),
    ]).then(() => null)
  );

/** Goes to a place in the page the way a hand does, in small steps, so whatever follows the scroll has followed. */
async function goTo(page: Page, to: number | string, steps = 10) {
  await page.evaluate(
    async ({ to, steps }) => {
      const end = document.documentElement.scrollHeight - innerHeight;
      let y = typeof to === "number" ? to * end : 0;
      if (typeof to === "string") {
        const el = document.querySelector(to);
        if (!el) throw new Error(`nothing matches ${to}`);
        const r = el.getBoundingClientRect();
        y = r.height > innerHeight ? r.top + scrollY : r.top + scrollY - (innerHeight - r.height) / 2;
      }
      const from = scrollY;
      for (let k = 1; k <= steps; k++) {
        scrollTo({ top: from + ((Math.min(end, Math.max(0, y)) - from) * k) / steps, behavior: "instant" });
        await new Promise((ok) => requestAnimationFrame(ok));
      }
    },
    { to, steps }
  );
}

export type Act = { press?: string; hover?: string; drag?: [number, number][]; type?: string; on?: string; wait?: number; /** Goes there; whatever was pressed stays pressed. */ go?: number | string };
/** Something is done, not only waited for: then `wait` is how long after it the photograph is taken. */
const doing = (a: Act) => !!(a.press || a.hover || a.drag || a.type !== undefined || a.go !== undefined);
async function act(page: Page, a: Act, touch: boolean) {
  if (a.wait && !doing(a)) return void (await page.waitForTimeout(Math.min(6000, a.wait)));
  if (a.go !== undefined) return goTo(page, a.go);
  if (a.hover) return void (await page.hover(a.hover));
  if (a.press) return void (touch ? await page.tap(a.press) : await page.click(a.press));
  if (a.type !== undefined && a.on) return void (await page.fill(a.on, a.type));
  if (a.drag?.length) {
    const box = a.on ? await page.locator(a.on).first().boundingBox() : { x: 0, y: 0, ...page.viewportSize()! };
    if (!box) throw new Error(`nothing to drag on: ${a.on}`);
    const at = (p: [number, number]) => [box.x + p[0] * box.width, box.y + p[1] * box.height] as const;
    if (touch) {
      // A finger, not a mouse: what stands under it may scroll instead of moving.
      const cdp = await page.context().newCDPSession(page);
      const send = (type: "touchStart" | "touchMove" | "touchEnd", p?: readonly [number, number]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
      await send("touchStart", at(a.drag[0]));
      for (let i = 1; i < a.drag.length; i++) {
        const [from, to] = [at(a.drag[i - 1]), at(a.drag[i])];
        for (let k = 1; k <= 14; k++) {
          await send("touchMove", [from[0] + ((to[0] - from[0]) * k) / 14, from[1] + ((to[1] - from[1]) * k) / 14]);
          await page.waitForTimeout(12);
        }
      }
      await send("touchEnd");
      return void (await cdp.detach());
    }
    await page.mouse.move(...at(a.drag[0]));
    await page.mouse.down();
    for (let i = 1; i < a.drag.length; i++) await page.mouse.move(...at(a.drag[i]), { steps: 14 });
    await page.mouse.up();
  }
}

/** Many photographs on one sheet, each with where it was taken. */
export async function sheetOf(shots: { label: string; png: Buffer }[], per: number, wide: number) {
  const sharp = (await import("sharp")).default;
  const gap = 10, bar = 22, rows = Math.ceil(shots.length / per), cols = Math.min(per, shots.length);
  const small = await Promise.all(shots.map(async (s) => ({ label: s.label, ...(await sharp(s.png).resize({ width: wide }).png().toBuffer({ resolveWithObject: true })) })));
  const tall = Math.max(...small.map((s) => s.info.height)) + bar + gap;
  const W = cols * (wide + gap) - gap, H = rows * tall - gap;
  const label = (t: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${bar}"><text x="2" y="16" font-family="sans-serif" font-size="13" fill="#444">${t.replace(/[&<>]/g, "")}</text></svg>`);
  return sharp({ create: { width: W, height: H, channels: 3, background: "#ffffff" } })
    .composite(small.flatMap((s, i) => {
      const left = (i % per) * (wide + gap), top = Math.floor(i / per) * tall;
      return [{ input: label(s.label), left, top }, { input: s.data, left, top: top + bar }];
    }))
    .jpeg({ quality: 84 })
    .toBuffer();
}

export type LookAt = { screen: string; /** how many moments from top to bottom, when more than usual */ many?: number; at?: (number | string)[]; act?: Act[]; close?: boolean };
export type Looked = { sheets: Buffer[]; notes: string[] };
/** What a visitor sees: the page from top to bottom, or the places asked for, or what happens after each action. */
export function film(w: Work, q: LookAt): Promise<Looked> {
  const view = screenOf(q.screen) ?? SCREENS.phone;
  return inBrowser(120_000, async (b) => {
    const { page, heard } = await open(b, w, view);
    await page.waitForTimeout(1400);
    const shots: { label: string; png: Buffer }[] = [];
    const snap = async (label: string) => shots.push({ label, png: await page.screenshot({ type: "png", timeout: PATIENCE.ms }) });
    const screens = await page.evaluate(() => document.documentElement.scrollHeight / innerHeight);
    const narrow = view.width < 700, most = narrow ? 10 : 8;
    const places = q.at?.length ? q.at.slice(0, 12) : q.act?.length ? [0] : Array.from({ length: q.many ?? most }, (_, i) => i / ((q.many ?? most) - 1));
    const notes: string[] = [];
    for (const p of places) {
      try {
        await goTo(page, p);
      } catch (e) {
        if ((e as Error).message === HANGS) throw e;
        notes.push((e as Error).message.split("\n")[0].replace(/^.*Error: /, ""));
        continue;
      }
      await pictured(page);
      await page.waitForTimeout(450);
      await snap(typeof p === "number" ? `${Math.round(p * 100)}% of the way down` : p);
    }
    for (const [i, a] of (q.act ?? []).slice(0, 10).entries()) {
      const name = a.go !== undefined ? `going ${typeof a.go === "number" ? `to ${Math.round(a.go * 100)}%` : `to ${a.go}`}` : a.press ? `press ${a.press}` : a.hover ? `hover ${a.hover}` : a.drag ? `drag on ${a.on ?? "the screen"}` : a.type !== undefined ? `type in ${a.on}` : `wait ${a.wait} ms`, after = doing(a) ? (a.wait === undefined ? 450 : Math.min(6000, Math.max(0, a.wait))) : 0;
      await act(page, a, view.width < 1000).catch((e) => notes.push(`"${name}" did not work: ${(e as Error).message.split("\n")[0]}`));
      await page.waitForTimeout(after);
      await snap(`${i + 1}. ${a.wait !== undefined && doing(a) ? `${after} ms after` : "after"} ${name}`);
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 1) notes.push(`the page is ${wide}px wider than the screen${await blamed(page)}`);
    if (heard.errors.length) notes.push(`errors in your code: ${[...new Set(heard.errors)].slice(0, 6).join(" | ")}`);
    if (heard.missing.length) notes.push(`not found: ${[...new Set(heard.missing)].join(", ")}`);
    if (heard.outside.length) notes.push(`outside addresses are blocked: ${[...new Set(heard.outside)].slice(0, 4).join(", ")}`);
    notes.unshift(`${view.width}x${view.height}. The page is ${screens.toFixed(1)} screens long; ${Math.round(heard.bytes / 1024)} KB of pictures and letters were loaded.`);
    const sheets: Buffer[] = [];
    if (q.close) for (const s of shots.slice(0, 2)) sheets.push(await (await import("sharp")).default(s.png).jpeg({ quality: 90 }).toBuffer());
    else {
      const per = narrow ? 5 : view.width < 1000 ? 4 : 2, wideEach = narrow ? 300 : view.width < 1000 ? 380 : 770, onSheet = per * (narrow ? 2 : view.width < 1000 ? 2 : 4);
      for (let i = 0; i < shots.length; i += onSheet) sheets.push(await sheetOf(shots.slice(i, i + onSheet), per, wideEach));
    }
    return { sheets, notes };
  });
}

/** The first screen as a shared link shows it (WhatsApp, Facebook): 1200x630. */
export function cover(w: Work): Promise<Buffer> {
  return inBrowser(60_000, async (b) => {
    const { page } = await open(b, w, { width: 1200, height: 630 });
    await page.waitForTimeout(2600);
    return page.screenshot({ type: "jpeg", quality: 86, timeout: PATIENCE.ms });
  });
}

// ---- Going over the page before anyone else does ----------------------------------------------------------------

/** stop: a visitor is lost or misled; fix: something a visitor sees is broken; note: worth a look. */
export type Fault = { level: "stop" | "fix" | "note"; what: string };
type Line = { id: number; text: string; x: number; y: number; w: number; h: number; whole: number; clear: number; size: number; bold: boolean; decor: boolean; hidden: boolean; under: boolean; /** On a ground of its own that stays where it is while the page passes under it: the WhatsApp button. */ plate: boolean; /** A mark left alone on a line of its own. */ alone: boolean; /** Two words with nothing between them, where a line break is switched off. */ glued: string; /** A phone number or a price broken over two lines. */ torn: string; /** Its letters are filled by a background that ends before they do. */ short: boolean; words: Word[]; /** Each of its lines on the screen, one by one: a sentence that goes on under a link has the link inside its whole box, and no word lies on a word. */ rows: Omit<Word, "t">[] };
type Word = { t: string; x: number; y: number; w: number; h: number };
type Control = { id: number; name: string; tag: string; href: string; w: number; h: number; reach: boolean; by: string; inText: boolean; decor: boolean };

/** Everything written and everything that can be pressed on the screen right now. Runs inside the page. */
function survey() {
  const W = innerWidth, H = innerHeight;
  const store = window as unknown as { __ids?: WeakMap<Node, number>; __n?: number };
  store.__ids ??= new WeakMap();
  store.__n ??= 0;
  const idOf = (n: Node) => {
    if (!store.__ids!.has(n)) store.__ids!.set(n, store.__n!++);
    return store.__ids!.get(n)!;
  };
  const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  const clear = (el: Element) => {
    let o = 1;
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.visibility === "hidden" || s.display === "none") return 0;
      o *= Number(s.opacity);
    }
    return o;
  };
  const hollow = (s: CSSStyleDeclaration) => /transparent|rgba\(0, 0, 0, 0\)/.test(s.webkitTextFillColor);
  /** At an angle: the boxes one can measure are then larger than what stands in them. */
  const turned = (el: Element) => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if ((s.rotate && s.rotate !== "none") || (s.transform !== "none" && Math.abs(new DOMMatrixReadOnly(s.transform).b) > 0.02)) return true;
    }
    return false;
  };
  /** See-through letters that no background fills and no line draws round: code draws them on a canvas in the same place, and what is seen is as large as their element, not as the letters nobody sees. */
  const drawn = (el: Element, s: CSSStyleDeclaration) => {
    if (!hollow(s) || parseFloat(s.webkitTextStrokeWidth) > 0) return false;
    for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) if (/text/.test(getComputedStyle(e).backgroundClip)) return false;
    return true;
  };
  /** What of a box is not cut away by the boxes around it, or by the window. */
  const clip = (el: Element, b: { left: number; right: number; top: number; bottom: number }) => {
    let [l, r, t, d] = [Math.max(0, b.left), Math.min(W, b.right), Math.max(0, b.top), Math.min(H, b.bottom)], short = false;
    const empty = hollow(getComputedStyle(el));
    for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
      const s = getComputedStyle(e);
      // Letters filled by a background are painted only inside the box that has it: what stands out of that box is not there.
      const fills = empty && s.backgroundImage !== "none" && /text/.test(s.backgroundClip) && (!turned(el) || e.scrollWidth > e.clientWidth * 1.03);
      if (!fills && s.overflowX === "visible" && s.overflowY === "visible") continue;
      const q = e.getBoundingClientRect();
      if (fills) short ||= Math.min(b.right, q.right) - Math.max(b.left, q.left) < 0.97 * (b.right - b.left) || Math.min(b.bottom, q.bottom) - Math.max(b.top, q.top) < 0.97 * (b.bottom - b.top);
      if (fills || s.overflowX !== "visible") [l, r] = [Math.max(l, q.left), Math.min(r, q.right)];
      if (fills || s.overflowY !== "visible") [t, d] = [Math.max(t, q.top), Math.min(d, q.bottom)];
    }
    return { w: Math.max(0, r - l), h: Math.max(0, d - t), short };
  };
  const pen = document.createElement("canvas").getContext("2d"), measured = new Map<string, number[]>();
  /** How much of a line is empty above and below these letters, in this typeface. */
  const air = (text: string, s: CSSStyleDeclaration) => {
    const t = s.textTransform === "uppercase" ? text.toUpperCase() : text, key = `${s.font}|${t}`;
    if (!measured.has(key)) {
      let part = [0.12, 0.12];
      if (pen && s.font) {
        pen.font = s.font;
        const m = pen.measureText(t), up = m.fontBoundingBoxAscent, down = m.fontBoundingBoxDescent;
        if (up + down > 0) part = [(up - m.actualBoundingBoxAscent) / (up + down), (down - m.actualBoundingBoxDescent) / (up + down)].map((x) => Math.min(0.45, Math.max(0, x)) + 0.03);
      }
      measured.set(key, part);
    }
    return measured.get(key)!;
  };
  const strip = (el: Element) => {
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 4) return true;
    return false;
  };
  // Asked what lies over the words, the browser leaves out whatever lets the finger through: for a moment nothing does.
  const solid = document.head.appendChild(document.createElement("style"));
  solid.textContent = "*{pointer-events:auto!important}";
  const lines: Line[] = [];
  const block = "p,h1,h2,h3,h4,h5,h6,li,a,button,div,section,blockquote,figure,footer,header";
  /** The words before this one in the same block, and where they end. */
  const wordsBefore = (n: Node, home: Element) => {
    const w = document.createTreeWalker(home, NodeFilter.SHOW_TEXT);
    let last: Node | null = null;
    for (let t = w.nextNode(); t && t !== n; t = w.nextNode()) if (clean(t.textContent)) last = t;
    if (!last) return null;
    const r = document.createRange();
    r.selectNodeContents(last);
    const at = [...r.getClientRects()].at(-1);
    return at ? { n: last, at } : null;
  };
  const between = (a: Node, x: Node, b: Node) => !!(a.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING && b.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_PRECEDING);
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement, text = clean(n.textContent), mark = /^[.,:;!?…]+$/.test(text);
    if (!el || (!mark && !/[\p{L}\d]/u.test(text)) || /^(SCRIPT|STYLE|NOSCRIPT|OPTION|TITLE)$/.test(el.tagName) || el.closest(".sr")) continue;
    const s = getComputedStyle(el), range = document.createRange();
    range.selectNodeContents(n);
    const all = range.getBoundingClientRect();
    if (all.bottom < 0 || all.top > H || !all.width || !all.height) continue;
    const seen = clear(el);
    let ground = false, plate = false;
    for (let e: Element | null = el; e && e !== document.body; e = e.parentElement) {
      const q = getComputedStyle(e);
      ground ||= q.backgroundImage !== "none" || !/transparent|, 0(?:\.\d+)?\)$/.test(q.backgroundColor);
      if (q.position === "fixed") {
        plate = ground;
        break;
      }
    }
    if (seen < 0.02 || s.clipPath === "inset(50%)") continue;
    const home = el.closest(block) ?? document.body, breaks = [...home.querySelectorAll("br")], before = mark || breaks.length ? wordsBefore(n, home) : null;
    const alone = mark && !!before && all.top >= before.at.bottom - before.at.height * 0.35;
    if (mark && !alone) continue;
    let glued = "";
    if (before && !/^\s/.test(n.textContent!) && !/\s$/.test(before.n.textContent!) && breaks.some((x) => between(before.n, x, n))) {
      const a = before.at, b = range.getClientRects()[0], near = Math.min(Math.abs(b.left - a.right), Math.abs(b.right - a.left)) < parseFloat(s.fontSize) * 0.08;
      if (near && Math.abs(b.top + b.height / 2 - a.top - a.height / 2) < b.height * 0.4) glued = `${clean(before.n.textContent).split(" ").at(-1)}${text.split(" ")[0]}`;
    }
    // Only the letters count, not the empty part of their line: a tight line-height is not a cut.
    const own = drawn(el, s), box = own ? el.getBoundingClientRect() : all, one = range.getClientRects()[0]?.height || all.height, [up, down] = own ? [0, 0] : air(text, s).map((x) => x * one);
    const v = clip(el, { left: box.left + 1, right: box.right - 1, top: box.top + up, bottom: box.bottom - down });
    const whole = strip(el) ? 1 : Math.min(1, v.w / Math.max(1, box.width - 2), v.h / Math.max(1, Math.min(box.height - up - down, H * 0.7)));
    const [cx, cy] = [all.left + all.width / 2, all.top + all.height / 2];
    // Covered only by something one cannot see through: an empty box over words, or other words, hide nothing.
    let cover = false;
    for (const e of cx > 0 && cy > 0 && cx < W && cy < H ? document.elementsFromPoint(cx, cy) : []) {
      if (e.contains(el) || el.contains(e)) break;
      const q = getComputedStyle(e);
      if ((/^(IMG|CANVAS|VIDEO)$/.test(e.tagName) || e instanceof SVGElement || q.backgroundImage !== "none" || !/transparent|, 0(?:\.\d+)?\)$/.test(q.backgroundColor)) && clear(e) > 0.5) {
        cover = true;
        break;
      }
    }
    const fact = /(?:\+|0|3)\d[\d\s-]{7,14}\d|[₪€]\s?\d[\d.,]*|\d[\d.,]*\s?[₪€]/.exec(n.textContent ?? "");
    let torn = "";
    if (fact) {
      const f = document.createRange();
      f.setStart(n, fact.index);
      f.setEnd(n, fact.index + fact[0].length);
      const at = [...f.getClientRects()].filter((x) => x.width > 1);
      // A huge phone number set on two lines at its spaces is a choice; anything else came apart by itself.
      const chosen = parseFloat(s.fontSize) >= 60 && !/[₪€-]/.test(fact[0]);
      if (!chosen && at.some((x) => x.top > at[0].top + at[0].height * 0.6)) torn = clean(fact[0]);
    }
    const words: Word[] = [];
    for (const m of (n.textContent ?? "").matchAll(/[\p{L}\d][^\s]*/gu)) {
      if (words.length > 40) break;
      const f = document.createRange();
      f.setStart(n, m.index);
      f.setEnd(n, m.index + m[0].length);
      const b = f.getBoundingClientRect();
      words.push({ t: m[0], x: b.left, y: b.top, w: b.width, h: b.height });
    }
    const rows = own ? [all] : [...range.getClientRects()].filter((r) => r.width > 1).slice(0, 30);
    lines.push({ words, rows: rows.map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height })), alone, torn, glued, id: idOf(n), text: text.slice(0, 70), x: all.left, y: all.top, w: all.width, h: all.height, whole: all.height > H ? 1 : whole, clear: seen, size: parseFloat(s.fontSize) * (all.height && el.offsetHeight ? Math.min(4, el.getBoundingClientRect().height / el.offsetHeight || 1) : 1), bold: Number(s.fontWeight) >= 700, decor: !!el.closest("[aria-hidden=true]"), hidden: hollow(s), under: cover, plate, short: v.short });
  }
  solid.remove();
  const controls: Control[] = [];
  for (const el of document.querySelectorAll<HTMLElement>("a[href],button,summary,input,textarea,select,[role=button]")) {
    if ((el as HTMLButtonElement).disabled || (el as HTMLInputElement).type === "hidden") continue;
    const labels = (el as HTMLInputElement).labels, face = labels?.[0] && el.getBoundingClientRect().width < 24 ? labels[0] : el, b = face.getBoundingClientRect();
    // What is put away for now (the next step of a form) is nobody's to press yet.
    if (b.bottom < 0 || b.top > H || b.right < 0 || b.left > W || !b.width || !b.height || clear(el) < 0.05) continue;
    const [cx, cy] = [Math.min(W - 1, Math.max(1, b.left + b.width / 2)), Math.min(H - 1, Math.max(1, b.top + b.height / 2))];
    const top = document.elementFromPoint(cx, cy), mine = (t: Element | null) => !!t && (el.contains(t) || face.contains(t) || t.contains(face) && t.tagName !== "BODY" && t.tagName !== "HTML" && t.children.length < 3 || !!labels && [...labels].some((l) => l.contains(t)));
    controls.push({ id: idOf(el), name: clean(el.getAttribute("aria-label")) || clean(el.innerText) || clean(labels?.[0]?.innerText) || clean(el.querySelector("img")?.alt) || clean(el.getAttribute("title")) || clean(el.getAttribute("placeholder")), tag: el.tagName.toLowerCase(), href: el.getAttribute("href") ?? "", w: b.width, h: b.height, reach: clear(face) > 0.5 && mine(top) && b.top > -b.height / 2 && b.bottom < H + b.height / 2, by: top ? clean((top as HTMLElement).innerText).slice(0, 30) || top.tagName.toLowerCase() : "nothing", inText: el.tagName === "A" && getComputedStyle(el).display === "inline", decor: !!el.closest("[aria-hidden=true]") });
  }
  return { lines, controls, y: scrollY, end: document.documentElement.scrollHeight - H, wide: document.documentElement.scrollWidth - W };
}
type Survey = ReturnType<typeof survey>;

const quote = (s: string) => `"${s.length > 46 ? `${s.slice(0, 45)}…` : s}"`;
const lum = (d: Buffer | Uint8Array, i: number) => {
  const f = (v: number) => (v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(d[i]) + 0.7152 * f(d[i + 1]) + 0.0722 * f(d[i + 2]);
};
/** Nothing of a line was to be seen because something lay over it just then: it is looked at again where it is free. */
const COVERED = 0.01;
/** How well each line reads on what is really behind it: the same screen photographed with its words and without them. And the screen in small, to hold against the next one. */
type Ink = { x: number; y: number; diff: number; ratio: number };
/** The contrast of the middle of the strokes, not of their soft edges; and of the weaker part, not on average. */
function strokes(found: Ink[]) {
  const ink = [...found].sort((p, q) => q.diff - p.diff).slice(0, Math.max(8, Math.round(found.length * 0.45))).map((f) => f.ratio).sort((p, q) => p - q);
  return ink[Math.floor(ink.length * 0.25)];
}
async function readability(page: Page, lines: Line[]): Promise<{ read: Map<number, number>; /** The same for each word of a line; 0 where it was not looked at. */ words: Map<number, number[]>; small: Buffer }> {
  const sharp = (await import("sharp")).default, out = new Map<number, number>(), each = new Map<number, number[]>();
  const raw = async () => sharp(await page.screenshot({ type: "png", timeout: PATIENCE.ms })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const a = await raw(), small = await sharp(a.data, { raw: a.info }).resize({ width: 48 }).raw().toBuffer();
  const tag = await page.addStyleTag({ content: "*{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;transition:none!important}svg text,svg text *{fill:transparent!important;stroke:transparent!important}" }).catch(() => null);
  if (!tag) return { read: out, words: each, small };
  const b = await raw();
  await tag.evaluate((el) => (el as Element).remove());
  const W = a.info.width, H = a.info.height;
  for (const l of lines) {
    // Words on their way in, still tiny, are not there to be read yet.
    if (l.hidden || l.whole < 0.98 || l.clear < 0.6 || l.size < 11.8) continue;
    const [x0, x1, y0, y1] = [Math.max(0, Math.floor(l.x)), Math.min(W, Math.ceil(l.x + l.w)), Math.max(0, Math.floor(l.y)), Math.min(H, Math.ceil(l.y + l.h))];
    const step = Math.max(1, Math.round(Math.sqrt(((x1 - x0) * (y1 - y0)) / 24000)));
    const found: Ink[] = [];
    for (let y = y0; y < y1; y += step)
      for (let x = x0; x < x1; x += step) {
        const i = (y * W + x) * 3, diff = Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
        if (diff < 18) continue;
        const [p, q] = [lum(a.data, i), lum(b.data, i)];
        found.push({ x, y, diff, ratio: (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05) });
      }
    if (found.length < 12) {
      out.set(l.id, l.under ? COVERED : 1);
      continue;
    }
    out.set(l.id, strokes(found));
    // A word that has the colour of what is behind it leaves no ink to measure: it is found by how much of it there should be.
    const own = l.words.map((w) => found.filter((f) => f.x >= w.x && f.x < w.x + w.w && f.y >= w.y && f.y < w.y + w.h)), room = l.words.map((w) => (w.w * w.h) / step ** 2);
    const much = own.map((o, i) => o.length / Math.max(1, room[i])).sort((p, q) => p - q), usual = much[Math.floor(much.length * 0.6)] ?? 0;
    each.set(l.id, l.words.map((w, i) => (room[i] < 60 || w.x < 0 || w.y < 0 || w.x + w.w > W || w.y + w.h > H ? 0 : own[i].length < Math.max(8, usual * room[i] * 0.3) ? 1 : strokes(own[i]))));
  }
  return { read: out, words: each, small };
}
/** Lines whose letters lie over each other. */
function crossing(lines: Line[]): [Line, Line][] {
  const out: [Line, Line][] = [], room = (l: Line) => l.rows.reduce((s, r) => s + r.w * r.h * 0.56, 0);
  for (let p = 0; p < lines.length; p++)
    for (let q = p + 1; q < lines.length; q++) {
      const [A, B] = [lines[p], lines[q]];
      if (A.plate !== B.plate) continue;
      // The letters of a line, without the air above and below them.
      const over = A.rows.reduce((sum, a) => sum + B.rows.reduce((s, b) => s + Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h * 0.78, b.y + b.h * 0.78) - Math.max(a.y + a.h * 0.22, b.y + b.h * 0.22)), 0), 0);
      if (over > 0.12 * Math.min(room(A), room(B))) out.push([A, B]);
    }
  return out;
}
/** Of lines whose boxes lie over each other, those whose ink does: a small line may be nested among the letters of a large one. Each is photographed alone. */
async function touching(page: Page, pairs: [Line, Line][]): Promise<[Line, Line][]> {
  if (!pairs.length) return [];
  const sharp = (await import("sharp")).default, inks = new Map<number, Uint8Array | null>();
  const raw = async () => sharp(await page.screenshot({ type: "png", timeout: PATIENCE.ms })).removeAlpha().raw().toBuffer();
  const tag = await page.addStyleTag({ content: `*{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;transition:none!important}svg text,svg text *{fill:transparent!important;stroke:transparent!important}
[data-ink]{color:#f0f!important;-webkit-text-fill-color:#f0f!important}svg text[data-ink],svg text [data-ink]{fill:#f0f!important}` }).catch(() => null);
  if (!tag) return pairs;
  const none = await raw();
  for (const l of pairs.slice(0, 8).flat()) {
    if (inks.has(l.id)) continue;
    const there = await page.evaluate((id) => {
      const ids = (window as unknown as { __ids?: WeakMap<Node, number> }).__ids, walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ALL);
      for (const e of document.querySelectorAll("[data-ink]")) e.removeAttribute("data-ink");
      for (let n: Node | null = walk.currentNode; n; n = walk.nextNode())
        if (ids?.get(n) === id) {
          (n instanceof Element ? n : n.parentElement!).setAttribute("data-ink", "");
          return true;
        }
      return false;
    }, l.id);
    const a = there ? await raw() : null, ink = a && new Uint8Array(a.length / 3);
    if (a && ink) for (let i = 0; i < ink.length; i++) ink[i] = Math.abs(a[i * 3] - none[i * 3]) + Math.abs(a[i * 3 + 1] - none[i * 3 + 1]) + Math.abs(a[i * 3 + 2] - none[i * 3 + 2]) > 90 ? 1 : 0;
    inks.set(l.id, ink?.some(Boolean) ? ink : null);
  }
  await page.evaluate(() => document.querySelectorAll("[data-ink]").forEach((e) => e.removeAttribute("data-ink")));
  await tag.evaluate((el) => (el as Element).remove());
  return pairs.filter(([a, b]) => {
    const [p, q] = [inks.get(a.id), inks.get(b.id)];
    if (!p || !q) return true;
    let both = 0, small = 0, other = 0;
    for (let i = 0; i < p.length; i++) (both += p[i] & q[i]), (small += p[i]), (other += q[i]);
    return both > Math.max(24, 0.01 * Math.min(small, other));
  });
}
/** The same picture, but for what an eye would not notice. */
const alike = (a: Buffer, b: Buffer) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= 12);

/** Is a picture made with AI on the screen now, and are the words that say so? Runs inside the page. */
function labelled(urls: string[]) {
  const seen = (el: Element, least: number, clear: number) => {
    const r = el.getBoundingClientRect();
    if (r.width < least || r.height < least || r.bottom < 8 || r.top > innerHeight - 8 || r.right < 8 || r.left > innerWidth - 8) return false;
    let o = 1;
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.visibility === "hidden" || s.display === "none") return false;
      o *= Number(s.opacity);
    }
    return o > clear;
  };
  const picture = [...document.querySelectorAll("body *")].some((e) => {
    const src = e.tagName === "IMG" ? (e as HTMLImageElement).currentSrc || (e as HTMLImageElement).src : getComputedStyle(e).backgroundImage;
    return urls.some((u) => src.endsWith(u) || src.includes(`${u}"`)) && seen(e, 40, 0.2);
  });
  return { picture, says: [...document.querySelectorAll("[data-ai]")].some((e) => seen(e, 8, 0.6)) };
}

/** Words that wait to be brought in and never were: on the way down nobody saw them. Runs inside the page. */
function unseen(seen: number[]) {
  const ids = (window as unknown as { __ids?: WeakMap<Node, number> }).__ids, known = new Set(seen), out: string[] = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement!, text = (n.textContent ?? "").replace(/\s+/g, " ").trim(), id = ids?.get(n);
    if (text.length < 2 || /^(SCRIPT|STYLE|NOSCRIPT|TITLE)$/.test(el.tagName) || (id !== undefined && known.has(id)) || el.closest("[aria-hidden=true]") || !el.checkVisibility({ checkVisibilityCSS: true })) continue;
    let o = 1;
    for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    if (o < 0.02) out.push(text.slice(0, 70));
  }
  return out;
}

/** What makes the page wider than the screen, by the name it has in the designer's own code. */
const blamed = async (page: Page) => {
  const names = await page.evaluate(() => {
    const W = innerWidth, back = getComputedStyle(document.documentElement).direction === "rtl";
    const past = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width && r.height ? (back ? -r.left : r.right - W) : 0;
    };
    const kept = (el: Element) => {
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) if (getComputedStyle(e).overflowX !== "visible") return true;
      return false;
    };
    return [...document.querySelectorAll("body *")]
      .filter((e) => past(e) > 1 && !(e.parentElement !== document.body && past(e.parentElement!) >= past(e) - 1) && getComputedStyle(e).position !== "fixed" && !kept(e))
      .sort((a, b) => past(b) - past(a))
      .slice(0, 2)
      .map((e) => e.tagName.toLowerCase() + (e.id ? `#${e.id}` : "") + [...e.classList].slice(0, 2).map((c) => `.${c}`).join(""));
  });
  return names.length ? `: ${names.join(" and ")} ${names.length > 1 ? "stick" : "sticks"} out` : "";
};

type Told = { best: number; line: Line; read: number; words: number[]; size: number };
/** To be read, there and then: whole, and with nothing over it. */
const free = (l: Line) => !l.under && l.whole >= 0.97 && l.clear >= 0.6;
/** How long a line stays free while one scrolls: the longest run of steps, and where it began. `rest`: it is free where one stands still anyway, at the top or at the end. */
type Stay = { long: number; at: number; from: number; last: number; rest: boolean };
/** The way down is gone in steps of this many screens. */
const STEP = 0.3;
/** Less than this much of a screen, and a thumb passes the words before they are read; more than this without anything happening, and the page seems stuck. */
const BLINK = 0.36, STUCK = 1.1;
const scrollAt = (page: Page, y: number) =>
  page.evaluate(async (y) => {
    scrollTo({ top: y, behavior: "instant" });
    for (let k = 0; k < 3; k++) await new Promise((ok) => requestAnimationFrame(ok));
  }, y);
/** The lines that were free at one single step, measured closely: how many screens each really stays. */
async function stays(page: Page, H: number, lines: { at: number; text: string }[]) {
  const out = new Map<string, number>(), fine = STEP / 5;
  for (const at of [...new Set(lines.map((l) => l.at))].slice(0, 12)) {
    const here = new Set(lines.filter((l) => l.at === at).map((l) => l.text)), run = new Map<string, number>();
    for (let k = -5; k <= 5; k++) {
      await scrollAt(page, (at * STEP + k * fine) * H);
      await page.waitForTimeout(110);
      const now = new Set(((await page.evaluate(survey)) as Survey).lines.filter(free).map((l) => l.text));
      for (const t of here) {
        run.set(t, now.has(t) ? (run.get(t) ?? 0) + 1 : 0);
        out.set(t, Math.max(out.get(t) ?? 0, run.get(t)! * fine));
      }
    }
  }
  return out;
}
/** One screen size, from top to bottom. */
async function pass(b: Opens, w: Work, label: string, view: { width: number; height: number }, o: { read?: boolean; press?: boolean }) {
  const faults: Fault[] = [];
  const add = (level: Fault["level"], what: string) => faults.push({ level, what: `${what} (${label})` });
  const { page, heard } = await open(b, w, view);
  const lines = new Map<number, Told>(), controls = new Map<number, Control>(), away: number[] = [], clash = new Map<string, number>();
  const stay = new Map<number, Stay>(), frames: { y: number; small: Buffer }[] = [];
  // Words that code writes anew in the same place (a sentence put together from choices) are the same words.
  const anew = new Map<number, number>();
  let before: { y: number; lines: Line[] } = { y: 0, lines: [] };
  const ours = (c: Control) => /^(https:\/\/wa\.me\/|mailto:|tel:)/.test(c.href);
  await page.waitForTimeout(2200);
  const first = (await page.evaluate(survey)) as Survey;
  const phone = view.width < 700;
  if (!first.controls.some((c) => ours(c) && c.reach)) add("stop", "no way to write to the business on the first screen: WhatsApp must be there before any scrolling");
  const named = await page.evaluate((name) => {
    const flat = (s: string) => s.replace(/[\s\u00a0]+/g, "").toLowerCase(), want = flat(name);
    return [...document.querySelectorAll("body *")].some((e) => {
      const r = e.getBoundingClientRect();
      return r.height > 4 && r.top < innerHeight * 0.98 && r.bottom > 0 && r.height < innerHeight * 1.2 && (flat(e.getAttribute("aria-label") ?? "").includes(want) || flat((e as HTMLImageElement).alt ?? "").includes(want) || flat((e as HTMLElement).innerText ?? "").includes(want));
    });
  }, w.facts.name);
  if (!named) add("fix", "the business's name is not on the first screen");
  // The first screen ends where the bar at the bottom begins: words that lie wholly behind it are not cut, they are the next screen.
  const fold = await page.evaluate(() => {
    for (const e of document.elementsFromPoint(innerWidth / 2, innerHeight - 6))
      for (let x: Element | null = e; x && x !== document.body; x = x.parentElement) {
        const q = getComputedStyle(x), r = x.getBoundingClientRect();
        if (q.position === "fixed" && r.width > innerWidth * 0.8 && r.height < innerHeight * 0.25 && !/transparent|, 0(?:\.\d+)?\)$/.test(q.backgroundColor)) return r.top;
      }
    return innerHeight;
  });
  const shown = (l: Line) => (fold - l.y - l.h * 0.12) / (l.h * 0.76);
  for (const l of first.lines)
    if (!l.decor && !l.plate && l.clear > 0.6 && l.size > view.height * 0.05 && shown(l) > 0.12 && shown(l) < 0.9 && l.y > 0) add("fix", `${quote(l.text)} is cut by the bottom of the window before anyone scrolls. On the first screen big words stand whole: measure them by the height of the window as well as by its width`);
  if (first.wide > 1) add("fix", `the page is ${first.wide}px wider than the screen${await blamed(page)}`);
  // In the European Union a visitor is told at first sight that a realistic picture was made with AI (AI Act, art. 50).
  const made = w.facts.locale === "it" ? onPage(w.files, w.pictures).filter(byModel) : [], urls = made.map((p) => `/img/${p.name}`);
  let untold = made.length > 0;
  const inCode = made.some((p) => new RegExp(`(?<![A-Za-z0-9-])${p.name}(?![A-Za-z0-9-])`).test(w.files.js));
  const step = view.height * STEP;
  for (let y = 0, i = 0; i < 90; y += step, i++) {
    await scrollAt(page, y);
    await page.waitForTimeout(o.read ? 230 : 130);
    const s = (await page.evaluate(survey)) as Survey;
    if (untold) {
      const now = await page.evaluate(labelled, urls);
      if (now.says) untold = false;
      else if (now.picture || (inCode && i === 0)) {
        untold = false;
        add("stop", "a picture made with AI is seen before the words that say so: {{ai}} must be on the same screen as the first of them, easy to read");
      }
    }
    // Every second screen, the last one, and wherever words that were covered until now stand free.
    const freed = (l: Line) => free(l) && l.whole >= 0.98 && lines.get(anew.get(l.id) ?? l.id)?.read === COVERED;
    const seen = o.read && (i % 2 === 0 || y >= s.end || s.lines.some(freed)) ? await readability(page, s.lines) : null, read = seen?.read, here = new Set(s.lines.map((l) => l.id));
    if (seen) frames.push({ y: s.y / view.height, small: seen.small });
    for (const l of s.lines) {
      if (!lines.has(l.id) && !anew.has(l.id)) {
        const old = before.lines.find((b) => b.text === l.text && !here.has(b.id) && Math.abs(b.x - l.x) < 8 && (Math.abs(b.y - l.y) < 8 || Math.abs(b.y + before.y - l.y - y) < 8));
        if (old) anew.set(l.id, anew.get(old.id) ?? old.id);
      }
      const id = anew.get(l.id) ?? l.id, was = lines.get(id), got = l.clear < 0.6 ? Math.min(l.whole, 0.5) : l.whole;
      if (free(l)) {
        const k = stay.get(id) ?? { long: 0, at: i, from: i, last: i, rest: false };
        if (k.last < i - 1) k.from = i;
        [k.last, k.rest] = [i, k.rest || i === 0 || y >= s.end];
        if (i - k.from + 1 > k.long) [k.long, k.at] = [i - k.from + 1, k.from];
        stay.set(id, k);
      }
      lines.set(id, { best: Math.max(was?.best ?? 0, got), line: !was || got > was.best ? l : was.line, read: Math.max(was?.read ?? 0, read?.get(l.id) ?? 0), words: l.words.map((_, i) => Math.max(was?.words[i] ?? 0, seen?.words.get(l.id)?.[i] ?? 0)), size: Math.max(was?.size ?? 0, got >= 0.97 ? l.size : 0) });
    }
    before = { y, lines: s.lines };
    for (const c of s.controls) {
      const was = controls.get(c.id);
      controls.set(c.id, !was || (c.reach && !was.reach) ? c : { ...was, href: c.href });
    }
    if (!s.controls.some((c) => ours(c) && c.reach)) away.push(y / view.height);
    const strong = s.lines.filter((l) => !l.decor && !l.under && l.clear > 0.9 && l.whole > 0.6);
    for (const [A, B] of crossing(strong)) clash.set(`${quote(A.text)} and ${quote(B.text)}`, (clash.get(`${quote(A.text)} and ${quote(B.text)}`) ?? 0) + 1);
    if (y >= s.end) break;
  }
  if (o.read) {
    // Words that stood free only at a step where no photograph was taken: somebody goes back to where they were and looks.
    const missed = new Map<number, number[]>();
    for (const [id, t] of lines) if (stay.has(id) && (!t.read || t.read === COVERED) && !t.line.hidden && !t.line.decor && t.size >= 11.8) missed.set(stay.get(id)!.at, [...(missed.get(stay.get(id)!.at) ?? []), id]);
    for (const [at, ids] of [...missed].slice(0, 12)) {
      await scrollAt(page, at * step);
      await page.waitForTimeout(230);
      const now = ((await page.evaluate(survey)) as Survey).lines.filter(free), { read, words } = await readability(page, now);
      for (const l of now) {
        const id = anew.get(l.id) ?? l.id, t = lines.get(id);
        if (!t || !ids.includes(id)) continue;
        t.read = Math.max(t.read, read.get(l.id) ?? 0);
        t.words = l.words.map((_, i) => Math.max(t.words[i] ?? 0, words.get(l.id)?.[i] ?? 0));
      }
    }
  }
  const never = await page.evaluate(unseen, [...lines.keys(), ...anew.keys()]);
  // A word or two may wait for a press (a small surprise). A whole passage that never came in is a hole in the page.
  if (never.length) add(never.join(" ").length > 60 ? "fix" : "note", `never seen on the way down: ${never.slice(0, 4).map(quote).join(", ")}${never.length > 4 ? ` and ${never.length - 4} more` : ""}. What only a press brings belongs under visibility:hidden until then`);
  for (const { best, line, read, size, words } of lines.values()) {
    if (line.decor) continue;
    const least = size >= 24 || (size >= 18.6 && line.bold) ? 2.5 : 3.7;
    if (best < 0.97) add("fix", `${quote(line.text)} is never seen whole${line.short ? ": its letters are filled by a background (background-clip: text), and that ends where their box ends. Make the box as wide and as high as the letters, or the letters smaller" : ""}`);
    else if (read === COVERED) add("fix", `${quote(line.text)} always has something lying over it`);
    else if (o.read && read && !line.hidden && read < least) add(read < 1.6 ? "stop" : "fix", `${quote(line.text)} is hard to read on what is behind it (contrast ${read.toFixed(1)})`);
    else if (o.read && !line.hidden) {
      // The line as a whole can be read, and one word of it is lost.
      const lost = line.words.filter((_, i) => words[i] && words[i] < Math.min(least, 3.2)).map((w) => w.t);
      if (lost.length) add("fix", `${quote(lost.join(" "))} is hard to read where it stands in ${quote(line.text)}: what is behind it, or over it, has its colour`);
    }
    if (line.alone && best >= 0.97) add("fix", `${quote(line.text)} stands alone on a line of its own`);
    if (line.torn && best >= 0.97) add("fix", `${quote(line.torn)} is broken over two lines`);
    if (line.glued) add("fix", `${quote(line.glued)} is two words without a space: the line break between them is switched off here. Write a space beside the <br>`);
    if (size < 11.8 && best >= 0.97) add("fix", `${quote(line.text)} is too small (${size.toFixed(0)}px)`);
  }
  if (o.read) {
    // A tall passage is read while it moves; what says something in a line or two has to stand still long enough.
    const short = [...stay].filter(([id, k]) => !k.rest && k.long === 1 && lines.get(id)!.line.h < view.height * 0.35 && !lines.get(id)!.line.decor && lines.get(id)!.line.text.split(" ").length > 2).map(([id, k]) => ({ at: k.at, text: lines.get(id)!.line.text }));
    for (const [text, n] of short.length ? await stays(page, view.height, short) : []) if (n < BLINK) add("fix", `${quote(text)} can be read only for a moment: it stands whole and free for about ${Math.max(5, Math.round(n * 20) * 5)}% of a screen of scrolling, which a thumb passes in a blink. Give it half a screen`);
    for (let a = 0, b = 1; b <= frames.length; b++) {
      if (b < frames.length && alike(frames[a].small, frames[b].small)) continue;
      const n = frames[b - 1].y - frames[a].y;
      if (n > STUCK) add("fix", `nothing on the screen changes for about ${n.toFixed(1)} screens of scrolling, from ${frames[a].y.toFixed(1)} screens down: a visitor thinks the page is stuck`);
      a = b;
    }
  }
  for (const [pair, times] of clash) if (times > 1) add("fix", `words lie on words: ${pair}`);
  for (const c of controls.values()) {
    if (c.decor) continue;
    if (!c.name) add("fix", `a ${c.tag} has no name a screen reader can say${c.href ? ` (${c.href.slice(0, 40)})` : ""}`);
    if (!c.reach) add(ours(c) ? "stop" : "fix", `${quote(c.name || c.href)} can never be pressed: ${quote(c.by)} is over it, or it is outside the screen`);
    if (!c.inText && (c.w < 24 || c.h < 24)) add("fix", `${quote(c.name)} is too small to press (${Math.round(c.w)}x${Math.round(c.h)})`);
    else if (phone && !c.inText && c.tag !== "input" && c.h < 40 && ours(c)) add("note", `${quote(c.name)} is a small target for a thumb (${Math.round(c.h)}px high)`);
  }
  if (away.length > 2 && phone) add(away.length > 8 ? "fix" : "note", `no WhatsApp button on the screen for ${away.length * 0.3 > 1 ? `about ${Math.round(away.length * 0.3)} screens` : "a while"}, from ${away[0].toFixed(1)} screens down`);
  if (o.press) await pressAll(page, add);
  // Whatever was pressed, every way in must lead to the owner, with a message a person would send.
  const wa = waNumber(w.facts);
  let outsized = false;
  for (const { href, name, bare, mark, letters } of await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("a[href^='https://wa.me/'],a[href^='tel:'],a[href^='mailto:']")].map((a) => {
    const sign = a.matches("[data-wa]") ? null : a.querySelector("[data-wa]"), said = [a, ...a.querySelectorAll<HTMLElement>("*")].filter((e) => e.offsetParent && [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue!.trim()));
    return { href: a.getAttribute("href")!, name: (a.innerText || a.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim(), bare: !a.matches("[data-wa]") && !sign, mark: sign ? Math.round(sign.getBoundingClientRect().width) : 0, letters: Math.round(Math.max(0, ...said.map((e) => parseFloat(getComputedStyle(e).fontSize)))) };
  }))) {
    // A rule for the page's own drawings (svg{width:100%}) reaches the mark as well, and it grows to the width of the column.
    if (!outsized && letters && mark > Math.max(48, letters * 2.5)) {
      outsized = true;
      add("fix", `the WhatsApp mark in ${quote(name)} is ${mark}px wide beside letters of ${letters}px: a rule for your other drawings (svg{…}) reaches it too. Give [data-wa] a size of its own, about as high as its words`);
    }
    if (href.startsWith("https://wa.me/")) {
      if (bare) add("fix", `${quote(name)} opens WhatsApp and does not carry its mark: {{whatsapp}} stands right beside its words. Where your code writes the words anew, keep them in a span of their own, or the mark goes with the old ones`);
      const u = new URL(href), text = u.searchParams.get("text") ?? "";
      if (!wa || u.pathname.slice(1) !== wa) add("stop", "a WhatsApp link does not lead to the owner's number: use {{wa:…}} or kit.wa()");
      if (!text.trim() || /undefined|NaN|null|\[object|\{\{|\}\}/.test(text)) add("stop", `a WhatsApp message is broken: ${quote(text)}`);
    } else if (href.startsWith("tel:") && href.replace(/\D/g, "").slice(-8) !== w.facts.phone.replace(/\D/g, "").slice(-8)) add("stop", `a call link leads elsewhere: ${href}`);
  }
  for (const e of new Set(heard.errors)) add("stop", `an error in your code: ${e}`);
  for (const m of new Set(heard.missing)) add("stop", `not found: ${m}`);
  for (const u of new Set(heard.outside)) if (!u.startsWith("https://wa.me/") && !u.startsWith(MAPS)) add("stop", `an outside address, which is blocked: ${u.slice(0, 80)}`);
  return { faults, bytes: heard.bytes };
}

/** Every button, pressed once: something has to change. */
async function pressAll(page: Page, add: (level: Fault["level"], what: string) => void) {
  const all = page.locator("button, summary, input[type=radio], input[type=checkbox]");
  for (let i = 0; i < Math.min(await all.count(), 40); i++) {
    const b = all.nth(i);
    const name = await b.evaluate((el) => ((el as HTMLElement).getAttribute("aria-label") || (el as HTMLInputElement).labels?.[0]?.innerText || (el as HTMLElement).innerText || el.id).replace(/\s+/g, " ").trim()).catch(() => "");
    if (await b.evaluate((el) => (el as HTMLButtonElement).disabled || !(el as HTMLElement).checkVisibility({ checkVisibilityCSS: true }) && !(el as HTMLInputElement).labels?.length).catch(() => true)) continue;
    const press = b.evaluate((el) => {
      const face = (el as HTMLInputElement).labels?.[0] ?? el, pinned = (() => {
        for (let e = face.parentElement; e; e = e.parentElement) if (getComputedStyle(e).position === "sticky") return e;
        return null;
      })();
      if (!pinned) face.scrollIntoView({ block: "center", behavior: "instant" });
      const w = window as unknown as { __moves: number };
      w.__moves = 0;
      new MutationObserver((m) => (w.__moves += m.length)).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
      el.addEventListener("change", () => w.__moves++, { once: true });
      (el as HTMLElement).click();
    });
    await within(PATIENCE.ms, press);
    await page.waitForTimeout(260);
    if (!(await page.evaluate(() => (window as unknown as { __moves: number }).__moves).catch(() => 1))) add("fix", `nothing happens when ${quote(name)} is pressed`);
  }
}

/** A phone turned on its side: what breaks there has to be put right, what is only less good there does not. */
const ASIDE = "phone on its side 844x390", BREAKS = /wider than the screen|without a space|never seen whole|words lie on words|can never be pressed|an error in your code|not found:/;
const aside = (f: Fault): Fault => ({ ...f, level: BREAKS.test(f.what) ? f.level : /made with AI/.test(f.what) ? "fix" : "note" });
/** The whole page, on the screens people have (or on some of them). Slow (about a minute): run when the designer thinks it is ready. */
export async function tryPage(w: Work, only?: RegExp): Promise<Fault[]> {
  const jobs: [string, { width: number; height: number }, { read?: boolean; press?: boolean }][] = [
    ["phone 390x844", SCREENS.phone, { read: true, press: true }],
    ["small phone 360x640", SCREENS["small phone"], {}],
    ["tablet 820x1180", SCREENS.tablet, {}],
    ["tablet on its side 1024x768", SCREENS["tablet on its side"], {}],
    ["laptop 1366x650", SCREENS.laptop, {}],
    ["computer 1440x900", SCREENS.computer, { read: true, press: true }],
    ["big screen 1920x1080", SCREENS["big screen"], {}],
    [ASIDE, SCREENS["phone on its side"], {}],
  ];
  const all: Fault[] = [];
  let bytes = 0;
  for (const [label, view, o] of jobs) {
    if (only && !only.test(label)) continue;
    // A busy server is slow once. A page that does not answer twice does not answer, on the other screens neither.
    const once = () => inBrowser(120_000, (b) => pass(b, w, label, view, o));
    const r = await once().catch(once).catch((e) => String((e as Error).message).split("\n")[0]);
    if (typeof r === "string") {
      all.push({ level: "stop", what: `${r} (${label})` });
      break;
    }
    all.push(...(label === ASIDE ? r.faults.map(aside) : r.faults));
    if (view.width < 500) bytes = Math.max(bytes, r.bytes);
  }
  if (bytes > 4e6) all.push({ level: "fix", what: `on a phone the page weighs ${(bytes / 1e6).toFixed(1)} MB: too much on the street (up to 3)` });
  else if (bytes > 3e6) all.push({ level: "note", what: `on a phone the page weighs ${(bytes / 1e6).toFixed(1)} MB` });
  // The same fault on several screens is one line that names them.
  const same = new Map<string, { level: Fault["level"]; at: string[] }>();
  for (const f of all) {
    const m = /^([\s\S]*) \(([^()]*\d+x\d+)\)$/.exec(f.what), key = (m ? m[1] : f.what).replace(/contrast [\d.]+/, "contrast");
    const was = same.get(key) ?? { level: f.level, at: [] };
    if (m) was.at.push(m[2]);
    if (f.level === "stop") was.level = "stop";
    same.set(key, was);
  }
  const rank = { stop: 0, fix: 1, note: 2 };
  return [...same].map(([what, v]) => ({ level: v.level, what: v.at.length ? `${what} [${v.at.join(", ")}]` : what })).sort((a, b) => rank[a.level] - rank[b.level]);
}

/** One line of a picture that stands still: where it is, how much of it is there, and how it reads on what is behind it (null: not to be measured). */
export type Stood = Pick<Line, "text" | "x" | "y" | "w" | "h" | "size" | "whole" | "alone" | "glued" | "torn" | "short" | "hidden" | "decor"> & { covered: boolean; contrast: number | null; lost: string[] };
export type Still = { png: Buffer; lines: Stood[]; crossed: [string, string][]; /** Pictures as they are laid down: pulled out of shape, or blown up. */ images: { src: string; pulled: number; blown: number }[]; heard: Heard };
/** Something that is looked at and not walked through (a post, a story): photographed once at its own size, and every line on it measured. */
export function still(w: Work, view: { width: number; height: number }, o: { read?: boolean } = {}): Promise<Still> {
  return inBrowser(60_000, async (b) => {
    const { page, heard } = await open(b, w, view);
    await pictured(page);
    await page.waitForTimeout(500);
    const png = await page.screenshot({ type: "png", timeout: PATIENCE.ms });
    if (!o.read) return { png, lines: [], crossed: [], images: [], heard };
    const s = (await page.evaluate(survey)) as Survey, { read, words } = await readability(page, s.lines);
    const crossed = await touching(page, crossing(s.lines.filter((l) => !l.decor && !l.under && l.clear > 0.9 && l.whole > 0.6)));
    const images = await page.evaluate(() => [...document.images].flatMap((i) => {
      const [w, h, W, H, fit] = [i.offsetWidth, i.offsetHeight, i.naturalWidth, i.naturalHeight, getComputedStyle(i).objectFit];
      if (!w || !h || !W || !H) return [];
      return [{ src: i.currentSrc || i.src, pulled: fit === "fill" ? Math.max(w / h / (W / H), W / H / (w / h)) : 1, blown: fit === "contain" ? Math.min(w / W, h / H) : Math.max(w / W, h / H) }];
    }));
    return {
      png, heard, images,
      crossed: crossed.map(([a, b]) => [a.text, b.text] as [string, string]),
      lines: s.lines.map((l) => {
        const r = read.get(l.id), least = l.size >= 60 ? 2.5 : 3.2, each = words.get(l.id) ?? [];
        return { text: l.text, x: l.x, y: l.y, w: l.w, h: l.h, size: l.size, whole: l.whole, alone: l.alone, glued: l.glued, torn: l.torn, short: l.short, hidden: l.hidden, decor: l.decor, covered: r === COVERED, contrast: r === undefined || r === COVERED ? null : r, lost: l.words.filter((_, i) => each[i] && each[i] < least).map((x) => x.t) };
      }),
    };
  });
}

export type { BrowserContext };
