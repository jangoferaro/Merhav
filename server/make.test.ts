/**
 * The studio's one press (modules/studio/make.ts): what it is, what it is about, which picture, and the piece is there;
 * its words can be corrected afterwards. The user, 24 Dec 2026: "everything must, must, must be simple to operate".
 * The writer, the picture model and the browser are played; the routes, the library, the count of the month and the
 * gallery are real.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Gallery } from "../shared/gallery";
import type { Now } from "../shared/now";
import type { Parts } from "../shared/studio";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "make-"));
process.env.OPENAI_API_KEY = "played";
const s = vi.hoisted(() => ({ gate: Promise.resolve() as Promise<void>, open: () => {}, there: 0, written: [] as string[], drawn: [] as string[], fail: false, laid: [] as string[], tracks: 0, films: 0 }));
const WORDS = { setup: "עונים ללקוחות בחצות?", headline: "הבית נקי, הראש פנוי", sub: "ניקיון *קבוע* ביום שנוח לכם", cta: "לקבוע ביקור ראשון, גם לשבוע הבא ובלי שום התחייבות", caption: "מגיעים אליכם.", hashtags: ["ניקיון", "תל אביב"], scenes: [{ headline: "בוקר", sub: "מתחילים" }, { headline: "צהריים", sub: "מבריק" }], music: "warm acoustic", imagePrompt: "a sunny kitchen" };
vi.mock("./writing", async (orig) => ({
  ...((await orig()) as object),
  writeContent: vi.fn(async (o: { prompt: string }) => (s.written.push(o.prompt), s.there++, await s.gate, structuredClone(WORDS))),
}));
vi.mock("./modules/studio/imagegen", async (orig) => ({
  ...((await orig()) as object),
  generateImage: vi.fn(async (what: string, aspect: string) => {
    if (s.fail) throw new Error("the picture model is down");
    s.drawn.push(`${aspect}: ${what}`);
    return (await import("sharp")).default({ create: { width: 64, height: 64, channels: 3, background: "#2f6a59" } }).png().toBuffer();
  }),
}));
vi.mock("./modules/studio/render", async (orig) => ({
  ...((await orig()) as object),
  renderPng: vi.fn(async (html: string, w: number, h: number) => (s.laid.push(html), (await import("sharp")).default({ create: { width: Math.round(w), height: Math.round(h), channels: 4, background: "#2f6a59" } }).png().toBuffer())),
}));
vi.mock("./modules/studio/video", async (orig) => ({ ...((await orig()) as object), renderReel: vi.fn(async (_scenes: unknown, _look: unknown, _end: unknown, out: string) => (s.films++, fs.writeFileSync(out, "film"))) }));
vi.mock("./modules/studio/music", async (orig) => {
  const real = (await orig()) as typeof import("./modules/studio/music");
  return {
    ...real,
    addMusic: vi.fn(async (_film: string, _track: string, out: string) => fs.writeFileSync(out, "film with music")),
    trackFor: vi.fn(async (ws: string, brief: string, seconds: number) => {
      const { db } = await import("./db"), id = `track${++s.tracks}`, t = { id, workspace_id: ws, file: `${id}.mp3`, brief, seconds: Math.round(seconds + 1), created_at: 1 };
      db().prepare("INSERT INTO music_tracks (id, workspace_id, file, brief, seconds, created_at) VALUES (?,?,?,?,?,?)").run(id, ws, t.file, brief, t.seconds, 1);
      fs.writeFileSync(real.trackPath(t), "track");
      return t;
    }),
  };
});

const { openDb, setDb, db } = await import("./db");
const { createUserWithWorkspace, startSession } = await import("./auth");
const { saveUpload, changeMusic } = await import("./modules/studio");
const { mediaThisMonth, workspacePlan } = await import("./plans");
const { clearBoard } = await import("./modules/now");
const { createApp } = await import("./index");

setDb(openDb(":memory:"));
const jar: Record<string, string> = {};
const enter = (who: string, user: string, ws: string) => startSession({ cookie: (n: string, t: string) => void (jar[who] = `${n}=${t}`) } as never, user, ws);
const [he, other] = (["he", "other"] as const).map((l) => {
  const b = createUserWithWorkspace(`${l}@example.com`, "Dana", "Zx9!kwpq-Lomt", "ניקיון עם דנה", "he", { verified: true });
  db().prepare("UPDATE workspaces SET plan = 'pro' WHERE id = ?").run(b.workspaceId);
  enter(l, b.userId, b.workspaceId);
  return { ws: b.workspaceId, user: b.userId };
});
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAwMDAwMAAAA0BAf+XxUQAAAAASUVORK5CYII=";
const photo = saveUpload(he.ws, "kitchen.png", PNG).id, theirs = saveUpload(other.ws, "secret.png", PNG).id;

let server: Server, base = "";
beforeAll(async () => {
  db().prepare("INSERT INTO users (id, email, name, password_hash, email_verified, created_at) VALUES ('mate','mate@example.com','Noa','x',1,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,'staff')").run(he.ws, "mate");
  enter("mate", "mate", he.ws);
  server = await new Promise((r) => { const x = createApp().listen(0, () => r(x)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});
beforeEach(() => {
  Object.assign(s, { gate: Promise.resolve(), there: 0, written: [], drawn: [], laid: [], fail: false });
  clearBoard();
});
const call = (who: string, at: string, body?: unknown) => fetch(`${base}/api${at}`, { method: body ? "POST" : "GET", headers: { cookie: jar[who], ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
type Made = { id: string; kind: string; caption: string; meta: { format: string; layout: string; parts: Parts; again?: number; replaces?: string; music?: string; musicBrief?: string }; error?: string };
const make = async (body: object, who = "he") => { const r = await call(who, "/studio/make", body); return { status: r.status, ...((await r.json()) as { piece: Made; without: boolean; error?: string }) }; };
const correct = async (p: Made, x: object = {}, who = "he") => { const { photoIds, color: _c, accent: _a, ...copy } = p.meta.parts; const r = await call(who, "/studio/create", { format: p.meta.format, layout: p.meta.layout, photoIds, copy, replaces: p.id, ...x }); return { status: r.status, ...((await r.json()) as Made) }; };
const gallery = async () => ((await (await call("he", "/gallery")).json()) as Gallery).pieces;

describe("one press", () => {
  it("writes the words, draws a picture that fits them and puts the piece together, with everything it was made of", async () => {
    const was = mediaThisMonth(he.ws), r = await make({ format: "post", topic: "ניקיון לפני החג", picture: "new" });
    expect(r).toMatchObject({ status: 200, without: false, piece: { kind: "image", caption: "מגיעים אליכם.\n\n#ניקיון #תלאביב", meta: { format: "post", layout: "photo" } } });
    expect(s.written).toHaveLength(1);
    expect(s.written[0]).toContain("ניקיון לפני החג");
    expect(s.drawn).toEqual([expect.stringMatching(/^square: a sunny kitchen/)]);
    // The headline answers the line above it: both are on the piece.
    expect(s.laid[0]).toContain("עונים ללקוחות בחצות?");
    expect(r.piece.meta.parts).toMatchObject({ setup: WORDS.setup, headline: WORDS.headline, cta: WORDS.cta, photoIds: [expect.any(String)] });
    expect(JSON.stringify(r)).not.toMatch(/"(file|workspace_id)"/);
    expect(mediaThisMonth(he.ws)).toBe(was + 2);
    const p = (await gallery()).find((x) => x.id === `media:${r.piece.id}`);
    expect(p).toMatchObject({ shelf: "posts", what: "post", edit: `/studio?piece=${r.piece.id}` });
  });

  it("the owner's own wish leads the picture; a story gets a tall one", async () => {
    await make({ format: "story", topic: "ניקיון", picture: "new", wish: "כלב על ספה נקייה" });
    expect(s.drawn).toEqual([expect.stringMatching(/^portrait: כלב על ספה נקייה/)]);
  });

  it("with a photo of theirs nothing is drawn, and without a picture it is only words", async () => {
    expect((await make({ format: "post", topic: "ניקיון", picture: "mine", photoIds: [photo] })).piece.meta).toMatchObject({ layout: "photo", parts: { photoIds: [photo] } });
    expect((await make({ format: "post", topic: "ניקיון" })).piece.meta).toMatchObject({ layout: "bold", parts: { photoIds: [] } });
    expect(s.drawn).toEqual([]);
  });

  it("when the picture does not come out the piece is there without it, and says so", async () => {
    s.fail = true;
    const err = vi.spyOn(console, "error").mockImplementation(() => {}), r = await make({ format: "post", topic: "ניקיון", picture: "new" });
    err.mockRestore();
    expect(r).toMatchObject({ status: 200, without: true, piece: { meta: { layout: "bold", parts: { headline: WORDS.headline, photoIds: [] } } } });
  });

  it("nothing is paid for when it cannot be made: no words, no room in the month, a photo that is not theirs", async () => {
    expect((await make({ format: "post", topic: " " })).status).toBe(400);
    expect((await make({ format: "post", topic: "ניקיון", picture: "mine", photoIds: [theirs] })).status).toBe(404);
    const limit = workspacePlan(other.ws).limits.media;
    for (let i = 0; i < limit - 1; i++) db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, created_at) VALUES (?,?,'image',?,'image/png',1,?)").run(`full${i}`, other.ws, `full${i}.png`, Date.now());
    // One is left: enough for a piece, not for a piece and a new picture.
    expect((await make({ format: "post", topic: "ניקיון", picture: "new" }, "other")).status).toBe(402);
    expect(s.written).toEqual([]);
    expect((await make({ format: "post", topic: "ניקיון" }, "other")).status).toBe(200);
  });

  it("while it is made whoever asked finds it going on wherever they are; a colleague sees it too, as someone else's", async () => {
    s.gate = new Promise((r) => (s.open = r));
    const r = make({ format: "reel", topic: "יום אחד אצלנו" });
    await vi.waitFor(() => expect(s.there).toBe(1));
    const seen = async (who: string) => ((await (await call(who, "/now")).json()) as Now).running;
    // Who is at it, and what comes after: no picture is made for it, so nobody is said to be making one.
    const on = await seen("he");
    expect(on).toEqual([expect.objectContaining({ kind: "clips", title: "יום אחד אצלנו", mine: true })]);
    expect(on[0].workers.map((x) => [x.does, x.state])).toEqual([["now.step.words", "working"], ["now.step.film", "next"]]);
    expect(await seen("mate")).toEqual([expect.objectContaining({ kind: "clips", title: "יום אחד אצלנו", mine: false })]);
    s.open();
    const { piece } = await r;
    expect(((await (await call("he", "/now")).json()) as Now).done[0]).toMatchObject({ kind: "clips", ok: true, mine: true, href: `/gallery?see=media:${piece.id}` });
  });
});

describe("a correction", () => {
  it("is the same piece with other words: nobody is asked, it does not count twice, and the gallery shows one", async () => {
    const { piece: p } = await make({ format: "post", topic: "ניקיון", picture: "mine", photoIds: [photo] }), was = mediaThisMonth(he.ws), many = (await gallery()).length;
    s.written = [];
    // The writer's own words come back as they were, also the ones longer than what a person can type there.
    const c = await correct(p, { copy: { ...p.meta.parts, headline: "לחג עם בית נקי" } });
    expect(c).toMatchObject({ status: 200, meta: { again: 2, replaces: p.id, parts: { headline: "לחג עם בית נקי", cta: WORDS.cta, photoIds: [photo] } } });
    expect([s.written, s.drawn, mediaThisMonth(he.ws)]).toEqual([[], [], was]);
    const g = await gallery();
    expect(g).toHaveLength(many);
    expect(g.find((x) => x.id === `media:${c.id}`)).toMatchObject({ title: "לחג עם בית נקי", before: [expect.objectContaining({ media: p.id })], edit: `/studio?piece=${c.id}` });
    expect(await (await call("he", `/studio/piece/${c.id}`)).json()).toMatchObject({ id: c.id, meta: { parts: { headline: "לחג עם בית נקי" } } });
  });

  it("what was to go up goes up corrected; words the owner wrote for the post itself stay", async () => {
    const { piece: p } = await make({ format: "post", topic: "ניקיון" });
    const plan = (id: string, caption: string, status: string) => db().prepare("INSERT INTO social_posts (id, workspace_id, media_id, caption, targets, publish_at, status, created_at) VALUES (?,?,?,?,'[\"facebook\"]',?,?,1)").run(id, he.ws, p.id, caption, Date.now() + 864e5, status);
    plan("same", p.caption, "scheduled"), plan("own", "במילים שלי", "scheduled"), plan("up", p.caption, "published");
    const c = await correct(p, { copy: { ...p.meta.parts, caption: "מגיעים גם בשישי.", hashtags: [] } });
    expect(db().prepare("SELECT id, media_id, caption FROM social_posts WHERE id IN ('same','own','up') ORDER BY id").all()).toEqual([
      { id: "own", media_id: c.id, caption: "במילים שלי" },
      { id: "same", media_id: c.id, caption: "מגיעים גם בשישי." },
      { id: "up", media_id: p.id, caption: p.caption },
    ]);
  });

  it("a video keeps its music while it is long enough, and stays silent when it was silenced", async () => {
    const { piece: p } = await make({ format: "reel", topic: "יום אחד" });
    const n = s.tracks, first = `track${n}`;
    expect(p).toMatchObject({ kind: "video", meta: { music: first, musicBrief: "warm acoustic" } });
    const c = await correct(p, { copy: { ...p.meta.parts, headline: "יום אצלנו" } });
    expect([c.meta.music, s.tracks]).toEqual([first, n]);
    // Three more scenes: the track is too short for it.
    const long = await correct(c, { copy: { ...c.meta.parts, scenes: [...WORDS.scenes, ...WORDS.scenes, WORDS.scenes[0]] } });
    expect([long.meta.music, s.tracks]).toEqual([`track${n + 1}`, n + 1]);
    db().prepare("UPDATE media SET meta = json_remove(meta, '$.music') WHERE id = ?").run(long.id);
    expect((await correct(long)).meta.music).toBeUndefined();
    expect(s.tracks).toBe(n + 1);
  });

  it("other music under an earlier version does not tear its versions apart", async () => {
    const { piece: p } = await make({ format: "reel", topic: "יום אחד" }), c = await correct(p, { copy: { ...p.meta.parts, headline: "עוד יום" } });
    fs.writeFileSync(path.join(process.env.DATA_DIR!, "media", he.ws, `${p.id}.mp4`), "film");
    const again = await changeMusic(he.ws, p.id);
    const mine = (await gallery()).filter((x) => [p.id, c.id, again.id].some((id) => x.id === `media:${id}` || x.before.some((b) => b.media === id)));
    expect(mine).toHaveLength(1);
  });

  it("is free ten times, and then it is a new piece in the month's count", async () => {
    let { piece: p } = await make({ format: "post", topic: "ניקיון" });
    const was = mediaThisMonth(he.ws);
    for (let i = 0; i < 9; i++) p = await correct(p);
    expect([p.meta.again, mediaThisMonth(he.ws)]).toEqual([10, was]);
    await correct(p);
    expect(mediaThisMonth(he.ws)).toBe(was + 1);
  });

  it("reaches only the business's own pieces, and only pieces", async () => {
    const { piece: p } = await make({ format: "post", topic: "ניקיון" });
    expect((await call("other", `/studio/piece/${p.id}`)).status).toBe(404);
    expect((await correct(p, {}, "other")).status).toBe(404);
    expect((await call("he", `/studio/piece/${photo}`)).status).toBe(404);
    expect((await correct({ ...p, id: photo })).status).toBe(404);
  });
});
