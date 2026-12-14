import { describe, expect, it, beforeAll } from "vitest";
import { db, openDb, setDb } from "./db";
import { saveUpload } from "./modules/studio/index";
import { saveBrandKit } from "./modules/brandkit";
import { DEMO_KIT, FRAMES, TRACKS, cues, frame, pose } from "./modules/studio/motionKit";
import { BOX_SOUND_OF, VECTOR_ASSETS, soundEvents } from "./modules/studio/vectorFilm";
import { CATALOG, CHOICE_SYSTEM, ChoiceSchema, catalogText, choicePrompt, gateScene, inspectTransition, type BriefFacts, type Ctx } from "./modules/studio/sceneChoice";
import { brandFor, cacheKey, localCtx, makeBrandedFilm, routeFor, verifiedOffer, verifyOffer } from "./modules/studio/vectorBrand";

setDb(openDb(":memory:"));

// A 1x1 PNG: the logo upload only has to be a real raster image owned by the business.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const PAL = { primary: "#1d5c4a", secondary: "#2f7a61", accent: "#d9824b", ink: "#13211c", paper: "#f6eedd" };
const BRIEF = "מוכרים קופסאות קרטון מתקפלות במיתוג אישי. הלקוח מספק לוגו.";
const WORDS = { title: "כותרת של העסק", service: "השירות של העסק", cta: "לפעולה" };
const PICK = { scene: "box" as const, reason: "The action shows the branded carton.", evidence: "קופסאות קרטון מתקפלות במיתוג אישי", needsClarification: false };

function business(id: string, kit: Record<string, unknown> = {}, o: { logo?: boolean; offer?: boolean } = {}) {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?, 'he', 'pro', 0)").run(id, `עסק ${id}`);
  const logo = o.logo === false ? "" : saveUpload(id, "logo.png", PNG).id;
  saveBrandKit(id, { name: `מותג ${id}`, palette: PAL, font: "frank-ruhl-libre", bodyFont: "assistant", ...kit, logoMediaId: logo } as never);
  if (o.offer !== false) verifyOffer(id, "custom-folding-carton");
  return id;
}

beforeAll(() => {
  business("ka");
  business("kb", { palette: { primary: "#7a1f3d", secondary: "#a33a5a", accent: "#ffd34d", ink: "#1e0b12", paper: "#fff8ea" }, font: "rubik", bodyFont: "rubik", motion: "snap" });
});

describe("scene choice (what the agent sees and what the host checks)", () => {
  it("the agent's prompt holds the catalog and the brief, never an answer key", () => {
    const p = choicePrompt(BRIEF);
    expect(p).toContain(BRIEF);
    for (const id of Object.keys(CATALOG)) expect(catalogText()).toContain(`- ${id}:`);
    expect(CHOICE_SYSTEM + p).not.toMatch(/expected|score|answer key|a\d+\b/i);
    expect(ChoiceSchema.safeParse(PICK).success).toBe(true);
    expect(ChoiceSchema.safeParse({ ...PICK, scene: "rocket" }).success).toBe(false);
  });

  const facts = (o: Partial<BriefFacts> = {}): BriefFacts => ({ text: BRIEF, owner: "x", offerId: "custom-folding-carton", offerVerified: true, format: "reel-916", frames: 180, fps: 30, kit: { owner: "x", status: "verified", logoId: "l", fontId: "f", paletteId: "p", version: "v", rhythm: "lyrical" }, ...o });
  const ctx = (o: Partial<Ctx> = {}): Ctx => ({ mode: "local-preview", vector: true, synthetic: true, production: false, available: ["coffee", "print", "book", "notebook", "box"], assets: { x: ["l", "f", "p"] }, ...o });

  it("the gate lets a supported, evidenced choice through and stops everything else", () => {
    expect(gateScene(ctx(), facts(), PICK)).toMatchObject({ route: "preview", scene: "box" });
    expect(gateScene(ctx({ vector: false }), facts(), PICK)).toEqual({ route: "original", reason: "disabled" });
    expect(gateScene(ctx({ production: true }), facts(), PICK).route).toBe("original");
    expect(gateScene(ctx(), facts({ offerVerified: false }), PICK)).toMatchObject({ reason: "uncertain-offer" });
    expect(gateScene(ctx(), facts({ fps: 25 }), PICK)).toMatchObject({ reason: "unsupported-format" });
    expect(gateScene(ctx(), facts(), { ...PICK, scene: "original" })).toMatchObject({ reason: "agent-declined" });
    expect(gateScene(ctx(), facts(), { ...PICK, scene: "print" })).toMatchObject({ reason: "meaning-mismatch" });
    expect(gateScene(ctx({ available: ["print"] }), facts(), PICK)).toMatchObject({ reason: "missing-scene" });
    expect(gateScene(ctx(), facts(), { ...PICK, evidence: "קופסאות עץ" })).toMatchObject({ reason: "missing-evidence" });
    expect(gateScene(ctx(), facts(), { ...PICK, evidence: "קופ" })).toMatchObject({ reason: "missing-evidence" });
    expect(gateScene(ctx({ assets: { y: ["l", "f", "p"] } }), facts(), PICK)).toMatchObject({ reason: "kit-unavailable" });
    expect(gateScene(ctx(), facts({ kit: { ...facts().kit!, owner: "y" } }), PICK)).toMatchObject({ reason: "kit-unavailable" });
    expect(gateScene(ctx(), facts({ kit: { ...facts().kit!, rhythm: "wobbly" } }), PICK)).toMatchObject({ reason: "unknown-rhythm" });
  });

  it("blank frames: a planned transition goes to a person, anything else is a fault", () => {
    expect(inspectTransition([], [])).toEqual({ status: "no-detection" });
    expect(inspectTransition([387, 388, 389], [387, 388, 389])).toEqual({ status: "human-review", frames: [387, 388, 389] });
    expect(inspectTransition([387, 388, 389], [387, 388])).toMatchObject({ status: "unexpected-blank" });
  });
});

describe("the folding carton", () => {
  it("is seekable, deterministic and safe; joined parts never jump", () => {
    for (const r of ["lyrical", "snap"] as const) {
      for (let f = 0; f < FRAMES; f += 9) {
        const svg = frame("box", f, { rhythm: r });
        expect(svg).toMatch(/^<svg/);
        expect(svg).not.toMatch(/NaN|undefined|Infinity|<script/);
        expect(svg).toBe(frame("box", f, { rhythm: r }));
      }
      expect(() => pose(FRAMES, r)).toThrow();
    }
    expect(() => pose(0, "wobbly" as never)).toThrow();
  });

  it("only a raster image is drawn as the logo", () => {
    const bad = frame("box", 179, { ...WORDS, kit: { ...DEMO_KIT, logo: "javascript:alert(1)" } });
    expect(bad).not.toMatch(/javascript:|href=/);
    const svgLogo = frame("box", 179, { ...WORDS, kit: { ...DEMO_KIT, logo: "data:image/svg+xml;base64,PHN2Zz4=" } });
    expect(svgLogo).not.toMatch(/image\/svg/);
    expect(frame("box", 179, { ...WORDS, kit: { ...DEMO_KIT, logo: `data:image/png;base64,${PNG}` } })).toMatch(/data-ad="logo"/);
  });

  it("the sounds come from the fold and lock moments of the chosen rhythm", () => {
    for (const r of ["lyrical", "snap"] as const) {
      const ev = soundEvents("box", "seed", r);
      expect(ev.map((e) => e.kind)).toEqual(["land", "land", "land", "land", "press", "sig"]);
      expect(ev.map((e) => Math.round(e.t * 30))).toEqual(Object.values(TRACKS[r]));
    }
    expect(Object.keys(BOX_SOUND_OF)).toEqual(cues("box").map((c) => c.name));
    expect(VECTOR_ASSETS.find((a) => a.name.startsWith("folding carton"))!.misleading).toMatch(/no tabs, glue/);
  });
});

describe("the real brand kit", () => {
  it("each business gets its own logo, fonts, palette and rhythm, and nothing else's", () => {
    const a = brandFor("ka"), b = brandFor("kb");
    if (!a.ok || !b.ok) throw new Error("kits should be ready");
    expect(a.kit.logo).toMatch(/^data:image\/png;base64,/);
    expect(a.facts.owner).toBe("ka");
    expect(a.assets.filter((x) => b.assets.includes(x))).toEqual([]);
    expect(a.facts.rhythm).toBe("lyrical");
    expect(b.facts.rhythm).toBe("snap");
    expect(a.css).toMatch(/font-family:'Display'/);
    expect(brandFor("ka")).toEqual(a);
    const copy = { headline: "h", service: "s", cta: "c" };
    expect(cacheKey("ka", a.facts.version, copy, "box", "lyrical")).toBe(cacheKey("ka", a.facts.version, copy, "box", "lyrical"));
    expect(cacheKey("ka", a.facts.version, copy, "box", "lyrical")).not.toBe(cacheKey("kb", a.facts.version, copy, "box", "lyrical"));
    expect(cacheKey("ka", a.facts.version, copy, "box", "lyrical")).not.toBe(cacheKey("ka", a.facts.version, copy, "box", "snap"));
  });

  it("the same brief goes to the drawn route for each business, in its own kit", () => {
    process.env.STUDIO_VECTOR = "on";
    try {
      const ra = routeFor("ka", BRIEF, PICK).route, rb = routeFor("kb", BRIEF, PICK).route;
      expect(ra).toMatchObject({ route: "preview", scene: "box", owner: "ka" });
      expect(rb).toMatchObject({ route: "preview", scene: "box", owner: "kb" });
      if (ra.route === "preview" && rb.route === "preview") expect(ra.kit.logoId).not.toBe(rb.kit.logoId);
    } finally {
      delete process.env.STUDIO_VECTOR;
    }
  });

  it("falls back to the usual route when anything is missing", () => {
    process.env.STUDIO_VECTOR = "on";
    try {
      business("nologo", {}, { logo: false });
      expect(routeFor("nologo", BRIEF, PICK).route).toEqual({ route: "original", reason: "kit-unavailable:no-logo" });
      business("lowc", { palette: { ...PAL, ink: "#c9c0b0" } });
      expect(routeFor("lowc", BRIEF, PICK).route).toEqual({ route: "original", reason: "kit-unavailable:low-contrast" });
      business("latin", {});
      const kit = JSON.parse((db().prepare("SELECT brand_kit FROM workspaces WHERE id = 'latin'").get() as { brand_kit: string }).brand_kit);
      db().prepare("UPDATE workspaces SET brand_kit = ? WHERE id = 'latin'").run(JSON.stringify({ ...kit, font: "anton" }));
      expect(routeFor("latin", BRIEF, PICK).route).toEqual({ route: "original", reason: "kit-unavailable:font-unavailable" });
      business("nooffer", {}, { offer: false });
      expect(verifiedOffer("nooffer")).toBeNull();
      expect(routeFor("nooffer", BRIEF, PICK).route).toEqual({ route: "original", reason: "uncertain-offer" });
      expect(() => verifyOffer("nooffer", "made-up-service")).toThrow();
      // Another business's logo id is not this business's logo.
      business("borrow", {});
      const other = JSON.parse((db().prepare("SELECT brand_kit FROM workspaces WHERE id = 'ka'").get() as { brand_kit: string }).brand_kit).logoMediaId;
      saveBrandKit("borrow", { logoMediaId: other } as never);
      expect(routeFor("borrow", BRIEF, PICK).route).toEqual({ route: "original", reason: "kit-unavailable:no-logo" });
      // Business A's brief with business B's kit facts.
      const b = brandFor("kb");
      if (!b.ok) throw new Error("kb");
      expect(gateScene(localCtx({ ka: [], kb: b.assets }), { text: BRIEF, owner: "ka", offerId: "custom-folding-carton", offerVerified: true, format: "reel-916", frames: 180, fps: 30, kit: b.facts }, PICK)).toEqual({ route: "original", reason: "kit-unavailable" });
    } finally {
      delete process.env.STUDIO_VECTOR;
    }
  });

  it("is off unless the flag is on: the usual route is unchanged", async () => {
    expect(routeFor("ka", BRIEF, PICK).route).toEqual({ route: "original", reason: "disabled" });
    expect(await makeBrandedFilm("ka", BRIEF, PICK)).toEqual({ route: { route: "original", reason: "disabled" }, film: null });
  });

  it("the notebook takes the kit's colours; the ordered letter stays apart from the logo", () => {
    const a = brandFor("ka");
    if (!a.ok) throw new Error("ka");
    const svg = frame("notebook", 150, { ...WORDS, kit: a.kit, letter: "מ" });
    expect(svg).toContain(a.kit.primary);
    expect(svg).toMatch(/data-ad="logo"/);
    expect(svg).toMatch(/>מ</);
    expect(frame("notebook", 150, { letter: "מ" })).not.toMatch(/data-ad="logo"/);
  });
});
