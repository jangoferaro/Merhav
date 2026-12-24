import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server } from "node:http";
import type { BrowserReport } from "./modules/siteBrowser";

const s = vi.hoisted(() => ({ asked: [] as { feature: string; prompt: string; images?: unknown[] }[], look: { broken: [] as string[], own: true, change: "" }, down: false }));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { feature: string; prompt: string; images?: unknown[] }) => {
    s.asked.push(o);
    if (s.down) throw new Error("down");
    if (o.feature === "site:look") return s.look;
    if (o.feature === "site:design") return { why: "w", layout: "letter", field: "ink", shape: "sharp", next: "reasons", hello: "שלום", message: "לגבי {service}", question: "", answer: "" };
    throw new Error(`not expected: ${o.feature}`);
  }),
}));
const { openDb, setDb, db, now } = await import("./db");
setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createUserWithWorkspace } = await import("./auth");
const site = await import("./modules/site");
const { saveBrandKit } = await import("./modules/brandkit");
const check = await import("./modules/siteInspect");
const { ProfileSchema } = await import("../shared/profile");
const { SiteContentSchema } = await import("../shared/site");

/** What the browser part answers: the tests of the browser itself are in siteBrowser.test.ts. */
const clean: BrowserReport = { faults: [], controls: 20, messages: 6, pages: 0, outside: [], shots: [] };
const browser = { report: clean as BrowserReport | Error, opened: [] as { url: string; headers: Record<string, string>; shots: boolean }[], during: null as null | ((url: string, headers: Record<string, string>) => void | Promise<void>) };
check.setInspector(async (url, want, opts) => {
  browser.opened.push({ url, headers: want.headers ?? {}, shots: !!opts?.shots });
  await browser.during?.(url, want.headers ?? {});
  if (browser.report instanceof Error) throw browser.report;
  return browser.report;
});

const design = { layout: "sign" as const, field: "primary" as const, shape: "soft" as const, next: "story" as const, hello: "", message: "", question: "", answer: "", why: "chosen" };
const TEXT = {
  he: { name: "פרווה על גלגלים", phone: "052-555-0143", e164: "+972525550143", landline: "03-555-1234", headline: "מספרה לכלבים שמגיעה עד הבית", sub: "רחצה ותספורת ברכב שחונה ליד הדלת.", hours: "ראשון עד חמישי, 9:00 עד 18:00", service: { name: "תספורת", price: "180 ₪" }, sum: "180 ש\"ח", wrong: "99 ₪", stale: "לפני שבועיים" },
  it: { name: "La Sfoglia di Ines", phone: "351 555 0143", e164: "+393515550143", landline: "051 555 1234", headline: "La pasta fresca del sabato, fatta a mano", sub: "Tortellini e tagliatelle da ritirare a Savena.", hours: "sabato dalle 9 alle 13", service: { name: "Tortellini", price: "€ 1.200" }, sum: "1200 euro", wrong: "99 €", stale: "due settimane fa" },
};
const content = (x: object = {}) => SiteContentSchema.parse({ design, ...x });
let n = 0;
const make = (locale: "he" | "it", profile: object = {}, page: object = {}) => {
  const x = TEXT[locale];
  const { workspaceId } = createUserWithWorkspace(`o${++n}@example.com`, "Dana", "Zx9!kwpq-Lomt", x.name, locale, { verified: true });
  db().prepare("UPDATE workspaces SET business_description = 'x', profile = ? WHERE id = ?").run(JSON.stringify(ProfileSchema.parse({ phone: x.phone, hours: x.hours, serviceArea: "x", services: [{ ...x.service, duration: "", notes: "" }], ...profile })), workspaceId);
  site.saveSiteContent(workspaceId, content({ headline: x.headline, sub: x.sub, ...page }));
  return { ws: workspaceId, email: `o${n}@example.com`, slug: site.getSiteSettings(workspaceId).slug };
};
const live = (ws: string) => site.getSiteSettings(ws).enabled;
const keys = (ws: string) => check.checkView(ws).report!.found.map((f) => `${f.level}:${f.key}`);

beforeEach(() => {
  Object.assign(browser, { report: clean, during: null });
  browser.opened.length = 0;
  s.asked.length = 0;
  s.down = false;
  s.look = { broken: [], own: true, change: "" };
});

describe.each(["he", "it"] as const)("the words of the page against what the owner told us (%s)", (locale) => {
  const x = TEXT[locale];
  const found = (page: object, profile: object = {}, more: object = {}) =>
    check
      .checkWords({ name: x.name, about: "", locale, book: false, profile: ProfileSchema.parse({ phone: x.phone, hours: x.hours, serviceArea: "x", services: [{ ...x.service, duration: "", notes: "" }], ...profile }), content: content({ headline: x.headline, sub: x.sub, ...page }), ...more })
      .map((f) => `${f.level}:${f.key}${f.what ? `:${f.what}` : ""}`);

  it("a page that says only what it was told has nothing to correct", () => {
    expect(found({})).toEqual([]);
    // The same price and the same hour, written another way.
    expect(found({ sub: `${x.sub} ${x.sum}.` })).toEqual([]);
    expect(found({ sub: locale === "he" ? "פתוח מ-9:00 עד 18:00" : "Ritiro dalle 9:00 alle 13:00" })).toEqual([]);
    // The owner's own number, in the text too.
    expect(found({ closingText: x.phone })).toEqual([]);
  });

  it("a price, an hour, a figure or another number that nobody gave", () => {
    expect(found({ sub: `${x.sub} ${x.wrong}` })).toEqual([`fix:price:${x.wrong}`]);
    expect(found({ story: locale === "he" ? "גם ב-21:30 אנחנו כאן" : "Anche alle 21:30 siamo qui" })).toEqual(["fix:time:21:30"]);
    expect(found({ story: locale === "he" ? "מעל 500 לקוחות" : "Oltre 500 clienti" })).toEqual([locale === "he" ? "fix:number:500 לקוחות" : "fix:number:500 clienti"]);
    expect(found({ story: locale === "he" ? "חייגו 054-999-8877" : "Chiama il 333 999 8877" })).toEqual([locale === "he" ? "fix:otherPhone:054-999-8877" : "fix:otherPhone:333 999 8877"]);
    // The same figure is fine once the owner said it.
    expect(found({ story: locale === "he" ? "מעל 500 לקוחות" : "Oltre 500 clienti" }, {}, { about: "500" })).toEqual([]);
  });

  it("a year that follows from the owner's words is theirs; one that does not is flagged", () => {
    const at = { joined: Date.UTC(2026, 11, 22) };
    const [month, opened, since, ago] = locale === "he" ? ["פתחתי לפני חודש, אחרי 6 שנים במספרה", "פתחתי בנובמבר 2026", "מאז 2020 אני מספרת כלבים", "מאז 2009 אני מספרת כלבים"] : ["Ho aperto da un mese, dopo 6 anni in laboratorio", "Ho aperto a novembre 2026 e faccio tutto da sola", "Faccio la pasta dal 2020", "Faccio la pasta dal 2009"];
    const story = (text: string, told = month) => found({ story: text, brief: { story: told, praise: "", different: "", detail: "" } }, {}, at);
    expect(story(opened)).toEqual([]);
    expect(story(since)).toEqual([]);
    expect(story(ago)).toEqual([expect.stringMatching(/^fix:number:2009/)]);
    // Nothing about when: a year on the page has no source.
    expect(story(opened, "x")).toEqual([expect.stringMatching(/^fix:number:2026/)]);
  });

  it("words that will not be true next month, a text left half done, the wrong language", () => {
    expect(found({ story: `x ${x.stale} x` })).toEqual([`fix:stale:${x.stale}`]);
    expect(found({ closingText: "[xx]" })).toEqual(["stop:leftover:[xx]"]);
    expect(found({ design: { ...design, hello: "hi {name}" } })).toEqual(["stop:leftover:{name}"]);
    expect(found({ story: "We are the best place for your dog and we love what we do with all of our heart, for you and your family." })).toEqual(["fix:language"]);
  });

  it("no way to reach the business stops the page; a landline or an e-mail alone is worth knowing", () => {
    expect(found({}, { phone: "" })).toEqual(["stop:noContact"]);
    expect(found({}, { phone: "" }, { book: true })).toEqual(["note:noWhatsapp"]);
    expect(found({}, { phone: "", email: "a@b.it" })).toEqual(["note:noWhatsapp"]);
    expect(found({}, { phone: x.landline })).toEqual(["note:noWhatsapp"]);
    expect(found({}, { phone: x.e164 })).toEqual([]);
    expect(found({ headline: "" })).toEqual(["stop:notWritten"]);
    expect(found({}, {}, { name: locale === "he" ? "העסק של טל" : "L'attività di Tal" })[0]).toMatch(/^stop:noName/);
    expect(found({}, { hours: "", serviceArea: "" })).toEqual(["note:noHours", "note:noPlace"]);
  });
});

describe("how a page goes online", () => {
  it("a page made before this goes on and off as it always did, and nobody opens it", () => {
    const { ws } = make("he", { phone: "" }, { design: undefined });
    expect(check.publishSite(ws).live).toBe(true);
    expect(live(ws)).toBe(true);
    expect(browser.opened).toEqual([]);
    expect(db().prepare("SELECT count(*) AS n FROM site_checks WHERE workspace_id = ?").get(ws)).toEqual({ n: 0 });
  });

  it("a page our designer laid out is opened first, and goes online by itself when everything works", async () => {
    const { ws, slug } = make("it");
    const p = check.publishSite(ws);
    expect(p.live).toBe(false);
    expect(live(ws)).toBe(false);
    expect(check.checkView(ws)).toMatchObject({ status: "running", publishing: true });
    await p.done;
    expect(live(ws)).toBe(true);
    expect(browser.opened).toHaveLength(1);
    expect(browser.opened[0].url).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:\\d+/p/${slug}$`));
    // Off and on again: the same page already passed.
    site.saveSiteSettings(ws, { enabled: false });
    expect(check.publishSite(ws).live).toBe(true);
    expect(browser.opened).toHaveLength(1);
    // Changed since: opened again.
    site.saveSiteSettings(ws, { enabled: false });
    site.saveSiteContent(ws, { ...site.getSiteContent(ws), headline: "Tortellini fatti a mano" });
    expect(check.publishSite(ws).live).toBe(false);
    await check.checkDone(ws);
    expect(live(ws)).toBe(true);
    expect(browser.opened).toHaveLength(2);
  });

  it("without a way to reach the business it does not go online, whatever is asked; with a number it can", async () => {
    const { ws } = make("he", { phone: "" });
    for (const anyway of [false, true]) {
      await check.publishSite(ws, { anyway }).done;
      expect(live(ws)).toBe(false);
    }
    expect(keys(ws)).toEqual(["stop:noContact"]);
    expect(() => check.setContact(ws, "12")).toThrow();
    check.setContact(ws, "052 555 0143");
    expect(site.publicSite(ws).phone).toBe("+972525550143");
    check.freshCheck(ws);
    await check.checkDone(ws);
    expect(live(ws)).toBe(false); // looked at again, but only the owner puts it online
    expect(check.publishSite(ws).live).toBe(true);
  });

  it("a way in that is dead or leads to someone else stops it; a matter of comfort waits for the owner's word", async () => {
    const bad = (key: string, wayIn = false) => ({ ...clean, faults: [{ key, what: "x", at: "phone", ...(wayIn ? { wayIn } : {}) }] }) as BrowserReport;
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [report, level] of [[bad("wrongContact", true), "stop"], [bad("message", true), "stop"], [bad("dead", true), "stop"], [bad("covered", true), "stop"], [bad("notOpen"), "stop"], [bad("dead"), "fix"], [bad("tiny"), "fix"], [bad("request"), "fix"], [bad("firstScreen"), "note"]] as const) {
      const { ws } = make("he");
      browser.report = report;
      await check.publishSite(ws).done;
      expect([report.faults[0].key, live(ws)]).toEqual([report.faults[0].key, level === "note"]);
      expect(keys(ws)).toEqual([`${level}:${report.faults[0].key}`]);
      check.publishSite(ws, { anyway: true });
      expect([report.faults[0].key, live(ws)]).toEqual([report.faults[0].key, level !== "stop"]);
    }
    expect(quiet.mock.calls.filter((c) => c[0] === "[site-check] fault of ours:")).toHaveLength(8); // each reaches our logs, except the note
    quiet.mockRestore();
  });

  it("when the browser cannot be opened the owner is told, and decides", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { ws } = make("it");
    browser.report = new Error("no browser");
    await check.publishSite(ws).done;
    expect(live(ws)).toBe(false);
    expect(keys(ws)).toEqual(["fix:noBrowser"]);
    await check.publishSite(ws, { anyway: true }).done;
    expect(live(ws)).toBe(true);
    quiet.mockRestore();
  });

  it("a page that is online is never taken down by a check, and the check is about the page as it is now", async () => {
    const { ws } = make("he");
    await check.publishSite(ws).done;
    site.saveSiteContent(ws, { ...site.getSiteContent(ws), sub: "עכשיו ב-99 ₪" });
    expect(check.checkView(ws).current).toBe(false);
    check.freshCheck(ws);
    await check.checkDone(ws);
    expect(keys(ws)).toEqual(["fix:price"]);
    expect(live(ws)).toBe(true);
  });

  it("edited while it is being checked: what goes online is the page that was checked last", async () => {
    const { ws } = make("he");
    let first = true;
    browser.during = () => {
      if (!first) return;
      first = false;
      site.saveSiteContent(ws, { ...site.getSiteContent(ws), sub: "עכשיו ב-99 ₪" });
    };
    await check.publishSite(ws).done;
    expect(browser.opened).toHaveLength(2);
    expect(keys(ws)).toEqual(["fix:price"]);
    expect(live(ws)).toBe(false);
  });

  it("a restart in the middle: it is started again, and what the owner asked for still happens", async () => {
    for (const again of [(ws: string) => check.freshCheck(ws), () => void check.resumeChecks()]) {
      const { ws } = make("it");
      db().prepare("INSERT INTO site_checks (workspace_id, status, hash, report, publish, updated_at) VALUES (?,'running','','',1,?)").run(ws, now());
      expect(check.checkView(ws).status).toBe("none");
      again(ws);
      await check.checkDone(ws);
      expect(live(ws)).toBe(true);
    }
    expect(check.resumeChecks()).toBe(0);
  });

  it("the browser did not open: tried again later, not at every glance", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { ws } = make("he");
    browser.report = new Error("no browser");
    await check.startCheck(ws);
    browser.report = clean;
    check.freshCheck(ws);
    await check.checkDone(ws);
    expect(keys(ws)).toEqual(["fix:noBrowser"]);
    db().prepare("UPDATE site_checks SET updated_at = updated_at - 61000 WHERE workspace_id = ?").run(ws);
    check.freshCheck(ws);
    await check.checkDone(ws);
    expect(keys(ws)).toEqual([]);
    quiet.mockRestore();
  });

  it("asked twice, it is checked once; the owner's day gets a line only when there is news", async () => {
    const { ws } = make("he");
    const [a, b] = [check.publishSite(ws).done, check.startCheck(ws)];
    await Promise.all([a, b]);
    expect(browser.opened).toHaveLength(1);
    expect(live(ws)).toBe(true); // joining the check did not forget the wish
    const news = () => (db().prepare("SELECT count(*) AS n FROM activity WHERE workspace_id = ? AND kind = 'site'").get(ws) as { n: number }).n;
    expect(news()).toBe(1);
    await check.startCheck(ws);
    expect(news()).toBe(1);
  });
});

describe("a first look at a page that was just made", () => {
  const jpeg = async () => {
    const sharp = (await import("sharp")).default;
    return sharp({ create: { width: 390, height: 2300, channels: 3, background: "#fff" } }).jpeg().toBuffer();
  };
  it("stands up: one look, nothing is changed", async () => {
    const { ws } = make("he");
    browser.report = { ...clean, shots: [{ at: "phone", jpeg: await jpeg() }, { at: "desktop", jpeg: await jpeg() }] };
    await check.startCheck(ws, { first: true });
    expect(s.asked.map((a) => a.feature)).toEqual(["site:look"]);
    expect(s.asked[0].images).toHaveLength(2);
    expect(site.getSiteContent(ws).design).toMatchObject({ layout: "sign" });
    expect(browser.opened.map((o) => o.shots)).toEqual([true]);
  });
  it("a fault nobody can choose away is kept for us: nothing is laid out again, and the owner is not told", async () => {
    const { ws } = make("he");
    s.look = { broken: ["הטקסט ליד הכותרת קטן"], own: true, change: " " };
    browser.report = { ...clean, shots: [{ at: "phone", jpeg: await jpeg() }] };
    await check.startCheck(ws, { first: true });
    expect(s.asked.map((a) => a.feature)).toEqual(["site:look"]);
    expect(browser.opened).toHaveLength(1);
    expect(check.checkView(ws)).toMatchObject({ status: "done", result: "ok" });
    expect(check.checkView(ws).report!.found).toEqual([]);
    expect(check.checkView(ws).report!.look!.broken).toEqual(s.look.broken);
  });
  it("something about how it is built is wrong: our designer hears just that, lays it out once more, and it is checked again", async () => {
    const { ws } = make("he");
    saveBrandKit(ws, { palette: { primary: "#1E5C4F", secondary: "#2F7A6A", accent: "#F2B544", ink: "#172421", paper: "#FAF7F0" } });
    s.look = { broken: ["המחיר נחתך"], own: false, change: "מבנה אחר" };
    browser.report = { ...clean, shots: [{ at: "phone", jpeg: await jpeg() }] };
    await check.startCheck(ws, { first: true });
    expect(s.asked.map((a) => a.feature)).toEqual(["site:look", "site:design"]);
    expect(s.asked[1].prompt).toContain('wrote: "מבנה אחר"');
    expect(s.asked[1].prompt).not.toContain("המחיר נחתך");
    expect(site.getSiteContent(ws).design).toMatchObject({ layout: "letter", field: "ink" });
    expect(browser.opened).toHaveLength(2);
    expect(check.checkView(ws)).toMatchObject({ status: "done", result: "ok", current: true });
    expect(check.checkView(ws).report!.look).toEqual({ ...s.look, was: "sign primary soft story none" });
  });
  it("the look fails (no budget, no model): the check stands on its own", async () => {
    const { ws } = make("he");
    s.down = true;
    browser.report = { ...clean, shots: [{ at: "phone", jpeg: await jpeg() }] };
    await check.startCheck(ws, { first: true });
    expect(check.checkView(ws)).toMatchObject({ status: "done", result: "ok" });
  });
  it("later checks cost nothing", async () => {
    const { ws } = make("he");
    await check.startCheck(ws);
    await check.publishSite(ws).done;
    expect(s.asked).toEqual([]);
    expect(browser.opened.every((o) => !o.shots)).toBe(true);
  });
});

describe("over the web", () => {
  let server: Server;
  let base = "";
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(() => server.close());
  const jar: Record<string, string> = {};
  const call = async (who: string, path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(base + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(jar[who] ? { cookie: jar[who] } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get("set-cookie");
    if (set) jar[who] = set.split(";")[0];
    return { status: r.status, headers: r.headers, json: await r.json().catch(() => null) };
  };
  const enter = (who: string, email: string) => call(who, "/api/auth/login", "POST", { email, password: "Zx9!kwpq-Lomt" });

  it("a draft is seen by its own people and by the check while it runs, and by nobody else", async () => {
    const mine = make("he"), other = make("he");
    await enter("mine", mine.email);
    await enter("other", other.email);
    const page = `/api/public/site/${mine.slug}`;
    expect((await call("", page)).status).toBe(404);
    expect((await call("other", page)).status).toBe(404);
    expect((await call("", page, "GET", undefined, { "x-site-check": "undefined" })).status).toBe(404);
    const own = await call("mine", page);
    expect(own.json).toMatchObject({ business: TEXT.he.name, draft: true });
    expect(own.headers.get("cache-control")).toBe("private, no-store");
    expect(own.headers.get("x-robots-tag")).toBe("noindex");
    // While the check runs, its pass opens this draft and no other.
    let pass = "";
    browser.during = async (_u, headers) => {
      pass = headers["x-site-check"];
      const seen = await call("", page, "GET", undefined, headers);
      expect([seen.status, seen.json.draft]).toEqual([200, undefined]);
      expect((await call("", `/api/public/site/${other.slug}`, "GET", undefined, headers)).status).toBe(404);
    };
    await check.startCheck(mine.ws);
    expect(check.checkView(mine.ws).result).toBe("ok");
    expect((await call("", page, "GET", undefined, { "x-site-check": pass })).status).toBe(404);
    // Online: everyone, as always, and nothing says draft.
    check.publishSite(mine.ws);
    const all = await call("", page);
    expect([all.status, all.json.draft, all.headers.get("cache-control")]).toEqual([200, undefined, null]);
    expect(all.json.content.design.why).toBe(""); // the designer's own reason stays with us
  });

  it("the owner's switch: not online before the check, online after it, and off at once", async () => {
    const { ws, email, slug } = make("it");
    await enter("it", email);
    expect((await call("it", "/api/site", "PUT", { enabled: true, slug })).json.enabled).toBe(false);
    await check.checkDone(ws);
    expect((await call("it", "/api/site")).json.enabled).toBe(true);
    expect((await call("it", "/api/site/check")).json).toMatchObject({ designed: true, status: "done", result: "ok", report: { found: [], controls: 20, messages: 6 } });
    expect((await call("it", "/api/site", "PUT", { enabled: false, slug })).json.enabled).toBe(false);
  });

  it("the missing number: given right there, by the owner only, and the page is checked again", async () => {
    const { ws, email, slug } = make("it", { phone: "" });
    await enter("no", email);
    await call("no", "/api/site", "PUT", { enabled: true, slug });
    await check.checkDone(ws);
    expect((await call("no", "/api/site/check")).json.report.found).toEqual([{ key: "noContact", level: "stop", what: "", ours: false }]);
    expect((await call("no", "/api/site/contact", "POST", { phone: "abc" })).status).toBe(400);
    expect((await call("no", "/api/site/contact", "POST", { phone: "351 555 0143" })).json.status).toBe("running");
    await check.checkDone(ws);
    expect((await call("no", "/api/site/check")).json.result).toBe("ok");
    db().prepare("UPDATE members SET role = 'member' WHERE workspace_id = ?").run(ws);
    expect((await call("no", "/api/site/contact", "POST", { phone: "351 555 0999" })).status).toBe(403);
    expect(site.publicSite(ws).phone).toBe("+393515550143");
  });

  it("saving an edit has it checked again; a page made before this is never checked", async () => {
    const { ws, email } = make("he");
    await enter("ed", email);
    await call("ed", "/api/site/content", "PUT", { ...site.getSiteContent(ws), sub: "ב-99 ₪" });
    await check.checkDone(ws);
    expect(keys(ws)).toEqual(["fix:price"]);
    const old = make("he", {}, { design: undefined });
    await enter("old", old.email);
    browser.opened.length = 0;
    await call("old", "/api/site/content", "PUT", { ...site.getSiteContent(old.ws), sub: "ב-99 ₪" });
    expect((await call("old", "/api/site/check")).json).toMatchObject({ designed: false, status: "none", report: null });
    expect((await call("old", "/api/site/check", "POST")).json.status).toBe("none");
    expect((await call("old", "/api/site", "PUT", { enabled: true, slug: old.slug })).json.enabled).toBe(true);
    expect(browser.opened).toEqual([]);
  });
});

describe("in the chat with the team", () => {
  it("publishing goes through the check, says what is missing, and takes the number the owner gives", async () => {
    const { nudgeTools } = await import("./modules/nudges");
    const { ws, slug } = make("he", { phone: "" });
    const tool = () => nudgeTools(ws).find((t) => t.name === "publish_business_page")! as unknown as { schema: { parse: (x: unknown) => unknown }; run: (x: unknown) => Promise<string> };
    const say = (x: object) => tool().run(tool().schema.parse(x));
    expect(await say({ live: true })).toMatch(/^The page is NOT online[\s\S]*חסר מספר וואטסאפ/);
    expect(live(ws)).toBe(false);
    expect(await say({ live: true, phone: "052-555-0143" })).toContain(`The page is live: ${""}`);
    expect(live(ws)).toBe(true);
    expect(await say({ live: false })).toBe("The page is off.");
    // A page laid out in the middle of the same talk is held as well, though the tool was made before it.
    const old = make("he", { phone: "" }, { design: undefined });
    const before = nudgeTools(old.ws).find((t) => t.name === "publish_business_page")! as unknown as { schema: { parse: (x: unknown) => object }; run: (x: unknown) => Promise<string> };
    expect(Object.keys(before.schema.parse({ live: true, phone: "x" }))).toEqual(["live"]);
    site.saveSiteContent(old.ws, content({ headline: "x" }));
    expect(await before.run({ live: true })).toMatch(/^The page is NOT online/);
    expect(slug).toBeTruthy();
  });

  it("the quality person can open the page and tell what was found; it changes and publishes nothing", async () => {
    const { ws } = make("it");
    const [tool] = check.inspectTools(ws);
    expect(await tool.run()).toMatch(/Controllati 20 pulsanti, link e campi e 6 messaggi pronti[\s\S]*Funziona tutto\.[\s\S]*draft/);
    expect(live(ws)).toBe(false);
  });
});
