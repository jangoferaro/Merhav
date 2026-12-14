import { describe, it, expect } from "vitest";
import { library, grade, dedupe, ingest, retrieve, refreshPlan, type Unit } from "./modules/studio/creative/units.js";
import { estimate, PRICES } from "./modules/studio/creative/costs.js";
import { TECHNIQUES, noAiVideo } from "./modules/studio/creative/techniques.js";
import { sameFilm, brandFaults, type BrandIdentity, type CampaignDirection } from "./modules/studio/creative/artSystem.js";
import { check, antiPatterns, verdict, DIMENSIONS, type Judgement } from "./modules/studio/creative/critic.js";
import { review, costSheet, QUESTIONS, type Direction } from "./modules/studio/creative/directions.js";
import { SWIM_DIRECTIONS, SWIM_SECONDS } from "../scripts/studio-lab/phase6c/swim-directions.js";

const units = library();
const base = units.find((u) => u.id === "lupina-immersion-pool-anxiety-split-screen")!;

describe("creative units", () => {
  it("the library on disk is valid, deduplicated and never claims a viewing", () => {
    expect(units.length).toBeGreaterThanOrEqual(30);
    expect(dedupe(units).dropped).toEqual([]);
    expect(units.filter((u) => u.evidence === "watched")).toEqual([]);
    for (const u of units) expect(grade(u).grade).toBeLessThanOrEqual(u.evidence === "page-text" ? 4 : 5);
  });

  it("text alone tops out at 4, and a false viewing claim is rejected on ingest", () => {
    const rich = { ...base, evidence: "page-text" as const, composition: "x", color: "x", typography: "x", lighting: "x", materiality: "x", camera: "x", motion: "x" };
    expect(grade(rich).grade).toBe(4);
    const liar = { ...base, id: "liar-unit", observed: "We watched the film twice and in the film we see a boy." };
    const r = ingest(units, [liar]);
    expect(r.added).toEqual([]);
    expect(r.rejected[0].errors.join()).toMatch(/viewing/);
  });

  it("drops the same mechanism filed twice and keeps the better unit", () => {
    const copy: Unit = { ...base, id: "pool-copy", source: { ...base.source, url: "https://example.com/other" }, evidence: "page-text", composition: "not stated in source" };
    const r = dedupe([copy, base]);
    expect(r.kept.map((u) => u.id)).toContain(base.id);
    expect(r.dropped).toEqual([{ id: "pool-copy", dupOf: base.id, why: "same mechanism" }]);
  });

  it("rejects malformed units with the field named", () => {
    const r = ingest([], [{ ...base, id: "Bad Id", source: { ...base.source, url: "http://x.com" } }]);
    expect(r.rejected[0].errors.some((e) => e.startsWith("id"))).toBe(true);
    expect(r.rejected[0].errors.some((e) => e.startsWith("source.url"))).toBe(true);
  });

  it("retrieves for a brief, one unit per studio", () => {
    const hits = retrieve(units, { text: "child afraid of water pool anxiety", n: 5 });
    expect(hits[0].unit.id).toBe(base.id);
    const studios = hits.map((h) => h.unit.source.studio);
    expect(new Set(studios).size).toBe(studios.length);
  });

  it("plans a refresh without fetching anything", () => {
    expect(refreshPlan(units, "2026-12-20")).toEqual([]);
    const plan = refreshPlan(units, "2027-08-01");
    expect(plan.length).toBe(units.length);
    expect(plan[0]).toHaveProperty("url");
  });
});

describe("costs and techniques", () => {
  it("names prices we have not confirmed", () => {
    const e = estimate([{ price: "img2-tall-high", qty: 2, why: "plates" }, { price: "local", qty: 1, why: "render" }]);
    expect(e.usd).toBe(0.33);
    expect(e.unchecked).toEqual(["img2-tall-high"]);
    expect(PRICES.every((p) => p.source.length > 0)).toBe(true);
  });

  it("covers A..J once each", () => {
    expect(TECHNIQUES.map((t) => t.letter).join("")).toBe("ABCDEFGHIJ");
  });

  it("refuses AI video and generated frame sequences", () => {
    expect(noAiVideo([{ tool: "Runway Gen-4", kind: "still", count: 1 }], 15)).toHaveLength(1);
    expect(noAiVideo([{ tool: "gpt-image-2", kind: "frames", count: 1 }], 15)).toHaveLength(1);
    expect(noAiVideo([{ tool: "gpt-image-2", kind: "still", count: 30 }], 15)[0]).toMatch(/frame sequence/);
    expect(noAiVideo([{ tool: "gpt-image-2", kind: "still", count: 6 }], 15)).toEqual([]);
  });
});

const vet: BrandIdentity = { business: "Dr Paws", palette: { ink: "#222222", paper: "#ffffff", accent: "#a4512f", extra: [] }, type: { display: "Fredoka", text: "Assistant" }, voice: "calm warm", motifs: ["paw"], never: ["needle close-up"] };
const swim: BrandIdentity = { business: "Roni Swim", palette: { ink: "#0b3a46", paper: "#fff4e2", accent: "#1f6f78", extra: [] }, type: { display: "Fredoka", text: "Assistant" }, voice: "brave gentle", motifs: ["wave"], never: [] };
const shots = (a: string[]) => a.map((action, i) => ({ seconds: 3, subject: "hero", action, framing: (["close", "wide", "medium"] as const)[i % 3], camera: "push" as const }));
const film = (idea: string, mechanism: string, acts: string[], technique: CampaignDirection["technique"] = ["vector"]): CampaignDirection => ({ brief: "b", idea, mechanism, technique, shots: shots(acts), storyColors: [] });

describe("art direction system", () => {
  it("sees one film recoloured for two businesses", () => {
    const a = film("Dr Paws: a worried owner smiles when the pet is fine", "problem then relief then logo", ["worried face", "pet checked", "smile", "logo"]);
    const b = film("Roni Swim: a worried owner smiles when the pet is fine", "problem then relief then logo", ["worried face", "pet checked", "smile", "logo"]);
    expect(sameFilm({ c: a, b: vet }, { c: b, b: swim }).same).toBe(true);
  });

  it("tells two different films apart", () => {
    const a = film("a worried owner smiles when the pet is fine", "problem then relief then logo", ["worried face", "pet checked", "smile", "logo"]);
    const b: CampaignDirection = { ...film("letters hang from the pool edge and let go", "the sentence is the grip, release rebuilds it", ["letters fold", "letters sink", "bubbles rise"], ["kinetic-type"]), shots: [{ seconds: 5, subject: "letters", action: "fold over edge", framing: "extreme-close", camera: "tilt" }, { seconds: 5, subject: "letters", action: "sink", framing: "abstract", camera: "locked" }] };
    expect(sameFilm({ c: a, b: vet }, { c: b, b: swim }).same).toBe(false);
  });

  it("flags a story colour that is a brand colour and a thing the brand never does", () => {
    const c = { ...film("x", "y", ["a needle close-up on the dog"]), storyColors: [{ hex: "#A4512F", job: "warmth" }] };
    expect(brandFaults(c, vet)).toHaveLength(2);
  });
});

describe("art critic", () => {
  const all = (score: number, via: "seen" | "heard" = "seen"): Judgement[] => DIMENSIONS.map((d) => ({ dimension: d, score, evidence: [{ at: 2, via: d === "sound-design" ? "heard" : via, what: "letters fold over the edge" }], fix: "" }));

  it("does not judge sound without audio, or frames it was not shown", () => {
    const c = check(all(4), { seconds: 10, frames: [6], audio: false });
    expect(c.find((x) => x.dimension === "sound-design")!.status).toBe("not judged");
    expect(c.find((x) => x.dimension === "composition")!.problems.join()).toMatch(/no frame was shown/);
  });

  it("passes strong, evidenced judgements and fails weak ones without a fix", () => {
    const m = { seconds: 10, frames: [2], audio: true };
    expect(verdict(check(all(4), m), []).pass).toBe(true);
    const weak = all(4).map((j) => (j.dimension === "lighting" ? { ...j, score: 2 } : j));
    const c = check(weak, m);
    expect(c.find((x) => x.dimension === "lighting")!.problems.join()).toMatch(/fix/);
    expect(verdict(c, []).reasons.join()).toMatch(/lighting/);
  });

  it("detects anti-patterns from the film's structure", () => {
    const f = antiPatterns({
      shownActions: ["the child swims"],
      shots: [
        { t0: 0, t1: 3, layers: [{ kind: "photo", motion: "kenburns" }, { kind: "type", motion: "fade", textPx: 60, text: "Book now" }, { kind: "type", motion: "fade", textPx: 56, text: "Pool" }] },
        { t0: 3, t1: 6, layers: [{ kind: "photo", motion: "kenburns" }, { kind: "type", motion: "none", text: "The child swims" }], events: [{ t: 4, what: "a splash", worldReacts: false }] },
        { t0: 6, t1: 9, layers: [{ kind: "icon", motion: "slide" }, { kind: "icon", motion: "none" }, { kind: "icon", motion: "none" }, { kind: "icon", motion: "none" }] },
      ],
    });
    const got = new Set(f.filter((x) => !("needs" in x)).map((x) => x.pattern));
    for (const p of ["slideshow", "stock-with-headline", "flat-type-hierarchy", "copy-explains", "dead-environment", "icon-collection", "unjustified-motion"]) expect(got).toContain(p);
    expect(f.filter((x) => "needs" in x).map((x) => x.pattern)).toEqual(["broken-anatomy", "generic-template"]);
  });
});

describe("creative director", () => {
  it("asks the questions before directions", () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(8);
  });

  it("the three swim directions differ in substance, justify their technique and make no AI video", () => {
    expect(review(SWIM_DIRECTIONS, SWIM_SECONDS)).toEqual([]);
    const sheet = costSheet(SWIM_DIRECTIONS);
    expect(sheet.every((s) => s.usd < 1.5)).toBe(true);
    for (const d of SWIM_DIRECTIONS) for (const r of d.references) expect(units.some((u) => u.id === r)).toBe(true);
  });

  it("flags a lazy technique choice, a clone and a missing third direction", () => {
    const [a, b] = SWIM_DIRECTIONS;
    const lazy: Direction = { ...a, whyTechnique: "Because the vector engine is already available and cheap to run today." };
    const clone: Direction = { ...a, id: "clone" };
    const issues = review([lazy, clone], SWIM_SECONDS).join("\n");
    expect(issues).toMatch(/at least 3/);
    expect(issues).toMatch(/convenience/);
    expect(issues).toMatch(/clone/);
    expect(review([a, b], SWIM_SECONDS)).toHaveLength(1);
  });
});
