import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ fail: new Set<string>(), made: [] as string[], prompts: [] as string[] }));
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { feature: string; prompt: string }) => {
    s.made.push(o.feature);
    if (s.fail.has(o.feature)) throw new Error("down");
    if (o.feature === "google-kit") return { name: "גב", category: "סטודיו", moreCategories: [], description: "d", services: [], firstPost: "p", photos: [] };
    if (o.feature === "site:critic") return { generic: [] };
    return { businessName: "סטודיו גב", about: "סטודיו בחיפה.", services: [], address: "", serviceArea: "", hours: "", tone: "warm", template: "none" };
  }),
}));
vi.mock("./writing", async (orig) => ({
  ...((await orig()) as object),
  writeContent: vi.fn(async (o: { feature: string; prompt: string }) => {
    s.made.push(o.feature);
    s.prompts.push(o.prompt);
    if (s.fail.has(o.feature)) throw new Error("down");
    if (o.feature === "launch") return { audience: "a", offer: { title: "o", details: "d", why: "w" }, week: [], messages: { friends: "", status: "", partner: "" }, googleProfile: [], month: [] };
    return { headline: "גב חזק", sub: "s", ctaLabel: "c", benefits: [], storyTitle: "t", story: "st", steps: [], closingTitle: "x", closingText: "y", style: "warm", heroPrompt: "", galleryPrompts: [] };
  }),
}));
const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const { startFinish, finishDone, finishStatus } = await import("./modules/onboarding");
const { starterStatus, starterDone, retryStarter, resumeStarters, startStarter } = await import("./modules/starter");
const { getSiteContent, getSiteSettings, saveSiteContent, saveSiteSettings } = await import("./modules/site");
const { getGoogleKit } = await import("./modules/googleKit");
const { getLaunch } = await import("./modules/launch");

const answers = [{ q: "מה העסק?", a: "סטודיו לפילאטיס" }];
const ALL = { site: "done", google: "done", customers: "done" };

describe.each(["he", "it"])("starting from nothing (%s)", (locale) => {
  beforeEach(() => {
    setDb(openDb(":memory:"));
    s.fail.clear(); s.made.length = 0; s.prompts.length = 0;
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
