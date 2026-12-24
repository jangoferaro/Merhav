/**
 * A video on its way from the phone to a Reel, on the board of what is happening (modules/now.ts): from the upload until it
 * waits for its words to be approved, from the approval until the clip is in the gallery, also when the owner is long on another page, and also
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
const words = async (who: string, id: string, change = (l: string) => l, more = {}) => {
  const v = (await (await fetch(`${base}/api/studio/videos/${id}`, { headers: { cookie: jar[who] } })).json()) as { lines: { text: string }[] };
  return fetch(`${base}/api/studio/videos/${id}/words`, { method: "POST", headers: { "content-type": "application/json", cookie: jar[who] }, body: JSON.stringify({ lines: v.lines.map((l) => change(l.text)), ...more }) });
};
const clips = (id: string) => db().prepare("SELECT status, title, media_id FROM video_clips WHERE video_id = ?").all(id) as { status: string; title: string; media_id: string }[];
const row = (id: string) => db().prepare("SELECT status, checked, words, highlights FROM videos WHERE id = ?").get(id) as { status: string; checked: number; words: string; highlights: string };
const atWork = () => vi.waitFor(() => expect(s.there).toBeGreaterThan(0), { timeout: 8000 });

describe("a video on its way to a Reel, on the board", () => {
  it.each([["he", () => he], ["it", () => it_]] as const)("from the upload until its words wait for approval, and from the press until the clip is in the gallery (%s)", async (l, biz) => {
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
    // Nothing is made, and nothing is picked, before the owner has read what is said in it.
    expect(ready.waiting).toContainEqual({ kind: "transcript", n: 1, href: "/studio#video" });
    expect(row(v.id)).toMatchObject({ status: "check", highlights: "[]" });
    const early = await fetch(`${base}/api/studio/videos/${v.id}/clips`, { method: "POST", headers: { "content-type": "application/json", cookie: jar[l] }, body: JSON.stringify({ start: 0, end: 5.6 }) });
    expect([early.status, clips(v.id)]).toEqual([409, []]);
    expect((await words(l, v.id)).status).toBe(200);
    await videosDone();
    const picked = await look(l);
    expect(picked.waiting.some((w) => w.kind === "transcript")).toBe(false);
    expect(picked.done[0]).toMatchObject({ id: `moments:${v.id}`, kind: "moments", ok: true, mine: true, href: "/studio#video" });
    expect(row(v.id)).toMatchObject({ status: "ready", checked: 1 });
    const clip = (await (await fetch(`${base}/api/studio/videos/${v.id}/clips`, { method: "POST", headers: { "content-type": "application/json", cookie: jar[l] }, body: JSON.stringify({ start: 0, end: 5.6, title: "הטיפ הראשון", captions: false }) })).json()) as { id: string };
    expect((await look(l)).running).toEqual([expect.objectContaining({ id: `clip:${clip.id}`, kind: "clips", mine: true, title: "הטיפ הראשון" })]);
    await videosDone();
    const media = (db().prepare("SELECT media_id FROM video_clips WHERE id = ?").get(clip.id) as { media_id: string }).media_id;
    expect(media).toBeTruthy();
    expect((await look(l)).done[0]).toMatchObject({ kind: "clips", ok: true, mine: true, href: `/gallery?see=media:${media}` });
    expect(db().prepare("SELECT count(*) AS n FROM works WHERE workspace_id <> ?").get(biz().ws)).toEqual({ n: 0 });
  }, 40_000);

  it("a take from the teleprompter becomes a Reel only after its words are approved, with them as they were corrected", async () => {
    hold();
    const v = await send("he", "take.mp4", { "x-auto-clip": encodeURIComponent("הטיפ הראשון") });
    await atWork();
    expect((await look("he")).running).toEqual([expect.objectContaining({ kind: "video", title: "הטיפ הראשון" })]);
    s.open();
    await videosDone();
    await videosDone();
    expect((await look("he")).done.map((d) => [d.kind, d.ok])).toEqual([["video", true]]);
    expect([row(v.id).status, clips(v.id)]).toEqual(["check", []]);
    // Everything crossed out is no video, and nothing is taken as approved.
    expect((await words("he", v.id, () => "")).status).toBe(400);
    expect(row(v.id)).toMatchObject({ status: "check", checked: 0 });
    expect((await words("he", v.id, (l) => l.replace("הראשון ", "השני "), { title: "הטיפ השני" })).status).toBe(200);
    await videosDone();
    const { running, done, waiting } = await look("he");
    expect([running, waiting.filter((w) => w.kind === "transcript")]).toEqual([[], []]);
    expect(done[0]).toMatchObject({ kind: "clips", ok: true, mine: true, title: "הטיפ השני", href: expect.stringMatching(/^\/gallery\?see=media:/) });
    expect(clips(v.id)).toEqual([expect.objectContaining({ status: "done", title: "הטיפ השני" })]);
    expect((JSON.parse(row(v.id).words) as { text: string }[]).map((w) => w.text).join(" ")).toBe("שלום זה הטיפ השני שלי להיום.");
  }, 40_000);

  it("in parts: what was cut off goes on from the last byte, and is the same video at the end; for another business it is refused", async () => {
    const api = async (who: string, method: string, path: string, body?: BodyInit, type = "application/json") => {
      const r = await fetch(`${base}/api/studio/videos/uploads${path}`, { method, headers: { "content-type": type, cookie: jar[who] }, body });
      return { status: r.status, ...((await r.json()) as { id?: string; at?: number; done?: boolean }) };
    };
    const ask = (more = {}) => JSON.stringify({ for: he.ws, name: "take.mp4", size: film.length, auto: "כותרת", flip: true, ...more });
    expect((await api("it", "POST", "", ask())).status).toBe(409);
    expect((await api("he", "POST", "", ask({ size: 600 * 1024 * 1024 }))).status).toBe(413);
    const { id } = await api("he", "POST", "", ask()), third = Math.floor(film.length / 3), part = (a: number, b: number) => new Uint8Array(film.subarray(a, b));
    expect(await api("he", "PUT", `/${id}?at=0`, part(0, third), "video/mp4")).toEqual({ status: 200, at: third });
    // The phone fell asleep in the middle of the second part: what came of it stays.
    const cut = new AbortController();
    const half = new ReadableStream({ async pull(c) { c.enqueue(part(third, third + 5000)); await new Promise((r) => setTimeout(r, 150)); cut.abort(); } });
    await fetch(`${base}/api/studio/videos/uploads/${id}?at=${third}`, { method: "PUT", headers: { "content-type": "video/mp4", cookie: jar.he }, body: half, duplex: "half", signal: cut.signal } as RequestInit).catch(() => {});
    const at = (await vi.waitFor(async () => { const x = await api("he", "GET", `/${id}`); expect(x.at).toBeGreaterThan(third); return x; })).at!;
    // From the wrong place nothing is taken; the answer says where to go on. Nobody else sees it.
    expect(await api("he", "PUT", `/${id}?at=0`, part(0, 100), "video/mp4")).toEqual({ status: 200, at });
    expect((await api("it", "GET", `/${id}`)).status).toBe(404);
    expect((await api("it", "PUT", `/${id}?at=${at}`, part(at, film.length), "video/mp4")).status).toBe(404);
    expect(await api("he", "PUT", `/${id}?at=${at}`, part(at, film.length), "video/mp4")).toEqual({ status: 200, at: film.length, done: true });
    // Whoever missed that answer learns it all the same, and nothing is sent twice.
    expect(await api("he", "GET", `/${id}`)).toEqual({ status: 200, at: film.length, done: true });
    expect(db().prepare("SELECT count(*) AS n FROM video_uploads").get()).toEqual({ n: 0 });
    await videosDone();
    const v = (await (await fetch(`${base}/api/studio/videos/${id}`, { headers: { cookie: jar.he } })).json()) as { status: string; auto: string; flip: boolean };
    expect(v).toMatchObject({ status: "check", auto: "כותרת", flip: true });
    const file = await fetch(`${base}/api/studio/videos/${id}/file`, { headers: { cookie: jar.he, range: "bytes=0-99" } });
    expect([file.status, Buffer.from(await file.arrayBuffer()).equals(film.subarray(0, 100))]).toEqual([206, true]);
    expect((await fetch(`${base}/api/studio/videos/${id}/file`, { headers: { cookie: jar.it } })).status).toBe(404);
    // More than was said, or no video at all, leaves nothing behind.
    const lie = (await api("he", "POST", "", ask({ size: 10 }))).id;
    expect((await api("he", "PUT", `/${lie}?at=0`, part(0, 500), "video/mp4")).status).toBe(400);
    const junk = (await api("he", "POST", "", ask({ size: 500 }))).id;
    expect((await api("he", "PUT", `/${junk}?at=0`, new Uint8Array(500), "video/mp4")).status).toBe(400);
    expect(db().prepare("SELECT count(*) AS n FROM video_uploads").get()).toEqual({ n: 0 });
  }, 40_000);

  it("a mirror picture is turned round in what is made of it", async () => {
    const at = fs.mkdtempSync(path.join(os.tmpdir(), "film-")), file = path.join(at, "a.mp4"), ff = createRequire(import.meta.url)("ffmpeg-static") as string;
    // White on the left half, black on the right.
    spawnSync(ff, ["-y", "-f", "lavfi", "-i", "color=white:size=90x320:rate=10:duration=3", "-f", "lavfi", "-i", "color=black:size=90x320:rate=10:duration=3", "-filter_complex", "[0][1]hstack", "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
    const { saveVideo, startClip, approveWords } = await import("./modules/studio/clips");
    const sides = async (flip: boolean) => {
      const v = await saveVideo(he.ws, "a.mp4", fs.createReadStream(file), { flip });
      await videosDone();
      db().prepare("UPDATE videos SET words = '[]' WHERE id = ?").run(v.id);
      approveWords(he.ws, v.id, { lines: [] });
      startClip(he.ws, v.id, { start: 0, end: 3, title: "", captions: false, cleanup: false, format: "original" });
      await videosDone();
      const media = db().prepare("SELECT file FROM media WHERE id = ?").get(clips(v.id)[0].media_id) as { file: string }, png = path.join(at, `${flip}.png`);
      spawnSync(ff, ["-y", "-ss", "1", "-i", path.join(process.env.DATA_DIR ?? "", "media", he.ws, media.file), "-frames:v", "1", png]);
      const { data, info } = await (await import("sharp")).default(png).greyscale().raw().toBuffer({ resolveWithObject: true });
      return [data[10 * info.channels], data[(info.width - 10) * info.channels]].map((x) => (x > 128 ? "white" : "black"));
    };
    expect(await sides(false)).toEqual(["white", "black"]);
    expect(await sides(true)).toEqual(["black", "white"]);
    fs.rmSync(at, { recursive: true });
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
    // Cut off after the approval: only the moments are picked again, nothing is transcribed twice.
    s.there = 0;
    db().prepare("UPDATE videos SET status = 'transcribing', checked = 1, error = '' WHERE id = ?").run(v.id);
    clearBoard(true);
    expect(resumeVideos()).toBe(1);
    await videosDone();
    expect([s.there, row(v.id).status]).toEqual([0, "ready"]);
    db().prepare("UPDATE videos SET checked = 0 WHERE id = ?").run(v.id);
    // Down again, twice in a row: enough of it.
    db().prepare("UPDATE videos SET status = 'transcribing', error = 'again' WHERE id = ?").run(v.id);
    clearBoard(true);
    expect(resumeVideos()).toBe(0);
    expect((await look("he")).done.find((d) => d.id === `video:${v.id}`)).toMatchObject({ id: `video:${v.id}`, ok: false, error: expect.stringContaining("התעדכנה") });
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
