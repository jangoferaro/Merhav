// 7D.14-T5: shared helpers for the browser flows. Everything goes through the real UI of a locally running
// server (scripts/e2e7d14/start.sh): no paid providers, no keys, dummy data only.
import { createRequire } from "node:module";
import fs from "node:fs";
import { he } from "../../shared/i18n/he";
import { it as itDict } from "../../shared/i18n/it";
import type { Browser, BrowserContext, Page } from "playwright";

const require = createRequire(import.meta.url);
export const { chromium, devices } = require("playwright") as typeof import("playwright");

export type Market = "he" | "it";
export type DeviceName = "desktop" | "iphone13" | "android-small";
export const DEVICES: Record<DeviceName, Record<string, unknown>> = {
  desktop: { viewport: { width: 1366, height: 900 } },
  iphone13: { ...devices["iPhone 13"] },
  // A small Android phone (360 px wide), the narrowest common screen.
  "android-small": { ...devices["Galaxy S8"] },
};

export function dict(m: Market) {
  const d = (m === "he" ? he : itDict) as Record<string, string>;
  return (k: string, vars: Record<string, string | number> = {}) => {
    const s = d[k];
    if (s === undefined) throw new Error(`no i18n key ${k}`);
    return s.replace(/\{(\w+)\}/g, (_, v) => String(vars[v] ?? `{${v}}`));
  };
}

export type Row = { flow: string; check: string; market: Market; device: DeviceName; pass: boolean; detail?: string; shot?: string };

export class Run {
  rows: Row[] = [];
  errors: string[] = [];
  constructor(public market: Market, public device: DeviceName, public base: string, public out: string, public scale = 1) {
    fs.mkdirSync(out, { recursive: true });
  }
  ok(flow: string, check: string, pass: boolean, detail = "", shot = "") {
    this.rows.push({ flow, check, market: this.market, device: this.device, pass, detail: detail.slice(0, 400), shot });
    console.log(`${pass ? "PASS" : "FAIL"} [${this.market}/${this.device}] ${flow} · ${check}${detail ? " · " + detail.slice(0, 200) : ""}`);
  }
  async ctx(browser: Browser): Promise<BrowserContext> {
    const c = await browser.newContext({
      ...DEVICES[this.device],
      deviceScaleFactor: this.scale,
      locale: this.market === "he" ? "he-IL" : "it-IT",
      timezoneId: this.market === "he" ? "Asia/Jerusalem" : "Europe/Rome",
    });
    return c;
  }
  watch(page: Page, who: string) {
    page.on("pageerror", (e) => this.errors.push(`${who} pageerror ${e.message.slice(0, 200)}`));
    page.on("response", (r) => {
      if (r.status() >= 500) this.errors.push(`${who} HTTP ${r.status()} ${r.request().method()} ${r.url().replace(/^https?:\/\/[^/]+/, "")}`);
    });
    page.on("dialog", (d) => d.accept());
  }
  async shot(page: Page, name: string, full = false) {
    const f = `${this.market}-${this.device}-${name}.png`;
    await page.screenshot({ path: `${this.out}/${f}`, fullPage: full });
    return f;
  }
}

// Words that must not reach a Hebrew or Italian owner (H's list, plus a few the new screens could leak).
const ENGLISH = /\b(the|and|you|your|save|cancel|delete|add|staff|service|services|booking|bookings|payment|payments|request|balance|loading|error|undefined|null|NaN|minutes|price|room|rooms|unit|units|edit|close|open|new|settings|team|agents|week|day|today|tomorrow|forbidden|not found|invalid|paused|resume|pause|failed|pending|confirmed|cancelled|owner|member)\b/i;

/** What a person would notice on the screen: direction, overflow, English, raw keys. */
export async function audit(page: Page, market: Market) {
  return page.evaluate(
    ({ src, market }) => {
      // "team" and "staff" are ordinary Italian words (il team, lo staff).
      const EN = new RegExp(market === "it" ? src.replace("|staff", "").replace("|team", "") : src, "i");
      const dir = document.documentElement.dir || getComputedStyle(document.body).direction;
      const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const leaks = new Set<string>();
      const keys = new Set<string>();
      const offscreen: string[] = [];
      const squeezed: string[] = [];
      for (const el of Array.from(document.querySelectorAll("body *"))) {
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (el.closest("code,[dir=ltr] code,pre")) continue;
        const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => (n.textContent ?? "").trim()).join(" ");
        if (own && EN.test(own) && !/@|https?:|\/b\//.test(own)) leaks.add(own.slice(0, 70));
        if (own && /\b[a-z]+\.[a-z]+[A-Za-z.]*\b/.test(own) && /^(calendar|setup|team|agents?|plan|pay|outbox|approvals|welcome|common|err|booking|settings)\./.test(own.trim())) keys.add(own.slice(0, 60));
        for (const a of ["placeholder", "aria-label", "title"]) {
          const v = el.getAttribute(a);
          if (v && EN.test(v)) leaks.add(`${a}=${v.slice(0, 50)}`);
        }
        // A few words squeezed into a narrow column, one word per line (a phone layout problem).
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4;
        if (own.length > 8 && own.includes(" ") && r.width < 90 && r.height > lh * 2.6 && cs.display !== "inline") squeezed.push(own.slice(0, 40));
        if (own && (r.right > innerWidth + 2 || r.left < -2) && cs.position !== "fixed" && !el.closest("[class*=overflow-x-auto],[class*=overflow-auto]")) offscreen.push(own.slice(0, 40));
      }
      const wantDir = market === "he" ? "rtl" : "ltr";
      return { dir, dirOk: dir === wantDir, lang: document.documentElement.lang, overflow, leaks: [...leaks].slice(0, 12), keys: [...keys], offscreen: offscreen.slice(0, 8), squeezed: squeezed.slice(0, 6) };
    },
    { src: ENGLISH.source, market }
  );
}

export async function settle(page: Page, ms = 600) {
  await page.waitForLoadState("networkidle").catch(() => undefined);
  await page.waitForTimeout(ms);
}

export function dayISO(offset: number, tz: string) {
  const d = new Date(Date.now() + offset * 864e5);
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Text the owner reads in an element (whitespace folded). */
export const text = async (page: Page, sel = "main") => ((await page.locator(sel).first().innerText().catch(() => "")) || "").replace(/\s+/g, " ");
