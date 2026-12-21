import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { renderPng } from "./render";
import { sceneBackgroundHtml, sceneTextHtml, type Look } from "./templates";

const require = createRequire(import.meta.url);
export const ffmpegPath = (): string => process.env.FFMPEG_PATH || (require("ffmpeg-static") as string);

function run(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(ffmpegPath(), args, { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg failed (${code}): ${err.split("\n").slice(-6).join(" ")}`))));
  });
}

export type Scene = { headline: string; sub: string; photo: string | null };

/**
 * A vertical video (1080×1920, 30 fps, H.264) for Reels / TikTok / Stories: each scene is a slow
 * camera move across its photo (or colour field) with its text fading in, joined by cross-fades.
 * The last scene carries the call to action. Silent here: index.ts lays original music under it.
 */
export async function renderReel(scenes: Scene[], look: Look, end: { cta: string; business: string; contact?: string }, outFile: string) {
  const W = 1080;
  const H = 1920;
  const SCENE = 3.2; // seconds
  const FADE = 0.5;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "reel-"));
  try {
    const inputs: string[] = [];
    for (let i = 0; i < scenes.length; i++) {
      const s = scenes[i];
      const bg = path.join(tmp, `bg${i}.png`);
      const fg = path.join(tmp, `fg${i}.png`);
      // The background is 10% larger than the frame, so the camera can glide across it.
      fs.writeFileSync(bg, await renderPng(sceneBackgroundHtml(look, s.photo, Math.round(W * 1.1), Math.round(H * 1.1)), Math.round(W * 1.1), Math.round(H * 1.1)));
      fs.writeFileSync(fg, await renderPng(sceneTextHtml(look, s.headline, s.sub, i === scenes.length - 1 ? end : null), W, H, { transparent: true }));
      inputs.push("-loop", "1", "-t", String(SCENE), "-i", bg, "-loop", "1", "-t", String(SCENE), "-i", fg);
    }
    const parts: string[] = [];
    for (let i = 0; i < scenes.length; i++) {
      const dx = Math.round(W * 0.1);
      const dy = Math.round(H * 0.1);
      // Alternate the direction of the glide from scene to scene.
      const x = i % 2 === 0 ? `${dx}*t/${SCENE}` : `${dx}-${dx}*t/${SCENE}`;
      parts.push(
        `[${i * 2}:v]fps=30,crop=${W}:${H}:x='${x}':y='${dy}*t/${SCENE}',setsar=1[bg${i}]`,
        `[${i * 2 + 1}:v]fps=30,format=rgba,fade=t=in:st=0.25:d=0.6:alpha=1[fg${i}]`,
        `[bg${i}][fg${i}]overlay=0:0:format=auto,format=yuv420p[s${i}]`
      );
    }
    let last = "s0";
    for (let i = 1; i < scenes.length; i++) {
      const offset = (SCENE - FADE) * i;
      parts.push(`[${last}][s${i}]xfade=transition=fade:duration=${FADE}:offset=${offset.toFixed(2)}[x${i}]`);
      last = `x${i}`;
    }
    await run([
      "-y",
      ...inputs,
      "-filter_complex",
      parts.join(";"),
      "-map",
      `[${last}]`,
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "21",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      "-r",
      "30",
      outFile,
    ]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** A JPEG copy of an image (Instagram accepts JPEG only). */
export async function toJpeg(inFile: string, outFile: string) {
  await run(["-y", "-i", inFile, "-q:v", "2", outFile]);
}
