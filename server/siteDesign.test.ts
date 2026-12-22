import { beforeEach, describe, expect, it, vi } from "vitest";

const good = { why: "הכלב לא יוצא מהרחוב", layout: "days", field: "accent", shape: "round", next: "steps", band: "road", hello: "היי, אשמח לתור", message: "היי, אשמח לתור: {service}", question: "איך קוראים לכלב?", answer: "קוראים לכלב {answer}." };
const s = vi.hoisted(() => ({ made: [] as string[], prompts: {} as Record<string, string>, systems: {} as Record<string, string>, design: {} as object | null, during: null as null | (() => void) }));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { feature: string; prompt: string; system: string }) => {
    s.made.push(o.feature);
    s.prompts[o.feature] = o.prompt;
    s.systems[o.feature] = o.system;
    if (o.feature === "site:critic") return { generic: [] };
    if (o.feature === "site:design" && s.design) return s.design;
    // Like the translation tests: each text is marked, so a translated one is told from the source.
    if (o.feature === "site-translate") return JSON.parse(o.prompt, (k, v) => (typeof v === "string" && v && k !== "key" ? `EN:${v}` : v));
    throw new Error("down");
  }),
}));
vi.mock("./writing", async (orig) => ({
  ...((await orig()) as object),
  writeContent: vi.fn(async (o: { feature: string }) => {
    s.made.push(o.feature);
    s.during?.();
    return { headline: "רחוב אחד, כלב נקי", sub: "s", ctaLabel: "c", benefits: [], storyTitle: "t", story: "st", steps: [], closingTitle: "x", closingText: "y", style: "warm", heroPrompt: "", galleryPrompts: [] };
  }),
}));
const { openDb, setDb, db, now } = await import("./db");
const site = await import("./modules/site");
const { designSite, plainDesign, writeSite } = await import("./modules/siteDesign");
const check = await import("./modules/siteInspect");
const { hasBrandKit } = await import("./modules/brandkit");
const { ProfileSchema } = await import("../shared/profile");
const { siteMessage, SiteContentSchema, SITE_BANDS } = await import("../shared/site");
const { setSiteLanguages, translateSite } = await import("./modules/siteLanguages");

const opened: string[] = [];
const shots: boolean[] = [];
check.setInspector(async (url, _want, opts) => {
  opened.push(url);
  shots.push(!!opts?.shots);
  return { faults: [], controls: 1, messages: 1, pages: 0, outside: [], shots: [] };
});
const add = (id: string, created: number, locale = "he") =>
  db()
    .prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, trial_ends_at, business_description, profile, site_slug) VALUES (?,?,?,'business',?,9e15,'מספרה לכלבים',?,?)")
    .run(id, "פרווה על גלגלים", locale, created, JSON.stringify(ProfileSchema.parse({ phone: "0525550143", hours: "א-ה 9-18", serviceArea: "רחובות", services: [{ name: "רחצה", price: "120 ₪", duration: "", notes: "" }] })), `s-${id}`);
const page = (id: string) => site.getSiteContent(id);
const JOINED = Date.UTC(2026, 11, 22), BEFORE = JOINED - 1;

beforeEach(() => {
  setDb(openDb(":memory:"));
  Object.assign(s, { design: good, during: null });
  s.made.length = 0;
  opened.length = 0;
  shots.length = 0;
});

describe("the first page of a new business", () => {
  it("is written, laid out for this business alone, and tried; it stays off", async () => {
    add("n", JOINED);
    await writeSite("n", { images: false });
    await check.checkDone("n");
    expect(page("n").headline).toBe("רחוב אחד, כלב נקי");
    expect(page("n").design).toEqual(good);
    expect(s.made.filter((f) => f === "site" || f === "site:design")).toEqual(["site", "site:design"]);
    // The designer is told what is true here: the prices, where, the business's own colours and its words.
    for (const x of ["רחצה 120 ₪", "רחובות", "primary #", "רחוב אחד, כלב נקי"]) expect(s.prompts["site:design"]).toContain(x);
    // And what can be drawn across the page, each with what it is.
    for (const band of SITE_BANDS) expect(s.systems["site:design"]).toMatch(new RegExp(`"${band}": \\S`));
    expect(opened).toHaveLength(1);
    expect(site.getSiteSettings("n").enabled).toBe(false);
  });

  it("written again later: the words change, how it is built does not", async () => {
    add("n", JOINED);
    await writeSite("n", { images: false });
    await check.checkDone("n");
    s.design = { ...good, layout: "split" };
    await writeSite("n", { images: false });
    expect(page("n").design!.layout).toBe("days");
    expect(s.made.filter((f) => f === "site:design")).toHaveLength(1);
  });

  it("while it is being made there is nothing to check yet; asked twice it is made once; and whoever looks in early does not cost it its first look", async () => {
    add("n", JOINED);
    let early: ReturnType<typeof check.checkView> | null = null;
    s.during = () => {
      check.freshCheck("n"); // the owner opens the screen meanwhile
      early = check.checkView("n");
    };
    const [a, b] = await Promise.all([writeSite("n", { images: false }), writeSite("n", { images: false, starter: true })]);
    expect(a).toEqual(b);
    expect(early).toMatchObject({ status: "making", report: null });
    expect(s.made.filter((f) => f === "site")).toHaveLength(1);
    await check.checkDone("n");
    expect(check.checkView("n")).toMatchObject({ status: "done", result: "ok", current: true });
  });

  it("asked to go online while it is being made: it is finished first, looked at, checked, and then goes online", async () => {
    add("n", JOINED);
    s.during = () => void check.publishSite("n");
    await writeSite("n", { images: false });
    expect(site.getSiteSettings("n").enabled).toBe(false);
    await check.checkDone("n");
    expect(site.getSiteSettings("n").enabled).toBe(true);
    expect(page("n").design).toEqual(good);
    expect(shots).toContain(true);
  });

  it("a restart between the writing and the laying out: the next time, it is laid out", async () => {
    add("n", JOINED);
    s.during = () => { throw new Error("restart"); };
    await expect(writeSite("n", { images: false })).rejects.toThrow("restart");
    expect(page("n").design!.why).toBe("waiting");
    s.during = null;
    await writeSite("n", { images: false });
    await check.checkDone("n");
    expect(page("n").design).toEqual(good);
  });
});

describe("a business from before", () => {
  it("keeps the page it knows, also when it is written for the first time today: no design, no check, no extra call", async () => {
    add("o", BEFORE);
    await writeSite("o", { images: false });
    expect(page("o").headline).toBe("רחוב אחד, כלב נקי");
    expect(page("o").design).toBeUndefined();
    expect(s.made.filter((f) => f.startsWith("site:design") || f.startsWith("brand") || f === "site:look")).toEqual([]);
    expect(opened).toEqual([]);
    // Stored exactly as before: no trace of the new field.
    expect((db().prepare("SELECT site_content FROM workspaces WHERE id = 'o'").get() as { site_content: string }).site_content).not.toContain("design");
  });
  it("asks us to build from nothing: gets the new page", async () => {
    add("o", BEFORE);
    await writeSite("o", { images: false, starter: true });
    await check.checkDone("o");
    expect(page("o").design).toEqual(good);
  });
  it("a page someone already wrote or styled is never laid out again, new business or not", async () => {
    for (const [id, was] of [["a", { headline: "שלי" }], ["b", { style: "bold" as const }]] as const) {
      add(id, JOINED);
      site.saveSiteContent(id, { ...page(id), ...was });
      await writeSite(id, { images: false });
      await writeSite(id, { images: false, starter: true });
      expect(page(id).design).toBeUndefined();
    }
    expect(opened).toEqual([]);
  });
});

describe("what the designer may decide", () => {
  const laid = async (x: object) => {
    db().prepare("DELETE FROM workspaces").run();
    add("d", JOINED);
    s.design = { ...good, ...x };
    return (await designSite("d")).design!;
  };
  it("a message that says something about the business, or lost its slot, is dropped and the page's own words are used", async () => {
    expect(await laid({ hello: "היי, ראיתי שהמחיר 50 ₪" })).toMatchObject({ hello: "" });
    expect(await laid({ hello: "היי, על {service}" })).toMatchObject({ hello: "" });
    expect(await laid({ message: "היי, אשמח לתור" })).toMatchObject({ message: "" });
    expect(await laid({ message: "{service} או {service}" })).toMatchObject({ message: "" });
    expect(await laid({ message: "על {service}, ראו https://x.co" })).toMatchObject({ message: "" });
    expect(await laid({ answer: "בלי מקום לתשובה" })).toMatchObject({ question: "", answer: "" });
    expect(await laid({ question: "" })).toMatchObject({ question: "", answer: "" });
    expect(await laid({ hello: "שורה\nשנייה" })).toMatchObject({ hello: "שורה שנייה" });
  });
  it("no model: a plain choice from the facts, and the page is not left waiting", async () => {
    s.design = null;
    add("d", JOINED);
    await writeSite("d", { images: false });
    await check.checkDone("d");
    expect(page("d").design).toMatchObject({ layout: "sign", why: "plain", hello: "" });
    const c = { steps: [], story: "" };
    const priced = (n: number) => Array.from({ length: n }, () => ({ price: "1" }));
    expect(plainDesign(priced(5), c).layout).toBe("split");
    expect(plainDesign([{ price: "" }], { ...c, steps: [{ title: "a", text: "" }, { title: "b", text: "" }] }).layout).toBe("days");
    expect(plainDesign([], { ...c, story: "x".repeat(201) }).layout).toBe("letter");
  });
  it("asked to lay it out again and the call fails: the first design stays", async () => {
    await laid({});
    s.design = null;
    await expect(designSite("d", "הפס לא שייך לכאן")).rejects.toThrow();
    expect(page("d").design).toEqual(good);
    // It was told what is there now, and to change only what was seen.
    for (const x of ['"band":"road"', "הפס לא שייך לכאן", "keep the rest as it was"]) expect(s.prompts["site:design"]).toContain(x);
  });
  it("the business's own colours come first when it has none, and a failure there does not stop the page", async () => {
    await laid({});
    expect(s.made).toContain("brand");
    expect(hasBrandKit("d")).toBe(false); // the call failed in this test
    expect(page("d").design!.layout).toBe("days");
  });
});

describe("the message a visitor sends", () => {
  it("is about what they chose, with their answer, and takes any characters they type", () => {
    expect(siteMessage(good)).toBe("היי, אשמח לתור");
    expect(siteMessage(good, "רחצה", "רקסי")).toBe("היי, אשמח לתור: רחצה קוראים לכלב רקסי.");
    expect(siteMessage(good, "", "  ")).toBe("היי, אשמח לתור");
    expect(siteMessage(good, "חבילה $& ב-50$", "$' $1")).toBe("היי, אשמח לתור: חבילה $& ב-50$ קוראים לכלב $' $1.");
  });
  it("a design that cannot be read is no design: the page falls back to the look it always had", () => {
    expect(SiteContentSchema.parse({ headline: "x", design: { layout: "nope" } }).design).toBeUndefined();
    expect(SiteContentSchema.parse({ headline: "x", design: { layout: "sign", field: "zzz" } }).design).toMatchObject({ field: "primary", shape: "soft", next: "story", band: "none" });
    expect(SiteContentSchema.parse({ headline: "x", design: { ...good, band: "unicorns" } }).design).toMatchObject({ layout: "days", band: "none" });
  });
});

describe("other languages", () => {
  it("the messages are translated with the page, and one that lost its slot is left out", async () => {
    add("l", BEFORE);
    site.saveSiteContent("l", SiteContentSchema.parse({ headline: "h", design: good }));
    setSiteLanguages("l", ["en"]);
    await translateSite("l");
    const p = site.publicSite("l", "en");
    expect(p.content.design).toMatchObject({ layout: "days", hello: "EN:היי, אשמח לתור", message: "EN:היי, אשמח לתור: {service}", question: "EN:איך קוראים לכלב?", answer: "EN:קוראים לכלב {answer}.", why: "" });
    expect(p.chrome?.["site.compose.send"]).toMatch(/^EN:/);
    db().prepare("UPDATE site_translations SET data = replace(replace(data, '{service}', 'service'), '{answer}', 'answer')").run();
    expect(site.publicSite("l", "en").content.design).toMatchObject({ hello: "EN:היי, אשמח לתור", message: "", question: "", answer: "" });
  });
  it("a page from before is the same source as in the version before this one: nothing is translated (and paid for) again", async () => {
    const was: Record<string, string> = {};
    for (const [id, loc, head] of [["h", "he", "לחם חם כל בוקר"], ["i", "it", "Pane caldo ogni mattina"]] as const) {
      db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,'business',0)").run(id, "x", loc);
      site.saveSiteContent(id, { ...page(id), headline: head });
      setSiteLanguages(id, ["en"]);
      await translateSite(id);
      was[id] = (db().prepare("SELECT source_hash FROM site_translations WHERE workspace_id = ?").get(id) as { source_hash: string }).source_hash;
    }
    // Taken from commit c15a741 with these same two pages.
    expect(was).toEqual({ h: "7bee56410c14b2efaf83eea4bbd25c13", i: "1ac68072557007b508ec586110d942a0" });
  });
});

describe("a business that is deleted", () => {
  it("leaves no check behind", async () => {
    add("x", JOINED);
    await writeSite("x", { images: false });
    await check.checkDone("x");
    expect(db().prepare("SELECT count(*) AS n FROM site_checks").get()).toEqual({ n: 1 });
    db().prepare("DELETE FROM workspaces WHERE id = 'x'").run();
    expect(db().prepare("SELECT count(*) AS n FROM site_checks").get()).toEqual({ n: 0 });
    expect(now()).toBeGreaterThan(0);
  });
});
