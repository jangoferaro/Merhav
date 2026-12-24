/**
 * The part of the delivery check (siteInspect.ts) that a person would do by hand: open the business page in a real
 * browser, once as a phone and once as a computer, look at every word and picture, press every button, and see where
 * each one leads. Nothing is sent and nobody is contacted: an address outside our own server is written down and
 * stopped there. Works on any page address, so the tests give it pages with a known fault in each.
 */
import type { Browser, BrowserContext, Page } from "playwright-core";
import { withBrowser } from "./studio/render";

export type Spot = "phone" | "desktop";
export type Fault = {
  key:
    | "notOpen" | "request" | "image" | "unnamed" | "covered" | "dead" | "badLink" | "wrongContact" | "message" | "tiny"
    | "wide" | "cut" | "small" | "pale" | "hidden" | "firstScreen" | "heading";
  what: string;
  at: Spot;
  /** A way to reach the business: a fault here is not a matter of taste, customers are lost. */
  wayIn?: boolean;
};
export type Want = {
  /** The owner's number as they gave it, and their e-mail: every way in must lead to these. */
  phone: string;
  email: string;
  locale: "he" | "it";
  headers?: Record<string, string>;
};
export type BrowserReport = { faults: Fault[]; controls: number; messages: number; pages: number; outside: string[]; shots: { at: Spot; jpeg: Buffer }[] };

const VIEW: Record<Spot, { width: number; height: number }> = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };
const digits = (s: string) => s.replace(/\D/g, "");
/** The same number, however it is written (+972-52…, 052…): its last eight digits. */
const sameNumber = (a: string, b: string) => digits(a).length >= 8 && digits(a).slice(-8) === digits(b).slice(-8);
const short = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 60);

type Control = { i: number; tag: string; name: string; href: string; w: number; h: number; covered: string; inText: boolean; wayIn: boolean; composer: boolean };
type Survey = {
  h1: number; dir: string; words: number; scrollW: number; innerW: number;
  controls: Control[]; images: { src: string; ok: boolean }[]; anchors: string[];
  wide: string[]; cut: string[]; small: string[]; pale: string[]; hidden: string[];
};

/** Everything that can be read off the page without pressing anything. Runs inside the page. */
function survey(): Survey {
  const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  const seen = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && (el as HTMLElement).checkVisibility({ checkVisibilityCSS: true });
  };
  const zoomOf = (el: Element) => (el as Element & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
  const pen = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  const seenColors = new Map<string, number[]>();
  const rgba = (css: string) => {
    let c = seenColors.get(css);
    if (!c) {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = css;
      pen.fillRect(0, 0, 1, 1);
      const d = pen.getImageData(0, 0, 1, 1).data;
      seenColors.set(css, (c = [d[0], d[1], d[2], d[3] / 255]));
    }
    return c;
  };
  const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  /** What is behind this element's words; null when it is a picture (nothing to measure against). */
  const behind = (el: Element) => {
    const stack: number[][] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage !== "none") return null;
      const b = rgba(s.backgroundColor);
      if (b[3] > 0) stack.push(b);
      if (b[3] > 0.99) break;
    }
    return stack.reverse().reduce((under, b) => [...over(b, under), 1], [255, 255, 255, 1]);
  };
  const lum = (c: number[]) => {
    const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: number[], b: number[]) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const faded = (el: Element) => {
    let o = 1;
    for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o;
  };
  /** Inside something the visitor can scroll sideways (a strip of pictures): going past the screen's edge is the point. */
  const strip = (el: Element) => {
    for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth) return true;
    return false;
  };

  const out: Survey = { h1: 0, dir: getComputedStyle(document.querySelector("main") ?? document.body).direction, words: 0, scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth, controls: [], images: [], anchors: [], wide: [], cut: [], small: [], pale: [], hidden: [] };
  out.h1 = [...document.querySelectorAll("h1")].filter(seen).length;
  out.anchors = [...document.querySelectorAll("[id]")].map((e) => e.id);
  out.images = [...document.images].filter((im) => seen(im) || !im.complete || !im.naturalWidth).map((im) => ({ src: im.currentSrc || im.src, ok: im.complete && im.naturalWidth > 0 }));

  // Every piece of text a visitor reads.
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const done = new Set<Element>();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    const text = clean(n.textContent);
    if (!el || !text || done.has(el) || /^(SCRIPT|STYLE|NOSCRIPT|OPTION|TITLE)$/.test(el.tagName)) continue;
    done.add(el);
    if (!seen(el) || getComputedStyle(el).clipPath === "inset(50%)") continue;
    out.words += text.split(" ").length;
    const s = getComputedStyle(el);
    const px = parseFloat(s.fontSize) * zoomOf(el);
    const line = document.createRange();
    line.selectNodeContents(n);
    const r = line.getBoundingClientRect();
    if ((r.right > window.innerWidth + 2 || r.left < -2) && !strip(el)) out.wide.push(text);
    if (/hidden|clip/.test(s.overflowX) && el.scrollWidth - el.clientWidth > 2) out.cut.push(text);
    if (px < 11.5 && /[\p{L}\d]/u.test(text)) out.small.push(text);
    const o = faded(el);
    if (o < 0.1) {
      out.hidden.push(text);
      continue;
    }
    const bg = behind(el);
    if (bg && /[\p{L}\d]/u.test(text)) {
      const ink = rgba(s.color);
      const big = px >= 24 || (px >= 18.6 && Number(s.fontWeight) >= 700);
      if (ratio(over([...ink.slice(0, 3), ink[3] * o], bg), bg) < (big ? 2.95 : 4.45)) out.pale.push(text);
    }
  }

  // Every link, button and field. Each is brought to the middle of the screen, and must be the thing under the finger there.
  const main = document.querySelector("[data-way]");
  [...document.querySelectorAll<HTMLElement>("a[href], button, summary, input, textarea, select, [role=button]")].filter(seen).forEach((el, i) => {
    el.setAttribute("data-inspect", String(i));
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const box = el.getClientRects()[0] ?? el.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    const href = el.getAttribute("href") ?? "";
    const labels = (el as HTMLInputElement).labels;
    out.controls.push({
      i,
      tag: el.tagName.toLowerCase(),
      name: clean(el.getAttribute("aria-label")) || clean(el.innerText) || clean(labels?.[0]?.innerText) || clean(el.querySelector("img")?.alt) || clean(el.querySelector("[aria-label]")?.getAttribute("aria-label")) || clean(el.getAttribute("title")),
      href,
      w: box.width,
      h: box.height,
      covered: hit && (el.contains(hit) || (hit.contains(el) && !!labels?.length)) ? "" : clean((hit as HTMLElement | null)?.innerText).slice(0, 40) || hit?.tagName.toLowerCase() || "nothing",
      // A link inside a sentence is as tall as its line, and that is fine.
      inText: el.tagName === "A" && getComputedStyle(el).display === "inline" && clean(el.parentElement?.innerText).length > clean(el.innerText).length + 12,
      wayIn: el === main || /^(https:\/\/wa\.me\/|tel:|mailto:)/.test(href),
      composer: !!el.closest("[data-composer]"),
    });
  });
  window.scrollTo({ top: 0, behavior: "instant" });
  return out;
}

/** The message and the number a link opens, for WhatsApp and for mail. */
function letter(href: string) {
  try {
    const u = new URL(href);
    if (u.hostname === "wa.me") return { to: u.pathname.slice(1), text: u.searchParams.get("text") ?? "" };
    if (u.protocol === "mailto:") return { to: decodeURIComponent(u.pathname), text: u.searchParams.get("body") ?? "" };
  } catch {
    /* not an address */
  }
  return null;
}

async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    // Down the page and back, so whatever appears on the way has appeared.
    for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight * 0.7) {
      window.scrollTo({ top: y, behavior: "instant" });
      await new Promise((r) => setTimeout(r, 50));
    }
    window.scrollTo({ top: 0, behavior: "instant" });
    await Promise.race([Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))), new Promise((r) => setTimeout(r, 1800))]);
  });
}

async function look(ctx: BrowserContext, url: string, at: Spot, want: Want, seen: { outside: string[] }, shot: boolean) {
  const faults: Fault[] = [];
  const add = (key: Fault["key"], what: string, wayIn = false) => faults.push({ key, what: short(what), at, ...(wayIn ? { wayIn } : {}) });
  const origin = new URL(url).origin;
  const page = await ctx.newPage();
  page.on("pageerror", (e) => add("notOpen", e.message));
  page.on("response", (r) => {
    if (r.status() < 400 || !r.url().startsWith(origin)) return;
    if (r.request().resourceType() === "image") add("image", new URL(r.url()).pathname);
    else if (r.request().resourceType() !== "font") add("request", `${r.status()} ${new URL(r.url()).pathname}`);
  });
  const open = async () => {
    await page.goto(url, { waitUntil: "load", timeout: 20_000 });
    await page.waitForSelector("h1", { timeout: 10_000 });
  };
  try {
    await open();
  } catch (e) {
    add("notOpen", (e as Error).message.split("\n")[0]);
    await page.close();
    return { faults, controls: 0, messages: 0, links: [] as string[], jpeg: null, opened: false };
  }

  // What a visitor can do on the first screen, before any scrolling (phones only: that is where it decides).
  await page.evaluate(() => document.fonts.ready);
  if (at === "phone") {
    const late = await page.evaluate(() => {
      const ways = [...document.querySelectorAll<HTMLElement>("[data-way], a[href^='https://wa.me/'], a[href^='tel:'], a[href^='mailto:']")];
      const here = ways.some((el) => {
        const r = el.getBoundingClientRect();
        return r.height > 1 && r.top >= 0 && r.bottom <= window.innerHeight && el.checkVisibility({ checkVisibilityCSS: true });
      });
      return ways.length > 0 && !here;
    });
    if (late) add("firstScreen", "");
  }
  await settle(page);
  const s = await page.evaluate(survey);
  const jpeg = shot ? await page.screenshot({ type: "jpeg", quality: 70, fullPage: true }) : null;

  if (s.h1 !== 1) add("heading", String(s.h1));
  if (s.dir !== (want.locale === "he" ? "rtl" : "ltr") && !new URL(url).searchParams.get("lang")) add("heading", s.dir);
  if (s.scrollW > s.innerW + 1 && !s.wide.length) add("wide", `${s.scrollW - s.innerW}px`);
  for (const [key, list] of [["wide", s.wide], ["cut", s.cut], ["small", s.small], ["pale", s.pale], ["hidden", s.hidden]] as const) for (const t of list) add(key, t);
  for (const im of s.images) if (!im.ok) add("image", im.src.startsWith("data:") ? "data:" : new URL(im.src, url).pathname);

  const links = new Set<string>();
  for (const c of s.controls) {
    if (!c.name) add("unnamed", c.href || c.tag, c.wayIn);
    if (c.covered) add("covered", c.name || c.href, c.wayIn || c.composer);
    if (at === "phone" && !c.inText && c.tag !== "select" && (c.w < 24 || c.h < 24)) add("tiny", c.name || c.href);
    if (c.tag !== "a") continue;
    const to = letter(c.href);
    if (/^tel:/.test(c.href)) {
      if (!sameNumber(c.href, want.phone)) add("wrongContact", c.name, true);
    } else if (to) {
      if (c.href.startsWith("mailto:") ? to.to.toLowerCase() !== want.email.trim().toLowerCase() : !sameNumber(to.to, want.phone)) add("wrongContact", c.name, true);
      if (/\{[a-z]+\}|undefined|\[[^\]]+\]/.test(to.text)) add("message", to.text, true);
    } else if (c.href.startsWith("#")) {
      if (c.href.length < 2 || !s.anchors.includes(decodeURIComponent(c.href.slice(1)))) add("badLink", c.name);
    } else if (/^(javascript:|$)/.test(c.href)) add("dead", c.name);
    else {
      const u = new URL(c.href, url);
      if (u.origin === origin && u.pathname !== new URL(url).pathname) links.add(u.href);
    }
  }
  const messages = await tryComposer(page, want, seen, add);
  await tryMain(page, seen, add);
  if (at === "phone") await tryButtons(page, seen, add, open);
  await page.close();
  return { faults, controls: s.controls.length, messages, links: [...links], jpeg, opened: true };
}

type Add = (key: Fault["key"], what: string, wayIn?: boolean) => void;
/** Waits for something to happen, a moment longer on a busy machine. */
async function soon(happened: () => boolean, page: Page) {
  for (let i = 0; i < 20 && !happened(); i++) await page.waitForTimeout(100);
  return happened();
}

/** The ready message: for every service, with an answer, and in the visitor's own words, what is shown is exactly what opens. */
async function tryComposer(page: Page, want: Want, seen: { outside: string[] }, add: Add) {
  const box = page.locator("[data-composer]");
  if (!(await box.count())) return 0;
  const send = box.locator("a[data-way]");
  const area = box.locator("textarea");
  let n = 0;
  const same = async (label: string) => {
    const text = await area.inputValue();
    const to = letter((await send.getAttribute("href")) ?? "");
    n++;
    if (!to || to.text !== text || !text.trim()) add("message", label || text, true);
    else if (to.to.includes("@") ? to.to.toLowerCase() !== want.email.trim().toLowerCase() : !sameNumber(to.to, want.phone)) add("wrongContact", label, true);
    return text;
  };
  await same("");
  const chips = box.locator("fieldset button");
  const count = await chips.count();
  for (let i = 0; i < count; i++) {
    const label = short(await chips.nth(i).innerText());
    if (!(await chips.nth(i).click({ timeout: 3000 }).then(() => true, () => false))) {
      add("covered", label, true);
      continue;
    }
    const text = await same(label);
    // The last one is "something else"; the others name what was picked.
    if (i < count - 1 && !text.includes(label.slice(0, 40))) add("message", label, true);
  }
  const answer = box.locator("input");
  if (await answer.count()) {
    await answer.first().fill("Zoe 7");
    if (!(await same("Zoe 7")).includes("Zoe 7")) add("message", "Zoe 7", true);
  }
  await area.fill("1234 & 5678?\n#");
  await same("1234 & 5678?");
  const before = seen.outside.length;
  if (/^https:/.test((await send.getAttribute("href")) ?? "")) {
    await send.click({ timeout: 3000 }).catch(() => {});
    if (!(await soon(() => seen.outside.slice(before).some((u) => u.startsWith("https://wa.me/")), page))) add("dead", short(await send.innerText()), true);
  }
  return n;
}

/** The page's main button, pressed like a visitor would. */
async function tryMain(page: Page, seen: { outside: string[] }, add: Add) {
  // Some pages keep one button for the phone and one for the computer: the one a visitor sees is the one to press.
  const main = page.locator("a[data-way]:visible").first();
  if (!(await main.count())) {
    const lost = page.locator("a[data-way]").first();
    if (await lost.count()) add("dead", short((await lost.textContent()) ?? ""), true);
    return;
  }
  const href = (await main.getAttribute("href")) ?? "";
  if (!/^https?:/.test(href)) return; // a call or a mail opens the phone's own app; the address itself was checked above
  const name = short(await main.innerText());
  const before = seen.outside.length;
  await main.click({ timeout: 3000 }).catch(() => {});
  if (!(await soon(() => seen.outside.slice(before).some((u) => u.split("?")[0] === href.split("?")[0]), page))) add("dead", name, true);
}

/** Every other button: pressing it has to change something. */
async function tryButtons(page: Page, seen: { outside: string[] }, add: Add, open: () => Promise<void>) {
  const list = page.locator("button:visible, summary:visible");
  for (let i = 0; i < Math.min(await list.count(), 24); i++) {
    const b = list.nth(i);
    if (await b.evaluate((el) => !!el.closest("[data-composer]") || (el as HTMLButtonElement).disabled)) continue;
    const name = short((await b.getAttribute("aria-label")) || (await b.innerText()));
    await page.evaluate(() => {
      const w = window as unknown as { __moves: number };
      w.__moves = 0;
      new MutationObserver((m) => (w.__moves += m.length)).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    const [before, was] = [seen.outside.length, page.url()];
    const pressed = await b.click({ timeout: 3000 }).then(() => true, () => false);
    await page.waitForTimeout(350);
    const moved = await page.evaluate(() => (window as unknown as { __moves: number }).__moves).catch(() => 1);
    if (!pressed || (!moved && seen.outside.length === before && page.url() === was)) add("dead", name);
    // A window it opened (the chat) must not stand over the next button.
    if (page.url() !== was || (await page.locator("iframe:visible, [role=dialog]:visible").count())) await open();
  }
}

/** The page's own inner pages (booking, privacy, articles) open and have something to read. */
async function visit(ctx: BrowserContext, href: string, add: (key: Fault["key"], what: string) => void) {
  const page = await ctx.newPage();
  let bad = "";
  page.on("response", (r) => {
    if (r.status() >= 400 && r.url().startsWith(new URL(href).origin) && !/image|font/.test(r.request().resourceType())) bad ||= `${r.status()}`;
  });
  page.on("pageerror", (e) => (bad ||= e.message));
  try {
    await page.goto(href, { waitUntil: "networkidle", timeout: 15_000 });
    if (!bad && (await page.evaluate(() => document.body.innerText.trim().length)) < 30) bad = "empty";
  } catch (e) {
    bad = (e as Error).message.split("\n")[0];
  }
  if (bad) add("badLink", decodeURIComponent(new URL(href).pathname));
  await page.close();
}

/** Opens the page as a phone and as a computer and tries everything on it. */
export function inspectPage(url: string, want: Want, opts: { shots?: boolean } = {}): Promise<BrowserReport> {
  return withBrowser(async (b: Browser) => {
    const out: BrowserReport = { faults: [], controls: 0, messages: 0, pages: 0, outside: [], shots: [] };
    const origin = new URL(url).origin;
    const links = new Set<string>();
    for (const at of ["phone", "desktop"] as const) {
      // Not Playwright's isMobile: there a page that is too wide makes the screen itself wider, so that very fault is not seen
      // and presses land beside the buttons.
      const ctx = await b.newContext({ viewport: VIEW[at], hasTouch: at === "phone", locale: want.locale === "he" ? "he-IL" : "it-IT", serviceWorkers: "block" });
      ctx.setDefaultTimeout(5000);
      try {
        // Our bundler names inner functions with a helper the page does not have.
        await ctx.addInitScript("window.__name ??= (f) => f");
        await ctx.route("**", (r) => {
          const u = r.request().url();
          if (/^(data|blob|about):/.test(u)) return r.continue();
          if (u.startsWith(`${origin}/`)) return r.continue(want.headers ? { headers: { ...r.request().headers(), ...want.headers } } : undefined);
          out.outside.push(u);
          return r.abort();
        });
        const seen = await look(ctx, url, at, want, out, !!opts.shots);
        out.faults.push(...seen.faults);
        out.controls += seen.controls;
        out.messages += seen.messages;
        if (!seen.opened) break;
        if (seen.jpeg) out.shots.push({ at, jpeg: seen.jpeg });
        for (const l of seen.links) links.add(l);
        if (at === "desktop")
          for (const l of [...links].slice(0, 8)) {
            out.pages++;
            await visit(ctx, l, (key, what) => out.faults.push({ key, what: short(what), at }));
          }
      } finally {
        await ctx.close();
      }
    }
    // The same fault on both screens is one fault, and what costs customers comes first.
    out.faults.sort((a, b) => Number(!!b.wayIn) - Number(!!a.wayIn));
    const known = new Set<string>();
    out.faults = out.faults.filter((f) => !known.has(`${f.key}|${f.what}`) && known.add(`${f.key}|${f.what}`));
    return out;
  }, 90_000);
}
