/**
 * The short film our director makes, the whole way: the owner's press, the director's work, someone who has never seen
 * it, the last round, and the film in the gallery. The director, the browser and the sound are stand-ins here; what code
 * finds in a film (check.ts) is tried on films described by hand.
 */
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Facts } from "./modules/atelier/page";
import type { MessageKey } from "../shared/i18n";
import type { Moment, Told } from "./modules/reel/screen";

type Tool = { name: string; schema: { parse: (x: unknown) => unknown }; run: (x: unknown) => Promise<string> };
type Loop = { feature?: string; system: string; history: { content: string }[]; tools: Tool[]; stages?: { key: () => string; tools: (k: string) => string[] | null; card: () => Promise<string> } };
type Talk = { system: string; say: string; tools: string[]; use: (name: string, input?: object) => Promise<string> };
const s = vi.hoisted(() => ({
  talks: [] as { system: string; say: string; tools: string[]; use: (name: string, input?: object) => Promise<string> }[],
  director: [] as ((t: { system: string; say: string; tools: string[]; use: (name: string, input?: object) => Promise<string> }) => Promise<unknown>)[],
  eyes: 0,
  /** The films that were shot. One with "BREAKS" in it does not run. */
  shot: [] as string[],
  shootFails: 0,
  mixed: [] as unknown[],
}));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  runToolLoop: vi.fn(async (o: Loop) => {
    const use = (name: string, input: object = {}) => {
      const t = o.tools.find((x) => x.name === name);
      if (!t) throw new Error(`no tool ${name}`);
      return t.run(t.schema.parse(input));
    };
    const desk = o.stages?.tools(o.stages.key()) ? `\n\n${await o.stages.card()}` : "", talk = { system: o.system, say: o.history[0].content + desk, tools: o.tools.map((t) => t.name), use };
    s.talks.push(talk);
    await s.director.shift()?.(talk);
    return { appended: [], text: "ok" };
  }),
  generateStructured: vi.fn(async () => (s.eyes++, { stop: "yes", story: "a wheel", moment: "", wow: 6, bored: "", broken: [], machine: [], words: [], change: ["THE WHEEL SHOULD BE HUGE"] })),
}));
const line = (text: string, box: [number, number, number, number] = [200, 700, 880, 860]) => ({ text, h: 80, box, whole: true, inLayer: false, hidden: 0, pale: 0 });
/** A film with nothing for the check to say: two lines, a beat apart, and the end with the name and what to do. */
const good = (name: string, does: string): { told: Told; moments: Moment[] } => {
  const seconds = 12, moments = Array.from({ length: 121 }, (_, i) => {
    const t = i / 10;
    // It is never empty, and something always moves.
    return { t, seen: t < 4 ? [line("גלגל אחד")] : t < 7.5 ? [line("ועוד אחד")] : [line(name), line(does, [200, 1000, 880, 1160])], light: Array.from({ length: 16 }, (_, k) => 60 + k * 5 + Math.sin(i + k)), ms: 60 };
  });
  return { told: { seconds, sounds: [] }, moments };
};
vi.mock("./modules/reel/screen", async (orig) => {
  const jpg = async () => ({ jpg: await (await import("sharp")).default({ create: { width: 60, height: 40, channels: 3, background: "#888" } }).jpeg().toBuffer(), told: {}, times: [] });
  const runs = (r: { film: string }) => { if (r.film.includes("BREAKS")) throw new Error("line 1: boom"); };
  return {
    ...((await orig()) as object),
    sheet: async (r: { film: string }) => (runs(r), jpg()),
    watch: async (r: { film: string }) => (runs(r), good("האופניים של דפנה", "כתבו לי 052-555-0143")),
    shoot: async (r: { film: string }, file: string) => {
      if (s.shootFails-- > 0) throw new Error("the browser went away");
      s.shot.push(r.film);
      fs.writeFileSync(file, "silent");
      return { told: good("a", "b").told, frames: 360, ms: 60 };
    },
  };
});
// Measuring is tried in reelMusic.test.ts.
vi.mock("./modules/reel/measure", async (orig) => ({ ...((await orig()) as object), measure: async () => ({ bpm: 120, first: 0, drop: 8, end: 18, bars: [-20, -20, -20, -20, -9, -9, -9, -9, -9], grip: 3 }) }));
vi.mock("./modules/reel/sound", async (orig) => ({ ...((await orig()) as object), loudness: async () => ({ lufs: -14, peak: -1 }), mix: async (silent: string, out: string, _n: number, _score: unknown, _cues: unknown, music: unknown) => (s.mixed.push(music), fs.copyFileSync(silent, out), { lufs: -14, peak: -1.5 }) }));

const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createUserWithWorkspace, startSession } = await import("./auth");
const { sentMail } = await import("./mailer");
const job = await import("./modules/reel/job");
const store = await import("./modules/reel/store");
const { judge } = await import("./modules/reel/check");
const { DEPTH_MODEL } = await import("./modules/reel/depth");
const { effects } = await import("./modules/reel/sound");
const { musicReady, setMusicFetch } = await import("./modules/studio/music");
const { getMedia, mediaPath, saveUpload } = await import("./modules/studio");
const { addPhoto, chooseAi, picturesOf } = await import("./modules/atelier/store");
const { whatsNow } = await import("./modules/now");
const { capFor } = await import("./modules/economy/budget");
const { ProfileSchema } = await import("../shared/profile");
const { translate } = await import("../shared/i18n");

let n = 0, server: Server, base = "";
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => (setMusicFetch(null), void server.close()));
beforeEach(() => {
  s.talks.length = s.director.length = s.shot.length = s.mixed.length = s.eyes = s.shootFails = 0;
  vi.unstubAllEnvs();
  vi.stubEnv("STUDIO_REEL", "paying");
  vi.stubEnv("REEL_ELEVENLABS_KEY", "x");
  setMusicFetch((async () => new Response("music")) as never);
  vi.stubEnv("OPENAI_API_KEY", "x");
  db().prepare("DELETE FROM films").run();
});
function business(plan = "pro") {
  const { workspaceId: ws, userId: user } = createUserWithWorkspace(`film${++n}@example.com`, "Dana", "Zx9!kwpq-Lomt", "האופניים של דפנה", "he", { verified: true });
  db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = 0, profile = ? WHERE id = ?").run(plan, JSON.stringify(ProfileSchema.parse({ phone: "052-555-0143", services: [{ name: "פנצ'ר", price: "40 ₪", duration: "", notes: "" }] })), ws);
  return { ws, user };
}
const FILM = (more = "") => `reel({ seconds: 12, face: "Heebo", ink: "#111", sounds: [], setup() {}, draw(t) { return { at: 0 }; } }); // ${more}`;
const said = (key: MessageKey) => translate("he", key);
const BROKEN = `reel({ seconds: 12, face: "Heebo", ink: "#111", setup() {}, draw(t) { BREAKS(); } }); // in the last round`;
const PLAN = { idea: "גלגל שמסרב לעצור" };
const PIECE = { name: "wheel", bpm: 120, sound: ["broken beat", "dry drums", "round bass", "E minor", "small room"], never: [], parts: [{ name: "Tension", bars: 4, plays: ["a ticking freewheel"] }, { name: "Drop", bars: 5, plays: ["all of it"], opens: true }] };
const makes = (code: string) => async (t: Talk) => {
  const id = /track: "([^"]+)"/.exec(t.tools.includes("compose") ? await t.use("compose", PIECE) : "")?.[1];
  if (id) expect(await t.use("score", { track: id, seconds: 12, lands: 8 })).toContain("drop()");
  await t.use("write_film", { code });
  return t.use("hand_in", { caption: "גלגל אחד, ועוד אחד. #אופניים" });
};
const ask = (o: Partial<{ ask: string; photos: string[]; draw: boolean }> = {}) => ({ ask: "תיקון אופניים", photos: [], draw: false, ...o });
const jpeg = async () => (await (await import("sharp")).default({ create: { width: 1200, height: 900, channels: 3, background: "#777" } }).jpeg().toBuffer()).toString("base64");

describe("who has a director", () => {
  it("nobody while the switch is off, and the studio is as it was", () => {
    vi.stubEnv("STUDIO_REEL", "");
    const { ws } = business();
    expect(job.filmRoom(ws)).toEqual({ on: false, left: 0, now: null, last: null });
    expect(() => job.makeFilm(ws, ask())).toThrow(said("err.notFound"));
  });
  it("whoever is on a plan, by its size; not the free one, nor in the free month", () => {
    expect([business("free"), business("starter"), business("pro"), business("business")].map((b) => job.filmsLeft(b.ws))).toEqual([0, 2, 5, 12]);
    const { ws } = business("free");
    db().prepare("UPDATE workspaces SET trial_ends_at = ? WHERE id = ?").run(Date.now() + 1e9, ws);
    expect(job.filmsOn(ws)).toBe(false);
  });
  it("all films together never cost more than their month", () => {
    vi.stubEnv("REEL_ALL_USD", "1");
    expect(job.filmsLeft(business().ws)).toBe(0);
  });
});

describe("a film, from the press to the gallery", () => {
  it("is made, seen by a stranger, gone over once more, shot, mixed, and told of", async () => {
    const { ws } = business();
    s.director.push(async (t) => {
      expect(t.say).toContain('"תיקון אופניים"');
      expect(t.say).toContain("052-555-0143");
      expect(t.tools).not.toContain("make_picture");
      return makes(FILM("one"))(t);
    }, async (t) => {
      expect(t.say).toContain("THE WHEEL SHOULD BE HUGE");
      expect(t.say).toContain(FILM("one"));
      return makes(FILM("two"))(t);
    });
    const f = job.makeFilm(ws, ask());
    expect(() => job.makeFilm(ws, ask())).toThrow(said("film.err.busy"));
    expect(job.filmRoom(ws).now?.id).toBe(f.id);
    // The composer's key turns on nothing else.
    expect(musicReady()).toBe(false);
    const run = whatsNow(ws, { owner: true }).running.find((r) => r.id === f.id)!;
    expect([run.kind, run.title, run.workers[0].does, run.href]).toEqual(["clips", "תיקון אופניים", "film.stage.waiting", "/studio#reel"]);
    const mails = sentMail.length;
    await job.filmDone(f.id);
    const done = store.getFilm(ws, f.id)!, m = getMedia(ws, done.media)!;
    expect([done.status, s.eyes, s.shot]).toEqual(["ready", 1, [FILM("two")]]);
    expect([m.kind, m.caption, fs.readFileSync(mediaPath(m), "utf8")]).toEqual(["video", "גלגל אחד, ועוד אחד. #אופניים", "silent"]);
    expect(JSON.parse(m.meta)).toMatchObject({ format: "reel", film: f.id, seconds: 12, music: done.music[1].id, aiPictures: false });
    // Each round had a piece written; the film goes with the one that was laid last.
    expect(done.music).toHaveLength(2);
    expect(s.mixed).toMatchObject([{ track: { id: done.music[1].id } }]);
    expect(fs.readdirSync(path.dirname(mediaPath(m))).filter((x) => x.includes("silent"))).toEqual([]);
    expect(whatsNow(ws, { owner: true }).done.find((d) => d.id.startsWith(f.id))).toMatchObject({ ok: true, href: `/gallery?see=media:${m.id}` });
    expect(job.filmRoom(ws)).toMatchObject({ left: 4, now: null, last: { ok: true, media: m.id } });
    expect(sentMail.length).toBe(mails);
    // The purse of this film is closed again.
    expect(capFor("task", `film:${f.id}`)).not.toBe(2);
  });

  it("works with the photos that were picked, and no others; what they were made into goes when it is over", async () => {
    const { ws } = business(), one = saveUpload(ws, "a.jpg", await jpeg()), two = saveUpload(ws, "b.jpg", await jpeg());
    let there: string[] = [];
    s.director.push(async (t) => ((there = picturesOf(f.id).map((p) => p.media)), expect(t.say).toContain("picked by the owner for this film"), makes(FILM())(t)));
    const f = job.makeFilm(ws, ask({ photos: [two.id] }));
    await job.filmDone(f.id);
    expect(there).toEqual([two.id]);
    expect([store.getFilm(ws, f.id)!.status, picturesOf(f.id).length]).toEqual(["ready", 0]);
    expect(getMedia(ws, one.id) && getMedia(ws, two.id)).toBeTruthy();
    expect(() => job.makeFilm(ws, ask({ photos: ["somebody-elses"] }))).toThrow(said("err.notFound"));
  });

  it("has a photographer when a new picture was asked for, and may use the owner only after their yes", async () => {
    const { ws, user } = business(), me = saveUpload(ws, "me.jpg", await jpeg());
    await addPhoto(ws, { id: me.id, kind: "me", about: "" });
    s.director.push(async (t) => (expect(t.tools).toContain("make_picture"), expect(t.say).toContain("me-1 (the owner"), makes(FILM())(t)));
    await job.filmDone(job.makeFilm(ws, ask({ draw: true })).id);
    const before = s.talks[0].system;
    chooseAi(ws, "me", { text: "yes", by: user });
    s.talks.length = 0;
    await job.filmDone(job.makeFilm(ws, ask({ draw: true })).id);
    expect(s.talks[0].system).not.toBe(before);
    expect(store.filmsOf(ws)).toHaveLength(2);
  });

  it("a last round that breaks it is thrown away: the version that worked is shot", async () => {
    const { ws } = business();
    s.director.push(makes(FILM("works")), makes(BROKEN), makes(BROKEN), makes(BROKEN));
    const f = job.makeFilm(ws, ask());
    await job.filmDone(f.id);
    expect([store.getFilm(ws, f.id)!.status, s.shot]).toEqual(["ready", [FILM("works")]]);
  });

  it("a composer who does not answer: three tries, and the film goes without music, which the owner is told", async () => {
    const { ws } = business(), tell = vi.spyOn(await import("./modules/ownerline"), "writeToOwner").mockResolvedValue(true as never);
    setMusicFetch((async () => new Response("", { status: 503 })) as never);
    s.director.push(async (t) => {
      for (let i = 0; i < 2; i++) expect(await t.use("compose", PIECE)).toContain("did not answer");
      await makes(FILM("quiet"))(t);
      expect(await t.use("compose", PIECE)).toContain("has had its pieces");
      expect(await t.use("hand_in", { caption: "גלגל" })).toContain("Everything works");
    }, async (t) => void (await t.use("write_film", { code: FILM("quiet") })));
    const f = job.makeFilm(ws, ask());
    await job.filmDone(f.id);
    const done = store.getFilm(ws, f.id)!;
    expect([done.status, s.mixed]).toEqual(["ready", [null]]);
    expect(JSON.parse(getMedia(ws, done.media)!.meta).music).toBeUndefined();
    expect(tell.mock.calls[0][2]).toContain("אין בו מוזיקה");
    tell.mockRestore();
  });

  it("without a composer the director is told so, and a film on its sounds alone is no fault", async () => {
    vi.stubEnv("REEL_ELEVENLABS_KEY", "");
    const { ws } = business();
    s.director.push(async (t) => {
      expect(t.tools).not.toContain("compose");
      expect(t.system).toContain("There is no composer today");
      await t.use("write_film", { code: FILM("quiet") });
      expect(await t.use("hand_in", { caption: "גלגל" })).toContain("Everything works");
    }, makes(FILM("quiet")));
    const f = job.makeFilm(ws, ask());
    await job.filmDone(f.id);
    expect([store.getFilm(ws, f.id)!.status, s.mixed]).toEqual(["ready", [null]]);
  });

  it("one that never works is not shown, is said plainly, and is not counted; three of them, and we stop paying", async () => {
    const { ws } = business();
    for (let i = 0; i < 3; i++) {
      expect(job.filmsLeft(ws)).toBe(5);
      const f = job.makeFilm(ws, ask());
      await job.filmDone(f.id);
      expect(store.getFilm(ws, f.id)!.status).toBe("failed");
    }
    expect(job.filmRoom(ws)).toMatchObject({ left: 0, last: { ok: false } });
    expect(s.shot).toEqual([]);
    expect(db().prepare("SELECT count(*) AS n FROM media WHERE workspace_id = ? AND kind = 'video'").get(ws)).toEqual({ n: 0 });
  });

  it("a browser that falls while the film is shot is asked once more, without a new round of work", async () => {
    const { ws } = business();
    s.shootFails = 1;
    s.director.push(makes(FILM("a")), makes(FILM("b")));
    const f = job.makeFilm(ws, ask());
    await job.filmDone(f.id);
    expect([store.getFilm(ws, f.id)!.status, s.shot, s.talks.length]).toEqual(["ready", [FILM("b")], 2]);
  });
});

describe("a restart", () => {
  const cut = (ws: string, set: Parameters<typeof store.saveFilm>[1]) => {
    const f = store.newFilm(ws, ask());
    store.saveFilm(f.id, set);
    return f.id;
  };
  it("goes on from what is on the desk; one cut off while it was shot is only shot", async () => {
    const a = business().ws, b = business().ws, one = cut(a, { film: FILM("half"), plan: JSON.stringify(PLAN), stage: "building" }), two = cut(b, { film: FILM("whole"), stage: "shooting" });
    s.director.push(async (t) => {
      expect(t.say).toContain("You were interrupted");
      expect(t.say).toContain(FILM("half"));
      return makes(FILM("half"))(t);
    });
    expect(job.resumeFilms()).toBe(2);
    await Promise.all([one, two].map(job.filmDone));
    expect([store.getFilm(a, one)!.status, store.getFilm(b, two)!.status]).toEqual(["ready", "ready"]);
    expect(s.shot).toEqual([FILM("half"), FILM("whole")]);
    expect(getMedia(a, store.getFilm(a, one)!.media)!.title).toBe(PLAN.idea);
  });
  it("one that fell three times is given up", async () => {
    const { ws } = business(), id = cut(ws, { tries: 3 });
    job.resumeFilms();
    expect(store.getFilm(ws, id)!.status).toBe("failed");
  });
});

describe("the address", () => {
  const post = (cookie: string, body: object) => fetch(`${base}/api/studio/film`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base, Cookie: cookie }, body: JSON.stringify(body) });
  const signIn = ({ user, ws }: { user: string; ws: string }) => {
    let c = "";
    startSession({ cookie: (k: string, v: string) => (c = `${k}=${v}`), req: { headers: {} } } as never, user, ws);
    return c;
  };
  it("starts it and answers at once; the photos of somebody else are not found; the room says who is at it", async () => {
    const a = business(), b = business(), theirs = saveUpload(b.ws, "a.jpg", await jpeg()), cookie = signIn(a);
    expect((await post(cookie, { topic: "אופניים", picture: "mine", photoIds: [theirs.id] })).status).toBe(404);
    s.director.push(makes(FILM()));
    const r = await post(cookie, { topic: "אופניים", picture: "none" });
    expect(r.status).toBe(200);
    const { now } = (await r.json()) as { now: { id: string } };
    await job.filmDone(now.id);
    const room = (await (await fetch(`${base}/api/studio`, { headers: { Cookie: cookie } })).json()) as { film: { last: { ok: boolean } } };
    expect(room.film.last.ok).toBe(true);
    expect((await fetch(`${base}/api/studio/film`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: "{}" })).status).toBe(401);
  });
});

describe("what code finds in a film", () => {
  const facts: Facts = { name: "האופניים של דפנה", locale: "he", phone: "052-555-0143", email: "", hours: "", address: "", area: "", services: [{ name: "פנצ'ר", price: "40 ₪", duration: "", notes: "" }], faq: [], book: "", chat: "", links: [] };
  const found = (change: (m: Moment[], told: Told) => void) => {
    const f = good("האופניים של דפנה", "כתבו לי 052-555-0143");
    change(f.moments, f.told);
    return judge(f, { facts, given: "", scored: true }).filter((x) => x.level !== "note").map((x) => x.what).join("\n");
  };
  const say = (m: Moment[], from: number, to: number, seen: object[]) => m.filter((x) => x.t >= from && x.t < to).forEach((x) => (x.seen = seen as never));
  it("nothing in a good one", () => expect(found(() => {})).toBe(""));
  it("a line that leaves before it is read, one nobody can see, one under the phone's own buttons", () => {
    expect(found((m) => say(m, 4, 4.5, [line("שורה ארוכה שאף אחד לא יספיק לקרוא אותה")]))).toContain("a stranger needs");
    expect(found((m) => say(m, 4, 7.5, [{ ...line("ועוד אחד"), pale: 0.9 }]))).toContain("hardly differs");
    expect(found((m) => say(m, 4, 7.5, [line("ועוד אחד", [200, 1700, 880, 1860])]))).toContain("platform lays its own buttons");
  });
  it("cuts from one resting picture to the next, and none when something is under way", () => {
    // Three pictures: at every cut all the light changes; `still` says how much moves within each.
    const cut = (still: number) => found((m) => m.forEach((x, i) => (x.light = x.light.map((_, k) => 40 + [0, 60, 20, 80][Math.floor(x.t / 3.02)] + k + Math.sin(i * 1.7 + k) * still))));
    expect(cut(0.12)).toContain("dead cuts at 3.1 s");
    expect(cut(2)).not.toContain("dead cut");
  });
  it("a number nobody gave, and an end without a name", () => {
    expect(found((m) => say(m, 4, 7.5, [line("כבר 3200 גלגלים")]))).toContain("3200");
    expect(found((m) => say(m, 4, 7.5, [line("פנצ'ר ב-40 ₪")]))).not.toContain("40");
    expect(found((m) => say(m, 7.5, 13, [line("להתראות")]))).toMatch(/name/);
  });
});

describe("before and after", () => {
  it("both makers know it as one way among others, and only as the truth", async () => {
    const film = (await import("./modules/reel/method")).method({ locale: "he", seconds: [10, 20], pictures: true, ownerPhotos: true, mayUseOwner: false, depth: true, lift: true, music: false, used: [], room: "" });
    const { method } = await import("./modules/atelier/method"), page = (look: "classic" | "") => method({ locale: "it", wish: { look, far: 3 }, aiPictures: true, ownerPhotos: true });
    for (const m of [film, page(""), page("classic")]) {
      expect(m).toMatch(/before and after/i);
      expect(m).toMatch(/not because it always works|among others/);
      expect(m).toMatch(/customer's result/);
    }
    expect(film).not.toMatch(/everybody has: before and after/);
  });
});

describe("what comes with the product", () => {
  it("the depth model that is fetched is the one that is used", () => {
    const script = fs.readFileSync(path.resolve(__dirname, "../scripts/fetch-depth.mjs"), "utf8");
    for (const x of [DEPTH_MODEL.file, DEPTH_MODEL.sha256, DEPTH_MODEL.revision, DEPTH_MODEL.source.replace("huggingface.co/", "")]) expect(script).toContain(x);
    expect(script.replace(/_/g, "")).toContain(String(DEPTH_MODEL.bytes));
    expect(fs.readFileSync(path.resolve(__dirname, "../.dockerignore"), "utf8")).toContain("!scripts/fetch-depth.mjs");
  });
  it("every effect is there", () => {
    const at = path.resolve(__dirname, "modules/reel/sound");
    for (const e of effects()) expect(fs.existsSync(path.join(at, "sfx", `${e.id}.ogg`)), e.id).toBe(true);
  });
});
