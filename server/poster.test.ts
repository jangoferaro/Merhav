/**
 * A post or a story our designer makes from an empty sheet, the whole way: the owner's press, the copywriter, the
 * designer's work, someone who has never seen it, the last round, the piece in the gallery, and a change of it in the
 * owner's words. The models and the browser are stand-ins here; the browser itself is tried at the end.
 */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { MessageKey } from "../shared/i18n";
import type { Facts } from "./modules/atelier/page";
import type { Still, Stood } from "./modules/atelier/browser";

type Talk = { system: string; say: string; tools: string[]; use: (name: string, input?: object) => Promise<string> };
type Tool = { name: string; schema: { parse: (x: unknown) => unknown }; run: (x: unknown) => Promise<string> };
type Loop = { system: string; history: { content: string }[]; tools: Tool[]; stages?: { key: () => string; tools: (k: string) => string[] | null; card: () => Promise<string> } };
const s = vi.hoisted(() => ({ talks: [] as unknown[], designer: [] as ((t: never) => Promise<unknown>)[], asked: [] as string[], real: false }));
const talks = () => s.talks as Talk[], designer = (...x: ((t: Talk) => Promise<unknown>)[]) => void s.designer.push(...(x as never[]));
const WORDS = { reader: "a cyclist", truth: "it takes ten minutes", lines: Array.from({ length: 4 }, (_, i) => ({ line: `שורה ${"אבגד"[i]}`, small: "", stops: "" })), first: 1, caption: "הכיתוב של עדי", tags: ["אופניים"] };
const EYES = { first: "a wheel", says: "a repair", stop: "yes", idea: "", wow: 6, broken: [], machine: [], words: [], change: ["THE WHEEL SHOULD BE HUGE"] };
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  runToolLoop: vi.fn(async (o: Loop) => {
    const use = (name: string, input: object = {}) => {
      const t = o.tools.find((x) => x.name === name);
      if (!t) throw new Error(`no tool ${name}`);
      return t.run(t.schema.parse(input));
    };
    const talk: Talk = { system: o.system, say: o.history[0].content + (o.stages?.tools(o.stages.key()) ? `\n\n${await o.stages.card()}` : ""), tools: o.tools.map((t) => t.name), use };
    s.talks.push(talk);
    await s.designer.shift()?.(talk as never);
    return { appended: [], text: "ok" };
  }),
  generateStructured: vi.fn(async (o: { feature: string }) => (s.asked.push(o.feature), o.feature === "poster:words" ? WORDS : EYES)),
}));
const line = (text: string, o: Partial<Stood> = {}): Stood => ({ text, x: 100, y: 500, w: 800, h: 120, size: 120, whole: 1, alone: "", glued: "", torn: "", short: false, hidden: false, decor: false, covered: false, contrast: 9, lost: [], ...o }) as Stood;
const seen = (lines: Stood[], o: Partial<Still> = {}): Still => ({ png: Buffer.alloc(0), lines, crossed: [], images: [], heard: { errors: [], outside: [], missing: [], bytes: 0 }, ...o });
vi.mock("./modules/atelier/browser", async (orig) => {
  const real = (await orig()) as typeof import("./modules/atelier/browser");
  return {
    ...real,
    still: async (w: Parameters<typeof real.still>[0], view: { width: number; height: number }, o?: object) => {
      if (s.real) return real.still(w, view, o);
      const png = await (await import("sharp")).default({ create: { ...view, channels: 3, background: "#d33" } }).png().toBuffer();
      return { ...seen(w.files.body.includes("BROKEN") ? [] : [line("גלגל אחד ועוד אחד")]), png };
    },
  };
});

const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createUserWithWorkspace, startSession } = await import("./auth");
const job = await import("./modules/poster/job");
const store = await import("./modules/poster/store");
const { judge, SIZE } = await import("./modules/poster/check");
const { getMedia, saveUpload } = await import("./modules/studio");
const { picturesOf } = await import("./modules/atelier/store");
const { still } = await import("./modules/atelier/browser");
const { workOf } = await import("./modules/poster/tools");
const { whatsNow } = await import("./modules/now");
const { ProfileSchema } = await import("../shared/profile");
const { translate } = await import("../shared/i18n");
const said = (key: MessageKey) => translate("he", key);

let n = 0, server: Server, base = "";
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());
beforeEach(() => {
  s.talks.length = s.designer.length = s.asked.length = 0;
  s.real = false;
  vi.unstubAllEnvs();
  vi.stubEnv("STUDIO_POSTER", "paying");
  vi.stubEnv("OPENAI_API_KEY", "x");
  db().prepare("DELETE FROM posters").run();
});
function business(plan = "pro") {
  const { workspaceId: ws, userId: user } = createUserWithWorkspace(`poster${++n}@example.com`, "Dana", "Zx9!kwpq-Lomt", "האופניים של דפנה", "he", { verified: true });
  db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = 0, profile = ? WHERE id = ?").run(plan, JSON.stringify(ProfileSchema.parse({ phone: "052-555-0143", services: [{ name: "פנצ'ר", price: "40 ₪", duration: "", notes: "" }] })), ws);
  return { ws, user };
}
const ask = (o: Partial<Parameters<typeof job.makePoster>[1]> = {}) => ({ format: "post" as const, ask: "תיקון אופניים", photos: [], draw: false, ...o });
const PLAN = { idea: "גלגל שמסרב לעצור", left: ["a", "b"], why: "w", line: "גלגל אחד", small: "", huge: "the wheel", colours: ["#112233", "#ddeeff"] };
const makes = (body: string, caption = "כתבו לנו ונתקן.") => async (t: Talk) => {
  await t.use("plan", PLAN);
  await t.use("write_file", { body, css: "p{color:red}" });
  return t.use("hand_in", { caption });
};
const jpeg = async () => (await (await import("sharp")).default({ create: { width: 1200, height: 900, channels: 3, background: "#777" } }).jpeg().toBuffer()).toString("base64");
const made = async (ws: string, o = ask()) => {
  const p = job.makePoster(ws, o);
  await job.posterDone(p.id);
  return store.getPoster(ws, p.id)!;
};

describe("who has it", () => {
  it("nobody while the switch is off", () => {
    vi.stubEnv("STUDIO_POSTER", "");
    const { ws } = business();
    expect(job.posterRoom(ws)).toEqual({ on: false, left: 0, now: [], last: [], open: [] });
    expect(() => job.makePoster(ws, ask())).toThrow(said("err.notFound"));
  });
  it("whoever is on a plan, by its size; not the free one; and all together never more than their month", () => {
    expect([business("free"), business("starter"), business("pro"), business("business")].map((b) => job.postersLeft(b.ws))).toEqual([0, 4, 12, 30]);
    vi.stubEnv("POSTER_ALL_USD", "0.5");
    expect(job.postersLeft(business().ws)).toBe(0);
  });
});

describe("from the press to the gallery", () => {
  it("the copywriter, the designer, a stranger, one more round, and it is there with its caption", async () => {
    const { ws } = business();
    designer(async (t) => {
      expect(t.say).toContain('"תיקון אופניים"');
      expect(t.say).toContain("הכיתוב של עדי");
      expect(t.tools).not.toContain("make_picture");
      return makes("<p>one</p>")(t);
    }, async (t) => {
      expect(t.say).toContain("THE WHEEL SHOULD BE HUGE");
      expect(t.say).toContain("<p>one</p>");
      return makes("<p>two</p>")(t);
    });
    const p = job.makePoster(ws, ask());
    const run = whatsNow(ws, { owner: true }).running.find((r) => r.id === p.id)!;
    expect([run.kind, run.title, run.workers[0].does, run.href]).toEqual(["post", "תיקון אופניים", "poster.stage.waiting", "/studio#post"]);
    expect(job.posterRoom(ws).now).toEqual([{ id: p.id, format: "post", idea: "", of: "" }]);
    await job.posterDone(p.id);
    const done = store.getPoster(ws, p.id)!, m = getMedia(ws, done.media)!;
    expect([done.status, done.body, s.asked]).toEqual(["ready", "<p>two</p>", ["poster:words", "poster:eyes"]]);
    expect([m.kind, m.mime, m.title, m.caption]).toEqual(["image", "image/png", PLAN.idea, "כתבו לנו ונתקן."]);
    expect(JSON.parse(m.meta)).toEqual({ format: "post", poster: p.id, aiPictures: false });
    expect(job.posterRoom(ws)).toMatchObject({ left: 11, now: [], last: [{ ok: true, media: m.id }], open: [m.id] });
    expect(whatsNow(ws, { owner: true }).done.find((d) => d.id.startsWith(p.id))).toMatchObject({ ok: true, href: `/gallery?see=media:${m.id}` });
  });
  it("a last round that breaks it is thrown away: the version that worked is shown", async () => {
    const { ws } = business();
    designer(makes("<p>works</p>"), makes("BROKEN"), makes("BROKEN"), makes("BROKEN"));
    expect(await made(ws)).toMatchObject({ status: "ready", body: "<p>works</p>" });
  });
  it("one that never works is not shown, and is not counted; three of them, and we stop paying", async () => {
    const { ws } = business();
    for (let i = 0; i < 3; i++) {
      expect(job.postersLeft(ws)).toBe(12);
      expect((await made(ws)).status).toBe("failed");
    }
    expect(job.posterRoom(ws)).toMatchObject({ left: 0, last: [{ ok: false }] });
    expect(db().prepare("SELECT count(*) AS n FROM media WHERE workspace_id = ?").get(ws)).toEqual({ n: 0 });
  });
  it("the next one is told what this business already has, and another business what is taken", async () => {
    const a = business().ws, b = business().ws;
    designer(makes("<p>1</p>"), makes("<p>1</p>"));
    await made(a);
    await made(a);
    expect(talks().at(-1)!.system).toMatch(/already posted[\s\S]*גלגל שמסרב לעצור \(#112233/);
    await made(b);
    expect(talks().at(-1)!.system).toMatch(/others here have[\s\S]*גלגל שמסרב לעצור/);
  });
  it("a caption that says what nobody told us is not kept", async () => {
    const { ws } = business();
    designer(async (t) => {
      await t.use("write_file", { body: "<p>1</p>" });
      expect(await t.use("hand_in", { caption: "רק השבוע ב-19 ₪" })).toMatch(/in the caption[\s\S]*never told us/);
    });
    expect(getMedia(ws, (await made(ws)).media)!.caption).toContain("הכיתוב של עדי");
  });
});

describe("a change, in the owner's words", () => {
  it("is done on the piece itself, with its pictures; it takes the old one's place, also where it was to go up", async () => {
    const { ws } = business(), photo = saveUpload(ws, "a.jpg", await jpeg());
    designer(makes("<p>one</p>"), makes("<p>one</p>"));
    const first = await made(ws, ask({ photos: [photo.id] }));
    db().prepare("INSERT INTO social_posts (id, workspace_id, media_id, caption, targets, publish_at, status, created_at) VALUES ('sp1', ?, ?, 'כתבו לנו ונתקן.', '[]', ?, 'scheduled', 0)").run(ws, first.media, Date.now() + 1e8);
    s.talks.length = s.asked.length = 0;
    designer(async (t) => {
      expect(t.say).toContain('"רקע ירוק"');
      expect(t.say).toContain("<p>one</p>");
      expect(t.say).toContain("work-1");
      await t.use("edit_file", { edits: [{ file: "body", find: "one", replace: "green" }] });
      return t.use("hand_in", { caption: "ירוק." });
    });
    const p = job.changePoster(ws, first.media, "רקע ירוק");
    expect(job.posterRoom(ws).now[0].of).toBe(first.media);
    expect(() => job.changePoster(ws, first.media, "עוד")).toThrow(said("poster.err.busy"));
    await job.posterDone(p.id);
    const done = store.getPoster(ws, p.id)!, m = getMedia(ws, done.media)!;
    expect([done.status, done.body, s.asked]).toEqual(["ready", "<p>green</p>", []]);
    expect(JSON.parse(m.meta)).toMatchObject({ replaces: first.media, again: 2 });
    expect(db().prepare("SELECT media_id, caption FROM social_posts WHERE id = 'sp1'").get()).toEqual({ media_id: m.id, caption: "ירוק." });
    // It is no new piece in the month's count.
    expect(job.postersLeft(ws)).toBe(11);
  });
  it("that changed nothing is no answer, and what stood still stands; after four there are no more", async () => {
    const { ws } = business();
    designer(makes("<p>one</p>"));
    const first = await made(ws), again = (id: string) => job.changePoster(ws, id, "גדול יותר");
    let p = again(first.media);
    await job.posterDone(p.id);
    expect(store.getPoster(ws, p.id)!.status).toBe("failed");
    expect(job.posterRoom(ws).open).toEqual([first.media]);
    for (let i = 0; i < 4; i++) {
      designer(async (t) => t.use("write_file", { body: `<p>${i}</p>` }));
      p = again(store.getPoster(ws, first.id)!.media);
      await job.posterDone(p.id);
      expect(store.getPoster(ws, p.id)!.status).toBe("ready");
    }
    expect(job.posterRoom(ws).open).toEqual([]);
    expect(() => again(first.media)).toThrow(said("poster.err.changes"));
  });
  it("after a month what it was made of is gone", async () => {
    const { ws } = business();
    designer(makes("<p>one</p>"));
    const p = await made(ws, ask({ photos: [saveUpload(ws, "a.jpg", await jpeg()).id] }));
    expect(picturesOf(p.id)).toHaveLength(1);
    db().prepare("UPDATE posters SET created_at = created_at - ?").run(store.MONTH + 1000);
    store.forgetPosters(ws);
    expect([store.getPoster(ws, p.id), picturesOf(p.id).length, !!getMedia(ws, p.media)]).toEqual([null, 0, true]);
  });
});

it("a restart goes on from what is on the sheet; one that fell three times is given up", async () => {
  const a = business().ws, b = business().ws, one = store.newPoster(a, ask()), two = store.newPoster(b, ask());
  store.savePoster(one.id, { plan: JSON.stringify(PLAN), body: "<p>half</p>", words: JSON.stringify(WORDS) });
  store.savePoster(two.id, { tries: 3 });
  designer(async (t) => (expect(t.say).toContain("You were interrupted"), expect(t.say).toContain("<p>half</p>")));
  expect(job.resumePosters()).toBe(2);
  await job.posterDone(one.id);
  expect([store.getPoster(a, one.id)!.status, store.getPoster(b, two.id)!.status, s.asked]).toEqual(["ready", "failed", ["poster:eyes"]]);
});

it("the address starts it and answers at once; somebody else's photo and piece are not found", async () => {
  const a = business(), b = business(), theirs = saveUpload(b.ws, "a.jpg", await jpeg());
  let cookie = "";
  startSession({ cookie: (k: string, v: string) => (cookie = `${k}=${v}`), req: { headers: {} } } as never, a.user, a.ws);
  const post = (to: string, body: object, c = cookie) => fetch(`${base}/api/studio/poster${to}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base, Cookie: c }, body: JSON.stringify(body) });
  expect((await post("", { format: "post", topic: "אופניים", picture: "mine", photoIds: [theirs.id] })).status).toBe(404);
  designer(makes("<p>one</p>"));
  const r = await post("", { format: "story", topic: "אופניים", picture: "none" }), { now } = (await r.json()) as { now: { id: string; format: string }[] };
  expect([r.status, now[0].format]).toEqual([200, "story"]);
  await job.posterDone(now[0].id);
  designer(makes("<p>one</p>"));
  const other = await made(b.ws);
  expect((await post(`/${other.media}/change`, { ask: "גדול" })).status).toBe(404);
  expect((await post(`/${other.media}/change`, { ask: "" })).status).toBe(400);
  expect((await post("", {}, "")).status).toBe(401);
});

describe("what code finds", () => {
  const facts: Facts = { name: "האופניים של דפנה", locale: "he", phone: "052-555-0143", email: "", hours: "", address: "", area: "", services: [{ name: "פנצ'ר", price: "40 ₪", duration: "", notes: "" }], faq: [], book: "", chat: "", links: [] };
  const told = { name: facts.name, about: "", profile: ProfileSchema.parse({ phone: facts.phone, services: facts.services }), content: { brief: { story: "", praise: "", different: "", detail: "" }, testimonials: [] } as never, locale: "he" as const };
  const found = (still: Still, o: object = {}) => judge(still, { format: "post", facts, told, ask: "", code: "", ...o }).filter((f) => f.level !== "note").map((f) => f.what).join("\n");
  it("nothing in a good one", () => expect(found(seen([line("גלגל אחד"), line("פנצ'ר ב-40 ₪", { y: 900, size: 40, h: 40 })]))).toBe(""));
  it("words that are small, pale, cut, covered, or under the app's own things", () => {
    expect(found(seen([line("קטן", { size: 20 })]))).toContain("nobody reads it");
    expect(found(seen([line("חיוור", { contrast: 1.4 })]))).toContain("hard to tell");
    expect(found(seen([line("חתוך", { whole: 0.8 })]))).toContain("20% of it is outside");
    expect(found(seen([line("מכוסה", { covered: true })]))).toContain("nothing of it is seen");
    expect(found(seen([line("בקצה", { x: 5 })]))).toContain("3:4");
    expect(found(seen([line("למעלה", { y: 60 })]), { format: "story" })).toContain("the app lays its own things");
    expect(found(seen([]))).toContain("no word on it");
  });
  it("a price nobody told us, and one the owner just asked for", () => {
    expect(found(seen([line("רק 25 ₪")]))).toContain("never told us");
    expect(found(seen([line("רק 25 ₪")]), { ask: "השבוע פנצ'ר ב-25 ₪" })).toBe("");
  });
});

it("in a real browser: exactly its size, and every word on it measured", async () => {
  s.real = true;
  const facts: Facts = { name: "דפנה", locale: "he", phone: "", email: "", hours: "", address: "", area: "", services: [], faq: [], book: "", chat: "", links: [] };
  const d = { format: "post" as const, facts, pictures: () => [], data: () => null, files: () => ({ title: "", description: "", color: "", js: "", css: `body{background:#f03}p{position:absolute;margin:0;font:900 200px "Heebo"}#a{right:80px;top:200px;color:#fff}#b{right:80px;top:700px;color:#f14;font-size:60px}#c{right:80px;top:1000px;font-size:20px;color:#fff}`, body: `<p id="a">גלגל</p><p id="b">חיוור</p><p id="c">קטן</p><svg style="position:absolute;left:0;top:1100px" width="1080" height="200"><text x="900" y="140" font-size="120" fill="#fff" font-family="Heebo">צבוע</text></svg>` }) };
  const r = await still(workOf(d), SIZE.post, { read: true }), m = await (await import("sharp")).default(r.png).metadata();
  expect([m.width, m.height]).toEqual([1080, 1350]);
  const what = judge(r, { format: "post", facts, told: null, ask: "", code: "" }).map((f) => f.what).join("\n");
  expect(what).toMatch(/"חיוור" is hard to tell/);
  expect(what).toMatch(/"קטן" is 20px/);
  expect(what).not.toContain('"גלגל"');
  // Letters drawn in svg are coloured by their fill.
  expect(r.lines.find((l) => l.text === "צבוע")!.contrast).toBeGreaterThan(3);
}, 60_000);

it("in a real browser: a small line nested among the letters of a large one is no fault, one that lies on them is", async () => {
  s.real = true;
  const facts: Facts = { name: "דפנה", locale: "he", phone: "", email: "", hours: "", address: "", area: "", services: [], faq: [], book: "", chat: "", links: [] };
  const at = async (top: number) => (await still(workOf({ format: "post", facts, pictures: () => [], data: () => null, files: () => ({ title: "", description: "", color: "", js: "", css: `body{background:#fff}p{position:absolute;margin:0;font:900 400px/1 "Heebo";right:80px;top:300px}#b{font-size:60px;line-height:1;right:360px;top:${top}px}`, body: `<p>לשיר</p><p id="b">אני לא יודע</p>` }) } as Parameters<typeof workOf>[0]), SIZE.post, { read: true })).crossed.length;
  expect([await at(310), await at(450)]).toEqual([0, 1]);
}, 60_000);
