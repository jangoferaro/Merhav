/**
 * 7D.2: references (intake, dedupe, pending), learning layers (no cross-business, no general rule from one
 * owner), directions that must differ in substance, and the visual language's versions.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { db, openDb, setDb } from "../../../db";
import { allRefs, intake, recallRefs, researchFile, urlKey } from "../library";
import { learn, learningsFor, promote, LearningRefused } from "../learnings";
import { directionProblems, type DesignDirection } from "../directions";
import { visualLanguage, updateVisualLanguage, restoreVisualLanguage } from "../visualLanguage";
import { TOOLBOX, usable } from "../toolbox";
import { designTools } from "../tools";

beforeEach(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('a','Cafe A','he','pro',0), ('b','Profumi B','it','pro',0)").run();
});

const ref = (over: object = {}) => ({
  source: { name: "Example Mag", url: "https://www.example.org/work/one/?utm=x" },
  creator: "Studio X",
  work: "Bakery identity",
  area: "identity",
  observed: "According to the page, the identity uses one stamped mark on every bag.",
  challenge: "A small bakery needs recognition.",
  idea: "One stamp as the whole brand.",
  principle: "One ownable device carries the identity.",
  execution: "Ink stamp, kraft paper, one colour.",
  strength: "Cheap, consistent, recognisable.",
  industries: ["bakery"],
  apply_in_our_engine: "An SVG stamp with ink texture over the photo.",
  limits: "Needs a short name.",
  learn_without_copying: "Use the one-device method, not this stamp.",
  evidence: "page-text",
  ...over,
});

describe("reference library", () => {
  it("loads the 6C units and the 7D.2 research, with nothing rejected and no duplicates", () => {
    const r = researchFile();
    expect(r.rejected).toEqual([]);
    expect(r.works.length).toBeGreaterThanOrEqual(30);
    const all = allRefs();
    expect(all.length).toBeGreaterThanOrEqual(38 + 30);
    expect(new Set(all.map((x) => urlKey(x.source.url))).size).toBe(all.length);
    // Blocked sources are listed as blocked, never described.
    expect(r.sources.filter((s) => s.status === "blocked").length).toBeGreaterThan(0);
  });

  it("intake: adds, turns away the same link (any spelling) and the same work elsewhere, and incomplete entries", () => {
    expect(intake(ref()).status).toBe("added");
    expect(intake(ref({ source: { name: "Other", url: "https://example.org/work/one" } }))).toMatchObject({ status: "duplicate" });
    expect(intake(ref({ source: { name: "Other", url: "https://another.site/x" }, work: "Bakery  Identity!" }))).toMatchObject({ status: "duplicate" });
    expect(intake(ref({ observed: "short", source: { name: "Zine", url: "https://z.example/1" }, work: "Z" })).status).toBe("invalid");
    expect(intake(ref({ source: { name: "Zine", url: "http://z.example/2" }, work: "Y" })).status).toBe("invalid");
  });

  it("a pending reference (source not opened) is never recalled as analysed", () => {
    expect(intake(ref({ source: { name: "Pending mag", url: "https://pending.example/1" }, work: "Gelato stamp mark", evidence: "pending", area: "gelateria" })).status).toBe("added");
    expect(recallRefs("gelateria").some((r) => r.source.url.includes("pending.example"))).toBe(false);
    expect(recallRefs("gelateria", 4, { includePending: true }).some((r) => r.status === "pending")).toBe(true);
  });
});

describe("learning layers", () => {
  it("one owner's reaction never becomes a general rule; general belongs to no business", () => {
    expect(() => learn({ workspaceId: null, layer: "general", statement: "Owners hate pink backgrounds", source: "owner_feedback", confidence: 0.9, retest: "ask" })).toThrow(LearningRefused);
    expect(() => learn({ workspaceId: "a", layer: "general", statement: "Contrast 4.5:1 for body text", source: "school", confidence: 0.9, retest: "WCAG" })).toThrow(LearningRefused);
    expect(learn({ workspaceId: null, layer: "general", statement: "Contrast 4.5:1 for body text", source: "school", confidence: 0.9, retest: "WCAG" }).layer).toBe("general");
  });

  it("a business reads its own learnings and general ones, never another business's", () => {
    learn({ workspaceId: "a", layer: "owner_pref", statement: "The owner rejects pastel pink", source: "owner_feedback", confidence: 0.95, retest: "show one pink option in 3 months" });
    learn({ workspaceId: "b", layer: "brand_pref", statement: "Always matte black glass, no gold", source: "approved_version", confidence: 0.8, retest: "next campaign" });
    learn({ workspaceId: null, layer: "general", statement: "One focal point per post", source: "school", confidence: 0.8, retest: "eye-tracking literature" });
    const a = learningsFor("a").map((l) => l.statement);
    expect(a).toContain("The owner rejects pastel pink");
    expect(a).toContain("One focal point per post");
    expect(a).not.toContain("Always matte black glass, no gold");
    // Feedback stays a preference: its confidence is capped until tested.
    expect(learningsFor("a").find((l) => l.layer === "owner_pref")!.confidence).toBeLessThanOrEqual(0.6);
  });

  it("tested needs a test, a business result needs numbers; promotion keeps the same business", () => {
    expect(() => learn({ workspaceId: "a", layer: "tested", statement: "Warm light sells mornings", source: "owner_feedback", confidence: 0.7, retest: "A/B" })).toThrow(LearningRefused);
    expect(() => learn({ workspaceId: "a", layer: "business_result", statement: "Post X brought bookings", source: "performance", confidence: 0.7, retest: "next month", evidence: [{ kind: "insights", ref: "x" }] })).toThrow(LearningRefused);
    const h = learn({ workspaceId: "a", layer: "hypothesis", statement: "Warm light sells mornings", source: "professional_critique", confidence: 0.4, retest: "A/B two posts" });
    expect(() => promote("b", h.id, { kind: "ab_test", ref: "ab1" }, 0.7)).toThrow(LearningRefused);
    const t = promote("a", h.id, { kind: "ab_test", ref: "ab1", numbers: { a: 12, b: 30 } }, 0.7);
    expect(t.layer).toBe("tested");
    expect(learningsFor("a").some((l) => l.id === h.id)).toBe(false);
  });
});

const dir = (name: string, o: Partial<DesignDirection>): DesignDirection => ({
  name,
  idea: "Steam rising from the cup draws the hours of the day",
  composition: "Centered cup from above, steam climbing into the headline",
  typography: "Condensed bold Hebrew sans, huge, tight leading",
  color: "Deep espresso brown with cream",
  materiality: "Paper grain and coffee stains",
  imagery: "Top-down product photo of the real cup",
  emotion: "Warm morning ritual",
  pros: "Simple and ownable",
  cons: "Needs a good photo",
  cost: "free",
  ...o,
});

describe("directions", () => {
  it("colour-and-font variants of one idea are sent back; three real directions pass", () => {
    const same = [dir("A", {}), dir("B", { color: "Electric blue with lemon yellow accents", typography: "Light serif italic Latin display" }), dir("C", { color: "Black and white only", typography: "Mono typewriter face" })];
    expect(directionProblems(same).length).toBeGreaterThan(0);
    expect(directionProblems([dir("A", {})])[0]).toMatch(/at least 3/);
    const real = [
      dir("Steam clock", {}),
      dir("Gig poster", { idea: "The café as tonight's venue: the menu billed like a concert lineup", composition: "Stacked full-bleed type blocks, no photo, ticket stub at the bottom", typography: "Wood-type style display, mixed sizes, rotated stamps", color: "Riso pink and fluoro orange overprint", materiality: "Risograph misregistration and torn poster paper", imagery: "Pure typography and drawn ticket shapes" }),
      dir("Regulars", { idea: "Portraits of the neighbourhood regulars and their usual order", composition: "Off-centre portrait, order written by hand in the empty space", typography: "Handwritten marker notes with a small grotesk caption", color: "Natural daylight tones, one green accent", materiality: "Polaroid frame and marker on paper", imagery: "Real customer photos with consent" }),
    ];
    expect(directionProblems(real)).toEqual([]);
  });
});

describe("visual language and toolbox", () => {
  it("each change is a version; an old version can be restored; businesses are separate", () => {
    updateVisualLanguage("a", { composition: "asymmetric, lots of air", rules: ["logo bottom right"] }, "first proposal");
    updateVisualLanguage("a", { composition: "dense poster grid" }, "owner asked for louder");
    expect(visualLanguage("a").data.composition).toBe("dense poster grid");
    restoreVisualLanguage("a", 1);
    expect(visualLanguage("a")).toMatchObject({ version: 3, data: { composition: "asymmetric, lots of air" } });
    expect(visualLanguage("b").version).toBe(0);
  });

  it("the designer changes one line, and every other line of the language stays", async () => {
    const tool = designTools("c", "agent").find((t) => t.name === "brand_visual_language")!;
    const save = (patch: object) => tool.run(tool.schema.parse({ action: "save", patch, note: "the owner said so", source: "owner" }) as never);
    await save({ composition: "asymmetric, lots of air", rules: ["logo bottom right"], minimalism: 4 });
    await save({ lighting: "low sun from the side" });
    expect(visualLanguage("c").data).toMatchObject({ composition: "asymmetric, lots of air", rules: ["logo bottom right"], minimalism: 4, lighting: "low sun from the side" });
  });

  it("the toolbox is honest: missing tools are listed as missing and unusable; AI video is never usable", () => {
    expect(usable("ai_video")).toBe(false);
    // 7D.4 built these; listed as usable only now that code, wiring and a test exist.
    for (const k of ["sharp_raster", "background_removal", "layers_masks"]) expect(usable(k)).toBe(true);
    expect(usable("html_css_render")).toBe(true);
    for (const c of TOOLBOX) if (!c.exists) expect(c.connected).toBe(false);
  });
});
