import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { newId } from "../db";
import { ENV } from "../env";

/**
 * Small copies of pictures, and pictures out of videos, for screens that show many of them at once: a shelf of the gallery
 * would otherwise load tens of whole files on a phone. Each is made when it is first looked at and kept beside the
 * business's files, so it goes with them when the business is deleted.
 */
const SIDE = 640;
const NAME = /^[\w.-]{1,120}$/;

/** A gallery that opens asks for all of them together: they are made a few at a time. */
const AT_ONCE = 2;
let busy = 0;
const line: (() => void)[] = [];
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (busy >= AT_ONCE) await new Promise<void>((go) => line.push(go));
  busy++;
  try {
    return await work();
  } finally {
    busy--;
    line.shift()?.();
  }
}

const dir = (ws: string) => {
  if (!/^[\w-]{1,80}$/.test(ws)) throw new Error("bad workspace id");
  const d = path.join(ENV.dataDir, "media", ws, "small");
  fs.mkdirSync(d, { recursive: true });
  return d;
};

const making = new Map<string, Promise<string>>();
/** The kept file under this name; made by `make` the first time, however many ask for it at once. */
export function kept(ws: string, name: string, make: () => Promise<Buffer>): Promise<string> {
  if (!NAME.test(name)) throw new Error("bad name of a kept copy");
  const file = path.join(dir(ws), name);
  if (fs.existsSync(file)) return Promise.resolve(file);
  const going = making.get(file);
  if (going) return going;
  const job = inTurn(async () => {
    const half = `${file}.${newId()}`;
    try {
      fs.writeFileSync(half, await make());
      fs.renameSync(half, file);
    } finally {
      fs.rmSync(half, { force: true });
    }
    return file;
  }).finally(() => making.delete(file));
  making.set(file, job);
  return job;
}

/** What it was made from is gone, or is not the same any more. `still`: those of them that stay. */
export function dropKept(ws: string, starts: string, still = "") {
  const d = dir(ws);
  for (const f of fs.readdirSync(d)) if (f.startsWith(starts) && !(still && f.startsWith(still))) fs.rmSync(path.join(d, f), { force: true });
}

/** The way up is the way the phone was held; see-through stays see-through. */
export async function smaller(picture: Buffer | string): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  return sharp(picture).rotate().resize({ width: SIDE, height: SIDE, fit: "inside", withoutEnlargement: true }).webp({ quality: 80, effort: 4 }).toBuffer();
}

/** One picture out of a video, from its first second (a video may be shorter than that). */
export async function outOfVideo(file: string): Promise<Buffer> {
  const { ffmpegPath } = await import("./studio/video");
  const at = (second: string) =>
    new Promise<Buffer>((done, no) => {
      const p = spawn(ffmpegPath(), ["-v", "error", "-ss", second, "-i", file, "-frames:v", "1", "-vf", `scale='min(${SIDE},iw)':-2`, "-f", "image2pipe", "-c:v", "png", "pipe:1"], { stdio: ["ignore", "pipe", "ignore"] });
      const parts: Buffer[] = [];
      const late = setTimeout(() => p.kill("SIGKILL"), 20_000);
      p.stdout.on("data", (b: Buffer) => parts.push(b));
      p.on("error", (e) => (clearTimeout(late), no(e)));
      p.on("close", () => (clearTimeout(late), done(Buffer.concat(parts))));
    });
  const frame = await at("1");
  const picture = frame.length ? frame : await at("0");
  if (!picture.length) throw new Error("no picture in this video");
  return smaller(picture);
}

/** Width by height as it is seen, with the turn a phone writes into its photos. 0: it cannot be read. */
export async function ratioOf(picture: string): Promise<number> {
  const sharp = (await import("sharp")).default;
  const m = await sharp(picture).metadata().catch(() => null);
  if (!m?.width || !m.height) return 0;
  return (m.orientation ?? 1) >= 5 ? m.height / m.width : m.width / m.height;
}
