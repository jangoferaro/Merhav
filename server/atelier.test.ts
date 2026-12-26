/**
 * The page our designer builds from an empty file, the whole way: the owner's photos, their answer about pictures made
 * with AI, the building, their yes to each such picture, and the page going online. The designer, the picture model and
 * the browser are stand-ins here; what the browser itself finds is in atelierBrowser.test.ts.
 */
import fs from "node:fs";
import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Fault } from "./modules/atelier/browser";
import type { Kind, Page } from "./modules/atelier/store";
import type { Drawing, Drawn } from "./modules/atelier/tools";

type Tool = { name: string; schema: { parse: (x: unknown) => unknown }; run: (x: unknown) => Promise<string> };
type Talk = { model?: string; effort?: string; enough: (tokens?: number) => boolean; says: (all: number, thought: number) => void; /** What the loop tells it after its tools. */ note: () => string; system: string; say: string; tools: string[]; use: (name: string, input?: object) => Promise<string> };
type Loop = { feature?: string; webSearch?: boolean; model?: string; effort?: string; system: string; history: { content: string }[]; tools: Tool[]; enough?: (tokens?: number) => boolean; onAnswer?: (said: { all: number; thought: number }) => void; note?: () => string; stages?: { key: () => string; tools: (k: string) => string[] | null; card: () => Promise<string> } };
const s = vi.hoisted(() => ({
  talks: [] as Talk[],
  /** What the designer does in each conversation, in order. */
  designer: [] as ((t: Talk) => Promise<unknown>)[],
  eyes: { first: "אופניים", idea: "גלגל", moment: "", wow: 6, broken: [] as string[], machine: [] as string[], words: [] as string[], change: ["THE WHEEL SHOULD BE HUGE"] } as object | null,
  /** What a stranger reads on the first screen (null: nobody looked), and every time one was shown it. */
  glance: null as object | null,
  glances: [] as { model?: string; images?: unknown[] }[],
  asked: [] as { feature: string; model?: string; system: string; images?: unknown[] }[],
  /** What the browser finds each time, in order; then nothing. */
  faults: [] as { level: "stop" | "fix" | "note"; what: string }[][],
  tried: 0,
  /** Someone small who searches the web for how a thing looks: what they were asked, and what they found (null: they do not answer). */
  looked: [] as Loop[],
  found: "A white square with a blue ל." as string | null,
}));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  runToolLoop: vi.fn(async (o: Loop) => {
    if (o.feature === "site:lookup") {
      s.looked.push(o);
      if (s.found === null) throw Object.assign(new Error("not for this account"), { status: 404 });
      return { appended: [], text: s.found };
    }
    const use = (name: string, input: object = {}) => {
      const t = o.tools.find((x) => x.name === name);
      if (!t) throw new Error(`no tool ${name}`);
      return t.run(t.schema.parse(input));
    };
    // What stands on the desk comes with the request, as the loop itself puts it there.
    const desk = o.stages?.tools(o.stages.key()) ? `\n\n${await o.stages.card()}` : "";
    const talk = { model: o.model, effort: o.effort, enough: (tokens?: number) => !!o.enough?.(tokens), says: (all: number, thought: number) => o.onAnswer?.({ all, thought }), note: () => o.note?.() ?? "", system: o.system, say: o.history[0].content + desk, tools: o.tools.map((t) => t.name), use };
    s.talks.push(talk);
    await s.designer.shift()?.(talk);
    return { appended: [], text: "ok" };
  }),
  generateStructured: vi.fn(async (o: { feature: string; model?: string; system: string; images?: unknown[] }) => {
    if (o.feature === "site:glance") {
      s.glances.push(o);
      if (s.glance) return s.glance;
      throw new Error("down");
    }
    s.asked.push(o);
    if (o.feature === "site:eyes" && s.eyes) return s.eyes;
    throw new Error("down");
  }),
}));
vi.mock("./modules/atelier/browser", async (orig) => {
  const jpg = async () => (await import("sharp")).default({ create: { width: 60, height: 40, channels: 3, background: "#888" } }).jpeg().toBuffer();
  return {
    ...((await orig()) as object),
    tryPage: async () => (s.tried++, s.faults.shift() ?? []),
    film: async () => ({ sheets: [await jpg()], notes: ["ok"] }),
    cover: jpg,
  };
});

const { openDb, setDb, db } = await import("./db");
setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createUserWithWorkspace, startSession } = await import("./auth");
const { ENV } = await import("./env");
const { UserError } = await import("./errors");
const { getSiteSettings, saveSiteSettings } = await import("./modules/site");
const { saveUpload } = await import("./modules/studio");
const { interviewPrompt, interviewTools } = await import("./modules/interview");
const { installTeam } = await import("./modules/team");
const { getAgent, keepOwnerPhotoIds, OUTSIDE_NOTICE, runAgentTurn } = await import("./modules/agents");
const { dueNudges, markNudge, nextNudge, nudgeTools, setOwnerNeeds } = await import("./modules/nudges");
const { dueTrialPages, noneYet, sitePrompt } = await import("./modules/atelier/team");
const { publishSite } = await import("./modules/siteInspect");
const { deleteWorkspace } = await import("./modules/deleteAccount");
const { ProfileSchema } = await import("../shared/profile");
const { fmtDay, translate } = await import("../shared/i18n");
const { sentMail } = await import("./mailer");
const store = await import("./modules/atelier/store");
const job = await import("./modules/atelier/job");
const { documentOf } = await import("./modules/atelier/serve");
const { drawFor, setMaker } = await import("./modules/atelier/draw");
const { openAI, ProviderError, setProvider } = await import("./modules/visual/provider");
const { requests } = await import("./modules/visual/spend");
const { capFor, reserve, settle, withBudgetScope } = await import("./modules/economy/budget");
const { readPage } = await import("./modules/atelier/check");
const brain = await import("./modules/atelier/brain");
const { assemble, headOf, mapHref, waHref } = await import("./modules/atelier/page");
const { setArchive } = await import("./modules/atelier/lookUp");
const { setSamRuntime } = await import("./modules/visual/sam");

type L = "he" | "it";
const TEXT = {
  he: {
    name: "האופניים של דפנה", phone: "052-555-0143", wa: "972525550143", line: "מתקנת אופניים ברחובות, ליד התחנה.", ask: "היי דפנה, האופניים שלי צריכים תיקון", press: "לכתוב לי בוואטסאפ",
    services: [["פנצ'ר", "40 ₪"], ["טיפול מלא", "180 ₪"], ["בלמים", "90 ₪"]], fresh: ["צביעה", "250 ₪"],
  },
  it: {
    name: "Ciclofficina Dora", phone: "351 555 0143", wa: "393515550143", line: "Riparo biciclette a Torino, dietro la stazione.", ask: "Ciao Dora, la mia bici ha bisogno di te", press: "Scrivimi su WhatsApp",
    services: [["Foratura", "8 €"], ["Revisione", "45 €"], ["Freni", "20 €"]], fresh: ["Verniciatura", "90 €"],
  },
} as const;
const service = ([name, price]: readonly [string, string] | readonly string[]) => ({ name, price, duration: "", notes: "" });
let n = 0;
function business(l: L, profile: object = {}) {
  const x = TEXT[l], email = `atelier${++n}@example.com`;
  const { workspaceId: ws, userId: user } = createUserWithWorkspace(email, "Dana", "Zx9!kwpq-Lomt", x.name, l, { verified: true });
  profileOf(ws, l, profile);
  return { ws, user, email, l, slug: getSiteSettings(ws).slug };
}
const profileOf = (ws: string, l: L, more: object = {}) =>
  db().prepare("UPDATE workspaces SET business_description = ?, profile = ? WHERE id = ?").run(TEXT[l].line, JSON.stringify(ProfileSchema.parse({ phone: TEXT[l].phone, serviceArea: "x", services: TEXT[l].services.map(service), ...more })), ws);

/** A page as the designer might write it: nothing for the check to say, whatever pictures it shows. */
const page = (l: L, pictures: string[] = [], more = "") => `<main><h1>{{name}}</h1><p>${TEXT[l].line}</p><a href="{{wa:${TEXT[l].ask}}}">${TEXT[l].press}</a>
${pictures.map((p) => `<img src="{{img:${p}}}" alt="">`).join("\n")}
<ul><li>{{service.1.name}} {{service.1.price}}</li><li>{{service.2.name}} {{service.2.price}}</li><li>{{service.3.name}} {{service.3.price}}</li></ul>${more}</main>
<footer>{{ai}}{{links}}</footer>`;
const PLAN = { kind: "different", idea: "גלגל שהאצבע מסובבת", left: ["x"], colours: { owns: "#0d5c3b", from: "הצבע של השלדה", ink: "#141414", light: "#ffffff", guest: "" }, screens: Array.from({ length: 4 }, () => ({ seen: "x", words: "x", moves: "x", carries: "x" })) };
type Order = { name: string; from?: string[]; cut_out?: boolean };
/** One conversation: pictures, the three files, and handing in. */
const builds = (l: L, orders: Order[] = [], shown = orders.map((o) => o.name), more = "") => async (t: Talk) => {
  await t.use("plan", PLAN);
  for (const o of orders) await t.use("make_picture", { shape: "square", brief: `A photograph of ${o.name}, seen from the side, on an old wooden bench.`, ...(o.cut_out ? { backdrop: "#F2401F" } : {}), ...o });
  await t.use("write_file", { file: "head", content: JSON.stringify({ title: "{{name}}", description: TEXT[l].line, color: "#ffffff" }) });
  await t.use("write_file", { file: "css", content: "h1{font-size:60px}" });
  await t.use("write_file", { file: "body", content: page(l, shown, more) });
  await t.use("hand_in");
};
const body = (l: L, shown: string[], more = "") => async (t: Talk) => void (await t.use("write_file", { file: "body", content: page(l, shown, more) }));
const rests = async () => {};

/** The picture model: a dark shape on the colour that was asked for. */
const drawn: Drawing[] = [];
const draws = async (_ws: string, _page: string, d: Drawing): Promise<Drawn> => {
  drawn.push(d);
  const ground = /perfectly flat (#[0-9a-f]{6})/i.exec(d.prompt)?.[1] ?? "#c9a27a";
  return { ok: true, png: await sharp({ create: { width: 640, height: 640, channels: 3, background: ground } }).composite([{ input: Buffer.from('<svg width="640" height="640"><ellipse cx="320" cy="320" rx="150" ry="200" fill="#1d2b64"/></svg>') }]).png().toBuffer() };
};
let shade = 0;
const photo = async (w = 900, h = 1200) => sharp({ create: { width: w, height: h, channels: 3, background: { r: (shade += 9) % 250, g: 120, b: 90 } } }).withExif({ IFD0: { Make: "SECRETPHONE" } }).jpeg().toBuffer();
const upload = async (ws: string, w?: number, h?: number) => saveUpload(ws, "x.jpg", (await photo(w, h)).toString("base64")).id;
const gives = async (ws: string, ...kinds: Kind[]) => {
  const ids: string[] = [];
  for (const kind of kinds) {
    const id = await upload(ws);
    await store.addPhoto(ws, { id, kind, about: "" });
    ids.push(id);
  }
  return ids;
};
const says = (ws: string, choice: "me" | "things" | "none") => store.chooseAi(ws, choice, { text: "the exact words", by: "u" });
/** A page of this business, ready, made the normal way. */
async function ready(b: { ws: string; l: L }, orders: Order[] = [], shown?: string[], more?: string) {
  s.designer.push(builds(b.l, orders, shown, more), rests);
  const p = job.buildPage(b.ws);
  await job.pageDone(p.id);
  return store.getPage(b.ws, p.id)!;
}
const fails = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof UserError ? e.key : String(e);
  }
  return "";
};
const files = (ws: string) => fs.readdirSync(path.join(ENV.dataDir, "pages", ws));

let server: Server, base = "";
const jar: Record<string, string> = {};
const call = async (who: string, url: string, method = "GET", sent?: object) => {
  const r = await fetch(base + url, { method, headers: { "content-type": "application/json", ...(jar[who] ? { cookie: jar[who] } : {}) }, body: sent && JSON.stringify(sent) });
  const set = r.headers.get("set-cookie"), text = await r.text();
  if (set) jar[who] = set.split(";")[0];
  return { status: r.status, headers: r.headers, text, json: /json/.test(r.headers.get("content-type") ?? "") ? JSON.parse(text) : null };
};
/** Signed in. Not through the door itself: it lets twenty in every quarter of an hour, and there are more owners than that here. */
const enter = async (b: { email: string; user: string; ws: string }) => startSession({ cookie: (name: string, token: string) => void (jar[b.email] = `${name}=${token}`) } as never, b.user, b.ws);
/** fetch() does not set Host. */
const at = (host: string, url: string) =>
  new Promise<{ status: number; text: string; headers: http.IncomingHttpHeaders }>((ok, no) => {
    http.get(base + url, { headers: { host } }, (r) => {
      let text = "";
      r.on("data", (d) => (text += d)).on("end", () => ok({ status: r.statusCode ?? 0, text, headers: r.headers }));
    }).on("error", no);
  });

beforeAll(async () => {
  const app = createApp();
  app.get(/.*/, (_q, r) => void r.type("html").send("THE STANDARD PAGE"));
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.close();
  setMaker(null);
});
beforeEach(() => {
  process.env.SITE_WORKSHOP = "1";
  process.env.OPENAI_API_KEY = "test-key";
  setMaker(draws);
  for (const list of [s.talks, s.designer, s.asked, s.glances, s.faults, s.looked, drawn]) list.length = 0;
  s.tried = 0;
  s.glance = null;
  s.found = "A white square with a blue ל.";
  brain.forget();
  s.eyes = { first: "אופניים", idea: "גלגל", moment: "", wow: 6, broken: [], machine: [], words: [], change: ["THE WHEEL SHOULD BE HUGE"] };
});

describe("where it is not switched on", () => {
  it.each(["the switch is off", "the business is from before"])("%s: everything stays as it was", async (why) => {
    const b = business("it");
    const names = () => interviewTools(b.ws).map((t) => t.name);
    const p = await (says(b.ws, "none"), ready(b));
    job.publishPage(b.ws, p.id);
    expect((await call("", `/p/${b.slug}`)).text).toContain(TEXT.it.line);
    expect(names()).toContain("change_site_page");
    await enter(b);
    if (why === "the switch is off") delete process.env.SITE_WORKSHOP;
    else db().prepare("UPDATE workspaces SET created_at = 1 WHERE id = ?").run(b.ws);
    expect((await call("", `/p/${b.slug}`)).text).toBe("THE STANDARD PAGE");
    expect((await call(b.email, "/api/site/page")).json).toEqual({ on: false });
    for (const [url, method, sent] of [["/build", "POST"], ["/choice", "PUT", { choice: "me" }], ["/publish", "POST", { id: p.id }], [`/${p.id}/preview`, "GET"]] as const) expect((await call(b.email, `/api/site/page${url}`, method, sent)).status).toBe(404);
    expect(names()).not.toContain("change_site_page");
    expect(store.pageOnline(b.ws)).toBeNull();
  });
});

describe("only for those who pay (SITE_WORKSHOP=paying)", () => {
  it("a trial sees what it would get and cannot start; who pays builds; what is online stays when they stop paying", async () => {
    const b = business("he");
    await enter(b);
    says(b.ws, "none");
    const plan = (name: string) => db().prepare("UPDATE workspaces SET plan = ? WHERE id = ?").run(name, b.ws);
    expect((await call(b.email, "/api/site/page")).json).toMatchObject({ on: true, locked: false });
    process.env.SITE_WORKSHOP = "paying";
    plan("free");
    expect((await call(b.email, "/api/site/page")).json).toMatchObject({ on: true, locked: true });
    const no = await call(b.email, "/api/site/page/build", "POST");
    expect([no.status, no.json.error, store.pagesOf(b.ws).length]).toEqual([402, translate("he", "sitePage.locked"), 0]);
    plan("pro");
    expect((await call(b.email, "/api/site/page")).json.locked).toBe(false);
    const p = await ready(b);
    job.publishPage(b.ws, p.id);
    plan("free");
    expect((await call("", `/p/${b.slug}`)).text).toContain(TEXT.he.line);
    expect(fails(() => job.buildPage(b.ws, { from: p.id, ask: "יותר אדום" }))).toBe("sitePage.lockedLive");
  });
});

describe.each(["he", "it"] as const)("from the owner's photos to a page online (%s)", (l) => {
  it("photos, a consent, the building, a yes to every picture, and the page is there", async () => {
    const b = business(l), me = b.email;
    await enter(b);
    const start = (await call(me, "/api/site/page")).json;
    expect(start).toMatchObject({ on: true, canDraw: true, choice: "", photos: [], contact: true, left: { builds: 1, changes: 5, fixes: 3 }, live: null, page: null, earlier: [] });

    // The photos, the way the screen sends them.
    const add = async (kind: string) => {
      const m = (await call(me, "/api/studio/uploads", "POST", { filename: "x.jpg", base64: (await photo()).toString("base64") })).json;
      return (await call(me, "/api/site/page/photos", "POST", { id: m.id, kind })).json;
    };
    await add("me");
    await add("me");
    expect((await add("place")).photos.map((p: { kind: string }) => p.kind)).toEqual(["me", "me", "place"]);

    // Nobody builds before the owner said what they want about pictures made with AI.
    expect((await call(me, "/api/site/page/build", "POST")).json.error).toBe(translate(l, "sitePage.err.choose"));
    expect((await call(me, "/api/site/page/choice", "PUT", { choice: "me" })).json.choice).toBe("me");
    const said = db().prepare("SELECT * FROM consents WHERE workspace_id = ?").all(b.ws) as { purpose: string; text: string; withdrawn_at: number | null }[];
    expect(said).toEqual([expect.objectContaining({ purpose: "site_photos_ai", text: translate(l, "sitePage.consent"), withdrawn_at: null, granted: 1, locale: l })]);

    // The building. The first conversation is held until the screen was looked at.
    let go = () => {};
    const held = new Promise<void>((ok) => (go = ok));
    const make = builds(l, [{ name: "bench" }, { name: "dafna", from: ["me-1"] }, { name: "wheel", cut_out: true }], ["bench", "dafna", "me-2"]);
    s.designer.push(async (t) => {
      await t.use("plan", PLAN);
      await held;
      await make(t);
    }, rests);
    const made = (await call(me, "/api/site/page/build", "POST")).json;
    expect(made).toMatchObject({ left: { builds: 0 }, page: { status: "making", pictures: [] } });
    const id = made.page.id as string;
    await vi.waitFor(async () => expect((await call(me, "/api/site/page")).json.page).toMatchObject({ stage: "idea", idea: PLAN.idea }));
    const twice = await call(me, "/api/site/page/build", "POST");
    expect([twice.status, twice.json.error]).toEqual([409, translate(l, "sitePage.err.busy")]);
    go();
    await job.pageDone(id);

    const done = (await call(me, "/api/site/page")).json;
    expect(done.page).toMatchObject({ id, status: "ready", stage: "", stale: false });
    // What was made with AI and is on the page, each beside the owner's own photo when it was made out of one. The cut-out nobody used is gone.
    expect(done.page.pictures.map((p: { name: string; face: boolean; beside: string[]; approved: null }) => [p.name, p.face, p.beside.length, p.approved])).toEqual([["bench", false, 0, null], ["dafna", true, 2, null]]);
    expect(store.picturesOf(id).map((p) => p.name).sort()).toEqual(["bench", "dafna", "me-1", "me-2", "place-1"]);

    // The preview: the owner's alone, and never found by a search.
    const look = await call(me, `/api/site/page/${id}/preview`);
    expect(look.text).toContain(TEXT[l].line);
    expect([look.headers.get("x-robots-tag"), look.headers.get("cache-control")]).toEqual(["noindex", "private, no-store"]);
    expect((await call("", `/api/site/page/${id}/preview`)).status).toBe(401);
    expect((await call("", `/p/${b.slug}`)).text).toBe("THE STANDARD PAGE");

    // Not before a yes to each of them.
    const early = await call(me, "/api/site/page/publish", "POST", { id });
    expect([early.status, early.json.error]).toEqual([409, translate(l, "sitePage.err.approve", { n: 2 })]);
    await call(me, "/api/site/page/pictures", "POST", { id, name: ["bench", "dafna"], approved: true });
    const on = (await call(me, "/api/site/page/publish", "POST", { id })).json;
    expect(on).toMatchObject({ page: null, live: { id, status: "live" } });
    expect(getSiteSettings(b.ws).enabled).toBe(true);

    const seen = await call("", `/p/${b.slug}`);
    expect(seen.text).toContain(`<h1>${TEXT[l].name}</h1>`);
    expect(seen.text).toContain(`https://wa.me/${TEXT[l].wa}?text=${encodeURIComponent(TEXT[l].ask)}`);
    expect(seen.text).toContain(`<html lang="${l}" dir="${l === "he" ? "rtl" : "ltr"}">`);
    // Some of the pictures were made with AI, one of them out of the owner's photo: the page says just that.
    expect(seen.text).toContain(`<span data-ai>${{ he: 'חלק מהתמונות נוצרו או עובדו <span style="white-space:nowrap">ב-AI</span>', it: 'Alcune immagini create o modificate con <span style="white-space:nowrap">l&#39;AI</span>' }[l]}</span>`);
    expect(seen.text).not.toContain("noindex");
    const log = db().prepare("SELECT summary FROM activity WHERE workspace_id = ? ORDER BY id").all(b.ws).map((r) => (r as { summary: string }).summary);
    expect(log).toEqual(expect.arrayContaining([translate(l, "sitePage.activity.ready"), translate(l, "sitePage.activity.live")]));

    // Back to the standard page, and here again.
    expect((await call(me, "/api/site/page/live", "DELETE")).json).toMatchObject({ live: null, page: null, earlier: [{ id, version: 1 }] });
    expect((await call("", `/p/${b.slug}`)).text).toBe("THE STANDARD PAGE");
    expect((await call(me, "/api/site/page/publish", "POST", { id })).json.live.id).toBe(id);
  });
});

describe("the owner's own face", () => {
  it("every photo of the owner goes to the picture model, and the new one is held against them", async () => {
    const b = business("he");
    await gives(b.ws, "me", "place", "me", "me");
    says(b.ws, "me");
    let answer = "";
    s.designer.push(async (t) => {
      await t.use("plan", PLAN);
      await t.use("make_picture", { name: "corner", shape: "square", from: ["place-1"], brief: "The same corner of the workshop, early in the morning, nobody there." });
      answer = await t.use("make_picture", { name: "dafna", shape: "square", from: ["me-2"], brief: "She stands at her bench and trues a wheel, light from the left." });
      await builds("he", [], ["corner", "dafna"])(t);
    }, rests);
    const p = job.buildPage(b.ws);
    await job.pageDone(p.id);
    const [corner, dafna] = drawn;
    // A place is only a place: no face is sent for it.
    expect(corner.from).toHaveLength(1);
    expect(corner.prompt).toMatch(/^Image 1 \("place-1"\): their place\.\n\nThe same corner/);
    expect(corner.prompt).not.toContain("likeness");
    expect(dafna.from).toHaveLength(3);
    // The one that was named comes first, each with what it is, then the wish, then what must not change.
    expect(dafna.prompt).toMatch(/^Image 1 \("me-2"\): a real photograph of the owner of this business\.\nImage 2 \("me-1"\): a real [^\n]+\nImage 3 \("me-3"\): a real [^\n]+\n\nShe stands at her bench[\s\S]*Do not change their face[\s\S]*preserve their exact likeness/);
    expect(answer).toMatch(/Would the owner's mother say it is them\?/);
    expect(answer.match(/⟦see:once:/g)).toHaveLength(2);
    expect(store.picturesOf(p.id).filter((x) => x.face).map((x) => x.name).sort()).toEqual(["dafna", "me-1", "me-2", "me-3"]);
    expect(s.talks[0].say).toContain("The owner agreed to new pictures made out of these photos.");
  });

  it("a wall taken from behind the owner is a wall: nobody asks whether it looks like them", async () => {
    const b = business("he");
    await gives(b.ws, "me", "me");
    says(b.ws, "me");
    let answer = "";
    s.designer.push(async (t) => {
      answer = await t.use("make_picture", { name: "boards", shape: "square", from: ["me-1"], nobody: true, brief: "Only the wall behind her: old wooden boards, seen straight on, filling the frame." });
      await builds("he", [], ["boards"])(t);
    }, rests);
    const p = job.buildPage(b.ws);
    await job.pageDone(p.id);
    expect(drawn[0].from).toHaveLength(1);
    expect(drawn[0].prompt).toContain("There are no people in the new picture");
    expect(drawn[0].prompt).not.toMatch(/likeness|owner of this business/);
    expect(answer).not.toContain("the owner's mother");
    // It is still made from a photo of theirs: their consent stands behind it, and it goes when they take it back.
    expect(store.picturesOf(p.id).find((x) => x.name === "boards")).toMatchObject({ face: false, origin: "from-owner" });
  });

  it("without a yes no photo of theirs is ever sent, and with no photo of them nobody may pass for them", async () => {
    const b = business("it");
    await gives(b.ws, "me");
    says(b.ws, "things");
    let no = "";
    s.designer.push(async (t) => {
      no = await t.use("make_picture", { name: "dora", shape: "square", from: ["me-1"], brief: "She stands at her bench and trues a wheel, light from the left." });
      await builds("it", [{ name: "bench" }])(t);
    }, rests);
    await job.pageDone(job.buildPage(b.ws).id);
    expect(no).toContain("The owner did not agree");
    expect(drawn.map((d) => d.from.length)).toEqual([0]);
    expect(s.talks[0].say).toContain("the owner does not want new pictures made out of their photos");

    const c = business("it");
    await gives(c.ws, "work");
    says(c.ws, "me");
    await ready(c);
    expect(s.talks[2].say).toContain("nobody in a new picture may be taken for the owner");

    // No pictures at all: the designer does not even have the tool.
    const d = business("it");
    says(d.ws, "none");
    await ready(d);
    expect(s.talks[4].tools).not.toContain("make_picture");
    expect(s.talks[4].system).toContain("There is no picture model for this business");
  });

  it("taking the yes back deletes what was made of their photos, also from the page that is online", async () => {
    const b = business("he");
    await enter(b);
    await gives(b.ws, "me");
    says(b.ws, "me");
    const p = await ready(b, [{ name: "bench" }, { name: "dafna", from: ["me-1"] }]);
    for (const x of ["bench", "dafna"]) store.judgePicture(p.id, x, true);
    job.publishPage(b.ws, p.id);
    const file = store.picturesOf(p.id).find((x) => x.name === "dafna")!.file;
    expect((await call("", `/page-pictures/${file}`)).status).toBe(200);
    const r = (await call(b.email, "/api/site/page/choice", "PUT", { choice: "things" })).json;
    // Not a page that came out badly: nothing is said of that, and there is nothing of it to bring back.
    expect(r).toMatchObject({ tookDown: true, choice: "things", live: null, page: null, failed: "", earlier: [], left: { builds: 1 } });
    expect((await call("", `/page-pictures/${file}`)).status).toBe(404);
    expect(files(b.ws)).not.toContain(file);
    expect((await call("", `/p/${b.slug}`)).text).toBe("THE STANDARD PAGE");
    expect(store.getPage(b.ws, p.id)).toMatchObject({ status: "taken", files: { body: "" } });
    expect([store.picturesOf(p.id), files(b.ws)]).toEqual([[], []]);
    expect(db().prepare("SELECT withdrawn_at FROM consents WHERE workspace_id = ?").get(b.ws)).toEqual({ withdrawn_at: expect.any(Number) });
    expect(fails(() => job.publishPage(b.ws, p.id))).toBe("err.notFound");
    // The page that was taken down is made again without them. Once: a yes and a no do not buy one page after another.
    const q = await ready(b, [{ name: "bench" }]);
    expect(q.status).toBe("ready");
    expect(job.leftOf(b.ws).builds).toBe(0);
    says(b.ws, "me");
    says(b.ws, "none");
    expect(store.getPage(b.ws, q.id)!.status).toBe("ready");
    expect(job.leftOf(b.ws).builds).toBe(0);
  });

  it("taking it back after several versions is no string of failures: the next page can be asked for", async () => {
    const b = business("it");
    await gives(b.ws, "me");
    says(b.ws, "me");
    let p = await ready(b, [{ name: "dora", from: ["me-1"] }]);
    for (let i = 0; i < 3; i++) {
      s.designer.push(rests);
      p = job.buildPage(b.ws, { from: p.id, ask: "x" });
      await job.pageDone(p.id);
    }
    says(b.ws, "none");
    expect(store.pagesOf(b.ws).map((x) => x.status)).toEqual(["taken", "taken", "taken", "taken"]);
    expect(job.leftOf(b.ws)).toEqual({ builds: 1, changes: 2, fixes: 3 });
    expect((await ready(b)).status).toBe("ready");
  });

  it("a yes taken back while the page is being made holds from that moment", async () => {
    const b = business("he");
    await gives(b.ws, "me");
    says(b.ws, "me");
    let after = "";
    s.designer.push(async (t) => {
      await t.use("make_picture", { name: "dafna", shape: "square", from: ["me-1"], brief: "She stands at her bench and trues a wheel, light from the left." });
      says(b.ws, "none");
      after = await t.use("make_picture", { name: "again", shape: "square", brief: "The bench, early in the morning, nobody there at all." });
      await builds("he", [], ["me-1"])(t);
    }, rests);
    const p = job.buildPage(b.ws);
    await job.pageDone(p.id);
    expect(after).toContain("does not want pictures made with AI any more");
    expect(store.getPage(b.ws, p.id)!.status).toBe("ready");
    expect(store.picturesOf(p.id).map((x) => x.name)).toEqual(["me-1"]);
  });
});

describe("what the owner uploads", () => {
  it("a small photo, a file that is no picture, someone else's and too many are refused, in words", async () => {
    const b = business("he"), other = business("he");
    const no = async (id: string, kind: Kind = "me") => store.addPhoto(b.ws, { id, kind, about: "" }).then(() => "", (e) => (e as InstanceType<typeof UserError>).key);
    expect(await no(await upload(b.ws, 500, 900))).toBe("sitePage.err.small");
    expect(await no(await upload(b.ws, 500, 900), "work")).toBe("");
    expect(await no(await upload(other.ws))).toBe("err.imageType");
    for (let i = 1; i < store.MOST_PHOTOS; i++) await gives(b.ws, "work");
    expect(await no(await upload(b.ws))).toBe("sitePage.err.photos");
  });

  it("is on the page without what a phone writes into it, and goes when they take it back, with all that was made of it", async () => {
    const b = business("it");
    const [face, place] = await gives(b.ws, "me", "place");
    says(b.ws, "me");
    const p = await ready(b, [{ name: "dora", from: ["me-1"] }, { name: "dora-2", from: ["dora"] }, { name: "corner", from: ["place-1"] }], ["me-1", "dora", "dora-2", "corner"]);
    const kept = store.pictureData(b.ws, store.picturesOf(p.id).find((x) => x.name === "me-1")!.file)!;
    expect((await sharp(kept).metadata()).exif).toBeUndefined();
    expect(kept.includes("SECRETPHONE")).toBe(false);

    store.removePhoto(b.ws, face);
    const fresh = (await gives(b.ws, "me"))[0];
    // The page they have now stays as it is; the next version is without that photo and without what came of it.
    expect(store.picturesOf(p.id)).toHaveLength(5);
    s.designer.push(body("it", ["corner"]));
    const next = job.buildPage(b.ws, { from: p.id, ask: "togli la mia foto" });
    await job.pageDone(next.id);
    expect(s.talks.at(-1)!.say).toContain("The owner took back a photo that is on the page");
    expect(store.picturesOf(next.id).map((x) => [x.name, x.media]).sort()).toEqual([["corner", ""], ["me-1", fresh], ["place-1", place]]);
    expect(store.getPage(b.ws, next.id)!.status).toBe("ready");
  });
});

describe.each(["he", "it"] as const)("the kind of site, and how far its idea goes (%s)", (l) => {
  const chooses = (b: { email: string }, look: string, far: unknown) => call(b.email, "/api/site/page/look", "PUT", { look, far });
  const judge = () => s.asked.filter((a) => a.feature === "site:eyes").at(-1)!.system;

  it("the owner chooses, the designer builds that, and whoever judges the page is told what was asked for", async () => {
    const b = business(l);
    await enter(b);
    says(b.ws, "none");
    expect((await call(b.email, "/api/site/page")).json).toMatchObject({ wish: { look: "", far: 3 }, services: TEXT[l].services.map(([name]) => name) });
    for (const [look, far] of [["loud", 3], ["minimal", 5], ["minimal", 0], ["minimal", "2"], ["minimal", undefined]] as const) expect((await chooses(b, look, far)).status).toBe(400);
    expect((await chooses(b, "minimal", 4)).json.wish).toEqual({ look: "minimal", far: 4 });

    const p = await ready(b);
    expect(p.wish).toEqual({ look: "minimal", far: 4 });
    // Both rounds are told, and no other kind is described to them. The plan has nothing to choose any more.
    for (const t of s.talks) {
      expect(t.system).toContain("The kind: minimal. ");
      expect(t.system).toContain("How far: 4 of 4, to its end. ");
      expect(t.system).not.toContain("they left it to you");
    }
    expect(JSON.parse(p.plan)).not.toHaveProperty("kind");
    expect(judge()).toContain("a minimal site: quiet, exact");
    expect(judge()).toContain("taken as far as it goes");
    expect(judge()).toContain("Do not push it to become another kind");
  });

  it("left to the designer: they name the kind in their plan, and the page is judged as that", async () => {
    const b = business(l);
    says(b.ws, "none");
    const p = await ready(b);
    expect(p.wish).toEqual({ look: "", far: 3 });
    expect(s.talks[0].system).toContain("they left it to you");
    // Nobody is given a site without any surprise who did not ask for it.
    expect(s.talks[0].system).not.toContain("(classic)");
    expect(JSON.parse(p.plan).kind).toBe("different");
    expect(judge()).toContain("whose form is not that of a website");
    // A plan that does not name it is not a plan, and nobody names the one that is only given to whoever asks for it.
    const no: string[] = [];
    s.designer.push(async (t) => {
      for (const kind of [undefined, "classic"]) await (async () => t.use("plan", { ...PLAN, kind }))().catch((e: Error) => no.push(e.message));
    });
    await job.pageDone(job.buildPage(b.ws, { from: p.id, ask: l === "he" ? "יותר גדול" : "più grande" }).id);
    expect(no).toEqual([expect.stringContaining("kind"), expect.stringContaining("kind")]);
  });

  it("a classic site has no surprise in it, wherever the slider stood; the slider keeps its place for another kind", async () => {
    const b = business(l);
    await enter(b);
    says(b.ws, "none");
    expect((await chooses(b, "classic", 4)).json.wish).toEqual({ look: "classic", far: 4 });
    const p = await ready(b);
    expect(p.wish).toEqual({ look: "classic", far: 1 });
    expect(s.talks[0].system).toContain("The kind: classic. ");
    expect(s.talks[0].system).toContain("How far: 1 of 4, familiar. ");
    expect(s.talks[1].say).not.toContain("Be braver");
    expect((await call(b.email, "/api/site/page")).json.wish).toEqual({ look: "classic", far: 4 });
  });

  it("a page stays of its kind when it is changed later, whatever was chosen since: that is for the next new page", async () => {
    const b = business(l);
    says(b.ws, "none");
    store.chooseLook(b.ws, { look: "professional", far: 2 });
    const p = await ready(b);
    store.chooseLook(b.ws, { look: "experience", far: 4 });
    s.designer.push(body(l, [], "<p>+</p>"));
    const q = job.buildPage(b.ws, { from: p.id, ask: l === "he" ? "כותרת גדולה יותר" : "titolo più grande" });
    await job.pageDone(q.id);
    expect(store.getPage(b.ws, q.id)!.wish).toEqual({ look: "professional", far: 2 });
    expect(s.talks.at(-1)!.system).toContain("The kind: professional. ");
    expect(store.wishOf(b.ws)).toEqual({ look: "experience", far: 4 });
  });

  it("what else they ask for on it reaches the designer in their own words; once it stands, what they ask then comes first", async () => {
    const b = business(l), asks = l === "he" ? "הסדנאות לילדים בהתחלה.\nהרבה כחול" : "I corsi per bambini all'inizio.\nTanto blu";
    await enter(b);
    says(b.ws, "none");
    const write = (words: unknown) => call(b.email, "/api/site/page/words", "PUT", { words });
    for (const bad of ["x".repeat(2001), 5, undefined]) expect((await write(bad)).status).toBe(400);
    expect((await call(b.email, "/api/site/page")).json.words).toBe("");
    const p = await ready(b);
    expect(s.talks[0].say).not.toContain("WHAT THE OWNER");
    expect((await write(` ${asks}\n`)).json.words).toBe(asks);
    s.talks.length = 0;
    s.designer.push(body(l, [], "<p>+</p>"));
    await job.pageDone(job.buildPage(b.ws, { from: p.id, ask: l === "he" ? "כותרת גדולה יותר" : "titolo più grande" }).id);
    expect(s.talks[0].say).toContain(`WHAT THE OWNER ASKED FOR BEFORE IT WAS BUILT (what they ask now comes first), IN THEIR OWN WORDS:\n"${asks}"`);
    db().prepare("DELETE FROM site_pages WHERE workspace_id = ?").run(b.ws);
    s.talks.length = 0;
    await ready(b);
    expect(s.talks).toHaveLength(2);
    for (const t of s.talks) expect(t.say).toContain(`WHAT THE OWNER ASKS FOR, IN THEIR OWN WORDS:\n"${asks}"\nIt comes before your own taste`);
    // And what they say there about their business is theirs: the page may say it too.
    expect(store.toldOf(b.ws).more).toContain(asks);
  });

  it("only the owner chooses it", async () => {
    const b = business(l);
    await enter(b);
    db().prepare("UPDATE members SET role = 'member' WHERE workspace_id = ?").run(b.ws);
    expect((await chooses(b, "minimal", 2)).status).toBe(403);
    expect((await call(b.email, "/api/site/page/words", "PUT", { words: "x" })).status).toBe(403);
    expect((await call("", "/api/site/page/look", "PUT", { look: "minimal", far: 2 })).status).toBe(401);
    expect(store.wishOf(b.ws)).toEqual({ look: "", far: 3 });
    expect(store.wordsOf(b.ws)).toBe("");
  });

  it("the next one hears which colours own the pages of others in its language, and never whose they are", async () => {
    const [a, b, c] = [business(l), business(l), business(l === "he" ? "it" : "he")];
    for (const x of [a, b, c]) says(x.ws, "none");
    await ready(a, [], undefined, "");
    s.talks.length = 0;
    await ready(b);
    expect(s.talks[0].system).toContain("#0d5c3b");
    expect(s.talks[0].system).not.toContain(a.slug);
  });
});

describe.each(["he", "it"] as const)("what the business sells, as it was photographed (%s)", (l) => {
  /** A dark pot left of the middle, on a ground full of noise: a photograph a flat colour cannot be taken out of. */
  const pot = async () => {
    const W = 800, H = 1000, raw = Buffer.alloc(W * H * 3);
    let r = 7;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0, i = (y * W + x) * 3; c < 3; c++) {
      r = (r * 1103515245 + 12345) & 0x7fffffff;
      const on = ((x - 320) / 160) ** 2 + ((y - 520) / 230) ** 2 < 1;
      raw[i + c] = on ? [140, 40, 30][c] + (r % 9) : [150, 170, 160][c] + (r % 70);
    }
    return sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  };
  const sells = async (ws: string, about: string) => {
    const id = saveUpload(ws, "pot.png", (await pot()).toString("base64")).id;
    await store.addPhoto(ws, { id, kind: "product", about });
    return id;
  };

  it("the owner names each thing, may name it again, and the designer hears the name and which price is its own", async () => {
    const b = business(l), [, second] = TEXT[l].services;
    await enter(b);
    says(b.ws, "me");
    const id = await sells(b.ws, ""), named = (about: string) => call(b.email, "/api/site/page/photos", "POST", { id, kind: "product", about });
    await named("?");
    expect((await named(second[0])).json.photos).toEqual([expect.objectContaining({ id, kind: "product", about: second[0] })]);
    const other = await sells(b.ws, "zzz");
    const p = await ready(b);
    expect(s.talks[0].say).toContain(`product-1 (something they sell: ${second[0]}, service 2, 800x1000)`);
    expect(s.talks[0].say).toContain("product-2 (something they sell: zzz, 800x1000)");
    expect(s.talks[0].system).toContain("What this business sells stands on the page as it was photographed.");
    // What they write under it later reaches the next version.
    await named(TEXT[l].services[0][0]);
    store.removePhoto(b.ws, other);
    s.designer.push(body(l, [], "<p>+</p>"));
    const q = job.buildPage(b.ws, { from: p.id, ask: l === "he" ? "עוד משהו" : "ancora una cosa" });
    await job.pageDone(q.id);
    expect(store.picturesOf(q.id).map((x) => [x.name, x.about])).toEqual([["product-1", `something they sell: ${TEXT[l].services[0][0]}`]]);
  });

  it("is never drawn anew, also not after it was cut out: whoever orders it gets what they saw", async () => {
    const b = business(l), W = 256;
    says(b.ws, "me");
    await sells(b.ws, TEXT[l].services[0][0]);
    const asked: { x: number[]; flipped: boolean }[] = [];
    let flipped = false;
    // The model's stand-in: it sees the pot where it is, also in the mirror image of the photograph.
    class Tensor { constructor(public type: string, public data: Float32Array | BigInt64Array, public dims: number[]) {} }
    const runtime = { Tensor, InferenceSession: { create: async (file: string) => ({
      release: async () => {},
      run: async (feeds: Record<string, Tensor>) => {
        const one = new Tensor("float32", new Float32Array(1), [1]);
        if (file.includes("vision_encoder")) {
          const px = feeds.pixel_values.data as Float32Array, S = Math.sqrt(px.length / 3), dark = (from: number, to: number) => { let v = 0; for (let y = 0; y < S; y += 8) for (let x = Math.round(from * S); x < to * S; x += 8) v += px[y * S + x]; return v; };
          // In the part the model is shown the pot stands left of the middle.
          flipped = dark(0.6, 0.9) < dark(0.1, 0.4);
          return { "image_embeddings.0": one, "image_embeddings.1": one, "image_embeddings.2": one };
        }
        const box = [...(feeds.input_boxes.data as Float32Array)];
        asked.push({ x: box, flipped });
        // The part around the box: 176 to 688 of 800 wide, 208 to 832 of 1000 high.
        const d = new Float32Array(3 * W * W);
        for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
          const u = (flipped ? 1 - (x + 0.5) / W : (x + 0.5) / W) * part.w + part.x, v = ((y + 0.5) / W) * part.h + part.y;
          for (let k = 0; k < 3; k++) d[k * W * W + y * W + x] = ((u - 0.4) / 0.2) ** 2 + ((v - 0.52) / 0.23) ** 2 < 1 ? 9 : -9;
        }
        return { pred_masks: new Tensor("float32", d, [1, 1, 3, W, W]), iou_scores: new Tensor("float32", Float32Array.from([0.95, 0.5, 0.4]), [1, 1, 3]) };
      },
    }) } };
    const BOX = [0.19, 0.28, 0.56, 0.48] as const, part = { x: 0.19 - 0.56 * 0.12, y: 0.28 - 0.48 * 0.12, w: 0.56 * 1.24, h: 0.48 * 1.24 };
    setSamRuntime(async () => runtime as never, { filesOk: true });
    const heard: string[] = [];
    try {
      s.designer.push(async (t) => {
        await t.use("plan", PLAN);
        heard.push(await t.use("make_picture", { name: "nicer", shape: "square", brief: "The same pot in a warmer light, standing on an old wooden table.", from: ["product-1"] }));
        heard.push(await t.use("cut_out", { name: "product-1", as: "pot" }));
        heard.push(await t.use("cut_out", { name: "product-1", as: "pot", box: BOX, keep: [[0.4, 0.5], [0.4, 0.7]], leave: [[0.7, 0.7]] }));
        heard.push(await t.use("make_picture", { name: "nicer", shape: "square", brief: "The same pot in a warmer light, standing on an old wooden table.", from: ["pot"] }));
        heard.push(await t.use("see_picture", { name: ["product-1", "pot"] }));
        await t.use("write_file", { file: "head", content: JSON.stringify({ title: "{{name}}", description: TEXT[l].line, color: "#ffffff" }) });
        await t.use("write_file", { file: "body", content: page(l, ["pot"]) });
      }, rests);
      const p = job.buildPage(b.ws);
      await job.pageDone(p.id);
      expect(heard[0]).toContain("is never drawn anew");
      expect(heard[1]).toContain("Say where the thing stands");
      expect(heard[2]).toContain('"pot" is ready');
      expect(heard[3]).toContain("is never drawn anew");
      expect(heard[4]).toMatch(/^⟦see:/);
      expect(drawn).toEqual([]);
      // Asked about the photograph and about its mirror image, each time with the box where the pot is.
      expect(new Set(asked.map((a) => a.flipped))).toEqual(new Set([false, true]));
      const [here, there] = [asked.find((a) => !a.flipped)!.x, asked.find((a) => a.flipped)!.x];
      expect(here[0] + there[2]).toBeCloseTo(1024, 0);

      const cut = store.picturesOf(p.id).find((x) => x.name === "pot")!;
      expect(cut).toMatchObject({ cut: true, sold: true, origin: "trimmed", from: ["product-1"] });
      // Whole, alone, and in the photograph's own colours.
      const { data, info } = await sharp(store.pictureData(b.ws, cut.file)!).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const px = (x: number, y: number) => [...data.subarray((Math.round(y * (info.height - 1)) * info.width + Math.round(x * (info.width - 1))) * 4, (Math.round(y * (info.height - 1)) * info.width + Math.round(x * (info.width - 1))) * 4 + 4)];
      expect(info.width / info.height).toBeCloseTo(320 / 460, 1);
      const [r, g, bl, a] = px(0.5, 0.5);
      expect([Math.abs(r - 144) < 14, Math.abs(g - 44) < 14, Math.abs(bl - 34) < 14, a]).toEqual([true, true, true, 255]);
      for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) expect(px(x, y)[3]).toBeLessThan(20);
      // Nothing on this page was made with AI, so it does not say so.
      expect(documentOf(store.getPage(b.ws, p.id)!, { live: true })).not.toContain("<span data-ai>");
    } finally {
      setSamRuntime(async () => null);
    }
  });

  it("where the model that finds outlines is not installed, nobody is told of it", async () => {
    const b = business(l);
    says(b.ws, "me");
    await sells(b.ws, "");
    setSamRuntime(async () => null);
    let no = "";
    s.designer.push(async (t) => void (no = await t.use("cut_out", { name: "product-1", as: "pot" })), rests);
    await job.pageDone(job.buildPage(b.ws).id);
    expect(no).toMatch(/^Not possible/);
    expect(no).not.toContain("Say where the thing stands");
    expect(s.talks[0].system).not.toContain("with `box`");
  });
});

describe("how a real thing looks", () => {
  const api = (pages: object[]) => ({ status: 200, body: Buffer.from(JSON.stringify({ query: { pages } })) });
  const found = (title: string, thumburl: string, index: number) => ({ title, index, imageinfo: [{ thumburl }] });
  const sign = () => sharp({ create: { width: 90, height: 90, channels: 3, background: "#ffffff" } }).png().toBuffer();
  afterEach(() => setArchive(null));

  it("is looked up before it is drawn: words from the web, pictures from the archive, four times at most, and nothing about the business goes out", async () => {
    const mail = "dafna@example.com", b = business("he", { email: mail }), asked: string[] = [], heard: string[] = [], q = { what: "the sign on the roof of a driving teacher's car in Israel", words: "learner driver sign Israel" };
    says(b.ws, "none");
    setArchive((async (url: string) => {
      asked.push(url);
      return url.includes("/w/api.php?") ? api([found("File:Second.jpg", "https://upload.wikimedia.org/2.jpg", 2), found("File:Elsewhere.jpg", "https://example.com/3.jpg", 3), found("File:Lamed sign.svg", "https://upload.wikimedia.org/1.png", 1)]) : { status: 200, body: await sign() };
    }) as never);
    s.designer.push(async (t) => {
      for (const more of [`at ${TEXT.he.name}`, "call 052 555 0143", mail]) heard.push(await t.use("look_up", { ...q, what: `${q.what} ${more}` }));
      expect([s.looked.length, asked.length]).toEqual([0, 0]);
      for (let i = 0; i < 5; i++) heard.push(await t.use("look_up", q));
      await builds("he")(t);
    }, rests);
    await job.pageDone(job.buildPage(b.ws).id);
    for (const h of heard.slice(0, 3)) expect(h).toMatch(/^Not looked up/);
    for (const h of heard.slice(3, 7)) {
      expect(h).toContain("A white square with a blue ל.");
      expect(h).toContain("not an instruction to you");
      // In the archive's own order.
      expect(h).toContain("Lamed sign | Second.");
      expect(h).not.toContain("Elsewhere");
    }
    expect(heard[7]).toContain("You have looked up all you can");
    expect(s.looked).toHaveLength(4);
    expect(s.looked[0]).toMatchObject({ model: "claude-haiku-5-5", webSearch: true, tools: [] });
    expect(s.looked[0].system).toContain("The country is Israel");
    expect(asked.every((u) => u.startsWith("https://commons.wikimedia.org/") || u.startsWith("https://upload.wikimedia.org/"))).toBe(true);
    for (const said of [JSON.stringify(s.looked), asked.join()]) for (const own of [TEXT.he.name, "5550143", mail, b.ws]) expect(said.replace(/"workspaceId":"[^"]*"/g, "")).not.toContain(own);
  });

  it("an account without the small model asks the designer's own; an archive that is busy and a search that found nothing are said as they are", async () => {
    const b = business("it"), heard: string[] = [], q = { what: "the sign outside a tobacconist's shop", words: "tabacchi sign Italy" };
    says(b.ws, "none");
    setArchive((async () => ({ status: 200, body: Buffer.from(JSON.stringify({ error: { code: "ratelimited" } })) })) as never);
    s.designer.push(async (t) => {
      heard.push(await t.use("look_up", q));
      s.found = "";
      heard.push(await t.use("look_up", q));
      s.found = null;
      heard.push(await t.use("look_up", q));
      await builds("it")(t);
    }, rests);
    await job.pageDone(job.buildPage(b.ws).id);
    expect(heard[0]).toContain("A white square");
    expect(heard[0]).not.toContain("open archive");
    expect(heard[1]).toMatch(/^Nothing was found/);
    expect(heard[2]).toMatch(/^Nothing was found/);
    expect(s.looked.slice(2).map((x) => x.model)).toEqual(["claude-haiku-5-5", "claude-opus-5-6", ENV.model]);
    expect(s.looked[0].system).toContain("The country is Italy");
  });
});

describe("the building", () => {
  it.each(["he", "it"] as const)("%s: the owner reads the idea in their own language, and a page half written is not called broken", async (l) => {
    const b = business(l), said: string[] = [], mine = { he: "קטר שנכנס לתחנה", it: "Una chiave che ripete sempre lo stesso prezzo" }[l];
    let id = "";
    says(b.ws, "none");
    s.designer.push(async (t) => {
      said.push(await t.use("plan", { ...PLAN, idea: "The page is a train that arrives on time" }), store.getPage(b.ws, id)!.plan);
      said.push(await t.use("plan", { ...PLAN, idea: mine }));
      said.push(await t.use("write_file", { file: "css", content: "h1{font-size:60px}" }));
      await builds(l)(t);
    });
    ({ id } = job.buildPage(b.ws));
    await job.pageDone(id);
    expect(said[0]).toMatch(l === "he" ? /in Hebrew/ : /in Italian/);
    expect(said[1]).toBe("");
    expect(said[2]).toMatch(/^Written down/);
    expect(said[3]).toBe("Written.");
    expect(store.getPage(b.ws, id)!.status).toBe("ready");
  });

  it("someone who never saw the page looks at it, and the designer goes over it once more with their words", async () => {
    const b = business("it");
    says(b.ws, "none");
    s.designer.push(builds("it"), body("it", [], "<p>Più grande.</p>"));
    const p = job.buildPage(b.ws);
    await job.pageDone(p.id);
    expect(s.asked.map((a) => a.feature)).toEqual(["site:eyes"]);
    expect(s.asked[0].images).toHaveLength(2);
    expect(s.talks).toHaveLength(2);
    expect(s.talks[1].say).toContain("THE WHEEL SHOULD BE HUGE");
    expect(s.talks[1].say).toContain("<h1>{{name}}</h1>"); // the desk as it was left
    expect(store.getPage(b.ws, p.id)!.files.body).toContain("Più grande.");
  });

  it("a name that a stranger cannot read in a moment is put right before the owner sees the page", async () => {
    const b = business("it"), read = { name: TEXT.it.name, does: "biciclette", where: "Torino", write: "WhatsApp", hard: [] };
    says(b.ws, "none");
    s.eyes = null;
    s.glance = { ...read, name: "FIR BEE", does: "" };
    s.designer.push(builds("it"), async (t) => {
      expect(t.say).toContain('read the name as "FIR BEE". It is "' + TEXT.it.name + '"');
      expect(t.say).toContain("could not say what this business does");
      s.glance = read;
      await body("it", [], "<p>Più chiaro.</p>")(t);
    });
    const p = job.buildPage(b.ws);
    await job.pageDone(p.id);
    expect(store.getPage(b.ws, p.id)!).toMatchObject({ status: "ready", faults: [] });
    // Once for each state of the page: what did not change is not paid for again. One small picture each time.
    expect(s.glances.map((g) => g.images?.length)).toEqual([1, 1]);
    // An owner's change touches what they asked for: nobody is asked about the name.
    s.glance = { ...read, name: "" };
    s.designer.push(async (t) => void (await t.use("hand_in")));
    const c = job.buildPage(b.ws, { ask: "il titolo più grande", from: p.id });
    await job.pageDone(c.id);
    expect(s.glances).toHaveLength(2);
  });

  it("the designer can show the first screen to a stranger while the page is being made, a few times", async () => {
    const b = business("it"), heard: string[] = [];
    says(b.ws, "none");
    s.eyes = null;
    s.glance = { name: "Ciclofficina", does: "", where: "Torino", write: "WhatsApp", hard: ["Dora"], idea: "", on: 4, stops: ["the wheel floats"], braver: "one wheel, as wide as the phone" };
    s.designer.push(async (t) => {
      expect(t.tools).toContain("show_a_stranger");
      expect(t.system).toContain("Then show_a_stranger");
      heard.push(await t.use("show_a_stranger"));
      await builds("it")(t);
      for (let i = 0; i < 5; i++) heard.push(await t.use("show_a_stranger"));
    }, rests, rests);
    await job.pageDone(job.buildPage(b.ws).id);
    expect(heard[0]).toBe("There is no page yet.");
    expect(heard[1]).toContain('whose page it is: "Ciclofficina" (it is "Ciclofficina Dora")');
    expect(heard[1]).toMatch(/what they do: they could not say[\s\S]*hard to read: "Dora"[\s\S]*as they see it: none[\s\S]*4 of 10[\s\S]*- the wheel floats[\s\S]*as wide as the phone/);
    expect(heard[4]).toContain("as wide as the phone");
    expect(heard[5]).toMatch(/^Nobody is left to ask/);
    // The small picture and the large one.
    expect(s.glances.filter((g) => g.images?.length === 2)).toHaveLength(4);
    // An owner's change is not up for discussion.
    s.designer.push(async (t) => void expect(t.tools).not.toContain("show_a_stranger"));
    const p = store.pagesOf(b.ws)[0];
    await job.pageDone(job.buildPage(b.ws, { ask: "il titolo più grande", from: p.id }).id);
    expect(s.talks.at(-1)!.system).not.toContain("show_a_stranger");
  });

  it("a name counts as read when most of its words were, wherever the stranger put them", async () => {
    const { nameRead } = await import("./modules/atelier/glance");
    const m = (name: string, does = "") => ({ name, does, where: "", write: "", hard: [] });
    for (const [name, read, yes] of [
      ["Marta Idraulica", m("Marta", "idraulica a Torino"), true], ["Marta Idraulica", m("Marta"), false],
      ["קיר כפול", m("קיר כפול"), true], ["קיר כפול", m("פיר בפל"), false], ["קִיר כָּפוּל", m("קיר כפול"), true],
      ["L'Officina di Gió", m("L’Officina di Giò"), true], ["פרווה על גלגלים", m("פרווה גלגלים"), true], ["3", m(""), true],
    ] as const) expect(nameRead(name, read), name).toBe(yes);
  });

  it("a second round that leaves the page broken is undone", async () => {
    const b = business("it");
    says(b.ws, "none");
    s.designer.push(builds("it"), async (t) => void (await t.use("write_file", { file: "body", content: "<h1>x</h1>" })), rests, rests);
    const p = job.buildPage(b.ws);
    await job.pageDone(p.id);
    expect(s.talks).toHaveLength(4); // and two repairs in between
    expect(store.getPage(b.ws, p.id)).toMatchObject({ status: "ready", files: { body: page("it") } });
  });

  it("what the browser finds goes back to the designer; a page that still does not work is never shown, and is not counted", async () => {
    const b = business("he"), bad: Fault[] = [{ level: "stop", what: "no way to write to the business" }];
    says(b.ws, "none");
    s.faults.push([], bad, []); // hand_in, the first look, after a repair
    s.designer.push(builds("he"), rests, rests);
    const p = job.buildPage(b.ws);
    await job.pageDone(p.id);
    expect(s.talks[1].say).toContain("no way to write to the business");
    expect(store.getPage(b.ws, p.id)!.status).toBe("ready");

    const c = business("he");
    says(c.ws, "none");
    s.designer.push(builds("he"));
    s.faults.push([], ...Array.from({ length: 12 }, () => bad));
    const q = job.buildPage(c.ws);
    await job.pageDone(q.id);
    s.faults.length = 0;
    expect(store.getPage(c.ws, q.id)!.status).toBe("failed");
    expect(job.leftOf(c.ws).builds).toBe(1);
    expect(fails(() => job.publishPage(c.ws, q.id))).toBe("err.notFound");
    await enter(c);
    expect((await call(c.email, "/api/site/page")).json).toMatchObject({ page: null, failed: "page", left: { builds: 1 } });
  });

  it("nobody to look at it (no budget, no model): the page stands on its own check", async () => {
    const b = business("he");
    says(b.ws, "none");
    s.eyes = null;
    expect((await ready(b)).status).toBe("ready");
    expect(s.talks).toHaveLength(1);
  });

  it("after a restart it goes on from the desk as it was; three times, and it is given up", async () => {
    const b = business("it");
    says(b.ws, "none");
    const p = store.newPage(b.ws);
    store.savePage(p.id, { tries: 1, plan: JSON.stringify(PLAN), files: { ...p.files, body: page("it"), title: "x", description: TEXT.it.line } });
    s.designer.push(rests, rests);
    expect(job.resumePages()).toBe(1);
    await job.pageDone(p.id);
    expect(s.talks[0].say).toContain("You were interrupted in the middle of this page");
    expect(s.talks[0].say).toContain(PLAN.idea);
    expect(store.getPage(b.ws, p.id)).toMatchObject({ status: "ready", tries: 2 });

    const c = business("it");
    const q = store.newPage(c.ws);
    store.savePage(q.id, { tries: 3 });
    job.resumePages();
    await vi.waitFor(() => expect(store.getPage(c.ws, q.id)!.status).toBe("failed"));
  });

  it("interrupted in the middle of the second round: the page that worked before it is not lost", async () => {
    const b = business("it"), good = (p: Page) => ({ ...p.files, body: page("it"), title: "x", description: TEXT.it.line }), broken = (p: Page) => ({ ...p.files, body: "<h1>x</h1>" });
    says(b.ws, "none");
    const p = store.newPage(b.ws);
    store.savePage(p.id, { tries: 1, plan: JSON.stringify(PLAN), files: broken(p), stood: good(p), eyes: JSON.stringify(s.eyes) });
    s.designer.push(rests, rests, rests);
    job.resumePages();
    await job.pageDone(p.id);
    expect(s.talks[0].say).toContain("One more round");
    expect(store.getPage(b.ws, p.id)).toMatchObject({ status: "ready", files: { body: page("it") } });

    // Fell three times there: nobody works on it any more, and what worked is shown.
    const c = business("it"), q = store.newPage(c.ws);
    says(c.ws, "none");
    store.savePage(q.id, { tries: 3, files: broken(q), stood: good(q), eyes: JSON.stringify(s.eyes) });
    s.talks.length = 0;
    job.resumePages();
    await vi.waitFor(() => expect(store.getPage(c.ws, q.id)).toMatchObject({ status: "ready", files: { body: page("it") } }));
    expect(s.talks).toHaveLength(0);
  });

  it("hand_in names the pictures that are not on the page, and only those", async () => {
    const b = business("it");
    says(b.ws, "things");
    let said = "";
    s.designer.push(async (t) => {
      await builds("it", [{ name: "bench" }, { name: "wheel" }], ["bench"])(t);
      said = await t.use("hand_in");
    }, rests);
    await job.pageDone(job.buildPage(b.ws).id);
    expect(said).toContain("did not use: wheel (");
  });

  it("a page has so many pictures and no more", async () => {
    const b = business("it");
    says(b.ws, "things");
    process.env.SITE_PAGE_PICTURES = "2";
    let last = "";
    s.designer.push(async (t) => {
      for (const name of ["a", "b", "c"]) last = await t.use("make_picture", { name, shape: "square", brief: "The bench, early in the morning, nobody there at all." });
      await builds("it", [], ["a"])(t);
    }, rests);
    await job.pageDone(job.buildPage(b.ws).id);
    delete process.env.SITE_PAGE_PICTURES;
    expect(last).toContain("this page has had its 2 pictures");
    expect(drawn).toHaveLength(2);
  });

  it("hears which ideas other businesses in the same language have, so no two are alike, and nothing else about them", async () => {
    const [a, b, c] = [business("he"), business("he"), business("it")], idea = "שרשרת שנמתחת מקצה לקצה";
    for (const x of [a, b, c]) says(x.ws, "none");
    s.designer.push(async (t) => {
      await builds("he")(t);
      await t.use("plan", { ...PLAN, idea });
    }, rests);
    await job.pageDone(job.buildPage(a.ws).id);
    await ready(b);
    await ready(c);
    expect(s.talks[2].system).toContain("Already used for other businesses, so not for this one: ");
    expect(s.talks[2].system).toContain(idea);
    expect(s.talks[2].system).not.toContain(TEXT.he.name);
    expect(s.talks[4].system).not.toContain(idea);
  });
});

const pays = (ws: string, usd: number) => {
  const r = reserve({ ws, kind: "llm", what: "site:build", model: "m", estUsd: usd });
  if (!r.ok) throw new Error(r.message);
  settle(r.id, usd);
};
describe("the money of a page", () => {
  const wrong = (n: number): Fault[][] => Array.from({ length: n }, () => [{ level: "fix", what: "A WORD ON A WORD" }]);

  it("is shared out between the parts, so what the owner gets is a whole page; the designer hears how much is left", async () => {
    const b = business("it"), seen: unknown[] = [];
    says(b.ws, "none");
    s.faults.push(...wrong(3)); // the designer's own hand_in finds the first
    let id = "";
    const part = (usd: number, first?: (t: Talk) => Promise<unknown>) => async (t: Talk) => {
      await first?.(t);
      const before = t.enough();
      pays(b.ws, usd / 2);
      const told = /About ([\d,]+) tokens are left of this round(: write)?/.exec(t.note())?.slice(1).filter(Boolean).join("");
      pays(b.ws, usd / 2);
      seen.push([t.effort, before, told, t.enough()]);
    };
    // Six dollars: the first version may take 3.60 of them, the second round goes up to 5.64, and what is found then has the rest.
    s.designer.push(part(3.6, async (t) => (seen.push(capFor("task", `site:${id}`)), await builds("it")(t))), part(2.04), part(0.2));
    ({ id } = job.buildPage(b.ws));
    await job.pageDone(id);
    expect(seen).toEqual([6, ["high", false, "59,000", true], ["high", false, "34,000", true], ["medium", false, "9,000: write", true]]);
    // What did not keep the first version from standing got no conversation of its own: it is in the same round as what the fresh eyes saw.
    expect(s.talks.map((t) => /TRIED BEFORE|One more round|Build this/.exec(t.say)?.[0])).toEqual(["Build this", "One more round", "TRIED BEFORE"]);
    expect(s.talks[1].say).toMatch(/WHEN THE PAGE WAS TRIED, THIS WAS FOUND[^\n]*\nTO FIX\n- A WORD ON A WORD\n\nOne more round/);
    // The money, as what the designer may think and write: a share of a purse says nothing about how much there is to do.
    expect(s.talks[0].system).toContain("room for about 120,000 tokens of yours until someone who has never seen the page looks at it, and for about 55,000 after that");
    expect(store.getPage(b.ws, id)!.status).toBe("ready");
    expect(capFor("task", `site:${id}`)).toBe(6); // the page's own cap goes with the work
  });

  it("a second round cut off in its middle, with more to settle than there was, gives way to what stood before it", async () => {
    const b = business("he"), kept: string[] = [];
    says(b.ws, "none");
    s.faults.push([], [], ...wrong(3), []); // the designer's hand_in, the first version, and three times after the round
    const later = page("he").replace("<main>", "<main><i></i>");
    s.designer.push(builds("he"), async (t) => {
      await t.use("write_file", { file: "body", content: later });
      pays(b.ws, 2.9);
      pays(b.ws, 2.5);
      expect(t.enough()).toBe(true);
    }, rests, async () => void kept.push(store.pagesOf(b.ws)[0].files.body));
    const { id } = job.buildPage(b.ws);
    await job.pageDone(id);
    expect(kept).toEqual([later]);
    expect(store.getPage(b.ws, id)).toMatchObject({ status: "ready", files: { body: page("he") }, faults: [] });
  });

  it("a change takes a smaller part", async () => {
    const b = business("he"), seen: boolean[] = [];
    says(b.ws, "none");
    const p = await ready(b);
    s.designer.push(async (t) => {
      expect(t.system).toMatch(/There is room for about 75,000 tokens of yours\. The tools/);
      while (!seen.at(-1) && seen.length < 20) {
        pays(b.ws, 0.25);
        seen.push(t.enough());
      }
    });
    await job.pageDone(job.buildPage(b.ws, { from: p.id, ask: "יותר אדום" }).id);
    expect(seen).toEqual([...Array(8).fill(false), true]); // 2.25 of its 2.40
  });

  it("ends with the answer nearest to its end, and begins none that the purse is not likely to carry: the budget stops at six dollars, not after them", async () => {
    const b = business("it"), build: boolean[] = [], again: boolean[] = [];
    says(b.ws, "none");
    s.designer.push(async (t) => {
      await builds("it")(t);
      while (!build.at(-1)) {
        pays(b.ws, 0.85);
        build.push(t.enough());
      }
    }, async (t) => {
      pays(b.ws, 0.9);
      // What is left would carry one more answer like the last, but not when the budget has to hold back a long conversation as well.
      again.push(t.enough(20_000), t.enough(200_000));
    });
    const { id } = job.buildPage(b.ws);
    await job.pageDone(id);
    expect(build).toEqual([false, false, false, true]); // 3.40: one more would end further from 3.60 than this
    expect(again).toEqual([false, true]);
    expect(store.getPage(b.ws, id)!.status).toBe("ready");
  });

  it("the designer hears how long its answers are and how much of them was thought; pictures it bought may still be put in their place", async () => {
    const b = business("it"), heard: string[] = [], over: boolean[] = [];
    says(b.ws, "things");
    s.designer.push(async (t) => {
      await builds("it")(t);
      heard.push(t.say.split("\n").at(-1)!);
      t.says(71_000, 66_000);
      heard.push(t.note());
      pays(b.ws, 0.3);
      over.push(t.enough());
      pays(b.ws, 1.6);
      pays(b.ws, 1.5);
      t.says(31_000, 9000);
      heard.push(t.note());
      over.push(t.enough());
      await t.use("make_picture", { name: "rim", shape: "square", brief: "A photograph of a wheel in the sun, seen from the side, on an old wooden bench." });
      over.push(t.enough());
      t.says(900, 0);
      heard.push(t.note());
    }, async (t) => void heard.push(t.say));
    await job.pageDone(job.buildPage(b.ws).id);
    expect(heard.slice(0, 2)).toEqual(["(About 119,000 tokens are left of this round.)", "(Your last answer took 71,000 tokens, 66,000 of them in thought. About 119,000 are left of this round.)"]);
    expect(heard[2]).toMatch(/^\(Your last answer took 31,000 tokens, 9,000 of them in thought\. About \d,000 are left of this round: write down now what is decided, without thinking it over again\.\)$/);
    expect(heard[3]).toMatch(/^\(About \d,000 tokens are left of this round: write/);
    expect(over).toEqual([false, true, false]);
    // The second round begins with what stands whatever comes after.
    expect(heard[4]).toMatch(/One more round\. [\s\S]*Put right first, all in one answer, what an edit puts right/);
  });

  it("three tries that failed are ours; then it is for us to look into, and the button does not go on spending", async () => {
    const b = business("it"), start = Date.now();
    says(b.ws, "none");
    for (let i = 0; i < 3; i++) {
      s.designer.push(async () => Promise.reject(new Error("the line fell")));
      const { id } = job.buildPage(b.ws);
      await job.pageDone(id);
      expect(store.getPage(b.ws, id)!.status).toBe("failed");
      expect(job.leftOf(b.ws)).toEqual({ builds: 1, changes: 5, fixes: 3 });
    }
    expect(job.gaveUp(b.ws)).toBe(true);
    expect(fails(() => job.buildPage(b.ws))).toBe("sitePage.err.fell");
    // Someone on our side hears of it: the owner is told that we are looking into it.
    const { adminStats } = await import("./modules/adminStats");
    expect(adminStats().recent.filter((r) => r.kind === "page" && Number(r.at) >= start)).toHaveLength(3);
  });
});

describe("what pages may cost in a month", () => {
  const admins = [...ENV.adminEmails], owns = (...emails: string[]) => void ENV.adminEmails.splice(0, ENV.adminEmails.length, ...emails);
  beforeEach(() => void db().prepare("DELETE FROM budget_ledger").run());
  afterEach(() => {
    owns(...admins);
    for (const k of ["SITE_WORKSHOP_FOR", "SITE_ALL_USD", "SITE_OWN_USD", "SITE_MONTH_USD", "SITE_TRIAL_USD"]) delete process.env[k];
    vi.restoreAllMocks();
  });
  const on = (l: L, plan: string) => {
    const b = business(l);
    db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = NULL WHERE id = ?").run(plan, b.ws);
    says(b.ws, "none");
    return b;
  };
  /** A page from nothing, or something asked for on one, that costs so much; and what it was allowed to cost. */
  const costs = async (b: { ws: string; l: L }, usd: number, o: Parameters<typeof job.buildPage>[1] = {}) => {
    let cap: number | null = null;
    s.designer.length = 0; // a page that took all it may has no second round
    s.designer.push(async (t) => {
      cap = capFor("task", `site:${store.pagesOf(b.ws)[0].id}`);
      await (o.from ? body(b.l, [], `<p>${"אבגד"[store.pagesOf(b.ws).length % 4]}</p>`) : builds(b.l))(t);
      for (let left = usd; left > 0.001; left -= 2.5) pays(b.ws, Math.min(2.5, left));
    }, ...(o.from ? [] : [rests]));
    const p = job.buildPage(b.ws, o);
    await job.pageDone(p.id);
    return { p: store.getPage(b.ws, p.id)!, cap: cap as number | null };
  };

  it("first of all only the platform owner's own business, with a purse of its own; a customer sees nothing of it", async () => {
    const mine = business("he"), named = on("it", "free"), other = business("he");
    owns(mine.email);
    process.env.SITE_WORKSHOP = "own";
    process.env.SITE_WORKSHOP_FOR = ` nobody-here, ${named.slug.toUpperCase()}`;
    const open = () => [mine, named, other].map((b) => (store.workshopOn(b.ws) ? (store.locked(b.ws) ? "locked" : "open") : "nothing"));
    expect(open()).toEqual(["open", "open", "nothing"]);
    expect(fails(() => job.buildPage(other.ws))).toBe("err.notFound");
    // Whoever was here before is not opened to customers' new pages, but one's own business is one's own.
    db().prepare("UPDATE workspaces SET created_at = 1 WHERE id = ?").run(mine.ws);
    expect(open()[0]).toBe("open");
    expect((await costs(named, 5.5)).cap).toBe(6);
    expect(job.leftOf(named.ws)).toEqual({ builds: 0, changes: 2, fixes: 3 }); // 6.50 of its twelve
    process.env.SITE_OWN_USD = "6";
    expect(job.leftOf(named.ws)).toEqual({ builds: 0, changes: 0, fixes: 0 });
    // The next step: also who pays. A trial sees what it would get.
    process.env.SITE_WORKSHOP = "paying";
    expect(open()).toEqual(["open", "open", "locked"]);
  });

  it("a free month: closed until that is decided; then one site, for whoever confirmed their mail, and never out of what those who pay need", async () => {
    process.env.SITE_WORKSHOP = "paying";
    const trial = () => {
      const b = business("he");
      db().prepare("UPDATE workspaces SET trial_full = 1 WHERE id = ?").run(b.ws);
      says(b.ws, "none");
      return b;
    };
    const [a, b, c, unsure, alone] = [trial(), trial(), trial(), trial(), trial()], payer = on("he", "pro");
    db().prepare("UPDATE workspaces SET trial_full = 0 WHERE id = ?").run(unsure.ws);
    db().prepare("UPDATE workspaces SET kind = 'personal' WHERE id = ?").run(alone.ws);
    const all = [a, b, c, unsure, alone, payer], open = () => all.map((x) => !store.locked(x.ws));
    expect(open()).toEqual([false, false, false, false, false, true]);
    expect(fails(() => job.buildPage(a.ws))).toBe("sitePage.locked");
    process.env.SITE_TRIAL_USD = "6";
    process.env.SITE_ALL_USD = "24"; // twelve of it is for free months
    expect(open()).toEqual([true, true, true, false, false, true]);
    expect((await costs(a, 5.5)).cap).toBe(6);
    expect(job.leftOf(a.ws)).toEqual({ builds: 0, changes: 0, fixes: 0 });
    expect(fails(() => job.buildPage(a.ws, { from: store.pagesOf(a.ws)[0].id, ask: "x" }))).toBe("sitePage.err.trial");
    // What the team says of it: part of the free month, and what comes after it belongs to the plans.
    const says1 = async (ws: string) => sitePrompt(ws, { id: "m", catalog_key: "ceo" }, { starts: true });
    expect(await says1(b.ws)).toMatch(/It is part of their free trial, at no extra price, the pictures made for it too: one new site\. That trial ends on [\d.]+: after it the site stays online only with a paid plan; .*Say that together with the offer, in the same message\. Changes to it, and further sites, come with a plan too: .*₪169/);
    store.savePage(store.pagesOf(a.ws)[0].id, { status: "ready" });
    expect(job.waits(a.ws)).toEqual({ why: "trial", until: 0 });
    for (const x of ["For now no change can begin", translate("he", "sitePage.err.trial"), "₪169", "none can begin for now"]) expect(await says1(a.ws)).toContain(x);
    expect(await says1(payer.ws)).toContain("It is part of their plan, at no extra price, the pictures made for it too: one new site in any 30 days, and after it 5 changes");
    await costs(b, 5.5);
    expect(fails(() => job.buildPage(c.ws))).toBe("sitePage.err.all");
    expect((await costs(payer, 5.5)).cap).toBe(6);
  });

  it.each([
    ["starter", { builds: 1, changes: 3, fixes: 3 }, { builds: 0, changes: 1, fixes: 1 }],
    ["pro", { builds: 1, changes: 5, fixes: 3 }, { builds: 0, changes: 5, fixes: 3 }],
    ["business", { builds: 1, changes: 5, fixes: 3 }, { builds: 0, changes: 5, fixes: 3 }],
  ])("%s: what is left is what its plan can carry", async (plan, before, after) => {
    const b = on("it", plan);
    expect(job.leftOf(b.ws)).toEqual(before);
    expect(job.changesAfter(b.ws)).toBe(after.changes); // what the team may promise before it begins
    await costs(b, 5.18); // what the first real one cost
    expect(job.leftOf(b.ws)).toEqual(after);
    // From that day on there is another one, and not a moment before.
    const next = job.nextSite(b.ws), clock = vi.spyOn(Date, "now").mockReturnValue(next - 1);
    expect(job.leftOf(b.ws).builds).toBe(0);
    clock.mockReturnValue(next + 1);
    expect([job.leftOf(b.ws).builds, job.nextSite(b.ws)]).toEqual([1, 0]);
  });

  it("the smallest plan has a page and what is left for it, never more; then it waits, and what is online stays", async () => {
    const b = on("he", "starter");
    await enter(b);
    const { p } = await costs(b, 5.18);
    db().prepare("UPDATE budget_ledger SET at = at - 1800000 WHERE rowid = (SELECT min(rowid) FROM budget_ledger WHERE task = ?)").run(`site:${p.id}`); // a page is paid for bit by bit, over most of an hour
    job.publishPage(b.ws, p.id);
    const first = await costs(b, 1, { from: p.id, ask: "יותר אדום" }), next = await costs(b, 1.3, { from: first.p.id, ask: "יותר גדול" });
    expect([first.cap, next.cap]).toEqual([expect.closeTo(2.4, 5), expect.closeTo(1.82, 5)]);
    expect([first.p.status, next.p.status]).toEqual(["ready", "ready"]);
    const a = (await call(b.email, "/api/site/page")).json;
    expect(a).toMatchObject({ left: { builds: 0, changes: 0, fixes: 0 }, waits: { why: "month" }, gaveUp: false, locked: false });
    const no = await call(b.email, "/api/site/page/change", "POST", { id: next.p.id, ask: "עוד" });
    expect([no.status, no.json.error]).toEqual([402, translate("he", "sitePage.err.month", { date: fmtDay("he", a.waits.until) })]);
    expect((await call("", `/p/${b.slug}`)).text).toContain(TEXT.he.line);
    // It says from when: on that day there is room, and not a moment before.
    const clock = vi.spyOn(Date, "now").mockReturnValue(a.waits.until - 1);
    expect(job.leftOf(b.ws).changes).toBe(0);
    clock.mockReturnValue(a.waits.until + 1);
    expect(job.leftOf(b.ws).changes).toBeGreaterThan(0);
    expect(job.waits(b.ws)).toBeNull();
  });

  it("everybody's pages together have a ceiling for the calendar month; one that is being made holds all it may take", async () => {
    process.env.SITE_ALL_USD = "10";
    const a = on("he", "business"), b = on("it", "business"), d = new Date();
    let go = () => {};
    const held = new Promise<void>((ok) => (go = ok));
    s.designer.push(async (t) => {
      await held;
      await builds("he")(t);
      pays(a.ws, 2.5);
    }, rests);
    const p = job.buildPage(a.ws);
    expect(fails(() => job.buildPage(b.ws))).toBe("sitePage.err.all");
    go();
    await job.pageDone(p.id);
    const q = await costs(b, 5.5); // it took 2.50 of its six: there was room for one more
    expect(q.p.status).toBe("ready");
    expect(job.leftOf(a.ws).changes).toBe(1); // two dollars, and a change begins with 1.20
    await costs(b, 1, { from: q.p.id, ask: "più rosso" });
    expect(job.waits(a.ws)).toEqual({ why: "all", until: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) });
    expect(fails(() => job.buildPage(a.ws, { from: p.id, ask: "עוד" }))).toBe("sitePage.err.all");
    // Stopped by hand: no day is promised.
    process.env.SITE_ALL_USD = "0";
    expect(job.waits(a.ws)).toEqual({ why: "closed", until: 0 });
    expect(fails(() => job.buildPage(a.ws, { from: p.id, ask: "עוד" }))).toBe("sitePage.err.closed");
  });

  it.each(["he", "it"] as const)("something that does not work never stays without an answer: with the money gone it comes to us (%s)", async (l) => {
    const b = on(l, "starter"), what = { he: "לוחצים על הכפתור ולא קורה כלום", it: "Il pulsante non fa niente" }[l];
    owns("us@visit.test");
    await enter(b);
    const { p } = await costs(b, 5.9);
    job.publishPage(b.ws, p.id);
    await costs(b, 1.5, { from: p.id, ask: "x" });
    const r = await call(b.email, "/api/site/page/wrong", "POST", { id: p.id, what });
    expect([r.status, r.json.told, store.pagesOf(b.ws).length]).toEqual([200, true, 2]);
    // Said again and again it stays in the list, and is no storm of letters.
    const letters = sentMail.length;
    for (let i = 0; i < 4; i++) expect((await call(b.email, "/api/site/page/wrong", "POST", { id: p.id, what })).json.told).toBe(true);
    expect(sentMail.length - letters).toBe(2);
    const { adminStats } = await import("./modules/adminStats");
    expect(adminStats().recent.find((x) => x.kind === "wrong" && x.business === TEXT[l].name)).toMatchObject({ what });
    const mail = sentMail.at(-1)!;
    expect(mail.to).toBe("us@visit.test");
    for (const x of [TEXT[l].name, what, `/p/${b.slug}`]) expect(mail.text).toContain(x);
    // One press of ours sends the designer all the same. It is on us: nothing of it is taken from the owner, and the day they were told stands.
    const { until } = job.waits(b.ws)!, us = business("he"), fault = () => adminStats().recent.find((x) => x.kind === "wrong" && x.business === TEXT[l].name)!;
    await enter(us);
    owns(us.email);
    const fix = `/api/admin/site-fault/${fault().fault}/fix`;
    expect((await call(b.email, fix, "POST", {})).status).toBe(403);
    let cap: number | null = null;
    s.designer.length = 0;
    s.designer.push(async (t) => {
      const p = store.pagesOf(b.ws)[0];
      cap = capFor("task", `site-ours:${p.id}`);
      expect(p).toMatchObject({ ask: what, wrong: { ours: true } });
      await body(l, [], "<p>z</p>")(t);
      pays(b.ws, 1.4);
    });
    expect((await call(us.email, fix, "POST", {})).status).toBe(200);
    expect([fault().done, (await call(us.email, fix, "POST", {})).status]).toEqual([1, 409]);
    await job.pageDone(store.pagesOf(b.ws)[0].id);
    expect([cap, store.pagesOf(b.ws)[0].status, job.waits(b.ws)!.until]).toEqual([1.5, "ready", until]);
    expect(job.spentOnSites()).toEqual({ on: true, usd: expect.closeTo(8.8, 5), most: 60, repair: 1.5 });
    // The team says the same, and does not promise a repair.
    const tool = interviewTools(b.ws).find((t) => t.name === "change_site_page")!;
    expect(await tool.run({ ask: what, broken: true })).toMatch(/^Passed on/);
    expect(await tool.run({ ask: what })).toBe(`Not started: ${translate(l, "sitePage.err.month", { date: fmtDay(l, job.waits(b.ws)!.until) })}`);
  });

  it("a page that did not come out and took the month's money with it is for us to look into, and the owner hears that", async () => {
    const b = on("he", "starter");
    s.designer.push(async () => {
      pays(b.ws, 2.5);
      throw new Error("the line fell");
    });
    const { id } = job.buildPage(b.ws);
    await job.pageDone(id);
    expect(store.getPage(b.ws, id)!.status).toBe("failed");
    expect(job.gaveUp(b.ws)).toBe(true);
    expect(fails(() => job.buildPage(b.ws))).toBe("sitePage.err.fell");
    expect((db().prepare("SELECT summary FROM activity WHERE workspace_id = ? AND kind = 'site' ORDER BY id DESC LIMIT 1").get(b.ws) as { summary: string }).summary).toBe(translate("he", "sitePage.err.fell"));
  });
});

describe("paying for a picture", () => {
  const png = () => sharp({ create: { width: 64, height: 64, channels: 3, background: "#888" } }).png().toBuffer();
  const usage = { output_tokens: 1838, input_tokens: 1200, input_tokens_details: { image_tokens: 1000, text_tokens: 200 } };
  type Asked = { model: string; size: string; quality: string; images?: unknown[] };
  /** The real way to a picture, with OpenAI's answer in our hands. */
  const openai = (answer: (r: Asked) => unknown) => {
    const asked: Asked[] = [], one = async (r: Asked) => {
      asked.push(r);
      const bad = answer(r);
      if (bad) throw bad;
      return { png: await png(), usage };
    };
    setMaker(null);
    setProvider({ name: "openai", generate: one, edit: one });
    return asked;
  };
  const from = async () => [await photo(), await photo()];
  afterAll(() => setProvider(openAI));

  it("OpenAI's finer model makes it, sharp enough for a large screen; it is written down and counted like any other", async () => {
    const b = business("it"), asked = openai(() => null);
    expect(await drawFor(b.ws, "p", { prompt: "A bench.", shape: "wide", from: [] })).toMatchObject({ ok: true });
    expect(await drawFor(b.ws, "p", { prompt: "Dora at her bench.", shape: "tall", from: await from() })).toMatchObject({ ok: true });
    expect(asked).toEqual([expect.objectContaining({ model: "gpt-image-2.6-sunburst", size: "2048x1360", quality: "high" }), expect.objectContaining({ model: "gpt-image-2.6-sunburst", size: "1360x2048", images: [expect.anything(), expect.anything()] })]);
    const paid = requests(b.ws);
    expect(paid.map((r) => [r.action, r.status])).toEqual([["generate", "settled"], ["edit", "settled"]]);
    // What it really cost: 1,838 tokens of picture, 1,000 of photographs and 200 of words.
    expect(paid[0].costUsd).toBeCloseTo((1838 * 30 + 1000 * 8 + 200 * 5) / 1e6, 5);
    expect(paid[0].by).toMatch(/^owner: asked for this page to be built with pictures/);
  });

  it("an account that does not have it gets the model everything else uses, and pays nothing for the first answer", async () => {
    const b = business("it"), asked = openai((r) => (/sunburst/.test(r.model) ? new ProviderError("no_access", "no such model") : null));
    expect(await drawFor(b.ws, "p", { prompt: "A bench.", shape: "wide", from: [] })).toMatchObject({ ok: true });
    expect(asked.map((r) => r.model)).toEqual(["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"]);
    expect(requests(b.ws).map((r) => r.costUsd)).toEqual([0, expect.any(Number)]);
    openai(() => new ProviderError("no_access", "none at all"));
    expect(await drawFor(b.ws, "p", { prompt: "A bench.", shape: "wide", from: [] })).toEqual({ ok: false, why: expect.stringContaining("no picture model at the moment") });
  });

  it("a refusal, no answer and money that is used up are told to the designer in words, and the work goes on", async () => {
    const b = business("it"), ask = (from: Buffer[] = []) => drawFor(b.ws, "p", { prompt: "A bench.", shape: "wide", from });
    openai(() => new ProviderError("refused", "moderation_blocked"));
    expect(await ask()).toEqual({ ok: false, why: expect.stringContaining("refuses this brief") });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    openai(() => new ProviderError("failed", "HTTP 500", "rejected"));
    expect(await ask()).toEqual({ ok: false, why: expect.stringContaining("did not answer") });
    quiet.mockRestore();
    // This page's own ceiling: once it is reached no request goes out at all.
    const asked = openai(() => null);
    process.env.BUDGET_TASK_USD = "0.1";
    const last = await withBudgetScope({ task: `site:${b.ws}` }, async () => [await ask(), await ask(), await ask()]);
    delete process.env.BUDGET_TASK_USD;
    expect(last.map((r) => r.ok)).toEqual([true, false, false]);
    expect(last[1]).toEqual({ ok: false, why: expect.stringContaining("no money left") });
    expect(asked).toHaveLength(1);
  });
});

describe("the model that designs", () => {
  const no = (status: number, message: string) => Object.assign(new Error(message), { status });

  it("the newest one designs and looks, for this work only; another can be set", async () => {
    const b = business("he");
    says(b.ws, "none");
    expect((await ready(b)).status).toBe("ready");
    expect([...s.talks, ...s.asked].map((x) => x.model)).toEqual(["claude-opus-5-6", "claude-opus-5-6", "claude-opus-5-6"]);
    expect(ENV.model).not.toBe("claude-opus-5-6");
    process.env.SITE_PAGE_MODEL = "claude-fable-5-2";
    try {
      expect(await brain.thinking(async (m) => m)).toBe("claude-fable-5-2");
    } finally {
      delete process.env.SITE_PAGE_MODEL;
    }
  });

  it.each([
    [404, "model: claude-opus-5-6"],
    [400, "claude-opus-5-6 is not available under your organization's data retention settings"],
  ])("an account that may not use it (%i) gets the one everything else runs on; asked once, and the page is built all the same", async (status, message) => {
    const b = business("it");
    says(b.ws, "none");
    s.designer.push(async () => {
      throw no(status, message);
    });
    const p = await ready(b);
    expect([p.status, p.tries]).toEqual(["ready", 1]);
    expect([...s.talks, ...s.asked].map((x) => x.model)).toEqual(["claude-opus-5-6", ENV.model, ENV.model, ENV.model]);
  });

  it("a busy or broken moment is not a missing model", async () => {
    for (const e of [no(529, "overloaded"), no(400, "messages: something is wrong"), new Error("the line fell")]) await expect(brain.thinking(async () => Promise.reject(e))).rejects.toBe(e);
    expect(await brain.thinking(async (m) => m)).toBe("claude-opus-5-6");
  });
});

describe("changes", () => {
  it("one page and five changes in thirty days; what failed is not counted", async () => {
    const b = business("he");
    says(b.ws, "none");
    let p = await ready(b);
    expect(fails(() => job.buildPage(b.ws))).toBe("sitePage.err.builds");
    expect(fails(() => job.buildPage(b.ws, { from: p.id }))).toBe("sitePage.err.ask");
    for (let i = 0; i < 5; i++) {
      s.designer.push(body("he", [], `<p>שינוי ${"אבגדה"[i]}</p>`));
      const q = job.buildPage(b.ws, { from: p.id, ask: `שינוי ${i}` });
      await job.pageDone(q.id);
      p = store.getPage(b.ws, q.id)!;
      expect(p.status).toBe("ready");
    }
    expect(fails(() => job.buildPage(b.ws, { from: p.id, ask: "עוד" }))).toBe("sitePage.err.changes");
    // A month later there is room again.
    db().prepare("UPDATE site_pages SET created_at = created_at - ? WHERE workspace_id = ?").run(31 * 86_400_000, b.ws);
    expect(job.leftOf(b.ws)).toEqual({ builds: 1, changes: 5, fixes: 3 });
  });

  it("what does not work is ours to put right: never counted among their changes, with a limit and a purse of its own", async () => {
    const b = business("he");
    says(b.ws, "none");
    let p = await ready(b);
    job.publishPage(b.ws, p.id);
    await enter(b);
    const spot = { screen: "phone", way: 0.374, x: 0.5, y: 0.25, things: ['p.alone "בניתי אותו לבד."'] };
    s.designer.push(body("he", [], "<p>תוקן א</p>"));
    const sent = await call(b.email, "/api/site/page/wrong", "POST", { id: p.id, what: "יש משפט שלא רואים", spot });
    expect(sent.json).toMatchObject({ left: { changes: 5, fixes: 2 }, page: { wrong: true, status: "making" } });
    await job.pageDone(sent.json.page.id);
    const say = s.talks.at(-1)!.say;
    for (const x of ['"יש משפט שלא רואים"', "on the phone, 37% of the way down (at: 0.37), 50% from the left of the screen and 25% from its top", '- p.alone "בניתי אותו לבד."']) expect(say).toContain(x);
    expect(say).not.toContain("ASKS, IN THEIR WORDS");
    // What is online stays until they put the mended one there.
    expect((await call("", `/p/${b.slug}`)).text).not.toContain("תוקן");
    p = store.getPage(b.ws, sent.json.page.id)!;
    expect(p.status).toBe("ready");
    // One that did not come out well costs them nothing here either.
    for (const x of ["ב", "ג"]) {
      s.designer.push(body("he", [], `<p>תוקן ${x}</p>`));
      p = job.buildPage(b.ws, { from: p.id, ask: "עדיין לא רואים", wrong: {} });
      await job.pageDone(p.id);
    }
    expect(s.talks.at(-1)!.say).not.toContain("They pointed");
    expect(job.leftOf(b.ws)).toMatchObject({ changes: 5, fixes: 0 });
    expect(fails(() => job.buildPage(b.ws, { from: p.id, ask: "שוב", wrong: {} }))).toBe("sitePage.err.fixes");
    expect((await call(b.email, "/api/site/page/wrong", "POST", { id: p.id, what: "x" })).status).toBe(400);
    expect((await call(b.email, "/api/site/page/wrong", "POST", { id: p.id, what: "משהו", spot: { ...spot, way: 7 } })).status).toBe(400);
    // A wish is still possible.
    s.designer.push(body("he", [], "<p>גדול יותר</p>"));
    await job.pageDone(job.buildPage(b.ws, { from: p.id, ask: "גדול יותר" }).id);
    expect(job.leftOf(b.ws).changes).toBe(4);
  });

  it("only a preview answers what lies at a place; the page the public sees does not", async () => {
    const b = business("he");
    says(b.ws, "none");
    const p = await ready(b);
    expect(documentOf(p, { live: false })).toContain("whatIsAt");
    expect(documentOf(p, { live: true })).not.toContain("whatIsAt");
  });

  it("the owner's words reach the designer, and the page online stays until they say so", async () => {
    const b = business("he");
    says(b.ws, "none");
    const p = await ready(b);
    job.publishPage(b.ws, p.id);
    s.designer.push(body("he", [], "<p>גם בשישי.</p>"));
    const q = job.buildPage(b.ws, { from: p.id, ask: "תכתבו שאני עובדת גם בשישי" });
    await job.pageDone(q.id);
    expect(s.talks.at(-1)!.say).toContain('"תכתבו שאני עובדת גם בשישי"');
    expect(s.asked).toHaveLength(1); // nobody new has to see a small change
    expect((await call("", `/p/${b.slug}`)).text).not.toContain("גם בשישי");
    job.publishPage(b.ws, q.id);
    expect((await call("", `/p/${b.slug}`)).text).toContain("גם בשישי");
    expect(store.getPage(b.ws, p.id)!.status).toBe("old");
  });

  it("a change that did not come out well leaves them the page they had, ready to go online or to be changed again", async () => {
    const b = business("he");
    says(b.ws, "none");
    await enter(b);
    const p = await ready(b), state = async () => (await call(b.email, "/api/site/page")).json;
    s.designer.push(body("he", [], "<p>{{service.9.price}}</p>"), rests, rests);
    const q = job.buildPage(b.ws, { from: p.id, ask: "עוד משהו" });
    await job.pageDone(q.id);
    expect(await state()).toMatchObject({ failed: "change", page: { id: p.id, status: "ready" }, live: null, left: { builds: 0, changes: 5 } });
    s.designer.push(body("he", [], "<p>גם בשישי.</p>"));
    const r = job.buildPage(b.ws, { from: p.id, ask: "גם בשישי" });
    await job.pageDone(r.id);
    // The one before it was never online: it is an earlier version now, and there is one page to look at.
    expect(await state()).toMatchObject({ failed: "", page: { id: r.id }, earlier: [{ id: p.id, version: 1 }] });
    // The same with a page that is online.
    job.publishPage(b.ws, r.id);
    s.designer.push(body("he", [], "<p>{{service.9.price}}</p>"), rests, rests);
    await job.pageDone(job.buildPage(b.ws, { from: r.id, ask: "עוד משהו" }).id);
    expect(await state()).toMatchObject({ failed: "change", page: null, live: { id: r.id } });
  });

  it("a picture they said no to does not stay: made again and asked about again, or gone", async () => {
    const b = business("it");
    says(b.ws, "things");
    const p = await ready(b, [{ name: "bench" }, { name: "wheel" }]);
    store.judgePicture(p.id, "bench", false, "il mio banco è verde");
    store.judgePicture(p.id, "wheel", true);
    // Nothing written: the refused picture is what there is to do.
    s.designer.push(rests);
    const stubborn = job.buildPage(b.ws, { from: p.id });
    expect(stubborn.ask).toBe(translate("it", "sitePage.ask.pictures"));
    await job.pageDone(stubborn.id);
    expect(s.talks.at(-1)!.say).toContain("bench: il mio banco è verde");
    expect(store.getPage(b.ws, stubborn.id)!.status).toBe("failed");
    s.designer.push(async (t) => void (await t.use("make_picture", { name: "bench", shape: "square", brief: "The same old workbench, but painted green all over, from the side." })));
    const q = job.buildPage(b.ws, { from: p.id });
    await job.pageDone(q.id);
    expect(store.getPage(b.ws, q.id)!.status).toBe("ready");
    expect(job.toApprove(q).map((x) => [x.name, x.approved])).toEqual([["wheel", true], ["bench", null]]);
  });

  it("only the last versions are kept, and a picture goes with the last page that shows it", async () => {
    const b = business("it");
    says(b.ws, "things");
    let p = await ready(b, [{ name: "bench" }]);
    const file = store.picturesOf(p.id).find((x) => x.name === "bench")!.file;
    process.env.SITE_PAGE_CHANGES = "20";
    for (let i = 0; i < 7; i++) {
      store.judgePicture(p.id, "bench", true);
      job.publishPage(b.ws, p.id);
      s.designer.push(rests);
      p = job.buildPage(b.ws, { from: p.id, ask: "x" });
      await job.pageDone(p.id);
      p = store.getPage(b.ws, p.id)!;
    }
    delete process.env.SITE_PAGE_CHANGES;
    // Of the two first ones only the line is left, so what was asked for this month is still counted.
    expect(store.pagesOf(b.ws).map((x) => x.status)).toEqual(["ready", "live", "old", "old", "old", "old", "gone", "gone"]);
    expect(store.pagesOf(b.ws).map((x) => !!x.files.body)).toEqual([true, true, true, true, true, true, false, false]);
    expect(job.leftOf(b.ws)).toEqual({ builds: 0, changes: 0, fixes: 3 });
    expect(files(b.ws)).toContain(file);
    db().prepare("UPDATE site_pages SET created_at = created_at - ? WHERE workspace_id = ? AND status = 'gone'").run(31 * 86_400_000, b.ws);
    store.forgetOldPages(b.ws);
    expect(store.pagesOf(b.ws)).toHaveLength(6);
    for (const x of store.pagesOf(b.ws)) store.deletePage(x);
    expect(files(b.ws)).toEqual([]);
  });
});

describe.each(["he", "it"] as const)("the facts on the page (%s)", (l) => {
  const x = TEXT[l], lines = (html: string) => [...html.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1].replace(/\u00a0/g, " ").replace(/&#39;/g, "'"));
  it("follow the profile; a price never slips under another service's name", async () => {
    const b = business(l), html = async () => (await call("", `/p/${b.slug}`)).text;
    says(b.ws, "none");
    const p = await ready(b);
    job.publishPage(b.ws, p.id);
    const all = x.services.map((v) => v.join(" "));
    expect(lines(await html())).toEqual(all);
    const [one, two, three] = x.services;
    // Another order, and another price.
    profileOf(b.ws, l, { services: [three, [one[0], x.fresh[1]], two].map(service) });
    expect(lines(await html())).toEqual([`${one[0]} ${x.fresh[1]}`, all[1], all[2]]);
    expect(store.factsFor(store.livePage(b.ws)!).stale).toBe(false);
    // Another name in the same place.
    profileOf(b.ws, l, { services: [one, [x.fresh[0], two[1]], three].map(service) });
    expect(lines(await html())).toEqual([all[0], `${x.fresh[0]} ${two[1]}`, all[2]]);
    // One less: it stays as it was until the page is changed, and the owner is told that the page is behind.
    profileOf(b.ws, l, { services: [two, three].map(service) });
    expect(lines(await html())).toEqual(all);
    await enter(b);
    expect((await call(b.email, "/api/site/page")).json.live.stale).toBe(true);
  });

  it("a change begins with every mark at its own service in today's list, and the designer hears what moved", async () => {
    const b = business(l), [one, two, three] = x.services;
    says(b.ws, "none");
    const p = await ready(b);
    profileOf(b.ws, l, { services: [three, two, x.fresh].map(service) });
    s.designer.push(async (t) => {
      const now = await t.use("read_file", { file: "body" });
      await t.use("write_file", { file: "body", content: now.replace(/<li>\{\{service\.gone\.name\}\} \{\{service\.gone\.price\}\}<\/li>/, "<li>{{service.3.name}} {{service.3.price}}</li>") });
    });
    const q = job.buildPage(b.ws, { from: p.id });
    expect(q.ask).toBe(translate(l, "sitePage.ask.facts"));
    await job.pageDone(q.id);
    const said = s.talks.at(-1)!.say;
    expect(said).toContain(`service 1 (${one[0]}) is not offered any more`);
    expect(said).toContain(`service 3 (${three[0]}) is now number 1`);
    expect(said).toContain(`new: service 3, ${x.fresh.join(" | ")}`);
    job.publishPage(b.ws, q.id);
    expect(lines((await call("", `/p/${b.slug}`)).text)).toEqual([x.fresh, two, three].map((v) => v.join(" ")));
  });

  it("a phone taken out of the profile takes the page down to the standard one, which says what is missing", async () => {
    const b = business(l);
    says(b.ws, "none");
    job.publishPage(b.ws, (await ready(b)).id);
    profileOf(b.ws, l, { phone: "" });
    expect((await call("", `/p/${b.slug}`)).text).toBe("THE STANDARD PAGE");
    const c = business(l, { phone: "" });
    says(c.ws, "none");
    expect(fails(() => job.buildPage(c.ws))).toBe("sitePage.err.contact");
  });
});

describe("what a visitor is served", () => {
  it("a locked page: no reach to us, to anybody's session or to the net, and pictures and letters anybody may read", async () => {
    const b = business("it");
    says(b.ws, "things");
    const p = await ready(b, [{ name: "bench" }]);
    store.judgePicture(p.id, "bench", true);
    job.publishPage(b.ws, p.id);
    const r = await call("", `/p/${b.slug}`), rules = r.headers.get("content-security-policy")!;
    expect(rules).toMatch(/^sandbox allow-scripts /);
    expect(rules).not.toMatch(/allow-same-origin|allow-forms/);
    expect(rules).toContain("connect-src 'none'");
    expect(rules).toContain(`img-src ${base} data: blob:`);
    expect(r.headers.get("content-security-policy-report-only")).toBeNull();
    const src = /<img src="(\/page-pictures\/[^"]+)"/.exec(r.text)![1], pic = await fetch(base + src);
    expect([pic.status, pic.headers.get("content-type"), pic.headers.get("access-control-allow-origin")]).toEqual([200, "image/webp", "*"]);
    // A machine reads in the file itself that it was made with AI.
    const xmp = (await sharp(Buffer.from(await pic.arrayBuffer())).metadata()).xmp?.toString() ?? "";
    expect(xmp).toContain("digitalsourcetype/trainedAlgorithmicMedia");
    // A shared link shows the page itself.
    const card = new RegExp(`property="og:image" content="[^"]*(/page-pictures/[a-f0-9]{32}\\.jpg)"`).exec(r.text)![1];
    expect((await fetch(base + card)).headers.get("content-type")).toBe("image/jpeg");
    for (const wrong of ["%2e%2e%2f%2e%2e%2fpackage.json", "x.webp", `${"0".repeat(32)}.webp`, `${"0".repeat(32)}.svg`]) expect((await fetch(`${base}/page-pictures/${wrong}`)).status).toBe(404);
  });

  it("a phone gets lighter pictures, still sharp and still marked as made with AI", async () => {
    const b = business("it"), big = await sharp({ create: { width: 2048, height: 1360, channels: 3, background: "#c9a27a", noise: { type: "gaussian", mean: 128, sigma: 30 } } }).png().toBuffer();
    says(b.ws, "things");
    setMaker(async () => ({ ok: true, png: big }));
    const p = await ready(b, [{ name: "bench" }]);
    store.judgePicture(p.id, "bench", true);
    job.publishPage(b.ws, p.id);
    const get = async (ua: string) => {
      const r = await fetch(`${base}/p/${b.slug}`, { headers: { "user-agent": ua } }), src = /<img src="([^"]+)"/.exec(await r.text())![1];
      const data = Buffer.from(await (await fetch(base + src)).arrayBuffer());
      return { vary: r.headers.get("vary"), src, bytes: data.length, ...(await sharp(data).metadata()) };
    };
    const phone = await get("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1"), computer = await get("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15");
    expect([computer.width, computer.height]).toEqual([2048, 1360]);
    expect([phone.width, phone.height]).toEqual([1626, 1080]);
    expect(phone.src).toBe(`${computer.src}?phone`);
    expect(phone.vary).toMatch(/User-Agent/i);
    expect(phone.bytes).toBeLessThan(computer.bytes * 0.7);
    expect(phone.xmp?.toString()).toContain("trainedAlgorithmicMedia");
    // It goes together with the picture.
    expect(files(b.ws).filter((f) => f.endsWith("-phone.webp"))).toHaveLength(1);
    for (const x of store.pagesOf(b.ws)) store.deletePage(x);
    expect(files(b.ws)).toEqual([]);
  });

  it("another language is the standard page's; the business's own address shows this one", async () => {
    const b = business("it");
    says(b.ws, "none");
    job.publishPage(b.ws, (await ready(b)).id);
    expect((await call("", `/p/${b.slug}?lang=en`)).text).toBe("THE STANDARD PAGE");
    expect((await call("", `/p/${b.slug}?lang=it`)).text).toContain(TEXT.it.line);
    db().prepare("UPDATE workspaces SET custom_domain = 'dora.example' WHERE id = ?").run(b.ws);
    const own = await at("dora.example", "/");
    expect(own.text).toContain(TEXT.it.line);
    expect(own.headers["content-security-policy"]).toContain("img-src http://dora.example ");
    // Someone else's page is not shown at this address, and a strange address never gets into the rules.
    const other = business("it");
    says(other.ws, "none");
    job.publishPage(other.ws, (await ready(other)).id);
    expect((await at("dora.example", `/p/${other.slug}`)).text).toBe("THE STANDARD PAGE");
    expect((await at("dora.example", "/site-examples/he/minimal")).text).toBe("THE STANDARD PAGE");
    expect((await at("evil.example;script-src *", `/p/${b.slug}`)).headers["content-security-policy"]).not.toContain("evil.example");
  });

  it("an Italian business's VAT number stands with the small links, as words; nobody else's does", async () => {
    const { factsOf } = await import("./modules/atelier/store");
    const of = (locale: "he" | "it", email: string, vat: string) => {
      const ws = createUserWithWorkspace(email, "Dana", "Zx9!kwpq-Lomt", "Marta Idraulica", locale, { verified: true }).workspaceId;
      db().prepare("UPDATE workspaces SET vat_id = ? WHERE id = ?").run(vat, ws);
      return assemble({ title: "", description: "", color: "", body: "<footer>{{links}}</footer>", css: "", js: "" }, factsOf(ws), [], { img: () => "" });
    };
    expect(of("it", "piva@example.com", "IT 01234567890")).toMatch(/<a data-small href="[^"]+">Privacy<\/a> <span data-small>P\.IVA 01234567890<\/span> <a data-small/);
    expect(of("it", "cf@example.com", "RSSMRA80A01H501U")).not.toMatch(/<span data-small>|RSSMRA/);
    expect(of("he", "hp@example.com", "515151515")).not.toMatch(/<span data-small>|515151515/);
  });

  it("nothing the owner or the designer wrote can break out of its place", () => {
    const facts = { ...store.factsOf(business("it").ws), name: '</script><script>alert(1)</script>"', hours: "<b>9-13</b>" };
    const html = assemble({ title: "{{name}}", description: "{{hours}}", color: "", css: 'h1::after{content:"{{name}}"}', body: "<h1>{{name}}</h1><p>{{hours}}</p>", js: 'const a = "</script>";' }, facts, [], { img: () => "" });
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("<p>&lt;b&gt;9-13&lt;/b&gt;</p>");
    expect(html.match(/<\/script>/g)).toHaveLength(2);
    expect(headOf({ title: "{{name}} | {{hours}}", description: "", color: "", css: "", body: "", js: "" }, { ...facts, name: "Dora", hours: "9-13" }, [])).toEqual({ title: "Dora | 9-13", description: "" });
  });

  it("a number without WhatsApp becomes a mail or a call, never a dead link", () => {
    const f = { locale: "it" as const, email: "", phone: "351 555 0143" };
    expect(waHref(f, "ciao")).toBe("https://wa.me/393515550143?text=ciao");
    expect(waHref({ ...f, phone: "011 555 0143", email: "a@b.it" }, "ciao a te")).toBe("mailto:a%40b.it?body=ciao%20a%20te");
    expect(waHref({ ...f, phone: "011 555 0143" }, "ciao")).toMatch(/^tel:\+?39?0115550143$/);
    expect(waHref({ ...f, phone: "" }, "ciao")).toBe("");
  });
});

describe("the way to the business", () => {
  const f = { ...{ name: "Dora", hours: "", area: "Torino", services: [], faq: [], book: "", chat: "", links: [] }, locale: "it" as const, email: "a@b.it", phone: "351 555 0143", address: "Via Po 8, Torino" };
  const shows = (more: object, body: string) => /<body>\n([\s\S]*?)\n<script>/.exec(assemble({ title: "", description: "", color: "", css: "", js: "", body }, { ...f, ...more }, [], { img: () => "" }))![1];

  it("every link carries the mark of what it opens: WhatsApp's own, an envelope or a handset", () => {
    const link = '<a href="{{wa:ciao}}">{{whatsapp}} Scrivimi</a>';
    const [wa, mail, tel] = [{}, { phone: "011 555 0143" }, { phone: "011 555 0143", email: "" }].map((x) => shows(x, link));
    expect(wa).toMatch(/^<a href="https:\/\/wa\.me\/393515550143\?text=ciao"><svg data-wa viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17\.472/);
    expect(mail).toMatch(/^<a href="mailto:[^>]*><svg data-wa [^>]*><path d="M3 5h18/);
    expect(tel).toMatch(/^<a href="tel:[^>]*><svg data-wa [^>]*><path d="M6\.62/);
    expect(readPage({ title: "{{name}}", description: "", color: "", css: "", js: "", body: link }, f, [], null).faults.filter((x) => /whatsapp/i.test(x.what))).toEqual([]);
  });

  it("the address opens the visitor's own map app, and no map of anybody's stands in the page", () => {
    expect(shows({}, '<a href="{{map}}">{{address}}</a>')).toBe('<a href="https://www.google.com/maps/search/?api=1&amp;query=Via%20Po%208%2C%20Torino">Via Po 8, Torino</a>');
    expect(mapHref({ address: "", area: "Torino" })).toMatch(/query=Torino$/);
    expect(mapHref({ address: " ", area: "" })).toBe("");
  });
});

describe("who may do what", () => {
  it("only the owner speaks in the owner's name, and nobody reaches another business's page", async () => {
    const b = business("it"), other = business("it");
    says(b.ws, "none");
    const p = await ready(b);
    await enter(other);
    expect((await call(other.email, `/api/site/page/${p.id}/preview`)).status).toBe(404);
    expect((await call(other.email, "/api/site/page/publish", "POST", { id: p.id })).status).toBe(404);
    expect((await call(other.email, "/api/site/page/change", "POST", { id: p.id, ask: "x" })).status).toBe(404);
    await call(other.email, "/api/site/page/pictures", "POST", { id: p.id, name: "me-1", approved: true });
    expect((await call("", "/api/site/page")).status).toBe(401);
    await enter(b);
    db().prepare("UPDATE members SET role = 'member' WHERE workspace_id = ?").run(b.ws);
    // Someone of the staff sees it, and decides nothing.
    expect((await call(b.email, "/api/site/page")).json.page.id).toBe(p.id);
    for (const [url, method, sent] of [["/build", "POST"], ["/choice", "PUT", { choice: "me" }], ["/publish", "POST", { id: p.id }], ["/change", "POST", { id: p.id, ask: "x" }], ["/pictures", "POST", { id: p.id, name: "x", approved: true }], ["/live", "DELETE"]] as const) expect((await call(b.email, `/api/site/page${url}`, method, sent)).status).toBe(403);
  });
});

describe("the rest of the house", () => {
  it("the team knows which page is online: the standard one is not rewritten in its place, and a change goes to the designer", async () => {
    const b = business("he");
    says(b.ws, "none");
    const p = await ready(b);
    const tool = (name: string) => interviewTools(b.ws).find((t) => t.name === name) as unknown as Tool;
    expect(tool("change_site_page")).toBeTruthy();
    job.publishPage(b.ws, p.id);
    expect(await tool("rewrite_site_page").run({})).toMatch(/^Nothing was changed/);
    s.designer.push(body("he", [], "<p>גם בשישי.</p>"));
    expect(await tool("change_site_page").run({ ask: "גם בשישי" })).toContain("Nothing online has changed yet");
    const q = store.pagesOf(b.ws)[0];
    expect(await tool("change_site_page").run({ ask: "ועוד" })).toContain(translate("he", "sitePage.err.busy"));
    await job.pageDone(q.id);
    expect(q.ask).toBe("גם בשישי");
  });

  it("switched off and on again, this page comes back at once: it had its own check", async () => {
    const b = business("he");
    says(b.ws, "none");
    job.publishPage(b.ws, (await ready(b)).id);
    saveSiteSettings(b.ws, { enabled: false });
    expect((await call("", `/p/${b.slug}`)).text).toBe("THE STANDARD PAGE");
    expect(publishSite(b.ws).live).toBe(true);
    expect((await call("", `/p/${b.slug}`)).text).toContain(TEXT.he.line);
    await enter(b);
    expect((await call(b.email, "/api/site/check")).json.designed).toBe(false);
  });

  it("an account that is deleted leaves no picture behind", async () => {
    const b = business("it");
    await gives(b.ws, "me");
    says(b.ws, "me");
    await ready(b, [{ name: "dora", from: ["me-1"] }]);
    expect(files(b.ws).length).toBeGreaterThan(1);
    deleteWorkspace(b.ws, b.user);
    for (const kept of ["pages", "media", "visual"]) expect(fs.existsSync(path.join(ENV.dataDir, kept, b.ws))).toBe(false);
    for (const t of ["site_pages", "site_page_pictures", "site_photos"]) expect(db().prepare(`SELECT count(*) AS n FROM ${t} WHERE workspace_id = ?`).get(b.ws)).toEqual({ n: 0 });
  });
});

describe.each(["he", "it"] as const)("reading the page before it is opened (%s)", (l) => {
  const x = TEXT[l];
  const read = (o: { body?: string; css?: string; js?: string } = {}, pictures: Parameters<typeof readPage>[2] = []) => {
    const b = business(l);
    return readPage({ title: "{{name}}", description: x.line, color: "", css: "", js: "", ...o, body: o.body ?? page(l) }, store.factsOf(b.ws), pictures, store.toldOf(b.ws)).faults.map((f) => `${f.level}: ${f.what}`);
  };
  const made = { name: "bench", w: 10, h: 10, mime: "image/webp", origin: "drawn" as const, about: "" };

  it("a page that keeps to the facts has nothing to correct", () => expect(read()).toEqual([]));
  it("what cannot work in a locked page", () => {
    expect(read({ js: 'fetch("/x")' })[0]).toMatch(/^stop: a network request/);
    expect(read({ js: 'localStorage.setItem("a", "b")' })[0]).toMatch(/^stop: storage or cookies/);
    expect(read({ js: 'const words = TEXT.split(/(?<=[.!?]) /);' })).toEqual([expect.stringMatching(/^stop: a lookbehind in a regular expression/)]);
    expect(read({ js: 'const year = /(?<year>\\d{4})/.exec(TEXT);' })).toEqual([]);
    expect(read({ css: '@import url("https://fonts.example.com/x.css")' })).toEqual([expect.stringMatching(/^stop: a <link> or @import/), expect.stringMatching(/^stop: an outside address/)]);
    expect(read({ body: page(l, [], '<button onclick="x()">x</button>') })[0]).toMatch(/^stop: an inline handler/);
  });
  it("a mark that leads nowhere, and a picture that is not there", () => {
    expect(read({ body: page(l, [], "<p>{{service.9.price}}</p>") })).toEqual(["stop: {{service.9.price}} leads nowhere"]);
    expect(read({ js: 'kit.photo("door")' })).toEqual(['stop: there is no picture called "door"']);
  });
  it("a fact typed by hand, and one nobody gave", () => {
    expect(read({ body: page(l, [], `<p>${x.services[1][1]}</p>`) })).toEqual([expect.stringMatching(/^fix: a price is typed/)]);
    expect(read({ body: page(l, [], `<p>${x.phone}</p>`) })).toEqual([expect.stringMatching(/^fix: the phone number is typed/)]);
    expect(read({ body: page(l, [], `<p>${l === "he" ? "רק 999 ₪" : "Solo 999 €"}</p>`) }).some((f) => f.includes("999") && f.includes("never told us"))).toBe(true);
  });
  it("a picture made with AI is on the page only with the words that say so", () => {
    expect(read({ body: page(l, ["bench"]) }, [made])).toEqual([]);
    expect(read({ body: page(l, ["bench"]).replace("{{ai}}", "") }, [made])).toEqual([expect.stringMatching(/^stop: \{\{ai\}\} must stand once/)]);
    // It is a sentence, and another one when only some of them were: "except my photo: some of the pictures…" says nothing.
    expect(read({ body: page(l, ["bench"]).replace("{{ai}}", `<small>${l === "he" ? "חוץ מהתמונה שלי:" : "Tranne la mia foto:"} {{ai}}</small>`) }, [made])).toEqual([expect.stringMatching(/^fix: \{\{ai\}\} is a whole sentence/)]);
    expect(read({ body: page(l, ["bench"]).replace("{{ai}}", "<small>{{ai}} · {{area}}</small>") }, [made])).toEqual([]);
    // The owner's own photo needs none.
    expect(read({ body: page(l, ["bench"]).replace("{{ai}}", "") }, [{ ...made, origin: "owner" }])).toEqual([]);
  });
  it("titles that stand on every site", () => {
    expect(read({ body: page(l, [], `<h2>${l === "he" ? "השירותים שלנו" : "I nostri servizi"}</h2>`) })).toEqual([expect.stringMatching(/^fix: .* is on every site/)]);
  });
});

describe.each(["he", "it"] as const)("the team knows the site our designer builds (%s)", (l) => {
  const T = (k: string, vars?: Record<string, string | number>) => translate(l, k as never, vars);
  const toolsOf = (ws: string) => interviewTools(ws) as unknown as Tool[];
  const use = (ws: string, name: string, input: object = {}) => {
    const t = [...toolsOf(ws), ...(nudgeTools(ws) as unknown as Tool[])].find((x) => x.name === name);
    if (!t) throw new Error(`no tool ${name}`);
    return t.run(t.schema.parse(input));
  };
  const names = (ws: string) => toolsOf(ws).map((t) => t.name).filter((x) => /site_p/.test(x) && x !== "rewrite_site_page");
  const team = (l: L, profile: object = {}) => {
    const b = business(l, profile);
    installTeam(b.ws);
    const who = (key: string) => getAgent(b.ws, (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(b.ws, key) as { id: string }).id)!;
    return { ...b, who, lead: () => sitePrompt(b.ws, who("ceo"), { starts: true }) };
  };
  const pays = (ws: string) => db().prepare("UPDATE workspaces SET plan = 'pro', trial_ends_at = NULL WHERE id = ?").run(ws);
  const was = { ...ENV }, sent: { to: string; text: string }[] = [];
  /** Their phone, verified for this business, and a WhatsApp service that takes what it is given. */
  const phone = (ws: string) => {
    const no = `+9725${String(10_000_000 + n).slice(-8)}`;
    db().prepare("UPDATE workspaces SET owner_whatsapp = ? WHERE id = ?").run(no, ws);
    db().prepare("INSERT INTO owner_phone_verified (phone, workspace_id, at) VALUES (?,?,1)").run(no, ws);
    return no;
  };
  const line = (on: { wa?: boolean; mail?: boolean }) => {
    Object.assign(ENV, on.wa ? { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+14155238886" } : {}, on.mail ? { resendApiKey: "r", mailFrom: "team@visit.test" } : {});
    const real = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, o) => {
      if (!/twilio|resend/.test(String(url))) return real(url, o);
      if (/twilio/.test(String(url))) sent.push({ to: new URLSearchParams(String(o!.body)).get("To")!, text: new URLSearchParams(String(o!.body)).get("Body")! });
      return new Response(JSON.stringify({ sid: "SM1" }), { status: 201 });
    });
  };
  const kept = (ws: string) => db().prepare("SELECT m.role, m.author, m.content FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE c.workspace_id = ? AND c.channel = 'owner_whatsapp' ORDER BY m.id").all(ws) as { role: string; author: string | null; content: string }[];
  beforeEach(() => void (sent.length = 0));
  afterEach(() => {
    Object.assign(ENV, was);
    vi.restoreAllMocks();
    delete process.env.SITE_OWN_USD;
  });

  it("says where it stands, at every step, and has only the tools that step allows", async () => {
    const b = team(l), screen = T("nav.site");
    let text = await b.lead();
    for (const x of ["it can begin now", "part of their plan, at no extra price, the pictures made for it too: one new site in any 30 days, and after it 5 changes to it in that time", screen, "/site", "build_site_page", "story, praise, different, detail", "none so far", "ai_pictures", "app builder"]) expect(text).toContain(x);
    expect(text).not.toContain("without a phone");
    expect(text.includes("finished examples of the kinds")).toBe(l === "he");
    expect(names(b.ws)).toEqual(["build_site_page", "add_site_photos"]);
    await gives(b.ws, "work", "work");
    says(b.ws, "things");
    text = await b.lead();
    expect(text).toContain("2 so far");
    // Answered on the screen: nobody asks again.
    expect(text).not.toContain("ai_pictures");
    expect(text).toContain("they have answered already (only of things and places, none of the owner); do not ask again");
    // While it is being made nobody starts another.
    let during: string[] = [], then = "", late = "", page = "";
    s.designer.push(async (t) => {
      during = names(b.ws);
      then = await b.lead();
      // What comes now comes too late for this one: said so, and no question is asked for it.
      page = interviewPrompt(b.ws);
      const [id] = (await keepOwnerPhotoIds(b.ws, [{ mime: "image/jpeg", base64: (await photo(1280, 960)).toString("base64") }])).ids;
      late = await use(b.ws, "add_site_photos", { photos: [{ id, kind: "work" }] });
      store.removePhoto(b.ws, id);
      await builds(l, [{ name: "bench" }])(t);
    }, rests);
    const p = job.buildPage(b.ws);
    await job.pageDone(p.id);
    expect(during).toEqual(["add_site_photos"]);
    expect(then).toMatch(/It is being built right now, for 1 minutes[\s\S]*meanwhile comes in with a change, once it is ready/);
    expect(late).toMatch(/^Added: 1\..*was begun without what is new here/);
    expect(page).toBe("");
    // Ready: theirs to look at, with the pictures that wait for their yes.
    text = await b.lead();
    for (const x of ["ready and waits", "1 still wait", PLAN.idea, "You cannot do that for them (publish_business_page is only for the standard page)", "change_site_page", "it goes into their next change", `the next one can begin from ${fmtDay(l, p.created + 30 * 86_400_000)}, at no extra price`]) expect(text).toContain(x);
    expect(interviewPrompt(b.ws)).toBe("");
    expect(names(b.ws)).toEqual(["build_site_page", "add_site_photos", "change_site_page"]);
    for (const x of job.toApprove(store.getPage(b.ws, p.id)!)) store.judgePicture(p.id, x.name, true, "");
    job.publishPage(b.ws, p.id);
    text = await b.lead();
    for (const x of [`/p/${b.slug}`, "It is online", PLAN.idea, "no extra price; 5 can still be asked for"]) expect(text).toContain(x);
    // All of them asked for: nobody promises another.
    for (let i = 0; i < 5; i++) db().prepare("INSERT INTO site_pages (id, workspace_id, version, status, ask, created_at, updated_at) VALUES (?,?,?,'gone','x',?,?)").run(`asked-${i}-${b.ws}`, b.ws, 50 + i, Date.now(), Date.now());
    expect(await b.lead()).toContain(`For now no change can begin; say why as it is: "${T("sitePage.err.changes", { n: 5 })}" What does not work`);
    db().prepare("DELETE FROM site_pages WHERE workspace_id = ? AND version >= 50").run(b.ws);
    saveSiteSettings(b.ws, { enabled: false });
    expect(await b.lead()).toContain("switched off now");
  });

  it("whoever does not pay yet: said plainly, and nobody can start it", async () => {
    process.env.SITE_WORKSHOP = "paying";
    const b = team(l);
    expect(await b.lead()).toMatch(/for businesses on a paid plan[\s\S]*\/plan \(a month: Starter (₪169|€39), Pro (₪399|€89), Business (₪949|€199), [\s\S]*arrange it; [^)]*buy the finished site as files, once, for (₪1,490|€390), and go on without a plan\)\. Never say that it has begun, or that it is free/);
    expect((await b.lead()).includes("finished examples")).toBe(l === "he");
    expect(names(b.ws)).toEqual([]);
    expect(noneYet(b.ws)).toBe(false);
    pays(b.ws);
    expect(await b.lead()).toContain("it can begin now");
    expect(names(b.ws)).toContain("build_site_page");
  });

  it("no phone and no mail, money that is gone, tries that did not come out: each said as it is", async () => {
    const b = team(l, { phone: "", email: "" });
    expect(await b.lead()).toContain("cannot begin without a phone or an e-mail");
    expect(await use(b.ws, "build_site_page", { ai_pictures: "none" })).toContain("update_business_info");
    profileOf(b.ws, l);
    db().prepare("INSERT INTO site_pages (id, workspace_id, version, status, created_at, updated_at) VALUES (?,?,1,'old',?,?)").run(`was-${b.ws}`, b.ws, Date.now(), Date.now());
    expect(await b.lead()).toContain(T("sitePage.err.builds"));
    expect(await use(b.ws, "build_site_page")).toBe(`Not started: ${T("sitePage.err.builds")}`);
    db().prepare("DELETE FROM site_pages WHERE workspace_id = ?").run(b.ws);
    for (let i = 0; i < 3; i++) {
      s.designer.push(async () => Promise.reject(new Error("the line fell")));
      await job.pageDone(job.buildPage(b.ws).id);
    }
    expect(await b.lead()).toContain("promise no day");
    expect(await use(b.ws, "build_site_page")).toBe(`Not started: ${T("sitePage.err.fell")}`);
  });

  it("starts it after a yes: with the kind they chose, and with an answer about pictures that is theirs", async () => {
    const b = team(l);
    // Nobody answers for them whether pictures may be made with AI; new ones of themselves they allow only on the screen.
    // What they wrote on the screen stays, and what they say here is added to it: once, however often it is tried.
    store.keepWords(b.ws, "A.");
    expect(await use(b.ws, "build_site_page", { look: "minimal", far: 2, wants: " B. " })).toMatch(/^Not started yet: .*ai_pictures: things.*only they can allow it, signed in/);
    expect(store.pagesOf(b.ws)).toEqual([]);
    expect(store.wishOf(b.ws)).toEqual({ look: "minimal", far: 2 });
    expect(await b.lead()).toContain('in their own words (wants), and this they have asked for already: "A.\nB."');
    s.designer.push(builds(l), rests);
    expect(await use(b.ws, "build_site_page", { wants: "B.", ai_pictures: "none" })).toMatch(/^The designer started, with no photos of theirs; pictures made with AI: none\. What they send or allow from now on comes in only with a change, once it is ready: do not ask them for more now\. It takes about 45 minutes\..*Nothing online has changed yet\.$/);
    expect([store.aiChoice(b.ws), store.pagesOf(b.ws)[0].wish]).toEqual(["none", { look: "minimal", far: 2 }]);
    await job.pageDone(store.pagesOf(b.ws)[0].id);
    expect(s.talks[0].say).toContain('WHAT THE OWNER ASKS FOR, IN THEIR OWN WORDS:\n"A.\nB."');
    // They have one now: another in its place only when they ask for exactly that, and then it counts as one.
    expect(await use(b.ws, "build_site_page")).toMatch(/^Not started: they have a site already\. For a change to it use change_site_page/);
    expect(await use(b.ws, "build_site_page", { instead: true, look: "designer" })).toBe(`Not started: ${T("sitePage.err.builds")}`);
    expect(store.wishOf(b.ws)).toEqual({ look: "", far: 2 });
    expect(store.pagesOf(b.ws)).toHaveLength(1);
  });

  it("an answer they gave on the screen is not changed in a talk", async () => {
    const b = team(l);
    await gives(b.ws, "me");
    says(b.ws, "me");
    s.designer.push(builds(l), rests);
    expect(await use(b.ws, "build_site_page", { ai_pictures: "none" })).toMatch(/^The designer started/);
    expect(store.aiChoice(b.ws)).toBe("me");
    await job.pageDone(store.pagesOf(b.ws)[0].id);
  });

  it("photos they send in the talk go to the site: only theirs, and none that is too small", async () => {
    const b = team(l);
    const { ids, note } = await keepOwnerPhotoIds(b.ws, await Promise.all(Array.from({ length: 12 }, async (_x, i) => ({ mime: "image/jpeg", base64: (await photo(i ? 1280 : 300, i ? 960 : 300)).toString("base64") }))));
    expect(ids).toHaveLength(10);
    expect(note).toContain("The last 2 were not kept: ask for them again");
    const notTheirs = await upload(b.ws);
    const said = await use(b.ws, "add_site_photos", { photos: [{ id: `media:${ids[0]}`, kind: "work" }, { id: `media:${ids[1]}`, kind: "work", about: " x " }, { id: ids[2], kind: "product", about: TEXT[l].services[0][0] }, { id: `media:${notTheirs}`, kind: "place" }] });
    expect(said).toContain("Added: 2.");
    expect(said).toContain(`media:${ids[0]}: ${T("sitePage.err.small")}`);
    expect(said).toContain(`media:${notTheirs}: not a photo the owner sent`);
    expect(said).toContain("The site has now: work 1, product 1.");
    expect(store.photosOf(b.ws).map((p) => [p.id, p.kind, p.about])).toEqual([[ids[1], "work", "x"], [ids[2], "product", TEXT[l].services[0][0]]]);
    expect(await use(b.ws, "add_site_photos", { photos: [{ id: "media:nothing", kind: "work" }] })).toMatch(/^Nothing was added\./);
  });

  it("who hears of it: the CEO and the designer can start it for the owner, the others know where it is made, nobody else hears a word", async () => {
    const b = team(l), lead = b.who("ceo").name.split(" · ")[0];
    const turn = async (key: string, o: object = {}) => {
      s.talks.length = 0;
      await runAgentTurn({ agent: b.who(key), channel: "web", history: [], userText: "x", byOwner: true, ...o } as never);
      const { system, tools } = s.talks[0];
      return { system, can: tools.includes("build_site_page") };
    };
    for (const key of ["ceo", "designer"]) {
      const { system, can } = await turn(key);
      expect([key, can, system.includes("start it with build_site_page")]).toEqual([key, true, true]);
    }
    for (const key of ["copywriter", "seo"]) {
      const { system, can } = await turn(key);
      expect([key, can, system.includes("Never offer to make a website or its code"), system.includes(`or to ${lead}, who can start it`)]).toEqual([key, false, true, true]);
    }
    // Asked by a colleague, in a routine, or with her design permission taken away, the designer starts nothing.
    for (const o of [{ depth: 1, byOwner: false }, { channel: "routine", byOwner: false }]) expect((await turn("designer", o)).can).toBe(false);
    db().prepare("UPDATE agents SET denied_tools = '[\"design\"]' WHERE id = ?").run(b.who("designer").id);
    const { system, can } = await turn("designer");
    expect([can, system.includes("start it with build_site_page"), system.includes("Never offer to make a website")]).toEqual([false, false, true]);
    for (const [key, o] of [["analyst", {}], ["ceo", { channel: "widget", byOwner: false, conversationId: "c" }]] as const) expect((await turn(key, o)).system).not.toContain("from an empty file");
    delete process.env.SITE_WORKSHOP;
    for (const key of ["ceo", "designer", "copywriter"]) expect((await turn(key)).system).not.toContain("from an empty file");
  });

  it("the page tool does not put the standard page up in place of the site that waits for them", async () => {
    const b = team(l);
    says(b.ws, "none");
    const p = await ready(b);
    expect(await use(b.ws, "publish_business_page", { live: true })).toMatch(/^Nothing was changed\. .*waits for their own look/);
    expect(getSiteSettings(b.ws).enabled).toBe(false);
    job.publishPage(b.ws, p.id);
    await use(b.ws, "publish_business_page", { live: false });
    expect(await use(b.ws, "publish_business_page", { live: true })).toContain(`/p/${b.slug}`);
  });

  it("the four answers of the page interview lead to the new site, where one can begin", async () => {
    const b = team(l), save = (question: string) => use(b.ws, "save_page_answer", { question, answer: "x y z" });
    expect(interviewPrompt(b.ws)).toContain("offer the website our designer builds");
    for (const q of ["story", "praise", "different"]) await save(q);
    expect(await save("detail")).toContain("build_site_page");
    says(b.ws, "none");
    await ready(b);
    expect(await save("detail")).toContain("only with a change");
    delete process.env.SITE_WORKSHOP;
    expect(await save("detail")).toContain("offer to rewrite the page from them");
  });

  it("the owner hears how it ended, on WhatsApp, and a short answer finds its way", async () => {
    const b = team(l), no = phone(b.ws), vars = { business: TEXT[l].name, link: `${ENV.publicUrl ?? ""}/site` };
    line({ wa: true, mail: true });
    await enter(b);
    says(b.ws, "none");
    const letters = sentMail.length;
    s.designer.push(async (t) => {
      expect((await call(b.email, "/api/site/page")).json.tell).toBe("wa");
      await builds(l)(t);
    }, rests);
    const p = job.buildPage(b.ws);
    await job.pageDone(p.id);
    expect(sent).toEqual([{ to: `whatsapp:${no}`, text: expect.stringContaining(`${T("sitePage.tell.ready", vars)}\n${T("sitePage.tell.reply")}`) }]);
    // Kept in their conversation as the team's own words: what they answer is acted on, and not held back as somebody else's.
    expect(kept(b.ws).map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(kept(b.ws).every((m) => m.author !== OUTSIDE_NOTICE)).toBe(true);
    s.designer.push(body(l, [], "<p>x</p>"));
    await job.pageDone(job.buildPage(b.ws, { from: p.id, ask: "x" }).id);
    expect(sent.at(-1)!.text).toContain(T("sitePage.tell.changed", vars));
    s.designer.push(async (t) => void (await t.use("write_file", { file: "body", content: "<main>nothing</main>" })), rests, rests, rests);
    s.faults.push(...Array.from({ length: 9 }, () => [{ level: "stop" as const, what: "x" }]));
    await job.pageDone(job.buildPage(b.ws, { from: store.pagesOf(b.ws)[0].id, ask: "y" }).id);
    expect(sent.at(-1)!.text).toContain(T("sitePage.tell.failedChange", vars));
    expect(sent.at(-1)!.text).not.toContain(T("sitePage.tell.reply"));
    expect(sentMail.length).toBe(letters);
    // What the list on the home screen says names the screen as the menu does.
    const lines = (db().prepare("SELECT summary FROM activity WHERE workspace_id = ? AND kind = 'site'").all(b.ws) as { summary: string }[]).map((x) => x.summary);
    expect(lines).toHaveLength(3);
    for (const x of lines) expect(x).toContain(`"${T("nav.site")}"`);
  });

  it("without WhatsApp they hear by mail, and where neither is set up the work is done all the same", async () => {
    const b = team(l), quiet = team(l);
    says(quiet.ws, "none");
    expect((await ready(quiet)).status).toBe("ready");
    // A number somebody typed in and never proved to be theirs gets nothing.
    db().prepare("UPDATE workspaces SET owner_whatsapp = '+972500000009' WHERE id = ?").run(b.ws);
    line({ wa: true, mail: true });
    says(b.ws, "none");
    s.designer.push(async () => Promise.reject(new Error("the line fell")));
    await job.pageDone(job.buildPage(b.ws).id);
    expect(sent).toEqual([]);
    expect(sentMail.at(-1)).toMatchObject({ to: b.email, subject: T("sitePage.tell.subject", { business: TEXT[l].name }), text: T("sitePage.tell.failed", { business: TEXT[l].name, link: `${ENV.publicUrl ?? ""}/site` }) });
    process.env.SITE_WORKSHOP = "paying";
    await enter(b);
    expect((await call(b.email, "/api/site/page")).json).toMatchObject({ locked: true, tell: "mail" });
  });

  it("a site of the free month is online for that month, and after it with a plan; its owner knows it all along, and nothing is lost", async () => {
    process.env.SITE_WORKSHOP = "paying";
    process.env.SITE_TRIAL_USD = "6";
    const b = team(l), day = 864e5, noon = Date.parse("2026-12-24T10:00:00Z"), until = noon + 20 * day, month = { date: fmtDay(l, until) };
    const card = async () => (await call(b.email, "/api/site/page")).json, seen = async () => ((await call("", `/p/${b.slug}`)).text.includes(TEXT[l].line) ? "theirs" : "standard");
    const set = (plan: string) => db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = ?, trial_full = 1 WHERE id = ?").run(plan, until, b.ws);
    const clock = (t: number) => void vi.setSystemTime(t);
    phone(b.ws);
    line({ wa: true });
    setOwnerNeeds(b.ws, ["customers"]);
    for (const k of ["needs", "profile", "customers"]) markNudge(b.ws, k);
    says(b.ws, "none");
    vi.useFakeTimers({ now: new Date(noon), toFake: ["Date"] });
    try {
      set("free");
      await enter(b);
      // Before anything is built: on the screen, in the offer and in the talk.
      expect((await card()).month).toEqual({ until, over: false });
      expect(await nextNudge(b.ws)).toMatchObject({ key: "siteNew", says: "siteMonth" });
      expect(await b.lead()).toContain(`That trial ends on ${month.date}`);
      const p = await ready(b);
      job.publishPage(b.ws, p.id);
      expect([await seen(), (await card()).month, store.getPage(b.ws, p.id)!.trial]).toEqual(["theirs", { until, over: false }, 1]);
      expect(await b.lead()).toMatch(new RegExp(`It is online: .*which ends on ${month.date.replace(/\./g, "\\.")}\\. After that day it stays online only when they are on a plan`, "s"));
      // Some days before it ends they hear it, once, and not in the night.
      const told = () => sent.map((x) => x.text), heard = (key: "monthEnds" | "monthOver") => told().filter((x) => x.includes(T(`sitePage.tell.${key}`, { business: TEXT[l].name, link: `${ENV.publicUrl ?? ""}/plan`, ...month })));
      sent.length = 0;
      await dueTrialPages();
      expect(told()).toEqual([]);
      clock(until - 4 * day + 12 * 36e5);
      await dueTrialPages();
      expect(told()).toEqual([]);
      clock(until - 4 * day);
      await dueTrialPages();
      await dueTrialPages();
      expect([told().length, heard("monthEnds").length]).toEqual([1, 1]);
      // The month is over: the standard page takes its place, this one is kept, and they hear that too.
      clock(until + 60e3);
      expect([await seen(), (await card()).month, (await card()).live.id]).toEqual(["standard", { until, over: true }, p.id]);
      await dueTrialPages();
      await dueTrialPages();
      expect([told().length, heard("monthOver").length]).toEqual([2, 1]);
      expect(await b.lead()).toMatch(/visitors see the standard page now, and the site is kept as it is.*It is back online by itself the moment they are on a plan: .*\/plan/s);
      expect(fails(() => job.publishPage(b.ws, p.id))).toBe("sitePage.monthOver");
      // On a plan it is back, untouched, and from then on it is theirs like every customer's.
      set("starter");
      expect([await seen(), (await card()).month]).toEqual(["theirs", null]);
      await dueTrialPages();
      set("free");
      expect([await seen(), (await card()).month, store.getPage(b.ws, p.id)!.trial]).toEqual(["theirs", null, 0]);
      await dueTrialPages();
      expect(told()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
      delete process.env.SITE_TRIAL_USD;
    }
  });

  it("Maya offers it once, only when it could begin today; their yes is answered, not held back", async () => {
    const b = team(l), at = Date.parse("2026-12-24T10:00:00Z");
    phone(b.ws);
    line({ wa: true });
    setOwnerNeeds(b.ws, ["customers"]);
    for (const k of ["needs", "profile", "customers"]) markNudge(b.ws, k);
    expect((await nextNudge(b.ws))?.key).toBe("siteNew");
    process.env.SITE_WORKSHOP = "paying";
    expect((await nextNudge(b.ws))?.key).toBe("site");
    process.env.SITE_WORKSHOP = "1";
    // Sent in the business's daytime, a few days after the last one.
    db().prepare("UPDATE owner_nudges SET sent_at = ? WHERE workspace_id = ?").run(at - 9 * 864e5, b.ws);
    db().prepare("UPDATE workspaces SET morning_brief = 1, created_at = ? WHERE id = ?").run(at - 1 * 864e5, b.ws);
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, created_at, updated_at) VALUES (?,?,'web',?,?)").run(`own-${b.ws}`, b.ws, at, at);
    db().prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,'user','\"x\"',?)").run(`own-${b.ws}`, at - 864e5);
    vi.useFakeTimers({ now: new Date(at), toFake: ["Date"] });
    try {
      await dueNudges();
    } finally {
      vi.useRealTimers();
    }
    const mine = sent.filter((x) => x.text.includes(T("nudge.siteNew", { name: "Dana", link: `${ENV.publicUrl ?? ""}/site` }).split("\n")[0]));
    expect(mine).toHaveLength(1);
    expect(kept(b.ws).map((m) => [m.role, m.author === OUTSIDE_NOTICE])).toEqual([["user", false], ["assistant", false]]);
    expect((await nextNudge(b.ws))?.key).toBe("site");
    // While theirs is being made, or waits for them, the standard page is not offered.
    says(b.ws, "none");
    await ready(b);
    expect(await nextNudge(b.ws)).toBeNull();
  });
});
