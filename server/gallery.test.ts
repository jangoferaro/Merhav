/**
 * The gallery (modules/gallery.ts): everything made for a business in one place. The user, 24 Dec 2026: "our customers who
 * enter the system … they have no gallery, no assets … I want it to be everything". What is drawn by the browser is played;
 * the files, the routes and the sessions are real.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import sharp from "sharp";
import type { Gallery, Piece } from "../shared/gallery";
import type { Now } from "../shared/now";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "gallery-"));
const drawn = vi.hoisted(() => ({ n: 0 }));
vi.mock("./modules/studio/render", async (orig) => ({
  ...((await orig()) as object),
  renderPng: vi.fn(async (_html: string, w: number, h: number) => (drawn.n++, (await import("sharp")).default({ create: { width: Math.round(w), height: Math.round(h), channels: 4, background: "#2f6a59" } }).png().toBuffer())),
}));

const { openDb, setDb, db, now } = await import("./db");
const { createUserWithWorkspace, startSession } = await import("./auth");
const { saveUpload, getMedia, mediaPath, mediaDir } = await import("./modules/studio");
const { saveSiteContent, saveSiteSettings, getSiteContent } = await import("./modules/site");
const { saveBrandKit } = await import("./modules/brandkit");
const { noteAbout } = await import("./modules/gallery");
const { toChatView } = await import("./modules/agents");
const { ownWords } = await import("./modules/now");
const { createApp } = await import("./index");

setDb(openDb(":memory:"));
const jar: Record<string, string> = {};
const biz = (["he", "it"] as const).map((l) => {
  const b = createUserWithWorkspace(`${l}@example.com`, "Dana", "Zx9!kwpq-Lomt", l === "he" ? "סטודיו" : "Studio", l, { verified: true });
  db().prepare("UPDATE workspaces SET plan = 'pro' WHERE id = ?").run(b.workspaceId);
  startSession({ cookie: (n: string, t: string) => void (jar[l] = `${n}=${t}`) } as never, b.userId, b.workspaceId);
  return { l, ws: b.workspaceId };
});
const [he, it2] = biz;

let server: Server, base = "";
beforeAll(async () => {
  server = await new Promise((r) => { const s = createApp().listen(0, () => r(s)); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  fs.rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});
const call = (l: "he" | "it", at: string, body?: unknown, method = body ? "POST" : "GET") =>
  fetch(`${base}${at}`, { method, headers: { cookie: jar[l], ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
const look = async (l: "he" | "it" = "he") => (await (await call(l, "/api/gallery")).json()) as Gallery;
const one = (g: Gallery, id: string) => g.pieces.find((p) => p.id === `media:${id}`) as Piece;

/** A file of the library, as whoever made it saved it. */
let clock = Date.now() - 60 * 60e3;
async function file(kind: "upload" | "image" | "video", title: string, meta: object, x: { w?: number; h?: number; caption?: string; ws?: string; turned?: boolean } = {}) {
  const ws = x.ws ?? he.ws;
  const jpg = await sharp({ create: { width: x.w ?? 900, height: x.h ?? 900, channels: 3, background: "#d8c9ee" } }).withMetadata(x.turned ? { orientation: 6 } : {}).jpeg().toBuffer();
  const m = saveUpload(ws, title, jpg.toString("base64"), meta as Record<string, unknown>);
  db().prepare("UPDATE media SET kind = ?, caption = ?, created_at = ? WHERE id = ?").run(kind, x.caption ?? "", (clock += 1000), m.id);
  return m.id;
}
const produced = (id: string, media: string[], status: string, parent: string | null = null) => {
  const cols = (db().prepare("PRAGMA table_info(productions)").all() as { name: string; notnull: number; dflt_value: string | null }[]).filter((c) => c.notnull && c.dflt_value === null).map((c) => c.name);
  const v: Record<string, unknown> = { id, workspace_id: he.ws, media: JSON.stringify(media), status, parent_id: parent, created_at: (clock += 1000) };
  for (const c of cols) if (!(c in v)) v[c] = /_at$/.test(c) ? clock : c === "version" ? 1 : c === "format" ? "post" : `${c}-${id}`;
  db().prepare(`INSERT INTO productions (${Object.keys(v).join(",")}) VALUES (${Object.keys(v).map(() => "?").join(",")})`).run(...(Object.values(v) as string[]));
};

describe("the gallery", () => {
  it("puts everything on its shelf: one piece for a carousel and for all the versions of a design, nothing of what only served the work", async () => {
    const photo = await file("upload", "IMG_4821.jpg", {}, { w: 1200, h: 800, turned: true });
    const chat = await file("upload", "owner photo 2026-12-24 1", { from: "owner" });
    const pic = await file("upload", "A sunlit studio with reformer machines", { generated: true, aspect: "square", prompt: "A sunlit studio with reformer machines, soft light" });
    await file("upload", "wordmark", { source: "studio-wordmark" });
    const story = await file("image", "שיעור ניסיון ב-50 ₪", { format: "story", layout: "photo" }, { w: 540, h: 960, caption: "בואו לנסות #פילאטיס" });
    const old = await file("upload", "Trial (post, round 1)", { design: true, format: "post", subject: "שיעור ניסיון", round: 1 });
    const fresh = await file("upload", "Trial (post, round 2)", { design: true, format: "post", subject: "שיעור ניסיון", round: 2 });
    const slides: string[] = [];
    for (const n of [2, 1, 3]) slides[n - 1] = await file("upload", `5 טעויות (${n}/3)`, { carousel: "c1", index: n - 1, of: 3 }, { w: 1080, h: 1350, caption: n === 1 ? "לשמור" : "" });
    const v1 = await file("image", "מבצע חנוכה", { format: "post" }), v2 = await file("image", "מבצע חנוכה חדש", { format: "post" }), no = await file("image", "רעיון שנפסל", { format: "post" });
    produced("p1", [v1], "needs_changes");
    produced("p2", [v2], "in_review", "p1");
    produced("p3", [no], "rejected");

    const g = await look(), shelf = (s: string) => g.pieces.filter((p) => p.shelf === s);
    expect(shelf("posts").map((p) => p.id)).toEqual([v2, slides[0], fresh, story].map((id) => `media:${id}`));
    expect(one(g, v2)).toMatchObject({ what: "post", title: "מבצע חנוכה חדש" });
    expect(one(g, v2).before.map((s) => s.media)).toEqual([v1]);
    expect(one(g, fresh)).toMatchObject({ title: "שיעור ניסיון", what: "post" });
    expect(one(g, fresh).before.map((s) => s.media)).toEqual([old]);
    expect(one(g, slides[0])).toMatchObject({ what: "carousel", title: "5 טעויות", text: "לשמור" });
    expect(one(g, slides[0]).shots.map((s) => s.media)).toEqual(slides);
    expect(one(g, story)).toMatchObject({ what: "story", title: "שיעור ניסיון ב-50 ₪", text: "בואו לנסות #פילאטיס", ai: false });
    expect(one(g, story).shots[0].ratio).toBeCloseTo(540 / 960, 2);
    // A phone writes how it was held into the photo: it stands on the shelf the way it is seen.
    expect(one(g, photo)).toMatchObject({ what: "photo", title: "" });
    expect(one(g, photo).shots[0].ratio).toBeCloseTo(800 / 1200, 2);
    // Names a camera, a phone or we gave a file say nothing to anyone.
    expect(one(g, chat).title).toBe("");
    expect(one(g, pic)).toMatchObject({ what: "drawn", title: "", ai: true, asked: "A sunlit studio with reformer machines, soft light" });
    expect(g.pieces.some((p) => p.title === "wordmark" || p.title === "רעיון שנפסל")).toBe(false);
    expect((await look("it")).pieces.filter((p) => ["posts", "videos", "pictures"].includes(p.shelf))).toEqual([]);
  });

  it("gives a small copy of a picture and a picture out of a video, made once, and only to the business they belong to", async () => {
    const id = await file("upload", "חזית", {}, { w: 3000, h: 2000 });
    const small = await call("he", `/api/gallery/small/media/${id}`);
    expect([small.status, small.headers.get("content-type")]).toEqual([200, "image/webp"]);
    const m = await sharp(Buffer.from(await small.arrayBuffer())).metadata();
    expect([m.width, m.height]).toEqual([640, 427]);
    const at = path.join(mediaDir(he.ws), "small", `${id}.webp`), made = fs.statSync(at).mtimeMs;
    await call("he", `/api/gallery/small/media/${id}`);
    expect(fs.statSync(at).mtimeMs).toBe(made);
    expect((await call("it", `/api/gallery/small/media/${id}`)).status).toBe(404);

    const film = await file("video", "סיור", { format: "reel" });
    execFileSync(createRequire(import.meta.url)("ffmpeg-static") as string, ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=orange:s=360x640:d=0.4", "-pix_fmt", "yuv420p", "-f", "mp4", mediaPath(getMedia(he.ws, film)!)]);
    const frame = await call("he", `/api/gallery/small/media/${film}`);
    expect(frame.status).toBe(200);
    expect((await sharp(Buffer.from(await frame.arrayBuffer())).metadata()).height).toBe(640);
    expect(one(await look(), film)).toMatchObject({ shelf: "videos", what: "reel" });
    for (const at of ["media/nope", "brand/nope", "brand/constructor", "page/..%2F..%2Fdata.db", "take/x", "constructor/x"]) expect([at, (await call("he", `/api/gallery/small/${at}`)).status]).toEqual([at, 404]);
  });

  it("says where a piece is in use, asks before it is deleted, and then nothing goes on showing it", async () => {
    const id = await file("upload", "שער", {}), other = await file("upload", "עוד", {});
    saveSiteSettings(he.ws, { enabled: true });
    saveSiteContent(he.ws, { ...getSiteContent(he.ws), heroId: id, gallery: [id, other] });
    db().prepare("INSERT INTO posts (id, workspace_id, slug, title, excerpt, body, cover_id, status, created_at, published_at) VALUES ('a1',?,'back','כאבי גב','','', ?, 'published', 1, 1)").run(he.ws, id);
    const up = (sid: string, status: string, results: string, at = now() - 864e5) => db().prepare("INSERT INTO social_posts (id, workspace_id, media_id, caption, targets, status, publish_at, results, created_at) VALUES (?,?,?,'','[\"instagram\"]',?,?,?,1)").run(sid, he.ws, id, status, at, results);
    up("s1", "scheduled", "{}", now() + 864e5);
    up("s2", "published", '{"instagram":{"ok":true}}');
    up("s3", "failed", '{"instagram":{"ok":false}}');
    expect(one(await look(), id).uses.map((u) => [u.where, u.planned])).toEqual([["site", false], ["article", false], ["instagram", true], ["instagram", false]]);

    const ask = ((await (await call("he", "/api/gallery/delete", { ids: [id] })).json()) as { ask: string }).ask;
    for (const s of ["מתוזמן לעלות מחר", "באתר שלכם", "כאבי גב", "בכל זאת"]) expect(ask).toContain(s);
    expect(getMedia(he.ws, id)).toBeTruthy();
    expect((await call("it", "/api/gallery/delete", { ids: [id], sure: true })).status).toBe(404);
    expect(getMedia(he.ws, id)).toBeTruthy();

    await call("he", `/api/gallery/small/media/${id}`);
    const f = mediaPath(getMedia(he.ws, id)!);
    expect((await (await call("he", "/api/gallery/delete", { ids: [id], sure: true })).json())).toEqual({ ok: true });
    expect([getMedia(he.ws, id), fs.existsSync(f), fs.existsSync(path.join(mediaDir(he.ws), "small", `${id}.webp`))]).toEqual([null, false, false]);
    expect(getSiteContent(he.ws)).toMatchObject({ heroId: "", gallery: [other] });
    expect(db().prepare("SELECT cover_id FROM posts WHERE id = 'a1'").get()).toEqual({ cover_id: "" });
    // What was to go up tomorrow does not fail tomorrow; what went up, or did not, stays written down.
    expect((db().prepare("SELECT id FROM social_posts WHERE workspace_id = ? ORDER BY id").all(he.ws) as { id: string }[]).map((r) => r.id)).toEqual(["s2", "s3"]);

    const [a, b] = [await file("upload", "x (1/2)", { carousel: "c2", index: 0 }), await file("upload", "x (2/2)", { carousel: "c2", index: 1 })];
    expect(((await (await call("he", "/api/gallery/delete", { ids: [a, b] })).json()) as { ask: string }).ask).toContain("2 קבצים");
  });

  it("holds the brand's files once there is a brand, each drawn once until the brand changes", async () => {
    expect((await look()).pieces.some((p) => p.shelf === "brand")).toBe(false);
    saveBrandKit(he.ws, { palette: { primary: "#2f6a59", secondary: "#d8c9ee", accent: "#ff693b", ink: "#0f261f", paper: "#f7f4ee" } });
    const g = await look(), files = g.pieces.filter((p) => p.shelf === "brand");
    expect(files.map((p) => p.what)).toEqual(["logo", "logo-light", "logo-dark", "profile", "cover", "card", "opening"]);
    expect(g.brand?.palette.accent).toBe("#ff693b");
    drawn.n = 0;
    const small = files[0].shots[0].small, there = () => fs.readdirSync(path.join(mediaDir(he.ws), "small")).filter((f) => /^brand-[\w.-]+\.(?:png|webp)$/.test(f)).length;
    // Seeing the logo has the other files drawn too: its category opens next.
    expect((await call("he", small)).status).toBe(200);
    await vi.waitFor(() => expect(there()).toBe(14), 5000);
    for (const f of files) for (const at of [f.shots[0].small, f.shots[0].full, f.shots[0].file]) expect((await call("he", at)).status).toBe(200);
    expect(drawn.n).toBe(7);
    saveBrandKit(he.ws, { tagline: "לזוז נכון" });
    const next = (await look()).pieces.find((p) => p.id === "brand:logo")!.shots[0].small;
    expect(next).not.toBe(small);
    await call("he", next);
    // The files of the brand as it was are not kept beside the new ones.
    await vi.waitFor(() => expect([there(), drawn.n]).toEqual([14, 14]), 5000);
    // The logo the owner uploaded is the logo: it does not stand there a second time as a picture.
    const own = await file("upload", "logo.png", { brand: "logo" });
    expect(one(await look(), own)).toMatchObject({ shelf: "brand", what: "mark" });
    saveBrandKit(he.ws, { logoMediaId: own });
    expect(one(await look(), own)).toBeUndefined();
  });

  it("the site, articles, forms and documents are there too, and what came from a template is not", async () => {
    db().prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, published, created_at, updated_at) VALUES ('f1',?,'order','הזמנה','{}',1,1,2)").run(he.ws);
    for (const [id, source] of [["d1", "recording"], ["d2", "template"], ["d3", "website"], ["d4", "pdf"]]) db().prepare("INSERT INTO docs (id, workspace_id, title, source, content, created_at) VALUES (?,?,?,?,'x',5)").run(id, he.ws, `מסמך ${id}`, source);
    const g = await look(), of = (s: string) => g.pieces.filter((p) => p.shelf === s);
    expect(of("site")).toMatchObject([{ what: "page", state: "online", edit: "/site" }]);
    expect(of("site")[0].open).toMatch(/^\/p\//);
    expect(of("articles")).toMatchObject([{ title: "כאבי גב", state: "online", edit: expect.stringMatching(/^\/blog\?article=\w+/) }]);
    expect(of("apps")).toMatchObject([{ title: "הזמנה", state: "online", open: "/a/order", edit: "/apps/f1" }]);
    expect(of("docs").map((p) => [p.id, p.what])).toEqual([["doc:d1", "summary"], ["doc:d4", "doc"]]);
  });

  it("\"it is ready\" leads to the very piece, in both languages", async () => {
    for (const l of ["he", "it"] as const) {
      const r = await call(l, "/api/studio/create", { format: "post", layout: "bold", copy: { headline: l === "he" ? "חדש" : "Novità" }, photoIds: [] });
      const { id } = (await r.json()) as { id: string };
      const b = (await (await call(l, "/api/now")).json()) as Now;
      expect(b.done[0]).toMatchObject({ kind: "post", ok: true, href: `/gallery?see=media:${id}` });
      expect(((await (await call(l, `/api/gallery/piece/media:${id}`)).json()) as Piece).title).toBe(l === "he" ? "חדש" : "Novità");
    }
    expect(await (await call("it", "/api/gallery/piece/media:nope")).json()).toBeNull();
  });

  it("the team is told which piece the owner points at; the owner's own words stay as they wrote them", async () => {
    const id = (db().prepare("SELECT media FROM productions WHERE id = 'p2'").get() as { media: string }).media.match(/[\w-]{10,}/)![0];
    const note = noteAbout(he.ws, `media:${id}`);
    expect(note).toMatch(new RegExp(`From the gallery: the owner means a post, media:${id}, titled: מבצע חנוכה חדש\\. It is piece p2: revise_piece changes it`));
    expect(ownWords(`להחליף את המחיר${note}`)).toBe("להחליף את המחיר");
    expect(toChatView([{ role: "user", content: `להחליף את המחיר${note}` }, { role: "user", content: [{ type: "text", text: `ועוד${note}` }] }] as never).map((m) => m.text)).toEqual(["להחליף את המחיר", "ועוד"]);
    // Words with brackets of their own cannot end the note early.
    const odd = await file("image", "מבצע [היום] בלבד", { format: "story" }, { caption: "עד [חצות]" });
    expect(ownWords(`לקצר${noteAbout(he.ws, `media:${odd}`)}`)).toBe("לקצר");
    expect(noteAbout(it2.ws, `media:${id}`)).toBe("");
  });
});
