import { describe, expect, it, vi } from "vitest";

// The "translation" marks each text, so the test can tell translated from source.
const mark = (v: unknown): unknown =>
  typeof v === "string" ? (v ? `EN:${v}` : v) : Array.isArray(v) ? v.map(mark) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "key" ? x : mark(x)])) : v;
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async ({ prompt }: { prompt: string }) => mark(JSON.parse(prompt))),
}));

const { openDb, setDb, db } = await import("./db");
const { publicSite, saveSiteContent, getSiteContent } = await import("./modules/site");
const { setSiteLanguages, translateSite, translationStatus, dueTranslations, siteLanguages } = await import("./modules/siteLanguages");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('s','מאפיית רחל','he','business',0), ('f','חינם','he','free',0)").run();
saveSiteContent("s", { ...getSiteContent("s"), headline: "לחם חם כל בוקר" });

describe("site languages", () => {
  it("needs the add-on, and keeps to its allowance", () => {
    expect(() => setSiteLanguages("f", ["en"])).toThrow();
    expect(() => setSiteLanguages("s", ["en", "ar", "ru", "fr"])).toThrow();
    // The business's own language and unknown codes are dropped.
    expect(setSiteLanguages("s", ["en", "he", "xx", "en"])).toEqual(["en"]);
    expect(siteLanguages("s")).toEqual(["en"]);
  });

  it("serves the page translated, with its labels and direction", async () => {
    expect(publicSite("s", "en").lang).toBe("he"); // not translated yet: the original
    await translateSite("s");
    const p = publicSite("s", "en");
    expect(p.lang).toBe("en");
    expect(p.dir).toBe("ltr");
    expect(p.content.headline).toBe("EN:לחם חם כל בוקר");
    expect(p.chrome?.["site.book"]).toMatch(/^EN:/);
    expect(p.languages.map((l) => l.code)).toEqual(["he", "en"]);
    expect(publicSite("s").content.headline).toBe("לחם חם כל בוקר");
    expect(publicSite("s", "ru").lang).toBe("he"); // a language the business didn't choose
    expect(translationStatus("s")).toEqual([expect.objectContaining({ lang: "en", current: true })]);
  });

  it("translates again after the page changes, at most once an hour", async () => {
    saveSiteContent("s", { ...getSiteContent("s"), headline: "עוגות שמרים" });
    expect(translationStatus("s")[0].current).toBe(false);
    const t0 = Date.now();
    expect(await dueTranslations(t0)).toBe(0); // translated a moment ago
    expect(await dueTranslations(t0 + 2 * 3600e3)).toBe(1);
    expect(publicSite("s", "en").content.headline).toBe("EN:עוגות שמרים");
  });

  it("drops a language's translation when it's removed", () => {
    setSiteLanguages("s", []);
    expect(publicSite("s", "en").lang).toBe("he");
    expect(db().prepare("SELECT COUNT(*) n FROM site_translations").get()).toEqual({ n: 0 });
  });
});
