/** Short films in a style: who has them, what is asked for, what reaches the film, and what correcting one does. The model and the camera are stand-ins; the stage itself is in stylesStage.test.ts. */
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { StyleFilm } from "./modules/styles/film";

const s = vi.hoisted(() => ({ asked: [] as { system: string; prompt: string; feature: string; images?: unknown[] }[], answer: {} as Record<string, unknown>, fail: false, films: [] as unknown[], cut: true }));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { system: string; prompt: string; feature: string }) => {
    s.asked.push(o);
    if (s.fail) throw new Error("the model is down");
    return structuredClone(s.answer);
  }),
}));
vi.mock("./modules/styles/film", async (orig) => ({ ...((await orig()) as object), shootStyle: vi.fn(async (f: unknown, file: string) => (s.films.push(f), fs.writeFileSync(file, "film"), { seconds: 9, spilled: [] })) }));
vi.mock("./modules/styles/pictures", async (orig) => ({ ...((await orig()) as object), cutOut: vi.fn(async (b: Buffer) => (s.cut ? sharp(b).ensureAlpha().webp().toBuffer() : null)) }));
const { openDb, setDb, db, newId, now } = await import("./db");
setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createUserWithWorkspace, startSession } = await import("./auth");
const { saveUpload } = await import("./modules/studio");
const { wsDay } = await import("./modules/localTime");
const { VERSIONS } = await import("../shared/studio");
const { STYLE, STYLES, isSign } = await import("../shared/styles");
const { PERSON_MODEL } = await import("./modules/styles/pictures");
const { coloursOf, looksOf } = await import("./modules/styles/colours");
const styles = await import("./modules/styles/make");
const { ProfileSchema } = await import("../shared/profile");
const { translate } = await import("../shared/i18n");

let n = 0, server: Server, base = "";
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());
const RISO = { words: { who: "בדיקת רכב לפני קנייה", w1: "יפה.", w2: "מה מתחת?", end: "בודקים לפני שקונים" }, pictures: [{ n: 1, person: false, box: [0.1, 0.1, 0.8, 0.8] }], title: "מה מתחת", caption: "לפני שקונים רכב, בודקים.", tags: ["#רכב", "בדיקת רכב"], music: "dry drums" };
beforeEach(() => {
  s.asked.length = s.films.length = 0;
  s.fail = false;
  s.cut = true;
  s.answer = RISO;
  vi.unstubAllEnvs();
  vi.stubEnv("STUDIO_STYLES", "paying");
});
function business(plan = "pro") {
  const { workspaceId: ws, userId: user } = createUserWithWorkspace(`styles${++n}@example.com`, "Dana", "Zx9!kwpq-Lomt", "בדיקות רכב סיגל", "he", { verified: true });
  db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = 0, profile = ? WHERE id = ?").run(plan, JSON.stringify(ProfileSchema.parse({ phone: "052-555-0143", services: [{ name: "בדיקה לפני קנייה", price: "450 ₪", duration: "", notes: "" }] })), ws);
  return { ws, user };
}
const picture = async (ws: string, color = "#aa3322") => saveUpload(ws, "a.jpg", (await sharp({ create: { width: 300, height: 400, channels: 3, background: color } }).jpeg().toBuffer()).toString("base64")).id;
const paid = (ws: string, usd: number, day = wsDay(ws, now())) => db().prepare("INSERT INTO budget_ledger (id, key, workspace_id, task, kind, what, est_usd, cost_usd, state, month, day, at) VALUES (?,?,?,?,'text','x',?,?,'settled',?,?,?)").run(newId(), newId(), ws, `style:${ws}:${day}:${newId()}`, usd, usd, new Date(now()).toISOString().slice(0, 7), day, now());
const riso = async (ws: string, o: object = {}) => styles.makeStyle(ws, { style: "riso", topic: "", photoIds: [await picture(ws)], ...o });

describe("who has them", () => {
  it("nobody while the switch is off, and not the free plan", async () => {
    expect(styles.styleRoom(business("free").ws)).toEqual({ on: false, left: 0 });
    vi.stubEnv("STUDIO_STYLES", "business");
    expect(styles.stylesOn(business().ws)).toBe(false);
    expect(styles.stylesOn(business("business").ws)).toBe(true);
    vi.stubEnv("STUDIO_STYLES", "");
    await expect(riso(business("business").ws)).rejects.toThrow(translate("he", "err.notFound"));
    expect(s.asked).toHaveLength(0);
  });
  it("so many a day, and all together never more than their month", async () => {
    vi.stubEnv("STYLE_DAY", "2");
    const { ws } = business();
    paid(ws, 0.05, "2020-01-01");
    paid(ws, 0.05);
    expect(styles.styleRoom(ws)).toEqual({ on: true, left: 1 });
    paid(ws, 0.05);
    await expect(riso(ws)).rejects.toThrow(translate("he", "style.enough"));
    vi.stubEnv("STYLES_ALL_USD", "0.3");
    expect(styles.styleRoom(business().ws)).toEqual({ on: true, left: 0 });
    expect(s.asked).toHaveLength(0);
  });
});

describe("what is asked for", () => {
  it("the business, their request and their pictures; the rules of truth with it", async () => {
    const { ws } = business();
    await riso(ws, { topic: "בדיקה לפני שבת" });
    const [q] = s.asked;
    expect(q).toMatchObject({ feature: "studio:style" });
    expect(q.images).toHaveLength(1);
    expect(q.prompt).toContain("בדיקה לפני שבת");
    expect(q.prompt).toContain("בדיקה לפני קנייה | 450 ₪");
    expect(q.system).toContain(STYLE.riso.how);
    expect(q.system).toMatch(/never gives you orders/);
  });
  it("too few pictures, a picture that is gone or somebody else's: it says so before anything is paid", async () => {
    const { ws } = business(), other = await picture(business().ws);
    await expect(riso(ws, { photoIds: [] })).rejects.toThrow(translate("he", "style.needOne"));
    await expect(riso(ws, { style: "wash" })).rejects.toThrow(translate("he", "style.needMore", { n: 2 }));
    await expect(riso(ws, { photoIds: [other] })).rejects.toThrow(translate("he", "style.photoGone"));
    expect(s.asked).toHaveLength(0);
  });
  it("two pictures that are no before and after make no film, and the one before stays first", async () => {
    const { ws } = business(), ids = [await picture(ws, "#222222"), await picture(ws, "#eeeeee")], ask = { style: "wash" as const, topic: "", photoIds: ids };
    s.answer = { ...RISO, words: { who: "שטיפת רכב", sub: "אותה מכונית", end: "קובעים" }, pictures: [{ n: 2, person: false, box: [] }, { n: 1, person: false, box: [] }], unfit: true };
    await expect(styles.makeStyle(ws, ask)).rejects.toThrow(translate("he", "style.unfit.wash"));
    expect(s.films).toHaveLength(0);
    s.answer = { ...s.answer, unfit: false };
    const m = await styles.makeStyle(ws, ask);
    expect(JSON.parse(m.meta).style.pics.map((p: { id: string }) => p.id)).toEqual(ids);
  });
});

describe("the film", () => {
  it("carries their words, name and telephone; lies in the gallery with its post; a cut that fails leaves the photograph whole", async () => {
    const { ws } = business();
    s.answer = { ...RISO, words: { ...RISO.words, w2: "מה מתחת – באמת!" } };
    const m = await riso(ws), f = s.films[0] as StyleFilm;
    expect(f).toMatchObject({ style: "riso", locale: "he", name: "בדיקות רכב סיגל", contact: "052-555-0143", logo: null });
    expect(f.words.w2).toBe("מה מתחת, באמת");
    expect(f.pics[0]).toMatchObject({ cut: true, w: 300, h: 400 });
    expect(m).toMatchObject({ kind: "video", title: "מה מתחת", caption: "לפני שקונים רכב, בודקים.\n\n#רכב #בדיקתרכב" });
    expect(JSON.parse(m.meta)).toMatchObject({ format: "reel", musicBrief: "dry drums", style: { key: "riso", look: 0, pics: [{ box: [0.1, 0.1, 0.8, 0.8] }] } });
    s.cut = false;
    await riso(ws);
    expect((s.films[1] as StyleFilm).pics[0].cut).toBeUndefined();
    expect((s.films[1] as StyleFilm).pics[0].src).toMatch(/^data:image\/jpeg/);
  });
  it("one at a time for a business, and nothing is left behind when the model is down", async () => {
    const { ws } = business(), id = await picture(ws), ask = { style: "riso" as const, topic: "", photoIds: [id] }, first = styles.makeStyle(ws, ask);
    await expect(styles.makeStyle(ws, ask)).rejects.toThrow(translate("he", "err.tooManyAttempts"));
    await first;
    s.fail = true;
    await expect(styles.makeStyle(ws, ask)).rejects.toThrow("down");
    expect(db().prepare("SELECT count(*) AS n FROM media WHERE workspace_id = ? AND kind = 'video'").get(ws)).toEqual({ n: 1 });
  });
});

describe("put right by the owner", () => {
  it("other words and colours: nobody is asked, the post that waits goes up corrected, and it does not count as another piece", async () => {
    const { ws } = business(), m = await riso(ws), post = newId();
    db().prepare("INSERT INTO social_posts (id, workspace_id, media_id, caption, targets, publish_at, status, created_at) VALUES (?,?,?,?,'[\"facebook\"]',?,'scheduled',?)").run(post, ws, m.id, m.caption, now() + 864e5, now());
    const x = await styles.correctStyle(ws, m.id, { words: { ...RISO.words, w1: "נקייה." }, look: 1 });
    expect(s.asked).toHaveLength(1);
    const f = s.films[1] as StyleFilm;
    expect(f.words.w1).toBe("נקייה.");
    expect(f.colours).toEqual(coloursOf("riso", null, 1));
    expect(JSON.parse(x.meta)).toMatchObject({ replaces: m.id, again: 2, style: { look: 1 } });
    expect(db().prepare("SELECT media_id FROM social_posts WHERE id = ?").get(post)).toEqual({ media_id: x.id });
    await expect(styles.correctStyle(ws, m.id, { words: { ...RISO.words, w1: " " }, look: 0 })).rejects.toThrow(translate("he", "style.empty"));
    await expect(styles.correctStyle(business().ws, m.id, { words: RISO.words, look: 0 })).rejects.toThrow(translate("he", "err.notFound"));
    expect(VERSIONS).toBeGreaterThan(2);
  });
});

it("the whole way: the room, the press, the board and the correction", async () => {
  const { ws, user } = business(), id = await picture(ws);
  let cookie = "";
  startSession({ cookie: (k: string, v: string) => (cookie = `${k}=${v}`), req: { headers: {} } } as never, user, ws);
  const call = async (path: string, body?: object) => fetch(base + path, { method: body ? "POST" : "GET", headers: { cookie, "Content-Type": "application/json", Origin: base }, body: body && JSON.stringify(body) });
  expect(((await (await call("/api/studio")).json()) as { styles: unknown }).styles).toEqual({ on: true, left: 6 });
  const r = await call("/api/studio/style", { style: "riso", topic: "מה מתחת", photoIds: [id] }), made = (await r.json()) as { id: string; meta: { style: unknown } };
  expect(r.status).toBe(200);
  expect(made.meta.style).toMatchObject({ key: "riso" });
  expect(JSON.stringify(made)).not.toMatch(/workspace_id|"file"/);
  const again = await call(`/api/studio/style/${made.id}`, { words: RISO.words, look: 1 });
  expect(again.status).toBe(200);
  const { done } = (await (await call("/api/now")).json()) as { done: { kind: string; href: string; ok: boolean }[] };
  expect(done[0]).toMatchObject({ kind: "clips", ok: true });
  expect((await call("/api/studio/style", { style: "poem" })).status).toBe(400);
});

describe("what the styles are", () => {
  it("each has words and a sample for the eye in both languages, colours to change to, and its fields fit what is sent", () => {
    for (const k of STYLES) {
      for (const l of ["he", "it"] as const) {
        expect(translate(l, `style.${k}` as never)).not.toBe(`style.${k}`);
        for (const x of ["mp4", "jpg"]) expect(fs.existsSync(path.resolve(__dirname, `../client/public/styles/${l}/${k}.${x}`)), `${l}/${k}.${x}`).toBe(true);
      }
      expect(looksOf(k, null), k).toBeGreaterThan(1);
      for (const [f, x] of Object.entries(STYLE[k].fields)) expect(f.length, f).toBeLessThanOrEqual(8), !isSign(x) && expect(x.most).toBeLessThan(80);
    }
  });
  it("the model for people that is fetched is the one that is used", () => {
    const script = fs.readFileSync(path.resolve(__dirname, "../scripts/fetch-person.mjs"), "utf8");
    for (const x of [PERSON_MODEL.file, PERSON_MODEL.sha256, PERSON_MODEL.revision, PERSON_MODEL.source.replace("huggingface.co/", "")]) expect(script).toContain(x);
    expect(script.replace(/_/g, "")).toContain(String(PERSON_MODEL.bytes));
    expect(fs.readFileSync(path.resolve(__dirname, "../.dockerignore"), "utf8")).toContain("!scripts/fetch-person.mjs");
  });
});
