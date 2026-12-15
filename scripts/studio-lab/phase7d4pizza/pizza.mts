/**
 * 7D.4 pizza experiment (approved alone): AI only as raw material around the REAL pizza.
 *
 *  - Hard cap: $0.50 in all, every paid call (input, output, edits, retries) summed in its own ledger, which is
 *    written and fsync'd BEFORE each call (a worst-case reservation that stays charged if the answer is lost) and
 *    settled after it from the usage OpenAI returns. No money left over from other experiments is used.
 *  - At most 4 pictures. Medium first; high only within what is left. No SDK retries, no automatic retry.
 *  - Route B: an AI edit of the photo's surroundings (the pizza is masked as "do not change").
 *  - Route C: a new setting from text only, with an empty place for the pizza; our engine puts the real pizza in.
 *  - Route A (local only) and all compositing (same 4:5 frame, same copy, same pizza layer, protected and checked
 *    against the source) are done afterwards by our engine, outside this script: it makes no picture with text.
 *  - Model: gpt-image-2.6-sunburst if this account has it (free check), else -flare, else gpt-image-2.
 * Reads OPENAI_API_KEY from this machine's environment and never prints it.
 * Usage: tsx pizza.mts <out-dir> [--dry]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CAP_USD = 0.5;
export const MAX_PICTURES = 4;
const PRICES = { textIn: 5, imageIn: 8, out: 30 }; // USD per 1M tokens, standard, verified 2026-12-15 (developers.openai.com/api/docs/pricing)
const W = 1024, H = 1280; // exactly 4:5 (2.5/2.6 custom size: multiples of 16, >= 655,360 px)

/** The pizza in the source photo (an ellipse, fractions of the photo) and where it sits in the shared 4:5 frame. */
export const PIZZA = { cx: 0.49, cy: 0.475, rx: 0.505, ry: 0.455 };
/** In the final 1080x1350 frame: the source photo is scaled to 900 px wide at x -150, y 420 (it runs off left/bottom). */
export const PLACE = { x: -150, y: 420, w: 900 };

type Entry = { at: string; id: string; kind: "check" | "reserve" | "settle" | "blocked"; usd: number; status?: number; usage?: unknown; model?: string; note?: string };
const readLedger = (f: string): Entry[] => (fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const spentIn = (l: Entry[]) => l.reduce((s, e) => s + (e.kind === "reserve" || e.kind === "settle" ? e.usd : 0), 0);
function append(f: string, e: Entry) {
  const fd = fs.openSync(f, "a");
  fs.writeSync(fd, JSON.stringify(e) + "\n");
  fs.fsyncSync(fd);
  fs.closeSync(fd);
}

/** OpenAI's published token calculator (image-generation guide), for the worst-case reservation. */
export function outTokens(model: string, w: number, h: number, q: "medium" | "high") {
  const six = /^gpt-image-2\.6-/.test(model);
  const o = /^gpt-image-2\.[56]-/.test(model) ? { medium: 24, high: 48 }[q] : { medium: 48, high: 96 }[q];
  const s = o / (Math.max(w, h) / Math.min(w, h));
  const c = Math.floor(s);
  const d = s - c === 0.5 ? c + (c % 2) : Math.round(s);
  const f = (w >= h ? o : d) * (w >= h ? d : o);
  const p = Math.ceil((f * (2e6 + w * h)) / 4e6);
  return six ? Math.ceil(p * { medium: 3.3, high: 1 }[q]) : p;
}
/** Worst case: 1.5x the calculator's output, 3,000 image-input tokens per input picture (mask included), the prompt at 1 token per 2 chars. */
export function reserveFor(model: string, q: "medium" | "high", inputs: number, promptChars: number, size: [number, number]) {
  const usd = (outTokens(model, size[0], size[1], q) * 1.5 * PRICES.out + inputs * 3000 * PRICES.imageIn + (promptChars / 2) * PRICES.textIn) / 1e6;
  return +usd.toFixed(4);
}
/** What it actually cost, from the usage OpenAI returns; null when it cannot be read (the reservation then stays). */
export function costFromUsage(u: any): number | null {
  if (!u || typeof u.output_tokens !== "number") return null;
  const img = u.input_tokens_details?.image_tokens ?? 0;
  const txt = u.input_tokens_details?.text_tokens ?? Math.max(0, (u.input_tokens ?? 0) - img);
  return (u.output_tokens * PRICES.out + img * PRICES.imageIn + txt * PRICES.textIn) / 1e6;
}

const KEEP = "Keep the pizza exactly as it is: the same tomato sauce, the same amount and spread of mozzarella, the same crust, size, shape and colour. Add nothing on it or around its rim: no basil, no herbs, no oil, no slices, no other food, no hands, no utensils on it.";
const SET =
  "Overhead photograph, shot straight down, of a dark matte charcoal stone counter in a small Neapolitan pizzeria at night. A light dusting of flour and semolina near where the pizza's crust meets the counter. One soft warm light from the upper right, as from the mouth of a wood oven, falling off into deep shadow at the edges. Natural, real, a little imperfect; true colours, no glossy advertising look. The upper right part of the frame stays calm and dark, with no objects (type will be set there).";
const NO_TEXT = "No text, no letters, no numbers, no logos, no watermarks.";
export const PROMPT_B = `Change only the surroundings of this pizza. ${SET} ${KEEP} ${NO_TEXT}`;
export const PROMPT_C = `${SET} The counter is empty: in the lower left there is a bare round place where a pizza will be set later, about two thirds of the frame wide and running off the left and bottom edges; leave it as plain counter, with no pizza, no plate and no board. ${NO_TEXT}`;

/** Route B's input: the photo in the shared frame (model size) and its mask (transparent = may change; the pizza stays). */
export async function buildEditInput(dir: string) {
  const src = fs.readFileSync(path.join(HERE, "source.jpg"));
  const m = await sharp(src).metadata();
  const k = (PLACE.w / m.width!) * (W / 1080);
  const sw = Math.round(m.width! * k), sh = Math.round(m.height! * k);
  const x = Math.round(PLACE.x * (W / 1080)), y = Math.round(PLACE.y * (W / 1080));
  const scaled = await sharp(src).resize(sw, sh).png().toBuffer();
  // What is inside the canvas: crop the scaled photo where it runs off the frame.
  const left = Math.max(0, -x), top = Math.max(0, -y);
  const cw = Math.min(sw - left, W - Math.max(0, x)), ch = Math.min(sh - top, H - Math.max(0, y));
  const part = await sharp(scaled).extract({ left, top, width: cw, height: ch }).toBuffer();
  const image = await sharp({ create: { width: W, height: H, channels: 3, background: { r: 24, g: 21, b: 19 } } }).composite([{ input: part, left: Math.max(0, x), top: Math.max(0, y) }]).png().toBuffer();
  // The pizza ellipse in canvas pixels, 6 px inside its rim so the edge can meet the new counter.
  const cx = x + PIZZA.cx * sw, cy = y + PIZZA.cy * sh, rx = PIZZA.rx * sw - 6, ry = PIZZA.ry * sh - 6;
  const svg = `<svg width="${W}" height="${H}"><ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#fff"/></svg>`;
  const alpha = await sharp(Buffer.from(svg)).extractChannel(0).raw().toBuffer();
  const rgba = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) rgba[i * 4 + 3] = alpha[i] > 127 ? 255 : 0;
  const mask = await sharp(rgba, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
  fs.writeFileSync(path.join(dir, "b-input.png"), image);
  fs.writeFileSync(path.join(dir, "b-mask.png"), mask);
  return { image, mask };
}

type Plate = { id: string; route: "B" | "C"; quality: "medium" | "high" };
export const PLATES: Plate[] = [
  { id: "c-medium", route: "C", quality: "medium" },
  { id: "b-medium", route: "B", quality: "medium" },
  { id: "c-high", route: "C", quality: "high" },
  { id: "b-high", route: "B", quality: "high" },
];

async function pickModel(key: string, ledger: string) {
  for (const m of ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare", "gpt-image-2"]) {
    const r = await fetch(`https://api.openai.com/v1/models/${m}`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) }).catch(() => null);
    const ok = !!r && r.ok;
    append(ledger, { at: new Date().toISOString(), id: `model:${m}`, kind: "check", usd: 0, status: r?.status ?? 0, note: ok ? "available (free check, no picture)" : "not available" });
    if (ok) return m;
  }
  return null;
}

export async function run(outArg: string, o: { dry?: boolean; fetchImpl?: typeof fetch; model?: string } = {}) {
  const dir = path.resolve(outArg, "pizza");
  fs.mkdirSync(dir, { recursive: true });
  const ledger = path.join(dir, "ledger.jsonl");
  const key = process.env.OPENAI_API_KEY ?? "";
  if (!o.dry && !key) throw new Error("OPENAI_API_KEY is not set on this machine: nothing was sent");
  const doFetch = o.fetchImpl ?? fetch;
  const model = o.model ?? (o.dry ? "gpt-image-2.6-sunburst" : await pickModel(key, ledger));
  if (!model) throw new Error("no image model is available to this account: nothing was made");
  const custom = /^gpt-image-2\.[56]-/.test(model);
  const size: [number, number] = custom ? [W, H] : [1024, 1536];
  const { image, mask } = await buildEditInput(dir);
  const fitIn = async (b: Buffer) => (custom ? b : sharp(b).resize(size[0], size[1], { fit: "fill" }).png().toBuffer());
  fs.writeFileSync(path.join(dir, "plan.json"), JSON.stringify({ model, size, cap: CAP_USD, maxPictures: MAX_PICTURES, plates: PLATES, prompts: { B: PROMPT_B, C: PROMPT_C } }, null, 1));
  for (const p of PLATES) {
    const png = path.join(dir, `${p.id}.png`);
    if (fs.existsSync(png)) { console.log(`${p.id}: already made`); continue; }
    const l = readLedger(ledger);
    const asked = l.filter((e) => e.kind === "reserve").length;
    if (asked >= MAX_PICTURES) { console.log(`${p.id}: not sent, ${MAX_PICTURES} pictures already asked for`); continue; }
    const prompt = p.route === "B" ? PROMPT_B : PROMPT_C;
    const reserve = reserveFor(model, p.quality, p.route === "B" ? 2 : 0, prompt.length, size);
    const spent = spentIn(l);
    if (spent + reserve > CAP_USD) {
      append(ledger, { at: new Date().toISOString(), id: p.id, kind: "blocked", usd: 0, note: `spent ${spent.toFixed(4)} + worst case ${reserve} > ${CAP_USD}` });
      console.log(`${p.id}: not sent, the cap would be passed (spent $${spent.toFixed(3)})`);
      continue;
    }
    if (o.dry && !o.fetchImpl) { console.log(`${p.id}: would reserve $${reserve} (spent $${spent.toFixed(3)})`); continue; }
    append(ledger, { at: new Date().toISOString(), id: p.id, kind: "reserve", usd: reserve, model });
    let status = 0, json: any = {};
    try {
      let res: Response;
      if (p.route === "C") {
        res = await doFetch("https://api.openai.com/v1/images/generations", {
          method: "POST",
          headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
          body: JSON.stringify({ model, prompt, size: `${size[0]}x${size[1]}`, quality: p.quality, n: 1, output_format: "png" }),
          signal: AbortSignal.timeout(300_000),
        });
      } else {
        const f = new FormData();
        f.set("model", model);
        f.set("prompt", prompt);
        f.set("size", `${size[0]}x${size[1]}`);
        f.set("quality", p.quality);
        f.set("n", "1");
        f.set("output_format", "png");
        if (custom) f.set("complexity", "low"); // the docs: low suits a focused edit such as a background
        f.append("image[]", new Blob([new Uint8Array(await fitIn(image))], { type: "image/png" }), "pizza.png");
        f.set("mask", new Blob([new Uint8Array(await fitIn(mask))], { type: "image/png" }), "mask.png");
        res = await doFetch("https://api.openai.com/v1/images/edits", { method: "POST", headers: { authorization: `Bearer ${key}` }, body: f, signal: AbortSignal.timeout(300_000) });
      }
      status = res.status;
      json = await res.json().catch(() => ({}));
    } catch (e) {
      // It may have reached the service: the reservation stays charged. No retry.
      append(ledger, { at: new Date().toISOString(), id: p.id, kind: "settle", usd: 0, note: `request failed, reservation kept: ${(e as Error).message.slice(0, 200)}` });
      console.log(`${p.id}: request failed; reservation kept; stopping`);
      break;
    }
    const ok = status < 300 && json?.data?.[0]?.b64_json;
    const cost = ok ? costFromUsage(json.usage) : status >= 400 && status < 500 ? 0 : null;
    append(ledger, { at: new Date().toISOString(), id: p.id, kind: "settle", usd: cost === null ? 0 : +(cost - reserve).toFixed(6), status, usage: json?.usage, model, note: ok ? (cost === null ? "usage unreadable: reservation kept" : undefined) : String(json?.error?.message ?? "").slice(0, 300) });
    if (ok) fs.writeFileSync(png, Buffer.from(json.data[0].b64_json, "base64"));
    console.log(`${p.id}: ${ok ? "made" : `HTTP ${status} ${json?.error?.code ?? ""}`} (spent $${spentIn(readLedger(ledger)).toFixed(4)} of $${CAP_USD})`);
    if (!ok) break; // an error is not retried; the rest waits for a person
  }
  const l = readLedger(ledger);
  const summary = { model, spentUsd: +spentIn(l).toFixed(4), cap: CAP_USD, pictures: l.filter((e) => e.kind === "reserve").length, made: PLATES.filter((p) => fs.existsSync(path.join(dir, `${p.id}.png`))).map((p) => p.id) };
  fs.writeFileSync(path.join(dir, "summary.json"), JSON.stringify(summary, null, 1));
  console.log(`done: ${JSON.stringify(summary)}`);
  return summary;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const out = process.argv[2];
  if (!out) throw new Error("usage: tsx pizza.mts <out-dir> [--dry]");
  run(out, { dry: process.argv.includes("--dry") }).catch((e) => {
    console.error(`stopped: ${(e as Error).message}`);
    process.exit(1);
  });
}
