import { spawn } from "node:child_process";
import path from "node:path";
import type { Box, Mark, TextRun } from "./render";

/**
 * The studio's technical check, by format (phase 4). It measures; it does not judge taste.
 *  - a frame-numbered film (the vector kit): every frame's marked parts against the canvas, the
 *    margins and each other, the words against the brief, the Hebrew font, the button, and the
 *    moment from which the offer can be read;
 *  - any film (an MP4): a motion sheet, eight frames in a 4x2 grid, and flags for a frozen
 *    stretch where motion was meant, a blank frame and a hard jump that is not a planned cut;
 *  - a designed page (a single post): one picture, every run of text measured;
 *  - a carousel: each slide as a page, and the slides in their order.
 * Pixel comparison between two versions stays in the pair audit (artDirection.ts), for pairs with
 * locked areas. Flags are for a person or a critic to look at, never a verdict on quality.
 */

export type Copy = { headline: string; service: string; cta: string };
export type Frame916 = { width: number; height: number; margin: number };
/** LAYOUT_916 at 1080x1920 (its 72 px margin on 900 is 86 px here). */
export const FRAME_1080: Frame916 = { width: 1080, height: 1920, margin: 86 };

const HEB = /[֐-׿יִ-ﭏ]/;
const LATIN_OR_DIGIT = /[A-Za-z0-9]/;
const norm = (s: string) => s.replace(/[֑-ׇ]/g, "").replace(/\s+/g, " ").trim();
const meets = (a: Box, b: Box, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
const r = (x: number) => Math.round(x);

/** What is wrong in one frame of a frame-numbered film. `copy` is the brief's words; `opts.brand` is the brand line (not checked against the brief). */
export function frameFaults(marks: Mark[], copy: Copy, frame: Frame916 = FRAME_1080) {
  const out: string[] = [];
  const by = (role: string) => marks.find((m) => m.role === role);
  const seen = (m?: Mark) => !!m && m.opacity > 0.05;
  for (const m of marks) {
    if (!seen(m) || !m.ink) continue;
    const k = m.ink;
    if (k.x0 < 0 || k.x1 > frame.width || k.y0 < 0 || k.y1 > frame.height) out.push(`${m.role}: text outside the frame (${r(k.x0)}-${r(k.x1)}, ${r(k.y0)}-${r(k.y1)})`);
    else if (k.x0 < frame.margin - 1 || k.x1 > frame.width - frame.margin + 1) out.push(`${m.role}: text in the side margin (${r(k.x0)}-${r(k.x1)}; margin ${frame.margin})`);
    if (HEB.test(m.text) && !m.font) out.push(`${m.role}: Hebrew drawn in a fallback font`);
  }
  // The words are the brief's words.
  for (const [role, want] of [["headline", copy.headline], ["service", copy.service], ["button", copy.cta]] as const) {
    const m = by(role);
    if (m && norm(m.text) !== norm(want)) out.push(`${role}: words differ from the brief ("${m.text}" vs "${want}")`);
  }
  const button = by("button");
  if (seen(button) && button!.ink) {
    const b = button!.box,
      k = button!.ink;
    if (k.x0 < b.x0 + 12 || k.x1 > b.x1 - 12) out.push(`button: label too wide for the button (${r(k.x1 - k.x0)} in ${r(b.x1 - b.x0)})`);
  }
  for (const role of ["action", "die"]) {
    const a = by(role);
    if (!seen(a)) continue;
    for (const t of ["headline", "service", "button"]) {
      const m = by(t);
      if (seen(m) && m!.ink && meets(a!.box, t === "button" ? m!.box : m!.ink)) out.push(`${role} covers the ${t}`);
    }
  }
  return out;
}

/** Which marked texts mix Hebrew with Latin letters or digits (direction to be looked at by eye). */
export function mixedDirection(marks: Mark[]) {
  return [...new Set(marks.filter((m) => HEB.test(m.text) && LATIN_OR_DIGIT.test(m.text)).map((m) => m.role))];
}

/**
 * When the offer can be read: the first frame from which the button is fully shown, its label inside
 * it and nothing over it, to the end. `seconds` is how long it stays readable; under `min` is a fault.
 */
export function offerReadable(frames: Mark[][], copy: Copy, fps = 30, min = 1.5) {
  const ok = frames.map((marks) => {
    const b = marks.find((m) => m.role === "button");
    return !!b && b.opacity >= 0.95 && !frameFaults(marks, copy).some((f) => f.startsWith("button") || f.endsWith("the button"));
  });
  let from = ok.length;
  while (from > 0 && ok[from - 1]) from--;
  const seconds = (ok.length - from) / fps;
  return { from: from < ok.length ? from : null, seconds: +seconds.toFixed(2), fault: seconds < min ? `the offer is readable for ${seconds.toFixed(2)} s (at least ${min} s)` : null };
}

/** The check of a whole frame-numbered film: faults grouped by kind with the frames they occur on. */
export function filmFaults(frames: Mark[][], copy: Copy, fps = 30) {
  const found = new Map<string, number[]>();
  frames.forEach((marks, f) => {
    for (const x of frameFaults(marks, copy)) {
      const kind = x.replace(/\s*\(.*\)$/, "");
      found.set(kind, [...(found.get(kind) ?? []), f]);
    }
  });
  const readable = offerReadable(frames, copy, fps);
  const faults = [...found].map(([kind, at]) => ({ kind, frames: spans(at) }));
  if (readable.fault) faults.push({ kind: readable.fault, frames: [] });
  return { faults, readable, mixedDirection: [...new Set(frames.flatMap(mixedDirection))] };
}

const spans = (at: number[]) => {
  const out: [number, number][] = [];
  for (const f of at) {
    const last = out.at(-1);
    if (last && f === last[1] + 1) last[1] = f;
    else out.push([f, f]);
  }
  return out;
};

// ---- The motion sheet (any MP4) ------------------------------------------------------------------

/** Eight frames to look at: the first, the last, the given cue frames, then the middles of the widest gaps. */
export function pickSamples(total: number, anchors: number[] = []) {
  if (!Number.isInteger(total) || total < 8 || total > 1800) throw new Error("Expected 8 to 1800 frames");
  const chosen = new Set([0, total - 1]);
  for (const f of anchors) {
    if (!Number.isInteger(f) || f < 0 || f >= total) throw new Error("Cue outside clip");
    if (chosen.size < 8) chosen.add(f);
  }
  while (chosen.size < 8) {
    const a = [...chosen].sort((x, y) => x - y);
    let len = 0,
      at = 0;
    for (let i = 1; i < a.length; i++)
      if (a[i] - a[i - 1] > len) {
        len = a[i] - a[i - 1];
        at = a[i - 1] + Math.floor(len / 2);
      }
    chosen.add(at);
  }
  return [...chosen].sort((x, y) => x - y);
}

/**
 * Motion flags from grey 90x160 frames: `flat` (no contrast: a blank frame), `jumps` (mean change
 * over 30 that is not a planned cut), `holds` (nine or more frames with almost no change inside a
 * stretch where motion was meant). Opening thresholds; small local motion or colour changes can slip by.
 */
export function analyzeMotion(pixels: Uint8Array, area: number, total: number, active: [number, number][] = [], cuts: number[] = []) {
  if (pixels.length !== area * total) throw new Error("Unexpected frame count");
  const jumps: number[] = [],
    holds: [number, number][] = [],
    flat: number[] = [],
    delta = [0];
  let start = 0;
  for (let i = 0; i < total; i++) {
    let d = 0,
      lo = 255,
      hi = 0;
    for (let k = i * area; k < (i + 1) * area; k++) {
      const x = pixels[k];
      lo = Math.min(x, lo);
      hi = Math.max(x, hi);
      if (i) d += Math.abs(x - pixels[k - area]);
    }
    if (hi - lo < 10) flat.push(i);
    if (!i) continue;
    d /= area;
    delta.push(+d.toFixed(3));
    if (d > 30 && !cuts.includes(i)) jumps.push(i);
    if (d > 0.12 || cuts.includes(i) || i === total - 1) {
      const last = d > 0.12 || cuts.includes(i) ? i - 1 : i;
      if (last - start >= 9 && active.some(([a, b]) => Math.min(last, b) - Math.max(start, a) >= 9)) holds.push([start, last]);
      start = i;
    }
  }
  return { flat, holds, jumps, delta };
}

function decode(ffmpeg: string, file: string, filter: string, count: number, extra: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const args = ["-hide_banner", "-loglevel", "error", "-nostdin", "-threads", "1", "-protocol_whitelist", "file", "-i", path.resolve(file), "-an", "-sn", "-dn", "-vf", filter, "-fps_mode", "passthrough", "-frames:v", String(count), ...extra, "pipe:1"];
    const p = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let err = "";
    p.stdout.on("data", (d: Buffer) => chunks.push(d));
    p.stderr.on("data", (d) => (err = (err + d).slice(-500)));
    const timer = setTimeout(() => p.kill("SIGKILL"), 60_000);
    p.on("error", reject);
    p.on("close", (code) => {
      clearTimeout(timer);
      const out = Buffer.concat(chunks);
      code || !out.length ? reject(new Error(err.slice(0, 180) || "Empty review")) : resolve(out);
    });
  });
}

/**
 * The motion sheet of a constant-30-fps vertical MP4: the eight sampled frames as one JPEG (read left
 * to right, then the second row) and the motion flags. Runs ffmpeg as a child process, so the server
 * is not blocked; call it inside the studio's one-at-a-time queue.
 */
export async function motionSheet(file: string, total: number, opts: { ffmpeg?: string; anchors?: number[]; active?: [number, number][]; cuts?: number[] } = {}) {
  const ffmpeg = opts.ffmpeg ?? (await import("./video")).ffmpegPath();
  const samples = pickSamples(total, opts.anchors);
  const raw = await decode(ffmpeg, file, "scale=90:160:flags=area,format=gray", total + 1, ["-f", "rawvideo"]);
  const report = analyzeMotion(new Uint8Array(raw.subarray(0, 90 * 160 * total)), 90 * 160, total, opts.active, opts.cuts);
  const select = samples.map((f) => `eq(n\\,${f})`).join("+");
  const sheet = await decode(ffmpeg, file, `select=${select},scale=270:480:flags=area,tile=4x2:padding=4:color=white`, 1, ["-c:v", "mjpeg", "-q:v", "2", "-f", "image2pipe"]);
  return { report: { ...report, samples, meaning: "Flags only, from grey 90x160 frames at 30 fps. Planned cuts, quiet beats, sound and legibility are checked by a person." }, sheet };
}

// ---- Designed pages: a single post, a carousel ---------------------------------------------------

/** What is wrong with the text of one designed page. */
export function pageFaults(runs: TextRun[], width: number, height: number, margin = 60) {
  const out: string[] = [];
  for (const t of runs) {
    const k = t.box,
      w = t.text.slice(0, 30);
    if (k.x0 < 0 || k.x1 > width || k.y0 < 0 || k.y1 > height) out.push(`"${w}": outside the frame`);
    else if (k.x0 < margin - 1 || k.x1 > width - margin + 1) out.push(`"${w}": in the side margin`);
    if (t.clipped) out.push(`"${w}": cut by its box`);
    if (HEB.test(t.text) && !t.font) out.push(`"${w}": Hebrew in a fallback font`);
  }
  return out;
}

/** The slides are in order when their counters read 1/N, 2/N ... N/N in the order they were made. */
export function slideOrderFaults(slides: TextRun[][]) {
  const n = slides.length;
  const out: string[] = [];
  slides.forEach((runs, i) => {
    const c = runs.map((t) => t.text.match(/^(\d+)\s*\/\s*(\d+)$/)).find(Boolean);
    if (!c) out.push(`slide ${i + 1}: no counter`);
    else if (Number(c[1]) !== i + 1 || Number(c[2]) !== n) out.push(`slide ${i + 1}: counter reads ${c[1]}/${c[2]}`);
  });
  return out;
}
