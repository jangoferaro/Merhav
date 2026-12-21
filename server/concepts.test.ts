/**
 * 7D.5 parts 6/7 (proofs 9, 10): Alon and Adi's concepts in ONE call, references by facet and across industries
 * (kept on the job, with the principle applied), and the order the concepts are weighed in kept apart from the
 * order they were written in. The model is scripted: no money.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

const calls: { feature: string; prompt: string }[] = [];
let reply: (prompt: string) => unknown = () => ({});
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { feature: string; prompt: string }) => {
    calls.push(o);
    return reply(o.prompt);
  }),
}));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "concepts-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("./db");
const J = await import("./modules/design/adJob");
const C = await import("./modules/design/concepts");
const D = await import("./modules/design/directions");

const WS = "clay";
beforeAll(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,'חרסית','he','pro',0,?)").run(WS, JSON.stringify({ services: [{ name: "סדנה זוגית", price: "420 ₪" }] }));
});

const craft = (name: string, idea: string, composition: string, typography: string, color: string, materiality: string, imagery: string) => ({ name, idea, composition, typography, color, materiality, imagery, emotion: "closeness", pros: "warm and clear", cons: "needs a tight crop", cost: "free" as const });
const team = (refId: string) => ({
  concepts: [
    { ...craft("A gift from the hands", "each partner makes a cup for the other", "two hands on one pot, headline above", "large humanist serif", "terracotta and cream", "raw clay grain", "the owner's photo of the pot"), concept: { insight: "couples remember what they made for each other", need: "a shared evening that is not another dinner", promise: "a two-person workshop for 420 ₪ with all materials", seen: "two pairs of hands around one wet pot", copyRole: "names the gift; the price says it is for two", execution: "the photo cut out with SAM, warm local grade", costEstimate: "free" }, reference: { id: refId, principleApplied: "one physical action stands for the whole relationship" } },
    { ...craft("Three steps in clay", "the evening as three numbered moments", "three stacked panels like a comic strip", "condensed sans numbers", "black, white and one clay accent", "paper print texture", "three crops of the same photo"), concept: { insight: "beginners fear they will not know what to do", need: "to know the evening is guided step by step", promise: "a guided workshop, no experience needed", seen: "three moments: centring, shaping, the finished pot", copyRole: "numbers carry the reassurance", execution: "three crops set in code", costEstimate: "free" }, reference: null },
    { ...craft("Never touched clay?", "a question that turns the fear into the invitation", "type only on a clay-coloured field with a thumbprint", "very large question in Hebrew", "clay orange field", "a pressed thumbprint texture", "no photo, a thumbprint drawn in code"), concept: { insight: "curiosity beats fear when it is named", need: "permission to be a beginner", promise: "a first time in clay, together", seen: "a huge question and one thumbprint", copyRole: "the question is the whole ad", execution: "typography and a vector thumbprint", costEstimate: "free" }, reference: null },
  ],
});

describe("references (part 7, proof 9)", () => {
  it("are retrieved by facet across industries, and the facet that matched is kept", () => {
    const hits = C.retrieveRefs({ principle: "one simple physical action stands for the whole idea", emotion: "warm closeness between people", execution: "cut-out photo with typography" }, 5);
    expect(hits.length).toBeGreaterThan(0);
    for (const h of hits) {
      expect(["principle", "emotion", "execution"]).toContain(h.hit.facet);
      expect(h.hit.principle.length).toBeGreaterThan(10);
      expect(h.ref.status).toBe("analysed");
    }
    // Not filtered by industry: what matches comes from more than one area.
    expect(new Set(hits.map((h) => h.hit.industry)).size).toBeGreaterThan(1);
  });
});

describe("Alon and Adi's concepts (part 6, proof 10)", () => {
  it("come in one call, from the brief, the photo reading and the verified facts; the reference used was retrieved", async () => {
    J.presetDelivery(WS, { platform: "instagram_feed", format: "portrait" });
    const job = J.startJob(WS, { request: "פרסומת לסדנה הזוגית", mediaId: "m1", brief: { sells: "סדנת קדרות זוגית", audience: "זוגות", goal: "הרשמות", stopper: "ידיים בחימר", desire: "ערב משותף", unique: "כל אחד מכין כלי לשני" } as never });
    J.setPhoto(WS, job.id, { assetId: "a1", composition: "tall pot centred", light: "soft daylight", colorTexture: "terracotta", productQuality: "good", distractions: "a hand at the right edge, bottles at the left", commercialPotential: "high", improvements: "cut out the pot", brandFit: "warm", measured: {} as never });
    reply = (prompt) => team(prompt.match(/^- (\S+) \(/m)![1]);
    const r = await C.conceptTeam(WS, J.getJob(WS, job.id)!, "how do we sell an evening for two from a photo of one pot?", { principle: "one physical action stands for a relationship", emotion: "warm closeness between people", execution: "cut-out photo and large type" });
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].feature).toBe("design_concepts");
    expect(calls[0].prompt).toMatch(/Verified facts: סדנה זוגית — 420 ₪/);
    expect(calls[0].prompt).toMatch(/distractions a hand at the right edge/);
    const refs = JSON.parse((db().prepare("SELECT refs FROM ad_jobs WHERE id = ?").get(job.id) as { refs: string }).refs) as { id: string; facet: string }[];
    expect(refs.length).toBeGreaterThan(0);
    const saved = D.getDirections(WS, (r as { id: string }).id)!;
    const gift = saved.directions.find((d) => d.name === "A gift from the hands")!;
    expect(refs.map((x) => x.id)).toContain(gift.reference!.id);
    expect(gift.concept!.promise).toMatch(/420 ₪/);
  });

  it("refuses three looks of one concept, and a reference that was not retrieved", async () => {
    const job = J.openJob(WS)!;
    const same = team("x");
    same.concepts[1] = { ...same.concepts[0], name: "Gift, blue", color: "blue", typography: "thin sans", materiality: "gloss", composition: "pot centred, headline below", imagery: "the same photo, cooled", reference: null } as never;
    reply = () => same;
    const r = await C.conceptTeam(WS, J.getJob(WS, job.id)!, "again");
    expect(r.ok).toBe(false);
    const why = (r as { problems: string[] }).problems.join(" | ");
    expect(why).toMatch(/"A gift from the hands" and "Gift, blue" are one concept/);
    expect(why).toMatch(/names a reference that was not given \(x\)/);
  });
});

describe("order (part 6)", () => {
  it("the shown order is shuffled and kept apart from the written order; the stats count both", () => {
    const ds = team("r").concepts.map(({ reference: _r, ...d }) => d) as unknown as import("./modules/design/directions").DesignDirection[];
    const a = D.saveDirections(WS, "b", ds, { seed: 7 });
    expect([...a.written].sort()).toEqual([0, 1, 2]);
    expect(a.shown.map((d) => d.name)).toEqual(a.written.map((w) => ds[w].name));
    const firstWritten = a.written.indexOf(0);
    D.chooseDirection(WS, a.id, firstWritten, "the strongest insight");
    const s = D.orderStats(WS);
    expect(s.byWritten[0]).toBeGreaterThanOrEqual(1);
    expect(s.byShown[firstWritten]).toBeGreaterThanOrEqual(1);
    process.env.DIRECTIONS_SHUFFLE = "0";
    expect(D.saveDirections(WS, "b", ds).written).toEqual([0, 1, 2]);
    delete process.env.DIRECTIONS_SHUFFLE;
  });
});
