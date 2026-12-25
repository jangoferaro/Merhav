/**
 * The logo our designer draws, the whole way: the owner's press, the drawing, somebody who has never seen it, the last
 * round, the choice, a change, and the way back. The designer is a stand-in that hands in what two rehearsals really
 * drew (tests/fixtures/logo); the cutting, the checks and the pictures are the real ones.
 */
import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { lettersIn, wordsFor } from "../shared/initials";
import type { MessageKey } from "../shared/i18n";
import type { Draft } from "./modules/logo/tools";

type Tool = { name: string; schema: { parse: (x: unknown) => unknown }; run: (x: unknown) => Promise<string> };
type Loop = { system: string; history: { content: string }[]; tools: Tool[]; stages?: { key: () => string; tools: (k: string) => string[] | null; card: () => Promise<string> } };
type Talk = { system: string; say: string; tools: string[]; use: (name: string, input?: object) => Promise<string> };
const s = vi.hoisted(() => ({ talks: [] as Talk[], designer: [] as ((t: Talk) => Promise<unknown>)[], asked: [] as { schema: unknown; prompt: string; images: unknown[]; system: string }[], drop: 0, sick: "", second: "" }));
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
    await s.designer.shift()?.(talk);
    return { appended: [], text: "ok" };
  }),
  generateStructured: vi.fn(async (o: { schema: unknown; prompt: string; images: unknown[]; system: string }) => {
    s.asked.push(o);
    const who = o.system.startsWith("You are the copywriter") ? (o.images ? "teller" : "writer") : o.system.startsWith("You are the art director") ? "director" : "";
    if (who && s.sick === who) throw new Error("not in today");
    if (who === "writer") return { spelled: "כפתור", sounds: "kaftor", means: "a button", finds: ["a", "THE ROOF RUNS THROUGH", "c"], second: s.second, because: "the owner's words", never: [] };
    if (who === "director") return { tired: ["scissors", "b", "c"], ways: [1, 2, 3].map((n) => ({ title: `way ${n}`, kind: "name", idea: `IDEA ${n}`, where: "", temper: "", colour: "", risk: "", real: n === 1 ? "an old button" : "" })), first: 2 };
    if (who === "teller") return { directions: [{ n: 1, title: "כפתור אחד", why: "רואים כפתור גדול שיושב באמצע המילה, במקום האות." }, { n: 2, title: "In English", why: "One sees a button in the middle of the word." }] };
    if (o.system.startsWith("You walk past")) return { mark: "a sewing machine", second: "", reads: "כפתור", doubt: "", wrong: "" };
    return { directions: [1, 2, 3].map((n) => ({ n, reads: "כפתור", idea: "a button", typed: false, grade: n === 2 ? 9 : 7, clumsy: ["THE FOOT IS THIN"], lift: "one gap" })), alike: "", drop: s.drop };
  }),
}));

const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createUserWithWorkspace, startSession } = await import("./auth");
const job = await import("./modules/logo/job");
const store = await import("./modules/logo/store");
const { build, faultsOf } = await import("./modules/logo/tools");
const { checkTogether, isDisc } = await import("./modules/logo/check");
const { compile, Unreadable } = await import("./modules/logo/shapes");
const { method } = await import("./modules/logo/method");
const { brandFile, getBrandKit, logoPicture, saveBrandKit, suggestBrand } = await import("./modules/brandkit");
const pages = await import("./modules/atelier/store");
const { newFilm } = await import("./modules/reel/store");
const { layLogo, saysLogo } = await import("./modules/atelier/logo");
const { deskOf } = await import("./modules/atelier/job");
const { workshopTools } = await import("./modules/atelier/tools");
const { aiLine, NO_FILES } = await import("./modules/atelier/page");
const { saveUpload } = await import("./modules/studio");
const { markSeen, whatsNow } = await import("./modules/now");
const { capFor } = await import("./modules/economy/budget");
const { logoHtml, contrast } = await import("../shared/brandkit");
const { DrawnSchema, logoBoard, paletteOfLogo, printed, tileSvg } = await import("../shared/logo");
const { translate } = await import("../shared/i18n");

const drawings = (l: "he" | "it") => JSON.parse(fs.readFileSync(new URL(`./tests/fixtures/logo/${l}.json`, import.meta.url), "utf8")) as Required<Draft>[];
const HE = drawings("he"), IT = drawings("it");
let n = 0, server: Server, base = "";
vi.setConfig({ testTimeout: 20_000 });
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());
beforeEach(() => {
  s.talks.length = s.designer.length = s.asked.length = s.drop = 0;
  vi.unstubAllEnvs();
  vi.stubEnv("BRAND_LOGO", "paying");
  db().prepare("DELETE FROM logos").run();
});
function business(plan = "pro") {
  const { workspaceId: ws, userId: user } = createUserWithWorkspace(`logo${++n}@example.com`, "Ilana", "Zx9!kwpq-Lomt", "כפתור", "he", { verified: true });
  db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = 0 WHERE id = ?").run(plan, ws);
  return { ws, user };
}
const said = (key: MessageKey) => translate("he", key);
const IDEAS = Array.from({ length: 10 }, (_, i) => `Idea number ${i + 1}: one thing that is also another`);
const draws = (all: Required<Draft>[], recommend = 1) => async (t: Talk) => {
  if (all.length === 3) await t.use("plan", { material: "A button is what holds a coat together, and the name is written with five square letters", ideas: IDEAS, chosen: [{ idea: 1, kind: "name", because: "only here", silhouette: "a block" }] });
  for (const [i, d] of all.entries()) {
    // The mark first where it stands in the name.
    for (const part of d.name.includes("<mark") ? (["mark", "name"] as const) : (["name", "mark"] as const)) await t.use(`draw_${part}`, { n: i + 1, svg: d[part] });
    await t.use("set_colours", { n: i + 1, colours: d.colours, from: "a drawer of buttons" });
  }
  return t.use("hand_in", { directions: all.map((d, i) => ({ n: i + 1, title: d.title, why: d.why })), recommend });
};
const whole = async (ws: string, ask = "") => {
  s.designer.push(draws(HE));
  const l = job.makeLogo(ws, ask);
  await job.logoDone(l.id);
  return store.getLogo(ws, l.id)!;
};

describe("who has a designer for the logo", () => {
  it("nobody while the switch is off", () => {
    vi.stubEnv("BRAND_LOGO", "");
    const { ws } = business();
    expect(job.logoRoom(ws)).toEqual({ on: false, left: 0, changes: 0, work: null, fell: false, back: "" });
    expect(() => job.makeLogo(ws, "")).toThrow(said("err.notFound"));
  });
  it("whoever is on a plan; not the free one, nor in the free month; and never past what all of them may cost", () => {
    expect([business("free"), business("starter"), business("pro")].map((b) => job.logosLeft(b.ws))).toEqual([0, 2, 2]);
    const { ws } = business("free");
    db().prepare("UPDATE workspaces SET trial_ends_at = ? WHERE id = ?").run(Date.now() + 1e9, ws);
    expect(job.logosOn(ws)).toBe(false);
    vi.stubEnv("LOGO_ALL_USD", "1");
    expect(job.logosLeft(business().ws)).toBe(0);
  });
});

describe("a logo, from the press to the choice", () => {
  it("is drawn, seen by a stranger, gone over once more, shown and told of; nothing changes until the owner chooses", async () => {
    const { ws, user } = business(), tell = vi.spyOn(await import("./modules/ownerline"), "writeToOwner").mockResolvedValue(true as never), was = JSON.stringify(getBrandKit(ws));
    s.second = "תיקוני בגדים";
    s.designer.push(async (t) => {
      expect(t.say).toContain('"בלי כחול"');
      for (const x of ["THE ROOF RUNS THROUGH", '"תיקוני בגדים", exactly so', "2. way 2 (the name is the logo), the one they believe in most", "Look up first: an old button"]) expect(t.say).toContain(x);
      expect(t.system).toContain("You are not alone");
      expect(t.tools).toEqual(expect.arrayContaining(["look_up", "see_what_they_have", "letter_outlines", "ask_a_stranger"]));
      expect(await t.use("see_what_they_have")).toContain("nothing yet");
      expect(await t.use("look_up", { what: "the button on the door of כפתור של רותי", words: "button" })).toMatch(/Not looked up|Nothing was found/);
      expect(t.system).toContain("The name is the logo");
      // The line the copywriter set is missing: it comes back once; whoever has a reason hands in again.
      expect(await draws(HE)(t)).toContain('the small line "תיקוני בגדים" is not under the name');
      expect(await draws(HE)(t)).toContain("Handed in.");
      expect(await t.use("ask_a_stranger", { n: 1, of: "name" })).toContain('They read: "כפתור"');
    }, async (t) => {
      expect(t.say).toContain("Direction 2: 9 of 10");
      expect(t.say).toContain("THE FOOT IS THIN");
      expect(t.say).toContain(HE[0].name.slice(0, 80));
    }, async (t) => {
      // The art director looked a second time: two of them, and nothing but the last touch.
      expect(t.say).toContain("The last touch");
      expect(t.say.match(/THE FOOT IS THIN/g)).toHaveLength(2);
    });
    const l = job.makeLogo(ws, "בלי כחול");
    expect(whatsNow(ws, { user, owner: true }).running[0].workers.map((w) => w.state)).toEqual(["working", ...Array(7).fill("next")]);
    expect(whatsNow(ws, { user, owner: true }).running.map((r) => r.kind)).toEqual(["logo"]);
    expect(() => job.makeLogo(ws, "")).toThrow(said("logo.err.busy"));
    await job.logoDone(l.id);
    const done = store.getLogo(ws, l.id)!;
    expect([done.status, done.made.length, done.best, s.talks.length]).toEqual(["ready", 3, 0, 3]);
    expect(s.asked.map((a) => a.system.slice(0, 24))).toEqual(["You are the copywriter o", "You are the art director", "You walk past a sign and", "You run a design studio ", "You run a design studio ", "You are the copywriter o"]);
    expect(s.asked[4].prompt).toContain("You have seen them once and said this");
    // What the owner reads is the copywriter's; what did not come in their language stays as the designer said it.
    expect(done.made.map((m) => m.title)).toEqual(["כפתור אחד", HE[1].title, HE[2].title]);
    expect(JSON.stringify(getBrandKit(ws))).toBe(was);
    expect(tell.mock.calls.map((c) => c[2])).toEqual([expect.stringContaining("/brand")]);
    tell.mockRestore();
    expect(capFor("task", `logo:${l.id}`)).not.toBe(2);
    const board = whatsNow(ws, { user, owner: true });
    expect([board.waiting.map((w) => w.kind), board.done[0]]).toMatchObject([["logo"], { kind: "logo", ok: true, href: "/brand" }]);
    // Looked at and not chosen yet: the bar stops calling, and the three are still there to choose from.
    expect([markSeen(business().ws, "logo", l.id), markSeen(ws, "logo", l.id)]).toEqual([false, true]);
    expect([whatsNow(ws, { user, owner: true }).waiting, job.logoRoom(ws).work?.made.length]).toEqual([[], 3]);
  });

  it("the one that was chosen is the logo everywhere, with its colours; the way back gives back what was there", async () => {
    const { ws, user } = business();
    saveBrandKit(ws, { palette: { primary: "#123456", secondary: "#445566", accent: "#ffcc00", ink: "#111111", paper: "#fffdf8" }, font: "rubik", weight: 700 });
    const before = getBrandKit(ws), l = await whole(ws), kit = job.chooseLogo(ws, l.id, 0);
    expect(kit.drawn?.id).toBe(l.made[0].drawn.id);
    expect(logoHtml(kit, "he")).toContain("<svg");
    expect(contrast(kit.palette!.primary, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(whatsNow(ws, { user, owner: true }).waiting).toEqual([]);
    // Another of the three: the way back still leads to what was there before all of them.
    job.chooseLogo(ws, l.id, 2);
    expect(job.logoRoom(ws).back).toBe(l.id);
    // Ideas for the brand that come afterwards do not paint over it.
    const back = job.undoLogo(ws, l.id);
    expect([back.drawn, back.palette, back.font, back.weight]).toEqual([undefined, before.palette, before.font, before.weight]);
    expect(job.logoRoom(ws).back).toBe("");
    expect(whatsNow(ws, { user, owner: true }).waiting).toEqual([]);
    expect(() => job.chooseLogo(business().ws, l.id, 0)).toThrow(said("err.notFound"));
  });

  it("a change begins with the drawing itself, and what it was made from can still be taken", async () => {
    const { ws } = business(), l = await whole(ws);
    s.talks.length = s.asked.length = 0;
    s.designer.push(async (t) => {
      expect(t.system).toContain('"ירוק במקום אדום"');
      expect(t.say).toContain(HE[1].name.slice(0, 80));
      return draws([{ ...HE[1], colours: HE[2].colours }])(t);
    });
    const c = job.changeLogo(ws, l.id, 1, "ירוק במקום אדום");
    await job.logoDone(c.id);
    const { work } = job.logoRoom(ws);
    expect([work!.status, work!.made.map((m) => m.of === c.id)]).toEqual(["ready", [true, false, false, false]]);
    expect(work!.made[0].drawn.colours.ground).toBe(HE[2].colours.ground);
    // What the owner asked for goes to them: nobody else is asked about it.
    expect([s.talks.length, s.asked.length]).toEqual([1, 0]);
    expect(job.logosLeft(ws, true)).toBe(3);
    expect(() => job.changeLogo(ws, l.id, 7, "ירוק")).toThrow(said("err.notFound"));
  });

  it("one that was broken in the last round is shown as it was before it", async () => {
    const { ws } = business();
    s.designer.push(draws(HE), async (t) => void (await t.use("draw_name", { n: 2, svg: `<svg viewBox="0 0 400 400"><letters face="Rubik" weight="800" size="100" x="20" y="200">משהו אחר</letters></svg>` })));
    const l = job.makeLogo(ws, "");
    await job.logoDone(l.id);
    expect(store.getLogo(ws, l.id)!.made.map((m) => m.title)).toEqual(["כפתור אחד", HE[1].title, HE[2].title]);
    expect(store.getLogo(ws, l.id)!.drafts[1].name).toBe(HE[1].name);
  });

  it("whoever does not come to work holds nobody up, and after a restart nobody is asked again", async () => {
    const { ws } = business(), says = (x: string) => s.asked.filter((a) => a.system.startsWith(x)).length;
    s.asked.length = 0;
    s.sick = "director";
    s.designer.push(async (t) => { expect(t.say).toContain("FROM THE COPYWRITER"); expect(t.say).not.toContain("FROM THE ART DIRECTOR"); return draws(HE)(t); });
    const l = job.makeLogo(ws, "");
    await job.logoDone(l.id);
    s.sick = ""; s.second = "";
    expect(store.getLogo(ws, l.id)!.status).toBe("ready");
    s.asked.length = 0;
    store.saveLogo(l.id, { status: "making", eyes: "" });
    job.resumeLogos();
    await job.logoDone(l.id);
    expect([says("You are the art director"), says("You are the copywriter")]).toEqual([0, 1]);
  });

  it("nothing to show is said plainly and not counted; three of them, and we stop paying", async () => {
    const { ws } = business();
    for (let i = 0; i < 3; i++) {
      expect(job.logosLeft(ws)).toBe(2);
      await job.logoDone(job.makeLogo(ws, "").id);
    }
    expect(job.logoRoom(ws)).toMatchObject({ on: true, left: 0, work: null, fell: true });
  });

  it("goes on after a restart from what is on the desk; one that fell three times is given up", async () => {
    const a = business().ws, b = business().ws, one = store.newLogo(a, { ask: "", drafts: [HE[0]] }), two = store.newLogo(b, { ask: "" });
    store.saveLogo(two.id, { tries: 3 });
    s.designer.push(async (t) => (expect(t.say).toContain("You were interrupted"), draws(HE)(t)));
    expect(job.resumeLogos()).toBe(2);
    await job.logoDone(one.id);
    expect([store.getLogo(a, one.id)!.status, store.getLogo(b, two.id)!.status]).toEqual(["ready", "failed"]);
  });
});

describe("the chosen logo on the desk of whoever makes a page or a film", () => {
  it("lies there ready for every ground; another choice takes its place, the way back takes it away; nobody draws over it", async () => {
    const { ws } = business(), l = await whole(ws), page = pages.newPage(ws), film = newFilm(ws, { ask: "a film", photos: [], draw: false });
    await layLogo(page);
    expect([pages.picturesOf(page.id), saysLogo(ws, pages.picturesOf(page.id), "page")]).toEqual([[], ""]);
    job.chooseLogo(ws, l.id, 0);
    for (const x of [page, film]) await layLogo(x);
    const on = pages.picturesOf(page.id);
    expect(on.map((p) => [p.name, p.origin, !!p.cut, p.w > 700])).toEqual([["brand-logo", "brand", true, true], ["brand-logo-own", "brand", true, true], ["brand-logo-light", "brand", true, true], ["brand-mark", "brand", false, true]]);
    expect(pages.picturesOf(film.id).map((p) => p.name)).toEqual(on.map((p) => p.name));
    const says = saysLogo(ws, on, "page");
    for (const x of ["brand-logo-light", l.made[0].drawn.colours.ground, "flat"]) expect(says).toContain(x);
    // Laid once; again only when it is another one.
    await layLogo(page);
    expect(pages.picturesOf(page.id).map((p) => p.file)).toEqual(on.map((p) => p.file));
    job.chooseLogo(ws, l.id, 2);
    await layLogo(page);
    expect(pages.picturesOf(page.id).some((p) => on.some((q) => q.file === p.file))).toBe(false);
    // The designer's hands: it cannot be thrown away, cut, touched, or painted over by a new picture.
    const desk = deskOf(page), use = (name: string, i: object) => workshopTools(desk).find((x) => x.name === name)!.run(i as never);
    expect(await use("drop_picture", { name: "brand-logo" })).toContain("stay");
    expect(await use("touch_up", { name: "brand-logo", as: "x", light: 20 })).toContain("exactly");
    expect(await use("cut_out", { name: "brand-mark", as: "x" })).toContain("exactly");
    // It is no photograph: a page whose only photograph was made with AI says so of all of them.
    const drawn = { name: "door", w: 9, h: 9, mime: "image/webp", origin: "drawn" as const, about: "" };
    expect(aiLine({ ...NO_FILES, body: "{{img:door}} {{img:brand-logo}}" }, [drawn, ...pages.picturesOf(page.id)], "he")).toMatch(/^התמונות/);
    // Posts, carousels and films of a conversation carry it too.
    expect(logoPicture(ws, getBrandKit(ws))).toMatch(/^data:image\/svg\+xml/);
    job.undoLogo(ws, l.id);
    await layLogo(page);
    expect([pages.picturesOf(page.id), logoPicture(ws, getBrandKit(ws))]).toEqual([[], null]);
  }, 20_000);

  it("a file the owner brought comes before a drawing", async () => {
    const { ws } = business(), l = await whole(ws), sharp = (await import("sharp")).default;
    job.chooseLogo(ws, l.id, 0);
    const own = saveUpload(ws, "logo.png", (await sharp({ create: { width: 900, height: 300, channels: 3, background: "#0a3cff" } }).png().toBuffer()).toString("base64"));
    saveBrandKit(ws, { logoMediaId: own.id });
    const page = pages.newPage(ws);
    await layLogo(page);
    expect(pages.picturesOf(page.id).map((p) => [p.name, p.w, p.h, !!p.cut])).toEqual([["brand-logo", 900, 300, false]]);
    expect(saysLogo(ws, pages.picturesOf(page.id), "film")).toContain("See_picture it first");
  });
});

describe("a name of first letters", () => {
  it("is known by looking at it: a gershayim before the last letter, or points; not a quotation, a title or a company", () => {
    expect(["ששכ״ז", 'ששכ"ז', "ששכ''ז", "מאפיית ששכ”ז", "ש.ש.כ.ז", "B.A.R.", "S.O.L"].map((x) => lettersIn(x)?.letters.join(""))).toEqual(["ששכז", "ששכז", "ששכז", "ששכז", "ששכז", "bar", "sol"]);
    expect(["כפתור", 'מסעדת "הבית"', "כהן בע״מ", 'ד"ר לוי', "Rossi S.r.l.", "Mario Rossi", "ג'ורג'", ""].map((x) => lettersIn(x))).toEqual(Array(8).fill(null));
  });
  it("finds the words in what the owner wrote, in their order, and is not fooled by the short form or by chance", () => {
    const l = [..."ששכז"], at = (...t: string[]) => wordsFor(l, t).map((x) => x.words);
    expect(at("קוראים לנו ככה בגלל שמע שבת כלי זהב, כמו שסבא אמר")).toEqual(["שמע שבת כלי זהב"]);
    expect(at("ש ש כ ז", "ששכ״ז", "שמע שבת. כלי זהב", "זהב כלי שבת שמע")).toEqual([]);
    expect(at("שלום של כל זמן", "שמע שבת כלי זהב", "שמע שבת כלי זהב")[0]).toBe("שמע שבת כלי זהב");
    expect(wordsFor([..."bar"], ["Bottega di Arte Romana"])).toEqual([{ words: "Bottega di Arte Romana", sure: false }]);
  });
  it("the screen knows it from the owner's own words, the crew is told, and what the owner answers comes first", async () => {
    const { ws } = business(), stands = () => job.logoRoom(ws).stands;
    saveBrandKit(ws, { name: "ששכ״ז" });
    expect(stands()).toBeUndefined();
    db().prepare("INSERT INTO memories (workspace_id, text, created_at) VALUES (?, ?, 1), (?, ?, 1)").run(ws, "שלחתי שלשום כתובת זמנית", ws, "ששכז זה שמע שבת כלי זהב");
    expect(stands()).toBe("שמע שבת כלי זהב");
    expect(job.logoRoom(business().ws).stands).toBeUndefined();
    const l = job.makeLogo(ws, "", "ששכ״ז", "שמע שבת כלי זהב טהור");
    await job.logoDone(l.id);
    const told = s.asked.find((a) => a.system.startsWith("You are the copywriter"))!;
    expect(told.prompt).toContain('made of first letters (ש, ש, כ, ז). They stand for: "שמע שבת כלי זהב טהור"');
    expect(told.system).toContain("Nobody has to tell you");
    expect(stands()).toBe("שמע שבת כלי זהב טהור");
  });
});

describe("the addresses", () => {
  it("ask, choose, change and back for the owner alone; the drawing never comes in from outside", async () => {
    const a = business(), l = await whole(a.ws);
    let cookie = "";
    startSession({ cookie: (k: string, v: string) => (cookie = `${k}=${v}`), req: { headers: {} } } as never, a.user, a.ws);
    const call = async (method: string, path: string, body?: object, c = cookie) => { const r = await fetch(`${base}/api/brand${path}`, { method, headers: { "Content-Type": "application/json", Origin: base, Cookie: c }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, text: await r.text() }; };
    expect((await call("GET", "/drawn/logo.svg")).status).toBe(404);
    expect((await call("POST", `/drawn/${l.id}/0/choose`)).status).toBe(200);
    expect((await call("GET", "/drawn/logo.svg")).text).toMatch(/^<svg/);
    expect((await call("GET", "/drawn/anything.svg")).status).toBe(404);
    expect((await call("POST", `/drawn/${l.id}/9/choose`)).status).toBe(404);
    expect((await call("POST", `/drawn/${l.id}/0/change`, { ask: "" })).status).toBe(400);
    await call("PUT", "", { drawn: { ...HE[0] }, tagline: "תיקונים" });
    expect(getBrandKit(a.ws).drawn?.id).toBe(l.made[0].drawn.id);
    db().prepare("UPDATE members SET role = 'staff' WHERE user_id = ?").run(a.user);
    for (const p of ["/drawn", `/drawn/${l.id}/0/choose`, `/drawn/${l.id}/0/change`, `/drawn/${l.id}/back`]) expect((await call("POST", p, { ask: "ירוק" })).status).toBe(403);
    expect((await call("POST", "/drawn", {}, "")).status).toBe(401);
  });
});

describe("what comes out of a drawing", () => {
  it("both rehearsals are whole: shapes and nothing else, every name read from its letters, nothing to put right", async () => {
    for (const [all, name] of [[HE, "כפתור"], [IT, "Controvento"]] as const) {
      const built = await Promise.all(all.map((d, i) => build(d, `x${i}`)));
      for (const [i, b] of built.entries()) {
        expect(DrawnSchema.safeParse(b!.drawn).success).toBe(true);
        expect((await faultsOf(b!, all[i], name)).filter((f) => f.level === "stop")).toEqual([]);
        expect(JSON.stringify(b!.drawn).length).toBeLessThan(40_000);
      }
      expect((await checkTogether(built.map((b) => b!.drawn), [])).filter((f) => f.level === "stop")).toEqual([]);
    }
  });
  it("a ruler goes over the name: gaps, joints, corners and the small line; a finished drawing passes", async () => {
    const { build, craft } = await import("./modules/logo/tools"), two = JSON.parse(fs.readFileSync("server/tests/fixtures/logo/finish.json", "utf8")) as Record<"sketch" | "finished", Draft>;
    const of = async (d: Draft) => { const b = (await build(d, "x"))!; return [...(await craft(b, "name")).faults, ...(await craft(b, "mark")).faults]; };
    const sketch = await of(two.sketch), said = sketch.map((f) => f.what).join("\n");
    expect(sketch.filter((f) => f.level === "fix").map((f) => f.what.slice(0, 24))).toEqual(["the name: the gaps are no", "the mark: a curve breaks "].map((x) => x.slice(0, 24)));
    for (const x of ["two tempers", "pressed against"]) expect(said).toContain(x);
    expect(await of(two.finished)).toEqual([]);
    // A line that nearly stands on the edge of the letters.
    const off = await of({ ...two.finished, name: two.finished.name!.replace('x="548" y="424"', 'x="560" y="424"') });
    expect(off.map((f) => f.what).join()).toMatch(/nearly stands on an edge of the name and misses it/);
  });
  it("a mark that is a disc fills the round picture; another one stands inside it", async () => {
    const disc = (await build(HE[2], "a"))!.drawn, other = (await build(HE[1], "b"))!.drawn;
    expect([disc.mark.disc, other.mark.disc]).toEqual([true, undefined]);
    expect(tileSvg(disc)).toContain(`<rect width="1080" height="1080" rx="0" fill="${HE[2].colours.main}"/>`);
    expect(tileSvg(other)).toContain(`fill="${HE[1].colours.ground}"/>`);
    expect(await isDisc((await compile(`<svg viewBox="0 0 400 400"><rect x="50" y="50" width="300" height="300"/></svg>`)).shape)).toBe(false);
    expect(logoBoard(disc)).not.toMatch(/undefined|NaN/);
  });
  it("even, joint, corner and fit do the measuring: one white, filled corners, a line from edge to edge", async () => {
    const { measure } = await import("./modules/logo/craft"), svg = (x: string) => `<svg viewBox="0 0 1200 500">${x}</svg>`, turns = (d: string) => (d.match(/[QC]/g) ?? []).length;
    const a = await compile(svg('<letters face="Rubik" weight="900" size="240" x="1000" y="300" anchor="end" even="14">שכרז</letters>')), gaps = (await measure(a.shape)).gaps.map((g) => g.gap);
    expect(gaps).toHaveLength(3);
    for (const g of gaps) expect(Math.abs(g - 14)).toBeLessThan(2.5);
    expect(a.shape.box[0] + a.shape.box[2]).toBeCloseTo(1000, 0);
    const fit = await compile(svg('<letters face="Rubik" weight="500" fit="96 1000" y="424">שמע שבת</letters>'));
    expect([fit.shape.box[0], fit.shape.box[0] + fit.shape.box[2]].map(Math.round)).toEqual([96, 1000]);
    const row = await compile(svg('<g even="20"><rect x="500" width="50" height="90"/><rect x="10" width="60" height="90"/><g><rect x="200" width="40" height="90"/><rect x="215" width="10" height="50" fill="ground"/></g></g>'));
    expect(row.shape.box).toEqual([10, 0, 190, 90]);
    const T = '<rect width="200" height="60"/><rect x="70" width="60" height="200"/><rect x="95" y="100" width="10" height="100" fill="ground"/>', plain = await compile(svg(T)), eased = await compile(svg(`<g joint="20">${T}</g>`)), soft = await compile(svg(`<g corner="6">${T}</g>`));
    expect([turns(plain.shape.one), eased.shape.box]).toEqual([0, plain.shape.box]);
    expect([turns(eased.shape.one) > 1, turns(soft.shape.one) > 7]).toEqual([true, true]);
    // The slit is narrower than the curve and stays open.
    expect((await measure(eased.shape)).pieces).toHaveLength(1);
    expect(eased.shape.one).toMatch(/95 1[0-9]{2}|105 1[0-9]{2}/);
    // Two posts nearer to each other than the curve can turn: it is said, not filled in silence.
    const U = (j: number) => compile(svg(`<g joint="${j}"><rect width="40" height="200"/><rect x="70" width="40" height="200"/><rect y="160" width="110" height="40"/></g>`));
    await expect(U(15)).rejects.toThrow(/closes a gap/);
    expect((await U(14)).shape.box).toEqual([0, 0, 110, 200]);
    await expect(compile(svg('<g joint="9"><rect width="50" height="50"/><rect x="40" width="50" height="50" fill="accent"/></g>'))).rejects.toThrow(/one body in one paint/);
  });
  it("grow makes fatter, clear cuts one gap, two inks make a third", async () => {
    const one = (more: string) => compile(`<svg viewBox="0 0 400 400"><rect x="0" y="0" width="200" height="200"/><rect x="100" y="100" width="200" height="200" ${more}/></svg>`);
    expect((await one("")).shape.box[2]).toBeCloseTo(300, 0);
    expect((await one(`grow="10"`)).shape.box[2]).toBeCloseTo(310, 0);
    expect((await one(`clear="10"`)).shape.one).not.toBe((await one("")).shape.one);
    expect(printed("#00AEEF", "#FFF200", "#FFFFFF")).toBe("#00a500");
  });
  it("refuses whatever is not a shape", async () => {
    for (const x of [`<svg viewBox="0 0 9 9"><script>1</script></svg>`, `<svg viewBox="0 0 9 9"><image href="x"/></svg>`, `<svg viewBox="0 0 9 9"><rect width="5" height="5" onclick="x"/></svg>`]) await expect(compile(x)).rejects.toThrow(Unreadable);
  });
  it("the palette of everything else carries white letters and dark ones", () => {
    for (const d of [...HE, ...IT]) { const p = paletteOfLogo(d.colours); expect(contrast(p.primary, "#FFFFFF")).toBeGreaterThanOrEqual(4.5); expect(contrast(p.ink, p.paper)).toBeGreaterThanOrEqual(9); }
  });
  it("the method: no relief, no ripple; Hebrew letters for Hebrew names only", () => {
    const he = method({ locale: "he", stranger: true, room: "" }), it = method({ locale: "it", stranger: true, room: "" });
    expect(he).toContain("no ripple, no relief, no gradient");
    expect([he.includes("Hebrew letters hang"), it.includes("Hebrew letters hang")]).toEqual([true, false]);
  });
});

it("ideas for the brand never paint over a drawn logo, and its files are drawn from it", async () => {
  const { ws } = business(), l = await whole(ws), kit = job.chooseLogo(ws, l.id, 0);
  await suggestBrand(ws, { apply: true }).catch(() => {});
  expect([getBrandKit(ws).drawn?.id, getBrandKit(ws).palette]).toEqual([kit.drawn!.id, kit.palette]);
  const { data, info } = await (await import("sharp")).default(await brandFile(ws, "profile")).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => `#${[0, 1, 2].map((i) => data[(y * info.width + x) * info.channels + i].toString(16).padStart(2, "0")).join("")}`;
  expect(at(4, 4)).toBe(kit.drawn!.colours.ground.toLowerCase());
}, 40_000);
