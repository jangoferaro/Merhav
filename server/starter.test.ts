import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ broke: 0, long: false, fail: new Set<string>(), made: [] as string[], prompts: [] as string[], invent: "" }));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { feature: string; prompt: string }) => {
    s.made.push(o.feature);
    if (s.fail.has(o.feature) || o.feature.endsWith(":facts")) throw new Error("down");
    if (o.feature === "google-kit") return { name: "גב", category: "סטודיו", moreCategories: [], description: `d.${s.invent}`, services: [], firstPost: "p", photos: [] };
    if (o.feature === "site:critic") return { generic: [] };
    return { businessName: "סטודיו גב", about: "סטודיו בחיפה.", services: [], address: "", serviceArea: "", hours: "", tone: "warm", template: "none" };
  }),
}));
const { UserError } = await import("./errors");
vi.mock("./writing", async (orig) => ({
  ...((await orig()) as object),
  writeContent: vi.fn(async (o: { feature: string; prompt: string }) => {
    s.made.push(o.feature);
    s.prompts.push(o.prompt);
    if (s.fail.has(o.feature)) throw new Error("down");
    if (o.feature === "site" && s.broke > 0) {
      s.broke--;
      throw new UserError("err.budgetLimit", undefined, 402);
    }
    if (o.feature === "launch") return { audience: "a", offer: { title: "o", details: "d", why: "w" }, week: [], messages: { friends: `f.${s.invent}`, status: "", partner: "" }, googleProfile: [], month: [] };
    return { headline: s.long ? "מילה ".repeat(60) : "גב חזק", sub: "s", ctaLabel: "c", benefits: [], storyTitle: "t", story: `st.${s.invent}`, steps: [], closingTitle: "x", closingText: "y", style: "warm", heroPrompt: "", galleryPrompts: [] };
  }),
}));
const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const { rateLimit } = await import("./auth");
const { startFinish, finishDone, finishStatus } = await import("./modules/onboarding");
const { starterStatus, starterDone, retryStarter, resumeStarters, startStarter } = await import("./modules/starter");
const { getSiteContent, getSiteSettings, saveSiteContent, saveSiteSettings } = await import("./modules/site");
const { getGoogleKit } = await import("./modules/googleKit");
const { getLaunch } = await import("./modules/launch");
const { setInspector, checkDone, checkView } = await import("./modules/siteInspect");
// The page a business gets here is also opened and tried (siteInspect.test.ts, siteBrowser.test.ts); not in these tests.
setInspector(async () => ({ faults: [], controls: 1, messages: 1, pages: 0, outside: [], shots: [] }));

const answers = [{ q: "מה העסק?", a: "סטודיו לפילאטיס" }];
const ALL = { site: "done", google: "done", customers: "done" };

describe.each(["he", "it"])("starting from nothing (%s)", (locale) => {
  beforeEach(() => {
    setDb(openDb(":memory:"));
    process.env.STARTERS_PER_DAY = "1000"; // these tests make many new businesses in one day
    s.broke = 0; s.long = false; s.fail.clear(); s.made.length = 0; s.prompts.length = 0; s.invent = "";
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at, trial_ends_at) VALUES ('z','x',?,0,9e15)").run(locale);
  });
  const build = async (extra: object) => {
    startFinish("z", { answers, phone: "", website: "", ...extra });
    await finishDone("z");
    await starterDone("z");
  };

  it("makes the page draft from the owner's story, the Google kit and the plan; nothing is published", async () => {
    await build({ fromZero: true, story: "התחלתי בסלון של אמא" });
    expect(finishStatus("z").result.starter).toBe(true);
    expect(starterStatus("z").parts).toEqual(ALL);
    expect(getSiteContent("z").headline).toBe("גב חזק");
    expect(getSiteContent("z").heroId).toBe("");
    expect(s.prompts.some((p) => p.includes("התחלתי בסלון של אמא"))).toBe(true);
    expect(getSiteSettings("z").enabled).toBe(false);
    expect(db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = 'z'").get()).toEqual({ n: 0 });
    // The page's address joins the kit once the owner puts the page online.
    ENV.publicUrl = "https://app.example";
    expect(getGoogleKit("z")!.website).toBe("");
    saveSiteSettings("z", { enabled: true });
    expect(getGoogleKit("z")!.website).toContain("/p/");
  });

  it("not asked for, or a website given: no kit and no extra model calls", async () => {
    await build({});
    expect(starterStatus("z").parts).toBeNull();
    expect(finishStatus("z").result.starter).toBeUndefined();
    expect(s.made.filter((f) => f !== "onboarding" && !f.startsWith("brand"))).toEqual([]);
  });

  it("one part fails: the others are kept, and trying again makes only that one, a limited number of times", async () => {
    s.fail.add("launch");
    await build({ fromZero: true });
    expect(starterStatus("z")).toEqual({ parts: { ...ALL, customers: "failed" }, canRetry: true });
    s.made.length = 0;
    retryStarter("z"); await starterDone("z");
    expect(s.made).toEqual(["launch"]);
    retryStarter("z"); await starterDone("z");
    expect(starterStatus("z").canRetry).toBe(false);
    s.made.length = 0;
    retryStarter("z"); await starterDone("z");
    expect(s.made).toEqual([]);
  });

  it("what the owner already wrote is never written over, and asking twice makes it once", async () => {
    saveSiteContent("z", { ...getSiteContent("z"), headline: "שלי" });
    startStarter("z"); startStarter("z"); await starterDone("z");
    expect(getSiteContent("z").headline).toBe("שלי");
    expect(s.made.filter((f) => f === "launch")).toHaveLength(1);
    expect(getLaunch("z")).not.toBeNull();
  });

  it("a part refused by the spending cap while the others were running is made after them; a second refusal is a failure", async () => {
    s.broke = 1;
    await build({ fromZero: true });
    expect(starterStatus("z").parts).toEqual(ALL);
    expect(s.made.filter((f) => f === "launch")).toHaveLength(1);
    db().prepare("DELETE FROM starter_kits").run();
    saveSiteContent("z", { ...getSiteContent("z"), headline: "" });
    s.broke = 2;
    startStarter("z"); await starterDone("z");
    expect(starterStatus("z").parts!.site).toBe("failed");
  });

  it("one ceiling a day for all new businesses together: nothing is paid for past it, and trying again is not used up", async () => {
    rateLimit("starter-all", 1, 864e5); // the day has begun
    process.env.STARTERS_PER_DAY = "1"; // and its ceiling is behind it, whatever the tests before this one made
    startStarter("z");
    await starterDone("z");
    expect(starterStatus("z")).toEqual({ parts: { site: "failed", google: "failed", customers: "failed" }, canRetry: true });
    expect(s.made).toEqual([]);
    process.env.STARTERS_PER_DAY = "1000";
    retryStarter("z");
    await starterDone("z");
    expect(starterStatus("z").parts).toEqual(ALL);
  });

  it("a line that is too long is shortened, and the page is kept", async () => {
    s.long = true;
    await build({ fromZero: true });
    expect(starterStatus("z").parts!.site).toBe("done");
    expect(getSiteContent("z").headline.length).toBeLessThanOrEqual(120);
    expect(getSiteContent("z").headline.endsWith("מילה")).toBe(true);
  });

  it("the plan gets the owner's story; the name typed at sign-up goes to the profile, a stand-in name doesn't", async () => {
    const { generateStructured } = await import("./llm");
    const asked = () => vi.mocked(generateStructured).mock.calls.map((c) => c[0]).filter((c) => c.prompt.includes("Templates:")).at(-1)!.prompt;
    db().prepare("UPDATE workspaces SET name = 'פרווה על גלגלים'").run();
    await build({ fromZero: true, story: "הסיפור שלי" });
    expect(asked()).toContain("Registered name: פרווה על גלגלים");
    expect(s.prompts.every((p) => p.includes("הסיפור שלי"))).toBe(true);
    const { writeContent } = await import("./writing");
    const writer = vi.mocked(writeContent).mock.calls.filter((c) => c[0].feature === "site").at(-1)![0].system;
    expect(writer).toContain("two weeks ago");
    // With little to tell, one fact came back in every part of the page (measured: "no cages" seven times in 200 words).
    expect(writer).toContain("Each thing is said once on the whole page");
    expect(vi.mocked(generateStructured).mock.calls.filter((c) => c[0].feature === "site:critic").at(-1)![0].system).toContain("says again what another part");
    for (const name of ["העסק של טל", "L'attività di Tal"]) {
      db().prepare("DELETE FROM onboarding_jobs").run();
      db().prepare("UPDATE workspaces SET name = ?").run(name);
      await build({});
      expect(asked()).not.toContain("Registered name");
    }
  });

  it("a price nobody gave never reaches the owner: not on the page, not for Google, not in a ready message", async () => {
    s.invent = locale === "he" ? " רק 99 ₪." : " Solo € 99.";
    await build({ fromZero: true });
    expect(starterStatus("z").parts).toEqual(ALL);
    expect(s.made.filter((f) => f.endsWith(":facts")).sort()).toEqual(["google-kit:facts", "launch:facts", "site:facts"]);
    expect([getSiteContent("z").story, getGoogleKit("z")!.description, getLaunch("z")!.plan.messages.friends]).toEqual(["st.", "d.", "f."]);
  });

  it("the number for customers is asked for apart from the owner's own: only what they gave for the page is on it", async () => {
    const phone = () => JSON.parse((db().prepare("SELECT profile FROM workspaces WHERE id = 'z'").get() as { profile: string }).profile || "{}").phone ?? "";
    const again = () => db().prepare("DELETE FROM onboarding_jobs").run();
    const [own, pub, e164, other] = locale === "he" ? ["050-1112233", "052 555 0143", "+972525550143", "054-9998877"] : ["333 111 2233", "351 555 0143", "+393515550143", "333 999 8877"];
    // Only the owner's own line: it is not put on the page, and the check says a number is missing.
    await build({ fromZero: true, phone: own });
    await checkDone("z");
    expect(phone()).toBe("");
    expect(checkView("z").report!.found.map((f) => f.key)).toContain("noContact");
    // Not a number we can read: the same, and the building goes on.
    again();
    await build({ fromZero: true, publicPhone: "123" });
    expect([phone(), finishStatus("z").status]).toEqual(["", "done"]);
    again();
    await build({ fromZero: true, phone: own, publicPhone: pub });
    expect(phone()).toBe(e164);
    // One that is already there is the owner's; a business with a website is not asked at all.
    again();
    await build({ fromZero: true, publicPhone: other });
    expect(phone()).toBe(e164);
    db().prepare("UPDATE workspaces SET profile = '{}'").run();
    again();
    await build({ publicPhone: pub });
    expect(phone()).toBe("");
  });

  it("a restart in the middle goes on with what is missing; out of attempts it says failed", async () => {
    const put = (n: number) => db().prepare("INSERT OR REPLACE INTO starter_kits VALUES ('z', ?, ?, 0)").run(JSON.stringify({ site: "done", google: "running", customers: "done" }), n);
    put(1);
    expect(resumeStarters()).toBe(1);
    await starterDone("z");
    expect(s.made).toEqual(["google-kit"]);
    put(3); resumeStarters();
    expect(starterStatus("z").parts!.google).toBe("failed");
  });
});
