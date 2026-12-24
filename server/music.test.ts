import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { afterAll, describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "music-test-"));
process.env.DATA_DIR = tmp;
process.env.ELEVENLABS_API_KEY = "test";
setDb(openDb(":memory:"));
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const music = await import("./modules/studio/music");
const studio = await import("./modules/studio");

const ff = process.env.FFMPEG_PATH || (createRequire(import.meta.url)("ffmpeg-static") as string);
const ffmpeg = (args: string[]) => spawnSync(ff, ["-hide_banner", "-loglevel", "error", "-y", ...args]);
const streams = (file: string) => spawnSync(ff, ["-hide_banner", "-i", file]).stderr.toString();

// What ElevenLabs answers: a real mp3 (a tone), so ffmpeg has something to mix.
const tone = path.join(tmp, "tone.mp3");
ffmpeg(["-f", "lavfi", "-i", "sine=frequency=440:duration=12", "-c:a", "libmp3lame", tone]);
const calls: { prompt: string; music_length_ms: number; force_instrumental: boolean }[] = [];
let fail = 0;
music.setMusicFetch((async (_url: string, init: RequestInit) => {
  calls.push(JSON.parse(String(init.body)));
  if (fail-- > 0) return new Response("bad prompt", { status: 400 });
  return new Response(fs.readFileSync(tone), { status: 200 });
}) as unknown as typeof fetch);

db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו','he','business',0)").run();

afterAll(() => {
  music.setMusicFetch(null);
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("studio music", () => {
  it("keeps artists, songs and lyrics out of the brief", () => {
    expect(music.cleanBrief('upbeat pop in the style of Taylor Swift, like "Shake It Off", bright synths')).toBe("upbeat pop, bright synths");
    const p = music.musicPrompt("calm piano", 13.4);
    expect(p).toContain("13-second");
    expect(p).toContain("No vocals");
  });

  it("makes an instrumental track and lays it under a silent reel", async () => {
    const silent = path.join(tmp, "silent.mp4");
    ffmpeg(["-f", "lavfi", "-i", "color=c=blue:s=320x568:d=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", silent]);
    const t = await music.trackFor("w", "warm acoustic guitar", 6);
    expect(t).not.toBeNull();
    expect(calls.at(-1)!.force_instrumental).toBe(true);
    expect(calls.at(-1)!.music_length_ms).toBe(7000);
    const out = path.join(tmp, "out.mp4");
    await music.addMusic(silent, music.trackPath(t!), out, 6);
    expect(streams(out)).toMatch(/Audio: aac/);
  });

  it("tries a plain brief when the first is refused, and reuses the library past the monthly allowance", async () => {
    fail = 1;
    const before = calls.length;
    const t = await music.trackFor("w", "something odd", 5);
    expect(t).not.toBeNull();
    expect(calls.length - before).toBe(2);
    process.env.STUDIO_MUSIC_MONTHLY = "1";
    const n = calls.length;
    const again = await music.trackFor("w", "anything", 5);
    expect(calls.length).toBe(n);
    expect(again).not.toBeNull();
    delete process.env.STUDIO_MUSIC_MONTHLY;
  });

  it("changes the music of a studio reel, or removes it, as a new draft", async () => {
    const dir = path.join(tmp, "media", "w");
    fs.mkdirSync(dir, { recursive: true });
    ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=320x568:d=5", "-f", "lavfi", "-i", "sine=frequency=220:duration=5", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", path.join(dir, "r1.mp4")]);
    db()
      .prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES ('r1','w','video','r1.mp4','video/mp4',1,'ריל','כיתוב',?,1)")
      .run(JSON.stringify({ format: "reel", layout: "bold", music: "x" }));
    const m = await studio.changeMusic("w", "r1", { brief: "calmer, soft piano" });
    expect(m.id).not.toBe("r1");
    expect(studio.getMedia("w", "r1")).toBeNull();
    expect(JSON.parse(m.meta).musicBrief).toBe("calmer, soft piano");
    expect(m.caption).toBe("כיתוב");
    const quiet = await studio.changeMusic("w", m.id, { none: true });
    expect(JSON.parse(quiet.meta).music).toBeUndefined();
    expect(streams(studio.mediaPath(quiet))).not.toMatch(/Audio:/);
    await expect(studio.changeMusic("w", "nope")).rejects.toThrow();
  });

  it("stays off in tests without a fake, and with STUDIO_MUSIC=off", () => {
    process.env.STUDIO_MUSIC = "off";
    expect(music.musicReady()).toBe(false);
    delete process.env.STUDIO_MUSIC;
    expect(music.musicReady()).toBe(true);
  });
});
