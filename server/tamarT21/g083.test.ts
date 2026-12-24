/**
 * T21, G083 (owner decisions 5, item 4): a price-only change never calls the concept team, on both paths, in both
 * markets, with the switch off and on. "Price-only" is structured state only: the job's recorded kind (adapt) and a
 * code diff of the previous job's verified facts (signals.priceOnly). Scripted model (no network, no money): the
 * calls are counted, the quality is not judged.
 *
 *  - reduced path (pipeline.ts step 2): a new job calls design_concepts once; a price-only change of it calls it 0
 *    times and carries the previous job's chosen direction (no model call); an adaptation that changes more than a
 *    price still calls the team (earlier rule kept);
 *  - chat path (ask_concept_team -> adJob.conceptStep): refused for a price-only change, with the carried direction
 *    on the table; still runs for a new job.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

type Call = { feature: string; prompt: string; system: string; images?: unknown[] };
const calls: Call[] = [];
let reply: (c: Call) => unknown = () => ({});
vi.mock("../llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: Call) => {
    calls.push(o);
    return reply(o);
  }),
}));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t21-g083-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../db");
const P = await import("../modules/design/pipeline");
const J = await import("../modules/design/adJob");
const { installTeam } = await import("../modules/team");
const { saveUpload } = await import("../modules/studio");
const { designTools } = await import("../modules/design/tools");
const sharp = (await import("sharp")).default;

afterEach(() => void delete process.env.TAMAR_GUIDANCE);
beforeAll(() => setDb(openDb(":memory:")));

const SERVICE = { he: { name: "כיכר שאור", price: "32 ₪", next: "35 ₪" }, it: { name: "Riparazione ombrelli", price: "12,00 €", next: "13,50 €" } };
let n = 0;
function fresh(market: "he" | "it"): string {
  const id = `${market}_g083_${++n}`;
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)").run(id, market === "he" ? "חנות הדוגמה" : "Bottega Prova", market, JSON.stringify({ services: [{ name: SERVICE[market].name, price: SERVICE[market].price }] }));
  installTeam(id);
  J.presetDelivery(id, { platform: "instagram_feed" as never, format: "portrait" as never });
  return id;
}
const setService = (ws: string, s: { name: string; price: string }) => db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [s] }), ws);
async function photo(ws: string) {
  const png = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: { r: 150, g: 120, b: 90 } } }).png().toBuffer();
  return saveUpload(ws, `g083_${++n}`, png.toString("base64"));
}

const LOOK: Record<string, string[]> = {
  "Morning queue": ["a long horizontal line of figures across the lower third", "small condensed caps", "cold blue dawn with one warm window", "wet pavement", "a wide street photo"],
  "Crumb macro": ["one macro texture filling the frame, type in a corner", "large old-style serif", "golden crust browns", "open crumb and flour dust", "an extreme close-up"],
  "Price board": ["a frontal chalk board, three rows of prices", "hand-lettered numerals", "black board, white chalk, one red mark", "slate and chalk dust", "a flat-lay of the board"],
};
const craft = (name: string, idea: string, seen: string) => ({ name, idea, composition: LOOK[name][0], typography: LOOK[name][1], color: LOOK[name][2], materiality: LOOK[name][3], imagery: LOOK[name][4], emotion: "e", pros: "p", cons: "c", cost: "free" as const, concept: { insight: `insight of ${name}`, need: "n", promise: `promise of ${name}`, seen, copyRole: "r", execution: "x", costEstimate: "free" }, reference: null });
const TEAM = { concepts: [craft("Morning queue", "the line outside before opening", "people waiting at dawn"), craft("Crumb macro", "the crumb as a landscape", "a macro of the crumb"), craft("Price board", "the chalk board with today's prices", "the board with three prices")] };
const t = "a reading of it";
const plan = (kind: "new" | "adapt") => ({ kind, brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "unknown" }, photo: { composition: t, light: t, color_texture: t, product_quality: t, distractions: "none", commercial_potential: t, improvements: t, brand_fit: t }, team_question: "three concepts", refs: { principle: "", emotion: "", composition: "", execution: "" } });
const DOC = (lang: string) => ({ background: "#1c120c", layers: [{ id: "photo", kind: "image", assetId: "$photo", x: 0, y: 300, w: 1080, h: 1050, fit: "cover", protected: true }, { id: "w", kind: "text", lang, text: lang === "he" ? "ניסוי" : "Prova", family: "Heebo", size: 150, x: 500, y: 80, w: 520, h: 200, fill: "#f3d9a4" }] });
const yes = { answer: "yes", why: "visible" };
const no = { answer: "no", why: "visible" };
const BLIND = { businessGuess: "x", offerSeen: "an offer", audienceGuess: "x", messageRead: "x", attention: "x", actionAsked: "x", feeling: "x", unclear: [], subject: "x", readingOrder: [], textRead: [], composition: "x", color: "x", typography: "x", mood: "x", firstImpression: "x", problemsSeen: [] };
const JUDGE = { dimensions: [{ dimension: "composition", score: 4, evidence: "the headline sits clear of the photo", fix: "" }], intentGap: "kept", topFixes: [], verdict: "ready_for_owner", commercial: { stopsScroll: yes, emotionOrDesire: yes, ideaOwnedByBusiness: yes, wantsToContact: yes, studioWorthy: yes, restatesBrief: no }, forOwner: "x" };

/** One reduced-path run; the produce answer picks the direction it is offered (index 0 and its listed name). */
async function run(ws: string, kind: "new" | "adapt", subject: string) {
  calls.length = 0;
  reply = (c) => {
    if (c.feature === "design_plan") return plan(kind);
    if (c.feature === "design_concepts") return TEAM;
    if (c.feature === "design_produce") {
      const name = /\n0\. ([^\n:]+)/.exec(c.prompt)?.[1]?.trim() ?? "Morning queue";
      return { decision: "choose", index: 0, name, reason: "it fits this brief", methods: ["local_processing", "creative_typography"], method_reason: "free methods: the photo and type carry it", prep: [], subject, rationale: "r", doc_json: JSON.stringify(DOC(ws.slice(0, 2))) };
    }
    if (c.feature === "design_critic_blind") return BLIND;
    if (c.feature === "design_critic_judge") return JUDGE;
    throw new Error(`unscripted ${c.feature}`);
  };
  const m = await photo(ws);
  const r = await P.runPipeline(ws, { request: ws.startsWith("he") ? "פוסט" : "un post", mediaId: m.id, fixes: 0 });
  const job = db().prepare("SELECT id, kind, directions_id FROM ad_jobs WHERE workspace_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(ws) as { id: string; kind: string; directions_id: string };
  return { r, job, features: calls.map((c) => c.feature), produce: calls.find((c) => c.feature === "design_produce")?.prompt ?? "" };
}
const count = (fs_: string[], f: string) => fs_.filter((x) => x === f).length;

for (const mode of ["off", "apply"] as const)
  for (const L of ["he", "it"] as const)
    describe(`G083 reduced path, ${L}, TAMAR_GUIDANCE ${mode}`, () => {
      it("a new job calls the team once; a price-only change of it calls the team 0 times and keeps the chosen direction", async () => {
        if (mode === "apply") process.env.TAMAR_GUIDANCE = "apply";
        const ws = fresh(L);
        const first = await run(ws, "new", `g083 a ${n}`);
        expect(count(first.features, "design_concepts")).toBe(1);
        expect(first.job.kind).toBe("new");
        const chosenBefore = J.getJob(ws, first.job.id)!.concepts.find((e) => e.outcome === "chosen")!.name!;
        setService(ws, { name: SERVICE[L].name, price: SERVICE[L].next });
        const second = await run(ws, "adapt", `g083 b ${n}`);
        expect(second.job.kind).toBe("adapt");
        expect(count(second.features, "design_concepts")).toBe(0);
        expect(second.r.steps.some((s) => s.step === "concepts_carried")).toBe(true);
        expect(second.produce).toContain("A price-only change of the previous ad: the team was not asked.");
        expect(second.produce).not.toContain("The team's concepts:");
        const j2 = J.getJob(ws, second.job.id)!;
        expect(j2.concepts.find((e) => e.outcome === "chosen")?.name).toBe(chosenBefore);
        // the same work runs after the choice (method, compose), as in the new job
        const steps = (r: typeof first) => r.r.steps.map((s) => s.step).filter((s) => s !== "concepts_carried" && s !== "ask_concept_team");
        expect(first.r.steps.some((s) => s.step === "ask_concept_team")).toBe(true);
        expect(second.r.steps.some((s) => s.step === "ask_concept_team")).toBe(false);
        expect(steps(second)).toEqual(steps(first));
        expect(steps(second)).toContain("compose_layers");
        // measured: one model call fewer per price-only job (the concept team's), nothing else removed
        expect(first.features.length - second.features.length).toBe(1);
        expect(second.features.filter((f) => f !== "design_concepts")).toEqual(first.features.filter((f) => f !== "design_concepts"));
        console.log(`[G083 ${L} ${mode}] new job calls: ${first.features.join(",")} | price-only calls: ${second.features.join(",")}`);
      });
      it("an adaptation that changes more than a price still asks the team (earlier rule kept)", async () => {
        if (mode === "apply") process.env.TAMAR_GUIDANCE = "apply";
        const ws = fresh(L);
        await run(ws, "new", `g083 c ${n}`);
        setService(ws, { name: `${SERVICE[L].name} 2`, price: SERVICE[L].next });
        const other = await run(ws, "adapt", `g083 d ${n}`);
        expect(other.job.kind).toBe("adapt");
        expect(count(other.features, "design_concepts")).toBe(1);
      });
    });

describe("G083 chat path: ask_concept_team (adJob.conceptStep), both markets", () => {
  for (const L of ["he", "it"] as const)
    it(`${L}: refused for a price-only change, the previous direction carried with no model call; still runs for a new job`, async () => {
      const ws = fresh(L);
      const first = await run(ws, "new", `g083 e ${n}`);
      const ask = designTools(ws, "designer").find((x) => x.name === "ask_concept_team")!;
      // a new job in chat: the team is asked (one call)
      const newJob = J.startJob(ws, { kind: "new", request: "x", mediaId: "", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" } });
      expect(J.conceptStep(newJob).askTeam).toBe(true);
      calls.length = 0;
      await ask.run({ question: "three concepts for the new ad" } as never);
      expect(calls.map((c) => c.feature)).toEqual(["design_concepts"]);
      J.finishJob(ws, newJob.id);
      db().prepare("UPDATE ad_jobs SET created_at = created_at - 100000 WHERE id = ?").run(newJob.id);
      // a price-only change of the first job
      setService(ws, { name: SERVICE[L].name, price: SERVICE[L].next });
      const adapt = J.startJob(ws, { kind: "adapt", request: "same ad, new price", mediaId: "", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" } });
      expect(J.conceptStep(adapt)).toMatchObject({ askTeam: false, writeOwn: true });
      calls.length = 0;
      const out = String(await ask.run({ question: "three concepts for the new price" } as never));
      expect(calls).toEqual([]);
      expect(out).toMatch(/^Not asked: a price-only change/);
      const chosen = J.getJob(ws, first.job.id)!.concepts.find((e) => e.outcome === "chosen")!.name!;
      expect(out).toContain(`0. ${chosen}`);
      // asked again: still no call, still the same carried direction (not saved twice)
      const again = String(await ask.run({ question: "again" } as never));
      expect(calls).toEqual([]);
      expect(J.openJob(ws)!.directionsId).toBe(/\((dd_[^)]+)\)/.exec(again)![1]);
      expect(J.openJob(ws)!.concepts.filter((e) => e.outcome === "offered").length).toBe(1);
    });
});
