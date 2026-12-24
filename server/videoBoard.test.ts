/**
 * A video on its way from the phone to a Reel, on the board of what is happening (modules/now.ts): from the upload until it
 * can be edited, from the press until the clip is in the gallery, also when the owner is long on another page, and also
 * through a restart. The film, the cutting and the sessions are real; the transcription and the model are scripted.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import type { Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import type { Now } from "../shared/now";

const s = vi.hoisted(() => ({ gate: Promise.resolve() as Promise<void>, open: () => {}, there: 0, down: false }));
const hold = () => void ((s.gate = new Promise((r) => (s.open = r))), (s.there = 0));
vi.mock("./llm", async (orig) => ({ ...((await orig()) as object), generateStructured: vi.fn(async () => ({ clips: [{ start: 0, end: 5.6, title: "הטיפ הראשון", why: "קצר" }] })) }));
vi.mock("./modules/studio/render", async (orig) => ({
  ...((await orig()) as object),
  renderPng: async (_html: string, width: number, height: number) => (await import("sharp")).default({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer(),
}));

const real = globalThis.fetch;
vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
  if (!String(url).includes("api.elevenlabs.io")) return real(url, init);
  s.there++;
  await s.gate;
  if (s.down) return new Response(JSON.stringify({ detail: "quota_exceeded sk-123" }), { status: 401 });
  return new Response(JSON.stringify({ words: ["שלום", "זה", "הטיפ", "הראשון", "שלי", "להיום."].map((text, i) => ({ text, start: i * 0.9 + 0.1, end: i * 0.9 + 0.8 })) }));
});
vi.stubEnv("ELEVENLABS_API_KEY", "x");

const { openDb, setDb, db, now } = await import("./db");
const { createUserWithWorkspace, startSession } = await import("./auth");
const { clearBoard } = await import("./modules/now");
const { resumeVideos, videosDone } = await import("./modules/studio/clips");
const { createApp } = await import("./index");

setDb(openDb(":memory:"));
const jar: Record<string, string> = {};
const { he, it_ } = Object.fromEntries((["he", "it"] as const).map((l) => {
  const b = createUserWithWorkspace(`${l}@example.com`, "Dana", "Zx9!kwpq-Lomt", l === "he" ? "סטודיו" : "Studio", l, { verified: true });
  db().prepare("UPDATE workspaces SET plan = 'pro' WHERE id = ?").run(b.workspaceId);
  startSession({ cookie: (n: string, t: string) => void (jar[l] = `${n}=${t}`) } as never, b.userId, b.workspaceId);
  return [l === "it" ? "it_" : l, { ws: b.workspaceId, user: b.userId }];
})) as Record<"he" | "it_", { ws: string; user: string }>;

let server: Server, base = "", film: Buffer;
beforeAll(async () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), "film-")), file = path.join(at, "film.mp4");
  spawnSync(createRequire(import.meta.url)("ffmpeg-static") as string, ["-y", "-f", "lavfi", "-i", "testsrc=size=180x320:rate=10:duration=6", "-f", "lavfi", "-i", "sine=duration=6", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", file]);
  film = fs.readFileSync(file);
  fs.rmSync(at, { recursive: true });
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());
beforeEach(() => {
  clearBoard();
  s.gate = Promise.resolve();
  s.down = false;
});
const look = async (who: string) => (await (await fetch(`${base}/api/now`, { headers: { cookie: jar[who] } })).json()) as Now;
const send = async (who: string, name: string, more: Record<string, string> = {}) =>
  (await (await fetch(`${base}/api/studio/videos`, { method: "POST", headers: { "content-type": "video/mp4", "x-file-name": encodeURIComponent(name), cookie: jar[who], ...more }, body: new Uint8Array(film) })).json()) as { id: string };
const atWork = () => vi.waitFor(() => expect(s.there).toBeGreaterThan(0), { timeout: 8000 });

describe("a video on its way to a Reel, on the board", () => {
  it.each([["he", () => he], ["it", () => it_]] as const)("from the upload until it can be edited, and from the press until the clip is in the gallery (%s)", async (l, biz) => {
    hold();
    const v = await send(l, "טיפים מהסטודיו.mp4");
    await atWork();
    const on = await look(l);
    expect(on.running).toEqual([expect.objectContaining({ id: `video:${v.id}`, kind: "video", mine: true, title: "טיפים מהסטודיו.mp4", href: "/studio#video" })]);
    s.open();
    await videosDone();
    const ready = await look(l);
    expect(ready.running).toEqual([]);
    expect(ready.done[0]).toMatchObject({ id: `video:${v.id}`, kind: "video", ok: true, mine: true, href: "/studio#video" });
    const clip = (await (await fetch(`${base}/api/studio/videos/${v.id}/clips`, { method: "POST", headers: { "content-type": "application/json", cookie: jar[l] }, body: JSON.stringify({ start: 0, end: 5.6, title: "הטיפ הראשון", captions: false }) })).json()) as { id: string };
    expect((await look(l)).running).toEqual([expect.objectContaining({ id: `clip:${clip.id}`, kind: "clips", mine: true, title: "הטיפ הראשון" })]);
    await videosDone();
    const media = (db().prepare("SELECT media_id FROM video_clips WHERE id = ?").get(clip.id) as { media_id: string }).media_id;
    expect(media).toBeTruthy();
    expect((await look(l)).done[0]).toMatchObject({ kind: "clips", ok: true, mine: true, href: `/gallery?see=media:${media}` });
    expect(db().prepare("SELECT count(*) AS n FROM works WHERE workspace_id <> ?").get(biz().ws)).toEqual({ n: 0 });
  }, 40_000);

  it("a take from the teleprompter is one piece of work, from the upload to the finished Reel", async () => {
    hold();
    await send("he", "take.mp4", { "x-auto-clip": encodeURIComponent("הטיפ הראשון") });
    await atWork();
    expect((await look("he")).running).toEqual([expect.objectContaining({ kind: "clips", title: "הטיפ הראשון" })]);
    s.open();
    await videosDone(); // read, and the clip is in the queue
    expect((await look("he")).done).toEqual([]);
    await videosDone();
    const { running, done } = await look("he");
    expect(running).toEqual([]);
    expect(done.map((d) => [d.kind, d.ok, /^\/gallery\?see=media:/.test(d.href)])).toEqual([["clips", true, true]]);
  }, 40_000);

  it("what does not work says so in words for people, also when it fails at once; what was deleted meanwhile is not told of", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    s.down = true;
    await send("he", "a.mp4");
    await videosDone();
    const failed = (await look("he")).done[0];
    expect(failed).toMatchObject({ kind: "video", ok: false, mine: true });
    expect(failed.error).toBeTruthy();
    expect(failed.error).not.toMatch(/quota|sk-123|ElevenLabs|401/);
    clearBoard();
    s.down = false;
    hold();
    await send("he", "b.mp4");
    await atWork();
    const waits = await send("he", "c.mp4");
    expect((await look("he")).running).toHaveLength(2);
    await fetch(`${base}/api/studio/videos/${waits.id}`, { method: "DELETE", headers: { cookie: jar.he } });
    s.open();
    await videosDone();
    const n = await look("he");
    expect(n.running).toEqual([]);
    expect(n.done.map((d) => d.title)).toEqual(["b.mp4"]);
    quiet.mockRestore();
  }, 40_000);

  it("a restart in the middle: it goes on by itself, once, as the same work of the same person; what is days old does not", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    hold();
    const v = await send("he", "a.mp4");
    await atWork();
    // The system goes down: whoever was on it is gone, the row stays as it was.
    s.down = true;
    s.open();
    await videosDone();
    db().prepare("UPDATE videos SET status = 'transcribing', error = '' WHERE id = ?").run(v.id);
    db().prepare("UPDATE works SET ended_at = 0, ok = 0, error = '' WHERE id = ?").run(`video:${v.id}`);
    clearBoard(true);
    s.down = false;
    hold();
    expect(resumeVideos()).toBe(1);
    await atWork();
    expect((await look("he")).running).toEqual([expect.objectContaining({ id: `video:${v.id}`, kind: "video", mine: true, title: "a.mp4" })]);
    s.open();
    await videosDone();
    expect((await look("he")).done).toEqual([expect.objectContaining({ id: `video:${v.id}`, ok: true, mine: true })]);
    // Down again, twice in a row: enough of it.
    db().prepare("UPDATE videos SET status = 'transcribing', error = 'again' WHERE id = ?").run(v.id);
    clearBoard(true);
    expect(resumeVideos()).toBe(0);
    expect((await look("he")).done[0]).toMatchObject({ id: `video:${v.id}`, ok: false, error: expect.stringContaining("התעדכנה") });
    expect(db().prepare("SELECT status FROM videos WHERE id = ?").get(v.id)).toEqual({ status: "failed" });
    // Left hanging days ago, by an older version: put right without a word.
    db().prepare("UPDATE videos SET status = 'transcribing', error = '', created_at = ? WHERE id = ?").run(now() - 3 * 864e5, v.id);
    clearBoard();
    expect(resumeVideos()).toBe(0);
    expect(db().prepare("SELECT status FROM videos WHERE id = ?").get(v.id)).toEqual({ status: "failed" });
    expect((await look("he")).done).toEqual([]);
    quiet.mockRestore();
  }, 40_000);
});
