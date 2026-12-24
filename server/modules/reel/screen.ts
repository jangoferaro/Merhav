/**
 * Where a film is seen before it is a film: the stage (stage.js) opened in a browser of its own, with the director's
 * code on it, the business's pictures and its letters. Everything is served from memory, nothing goes out. `sheet` lays
 * moments of it side by side, `watch` goes over the whole of it and says what a viewer would stumble on, `shoot` draws
 * every frame. A browser of its own, because drawing a film takes minutes and the studio's shared one is waited for.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Browser, Page } from "playwright-core";
import { family, FONTS, type FontId } from "../../../shared/brandkit";
import type { L } from "../atelier/page";
import { lettersCss } from "../atelier/page";
import { brandFontFile } from "../brandkit";
import { ffmpegPath } from "../studio/video";

export type Shot = { name: string; mime: string; cut: boolean; data: () => Buffer };
export type Beats = { first: number; step: number; drop: number | null };
export type Reel = { film: string; pictures: Shot[]; locale: L; /** The typefaces the film may use; the first is the one it uses when it names none. */ faces: FontId[]; beats: Beats };
export type Cue = [at: number, id: string, gain: number];
export type Told = { seconds: number; sounds: Cue[]; /** What the film writes with its own hand (canvas2d): nobody measures it. */ byHand?: string[] };
/** Words on the screen at one moment, as the stage wrote them down. */
export type Seen = { text: string; whole: boolean; h: number; box: [number, number, number, number]; inLayer: boolean; hidden: number | null; pale: number | null; /** The share of its letters that drown in what is behind them, while the others stand. */ weak?: number };

const HOME = "https://stage.local", FPS = 30;
const STAGE = path.join(path.dirname(fileURLToPath(import.meta.url)), "stage.js");
const HANGS = "the film stopped answering: something in its code never ends, or one frame asks far too much";
const within = <T>(ms: number, p: Promise<T>): Promise<T> => {
  let t: NodeJS.Timeout | undefined;
  p.catch(() => {});
  return Promise.race([p, new Promise<never>((_, no) => (t = setTimeout(() => no(new Error(HANGS)), ms)))]).finally(() => clearTimeout(t));
};
/** Only itself: its own code, its pictures, its letters. No address anywhere. */
const LOCK = `default-src 'none'; script-src ${HOME}; style-src 'unsafe-inline'; img-src ${HOME}; font-src ${HOME}`;

async function browser(): Promise<Browser> {
  const { chromium } = await import("playwright-core");
  return chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ["--no-sandbox", "--font-render-hinting=none", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
    handleSIGTERM: false,
    handleSIGINT: false,
    handleSIGHUP: false,
  });
}

/** What the film says went wrong, with the line of its own code. */
const plain = (e: unknown) => {
  const s = String((e as Error)?.stack ?? e), line = /film\.js:(\d+)/.exec(s)?.[1], first = String((e as Error)?.message ?? e).replace(/^page\.\w+: /, "").replace(/^Error: /, "").split("\n")[0];
  return `${first}${line ? ` (line ${line} of your film)` : ""}`;
};

async function open(b: Browser, r: Reel, scale: number): Promise<{ page: Page; told: Told }> {
  const page = await b.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 1 }), errors: string[] = [];
  page.on("pageerror", (e) => errors.push(plain(e)));
  const heaviest = Object.fromEntries(r.faces.map((id) => [family(id), Math.max(...(FONTS[id].weights as readonly number[]))]));
  const html = `<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><style>${lettersCss(r.faces)}body{margin:0}</style></head><body><canvas id="out"></canvas><script src="/stage.js"></script><script src="/film.js"></script></body></html>`;
  const js = (body: string) => ({ status: 200, contentType: "text/javascript; charset=utf-8", body });
  await page.route("**", (q) => {
    const { origin, pathname } = new URL(q.request().url());
    if (origin !== HOME) return q.abort();
    if (pathname === "/") return q.fulfill({ status: 200, contentType: "text/html; charset=utf-8", headers: { "content-security-policy": LOCK }, body: html });
    if (pathname === "/stage.js") return q.fulfill(js(fs.readFileSync(STAGE, "utf8").replace("let BEATS = { first: 0, step: 0.5, drop: null };", `let BEATS = ${JSON.stringify(r.beats)};`)));
    if (pathname === "/film.js") return q.fulfill(js(`(() => {${r.film}\n})();`));
    const [, kind, a, f] = pathname.split("/").map(decodeURIComponent);
    if (kind === "img") {
      const p = r.pictures.find((x) => x.name === a);
      if (p) return q.fulfill({ status: 200, contentType: p.mime, body: p.data() });
    }
    const face = kind === "brand-fonts" && f ? brandFontFile(a, f) : null;
    return face ? q.fulfill({ status: 200, contentType: "font/woff2", body: face }) : q.fulfill({ status: 404, body: "" });
  });
  await page.goto(`${HOME}/`, { waitUntil: "load", timeout: 30_000 });
  if (errors.length) throw new Error(errors[0]);
  const told = (await within(60_000, page.evaluate(`boot(${JSON.stringify({ scale, face: family(r.faces[0]), faces: heaviest, pictures: r.pictures.map((p) => [p.name, `/img/${encodeURIComponent(p.name)}`, p.cut]) })})`))) as Told;
  if (!(told.seconds >= 4 && told.seconds <= 60)) throw new Error("reel({ seconds }) has to say how long the film is, between 4 and 60");
  return { page, told };
}

/** Opens the film, does something with it, and closes the browser whatever happens. */
export async function onStage<T>(r: Reel, scale: number, work: (page: Page, told: Told) => Promise<T>): Promise<T> {
  const b = await browser();
  try {
    const { page, told } = await open(b, r, scale);
    return await work(page, told);
  } catch (e) {
    throw new Error(plain(e));
  } finally {
    await within(5000, b.close()).catch(() => {});
  }
}

const jpgOf = async (page: Page, t: number, o = "{}", q = 0.92, patience = 45_000) =>
  Buffer.from(((await within(patience, page.evaluate(`(frameAt(${t}, ${o}), canvas.toDataURL("image/jpeg", ${q}))`))) as string).slice(23), "base64");

/** Moments side by side, each with its second written under it. */
export function sheet(r: Reel, times: number[] | ((seconds: number) => number[]), o: { across?: number; wide?: number } = {}): Promise<{ jpg: Buffer; at: number[] }> {
  return onStage(r, 0.5, async (page, told) => {
    const sharp = (await import("sharp")).default, at = (typeof times === "function" ? times(told.seconds) : times).map((t) => Math.max(0, Math.min(told.seconds - 1 / FPS, t))).slice(0, 16);
    const across = Math.min(at.length, o.across ?? (at.length > 8 ? 6 : at.length > 4 ? Math.ceil(at.length / 2) : at.length)), w = o.wide ?? (at.length <= 3 ? 540 : at.length <= 8 ? 360 : 300), h = Math.round((w * 16) / 9), gap = 10, foot = 26;
    const tiles = [];
    for (const [i, t] of at.entries()) {
      const x = gap + (i % across) * (w + gap), y = gap + Math.floor(i / across) * (h + foot + gap);
      tiles.push({ input: await sharp(await jpgOf(page, t)).resize(w, h).toBuffer(), left: x, top: y });
      tiles.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${foot}"><text x="${w / 2}" y="19" font-family="sans-serif" font-size="17" text-anchor="middle" fill="#ddd">${t.toFixed(2)} s</text></svg>`), left: x, top: y + h });
    }
    const jpg = await sharp({ create: { width: gap + across * (w + gap), height: gap + Math.ceil(at.length / across) * (h + foot + gap), channels: 3, background: "#26282b" } }).composite(tiles).jpeg({ quality: 86 }).toBuffer();
    return { jpg, at };
  });
}

/** One moment of the watch: what was written, how light the screen was in 9 by 16 places, how long it took to draw. */
export type Moment = { t: number; seen: Seen[]; light: number[]; ms: number };
/** Goes over the whole film, ten times a second, small; where words stand still it also measures them against what is behind them. */
export function watch(r: Reel, step = 0.1): Promise<{ told: Told; moments: Moment[] }> {
  return onStage(r, 0.25, async (page, told) => {
    const moments: Moment[] = [];
    for (let t = 0; t < told.seconds - 1e-6; t += step) moments.push((await within(45_000, page.evaluate(`measure(${t.toFixed(3)})`))) as Moment);
    told.byHand = (await page.evaluate("BYHAND")) as string[];
    return { told, moments };
  });
}

/** How many browsers draw together: each keeps about two processors busy. */
const HANDS = () => Math.max(1, Math.min(8, Math.floor((Number(process.env.REEL_HANDS) || os.availableParallelism() / 1.5))));
/** Draws every frame and hands them to ffmpeg in their order: a silent film. */
export async function shoot(r: Reel, file: string, o: { scale?: number; tell?: (share: number) => void } = {}): Promise<{ told: Told; frames: number; ms: number }> {
  const t0 = Date.now(), hands = await Promise.all(Array.from({ length: HANDS() }, browser));
  try {
    const all = await Promise.all(hands.map((b) => open(b, r, o.scale ?? 1))), told = all[0].told, frames = Math.round(told.seconds * FPS), ready = new Map<number, Buffer>();
    const ff = spawn(ffmpegPath(), ["-y", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "medium", "-pix_fmt", "yuv420p", "-crf", "21", "-maxrate", "12M", "-bufsize", "18M", "-movflags", "+faststart", file], { stdio: ["pipe", "ignore", "pipe"] });
    let said = "", next = 0, written = 0, wake: (() => void)[] = [];
    ff.stderr.on("data", (d) => (said = (said + d).slice(-3000)));
    const done = new Promise<void>((ok, no) => ff.on("error", no).on("close", (c) => (c === 0 ? ok() : no(new Error(`ffmpeg failed (${c}): ${said.split("\n").slice(-3).join(" ")}`)))));
    done.catch(() => {});
    ff.stdin.on("error", () => {});
    const draw = async (page: Page) => {
      while (next < frames) {
        const n = next++;
        // Nobody runs far ahead of the one who writes: the frames in between lie in memory.
        while (n - written > 90) await new Promise<void>((go) => wake.push(go));
        ready.set(n, await jpgOf(page, n / FPS, "{}", 0.95, 180_000));
        for (let b = ready.get(written); b; b = ready.get(written)) {
          ready.delete(written++);
          if (!ff.stdin.write(b)) await Promise.race([new Promise((go) => ff.stdin.once("drain", go)), done]);
        }
        wake.forEach((go) => go());
        wake = [];
        if (n % 15 === 0) o.tell?.(written / frames);
      }
    };
    await Promise.all(all.map((s) => draw(s.page)));
    ff.stdin.end();
    await done;
    return { told, frames, ms: Date.now() - t0 };
  } catch (e) {
    throw new Error(plain(e));
  } finally {
    await Promise.all(hands.map((b) => within(5000, b.close()).catch(() => {})));
  }
}
