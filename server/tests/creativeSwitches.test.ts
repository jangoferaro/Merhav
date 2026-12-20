/**
 * The creative lead's switches (server/profession/creative): CREATIVE_FREEDOM (team 7's product fixes E1-E5) and
 * CREATIVE_CARDS (the small he/it knowledge layer at a new concept). Mock model only: generateStructured is replaced
 * by a recorder that checks its answer against the asked schema (as the real call does), and agent turns go to a
 * scripted fake stream (economy7d14/capture.ts). No key, no network, no money.
 *
 * Nothing here says anything about creative quality: these tests prove wiring only (what text reaches which call,
 * what is accepted, what is kept).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "creative-sw-"));
process.env.DATA_DIR = tmp;
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
delete process.env.CREATIVE_FREEDOM;
delete process.env.CREATIVE_CARDS;

// ------------------------------------------------------------------ the mock model (structured calls)
type Call = { feature: string; system: string; prompt: string; schema: unknown };
const calls: Call[] = [];
let answer: (feature: string) => unknown = () => ({});
vi.mock("../llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: async (o: { feature: string; system: string; prompt: string; schema: z.ZodType }) => {
    calls.push({ feature: o.feature, system: o.system, prompt: o.prompt, schema: z.toJSONSchema(o.schema, { io: "input", unrepresentable: "any" }) });
    return o.schema.parse(answer(o.feature));
  },
}));
// The reference bank's run id is random (brief.ts): fixed while a capture runs, so two captures can be compared.
let fixedUUID: string | null = null;
vi.mock("node:crypto", async (orig) => {
  const o = (await orig()) as typeof import("node:crypto");
  return { ...o, default: o, randomUUID: () => (fixedUUID ?? o.randomUUID()) as `${string}-${string}-${string}-${string}-${string}` };
});

const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { db, openDb, setDb } = await import("../db");
setDb(openDb(":memory:"));
const { installFakeModel } = await import("../economy7d14/capture");
const { NOW_LINE_RE } = await import("../../shared/time");
const { installTeam } = await import("../modules/team");
const { listAgents, runAgentTurn } = await import("../modules/agents");
const { noteOwnerPermissionChange } = await import("../precedence");
const J = await import("../modules/design/adJob");
const D = await import("../modules/design/directions");
const C = await import("../modules/design/concepts");
const { adTools } = await import("../modules/design/adTools");
const { crackBrief } = await import("../modules/studio/brief");
const P = await import("../modules/studio/production");
const { productionTools, handoffRoute } = await import("../modules/studio/productionTools");
const { buildTools } = await import("../modules/tools");
const { saveUpload } = await import("../modules/studio");
const K = await import("../profession/creative/cards");
const { CORE } = await import("../profession/creative/core");
const { HE } = await import("../profession/creative/locales/he");
const { IT } = await import("../profession/creative/locales/it");
const { checkProfession } = await import("../profession/core");

type M = "he" | "it";
const HEB = /[\u0590-\u05FF]/;
const BIZ = {
  he: { name: "מספרת הפינה", desc: "מספרה שכונתית קטנה", profile: { services: [{ name: "תספורת גברים", price: "₪70" }], address: "רחוב הגפן 4, חדרה" } },
  it: { name: "Barbiere dell'angolo", desc: "una piccola barberia di quartiere", profile: { services: [{ name: "Taglio uomo", price: "18 €" }], address: "Via dei Mille 4, Lucca" } },
} as const;
const brief = { sells: "a haircut for men", audience: "neighbours", goal: "bookings by phone", stopper: "the chair by the window", desire: "feeling fresh", unique: "open early" };

/** Three concepts that pass the product's own checks (every pair differs in idea, composition and concept fields). */
const WORDS = [
  ["alarm", "dawn", "kettle", "shutter", "pigeon", "tram"],
  ["mirror", "grandfather", "photograph", "album", "wedding", "tie"],
  ["comb", "orchestra", "metronome", "rhythm", "drummer", "tempo"],
];
const concept = (i: number) => {
  const w = WORDS[i];
  const t = (k: number) => `${w[k % 6]} ${w[(k + 1) % 6]} ${w[(k + 2) % 6]} field${i}${k}`;
  return {
    name: `Concept ${w[0]}`,
    idea: t(0),
    composition: t(1),
    typography: t(2),
    color: t(3),
    materiality: t(4),
    imagery: t(5),
    emotion: `feel ${w[1]}`,
    pros: `pro ${w[2]}`,
    cons: `con ${w[3]}`,
    cost: "free",
    concept: { insight: t(0), need: t(1), promise: t(2), seen: t(3), copyRole: t(4), execution: t(5), costEstimate: "free: type" },
    reference: null,
  };
};
const briefAnswer = (n: number) => ({ customer: "c", moment: "m", tension: "t", truth: "tr", promise: "p", concepts: Array.from({ length: n }, (_, i) => ({ idea: `idea ${i}`, how: "h", onlyUs: "o" })), chosen: 0, format: "words", why: "w", avoid: [] });
let conceptCount = 3;
answer = (f) => (f === "design_concepts" ? { concepts: Array.from({ length: conceptCount }, (_, i) => concept(i)) } : f === "creative-brief" ? briefAnswer(conceptCount) : {});

let n = 0;
function business(m: M) {
  const ws = `cs_${m}_${++n}`;
  const b = BIZ[m];
  db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',0,?)").run(ws, b.name, b.desc, m, JSON.stringify(b.profile));
  installTeam(ws);
  return ws;
}
const agentOf = (ws: string, key: string) => listAgents(ws).find((a) => a.catalog_key === key)!;
const newJob = (ws: string, kind: "new" | "adapt" = "new") => J.startJob(ws, { request: "a post for the morning haircut", mediaId: "", brief, platform: "instagram_feed", kind });

// ------------------------------------------------------------------ captures
const FIXED_NOW = Date.UTC(2026, 11, 20, 9, 0, 0);
async function captureConcept(ws: string, kind: "new" | "adapt" = "new") {
  calls.length = 0;
  const j = newJob(ws, kind);
  const r = await C.conceptTeam(ws, j, "what is the idea for the morning post?");
  J.finishJob(ws, j.id);
  const c = calls.find((x) => x.feature === "design_concepts")!;
  return { call: c, result: r };
}
async function captureBrief(ws: string) {
  calls.length = 0;
  try {
    db().prepare("DELETE FROM studio_ref_uses WHERE workspace_id = ?").run(ws);
  } catch {
    /* the table is made on first use (refbank.ts) */
  }
  fixedUUID = "00000000-0000-4000-8000-000000000000";
  const spy = vi.spyOn(Date, "now").mockReturnValue(FIXED_NOW);
  try {
    const b = await crackBrief(ws, "the morning haircut");
    return { call: calls.find((x) => x.feature === "creative-brief")!, brief: b };
  } finally {
    spy.mockRestore();
    fixedUUID = null;
  }
}
let sink: Record<string, unknown>[] = [];
let script: (p: Record<string, unknown>, k: number) => Record<string, unknown> = () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
const norm = (r: Record<string, unknown>) => JSON.parse(JSON.stringify(r).replace(new RegExp(NOW_LINE_RE.source, "g"), "Today is DATE."));
/** The creative lead's turn: he plans a new piece (plan_production), then answers. Every request is kept. */
async function captureTurn(ws: string, key = "creative") {
  sink.length = 0;
  let k = 0;
  script = () =>
    ++k === 1
      ? { content: [{ type: "tool_use", id: "tu_1", name: "plan_production", input: { request: "a post for the morning haircut", format: "post", concept: "the shutter going up at dawn" } }], stop_reason: "tool_use" }
      : { content: [{ type: "text", text: "planned" }], stop_reason: "end_turn" };
  await runAgentTurn({ agent: agentOf(ws, key), channel: "routine", history: [], userText: "plan a post for the morning haircut" });
  return sink.map(norm);
}
const toolResult = (reqs: Record<string, unknown>[]) => JSON.stringify(reqs.at(-1)?.messages ?? []);

beforeAll(async () => {
  sink = await installFakeModel((p, k) => script(p, k));
});
afterEach(() => {
  delete process.env.CREATIVE_FREEDOM;
  delete process.env.CREATIVE_CARDS;
  conceptCount = 3;
  K.setCreativeKnowledge(null);
  P.setEngines(null);
});

// ================================================================== both switches off
describe("both switches off: requests identical to the baseline", () => {
  it.each(["he", "it"] as M[])("%s: the concept call, crackBrief and the creative lead's turn are byte-identical with the switches unset and set to off", async (m) => {
    const ws = business(m);
    const base = { concept: await captureConcept(ws), brief: await captureBrief(ws), turn: await captureTurn(ws) };
    expect(base.concept.result.ok).toBe(true);
    expect(base.turn.length).toBe(2);
    process.env.CREATIVE_FREEDOM = "off";
    process.env.CREATIVE_CARDS = "0";
    const off = { concept: await captureConcept(ws), brief: await captureBrief(ws), turn: await captureTurn(ws) };
    expect(JSON.stringify(off.concept.call)).toBe(JSON.stringify(base.concept.call));
    expect(JSON.stringify(off.brief.call)).toBe(JSON.stringify(base.brief.call));
    expect(JSON.stringify(off.turn)).toBe(JSON.stringify(base.turn));
    // The captures are sensitive: with both switches on, every one of the three changes.
    process.env.CREATIVE_FREEDOM = "on";
    process.env.CREATIVE_CARDS = "on";
    const on = { concept: await captureConcept(ws), brief: await captureBrief(ws), turn: await captureTurn(ws) };
    expect(JSON.stringify(on.concept.call)).not.toBe(JSON.stringify(base.concept.call));
    expect(JSON.stringify(on.brief.call)).not.toBe(JSON.stringify(base.brief.call));
    expect(JSON.stringify(on.turn)).not.toBe(JSON.stringify(base.turn));
  });

  it("off: the baseline's forced three stands (schema, rules, check)", async () => {
    const ws = business("he");
    const { call } = await captureConcept(ws);
    expect(call.system).toContain("Give three concepts that differ in substance");
    expect(JSON.stringify(call.schema)).toContain('"minItems":3');
    expect(JSON.stringify(call.schema)).toContain('"maxItems":3');
    const b = await captureBrief(ws);
    expect(b.call.system).toContain("Make the three ideas truly different");
  });
});

// ================================================================== CREATIVE_FREEDOM alone
describe("CREATIVE_FREEDOM on (alone)", () => {
  it("E1: a one-concept answer is accepted when on and rejected when off", async () => {
    const ws = business("he");
    conceptCount = 1;
    await expect(captureConcept(ws)).rejects.toThrow(); // off: the schema demands three
    expect(D.directionProblems([concept(0) as never], 3)[0]).toMatch(/at least 3/); // and so does the check
    process.env.CREATIVE_FREEDOM = "on";
    const { call, result } = await captureConcept(ws);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.shown).toHaveLength(1);
    expect(call.system).toContain("One idea is fine if it is the right one");
    expect(call.system).not.toContain("Give three concepts");
    expect(call.prompt).not.toMatch(/מנקודת המבט/); // the cards switch is still off
    // The pairwise check is kept whenever there are two or more.
    const twin = { ...concept(0), name: "Twin" };
    expect(D.directionProblems([concept(0) as never, twin as never], 1).join(" ")).toMatch(/differ only/);
    // The "don't restate the offer" check is kept.
    const restated = { ...concept(0), idea: "a haircut for men open early a haircut for men" };
    expect(C.restatedFacts([restated as never], { ...brief, unknowns: [] } as never).length).toBe(1);
    // At most three.
    conceptCount = 4;
    await expect(captureConcept(ws)).rejects.toThrow();
  });

  it("E1: crackBrief accepts one idea when on, and no count is demanded", async () => {
    const ws = business("he");
    conceptCount = 1;
    await expect(captureBrief(ws)).rejects.toThrow();
    process.env.CREATIVE_FREEDOM = "on";
    const { call, brief: b } = await captureBrief(ws);
    expect(b.concepts).toHaveLength(1);
    expect(call.system).toContain("One idea is fine if it is the right one");
    expect(call.system).not.toMatch(/three ideas/);
  });

  it("E1: the ask_concept_team description no longer asks for three when on", () => {
    const ws = business("he");
    const d = () => adTools(ws).find((t) => t.name === "ask_concept_team")!.description;
    expect(d()).toContain("for three advertising concepts");
    process.env.CREATIVE_FREEDOM = "on";
    expect(d()).toContain("one to three advertising concepts");
  });

  it("E2: an Italian video brief gets no Hebrew handbook and no Hebrew reference cards (team 2 / team 7 lab check)", async () => {
    const ws = business("it");
    const off = await captureBrief(ws);
    expect(off.call.prompt).toMatch(HEB); // the baseline leak, reproduced
    expect(off.brief.references?.length).toBeGreaterThan(0);
    process.env.CREATIVE_FREEDOM = "on";
    const on = await captureBrief(ws);
    expect(on.call.prompt).not.toMatch(HEB);
    expect(on.call.system).not.toMatch(HEB);
    expect(on.call.prompt).not.toContain("₪");
    expect(on.call.prompt).not.toContain("handbook");
    expect(on.brief.references).toBeUndefined();
    // The Hebrew market keeps its handbook and cards.
    const he = business("he");
    const heOn = await captureBrief(he);
    expect(heOn.call.prompt).toContain("From the studio's handbook");
  });

  it("E3: a piece made by the creative lead stores his id, so a fix routes to him", async () => {
    const ws = business("he");
    const alon = agentOf(ws, "creative");
    P.setEngines({ copyPiece: async () => ({ mediaIds: [], text: "a post", notes: " The idea behind it: ENGINE-IDEA." }) });
    const make = async () => {
      const t = buildTools(ws, alon.tools, `agent ${alon.name}`, undefined, false, { agentId: alon.id, agentKey: "creative" }).find((x) => x.name === "produce_piece")!;
      const out = String(await t.run({ request: `a post ${Math.random()}`, format: "post" } as never));
      const row = P.listProductions(ws, 1)[0];
      return { out, row };
    };
    const off = await make();
    expect(off.row.agent_id).toBe(`agent ${alon.name}`);
    expect(await handoffRoute(ws, off.row.agent_id)).not.toContain(alon.name);
    expect(off.out).not.toContain("ENGINE-IDEA");
    process.env.CREATIVE_FREEDOM = "on";
    const on = await make();
    expect(on.row.agent_id).toBe(alon.id);
    expect(await handoffRoute(ws, on.row.agent_id)).toContain(alon.name);
    // E5: the engine's idea and notes reach the maker.
    expect(on.out).toContain("Engine notes: The idea behind it: ENGINE-IDEA.");
  });

  it("E5: revise_piece returns the engine's notes when on", async () => {
    const ws = business("it");
    P.setEngines({ copyPiece: async () => ({ mediaIds: [], text: "a post", notes: " The idea behind it: REVISED-IDEA." }) });
    const tools = productionTools(ws, "maker");
    const piece = async (request: string) => /post (pr_[\w-]+)/.exec(String(await tools.find((t) => t.name === "produce_piece")!.run({ request, format: "post" } as never)))![1];
    const a = await piece("a post for the morning");
    const b = await piece("a post for the evening");
    const rev = tools.find((t) => t.name === "revise_piece")!;
    expect(String(await rev.run({ id: a, notes: "a shorter headline" } as never))).toMatch(/^New version: (?!.*REVISED-IDEA)/);
    process.env.CREATIVE_FREEDOM = "on";
    // A new task (the three-pieces-a-task cap is per tool set).
    const rev2 = productionTools(ws, "maker").find((t) => t.name === "revise_piece")!;
    expect(String(await rev2.run({ id: b, notes: "a warmer headline" } as never))).toContain("Engine notes: The idea behind it: REVISED-IDEA.");
  });

  it("E4: an owner photo is used only when named by id; the default list is unchanged", async () => {
    const ws = business("he");
    const sharp = (await import("sharp")).default;
    const jpg = await sharp({ create: { width: 40, height: 40, channels: 3, background: { r: 200, g: 120, b: 60 } } }).jpeg().toBuffer();
    const up = saveUpload(ws, "owner photo", jpg.toString("base64"), { from: "owner" }).id;
    const named = async () => (await P.buildBrief(ws, { request: "a post", format: "post", existingAssets: [up, "not-a-real-id"] })).existingAssets;
    const dflt = async () => (await P.buildBrief(ws, { request: "a post", format: "post" })).existingAssets;
    expect(await named()).toEqual([]);
    expect(await dflt()).toEqual([]);
    process.env.CREATIVE_FREEDOM = "on";
    expect(await named()).toEqual([up]);
    expect(await dflt()).toEqual([]); // never added by default
    // Another business's photo is never accepted by id.
    const other = business("he");
    expect((await P.buildBrief(other, { request: "a post", format: "post", existingAssets: [up] })).existingAssets).toEqual([]);
  });
});

// ================================================================== CREATIVE_CARDS alone
const heText = Object.values(HE.cards).concat(HE.local.map((c) => c.text));
const itText = Object.values(IT.cards).concat(IT.local.map((c) => c.text));

describe("CREATIVE_CARDS on (alone)", () => {
  it("the knowledge passes its drift check and its market-leak audit; he/it are in sync by id; each locale is small", () => {
    expect(checkProfession(CORE, [HE, IT])).toEqual([]);
    expect(K.problemsOf()).toEqual([]);
    expect(Object.keys(HE.cards).sort()).toEqual(Object.keys(IT.cards).sort());
    for (const t of itText) expect(t).not.toMatch(/[\u0590-\u05FF]|₪/);
    for (const t of heText) expect(t).not.toMatch(/[A-Za-z]|€/);
    expect(heText.join("").length).toBeLessThan(720);
    expect(itText.join("").length).toBeLessThan(720);
    // No formula, count or checklist: no digits and no bullet structure inside a card.
    for (const t of [...heText, ...itText]) {
      expect(t).not.toMatch(/\d/);
      expect(t).not.toMatch(/\n/);
    }
  });

  it("the drift check fails when a locale lacks a card, and then nothing is sent", async () => {
    const { C05: _drop, ...rest } = IT.cards;
    expect(checkProfession(CORE, [HE, { ...IT, cards: rest }]).join(" ")).toMatch(/C05 has no rendering/);
    K.setCreativeKnowledge({ core: CORE, layers: { he: HE, it: { ...IT, cards: rest } } });
    process.env.CREATIVE_CARDS = "on";
    const ws = business("he");
    expect((await captureConcept(ws)).call.prompt).not.toContain(HE.cards.C01);
  });

  it.each(["he", "it"] as M[])("%s: the cards reach the concept call of a new job, as a separate block after the business's facts", async (m) => {
    const ws = business(m);
    const off = (await captureConcept(ws)).call;
    process.env.CREATIVE_CARDS = "on";
    const on = (await captureConcept(ws)).call;
    const L = m === "he" ? HE : IT;
    const block = K.composeCards(CORE, L).text;
    expect(block.length).toBeGreaterThan(0);
    // Exactly the old prompt, then the knowledge block: the facts are untouched and come first.
    expect(on.prompt).toBe(`${off.prompt}\n\n${block}`);
    expect(on.system).toBe(off.system); // the cached system prompt is never touched; CREATIVE_FREEDOM is still off
    expect(on.prompt.indexOf("Verified facts:")).toBeLessThan(on.prompt.indexOf(block));
    // The knowledge carries no business facts: no name, service, price, address or digit.
    const b = BIZ[m];
    for (const x of [b.name, b.desc, b.profile.services[0].name, b.profile.services[0].price, b.profile.address]) expect(block).not.toContain(x);
    expect(block).not.toMatch(/\d|₪|€/);
    // The other market's layer never reaches this one.
    const other = m === "he" ? IT : HE;
    expect(on.prompt).not.toContain(other.cards.C01);
    if (m === "it") expect(on.prompt).not.toMatch(HEB);
  });

  it("not on an adaptation (a price-only change is always an adaptation), and never in crackBrief", async () => {
    process.env.CREATIVE_CARDS = "on";
    const ws = business("he");
    const adapt = (await captureConcept(ws, "adapt")).call;
    expect(adapt.prompt).not.toContain(HE.cards.C01);
    const crack = (await captureBrief(ws)).call;
    expect(crack.prompt + crack.system).not.toContain(HE.cards.C01);
    expect(K.creativeCardsTrace().some((r) => r.reason === "not_a_new_concept")).toBe(true);
  });

  it("price-only: a price-only adaptation never reaches the concept team, so no cards", async () => {
    process.env.CREATIVE_CARDS = "on";
    const ws = business("he");
    calls.length = 0;
    // A previous delivered job with a chosen direction, then a price-only adaptation of it.
    const prev = J.startJob(ws, { request: "a post", mediaId: "", brief, platform: "instagram_feed" });
    const { id: dd } = D.saveDirections(ws, "a post", [concept(0) as never], { seed: 1 });
    D.chooseDirection(ws, dd, 0, "it fits", (concept(0) as { name: string }).name);
    J.linkDirections(ws, prev.id, dd);
    db().prepare("UPDATE ad_jobs SET delivery = ? WHERE id = ?").run(JSON.stringify({ ...JSON.parse((db().prepare("SELECT delivery FROM ad_jobs WHERE id = ?").get(prev.id) as { delivery: string }).delivery), facts: ["תספורת גברים — ₪70 [business details: services]"] }), prev.id);
    J.finishJob(ws, prev.id);
    const j = J.startJob(ws, { request: "the same post, new price", mediaId: "", brief, platform: "instagram_feed", kind: "adapt" });
    db().prepare("UPDATE ad_jobs SET delivery = ?, created_at = created_at + 1 WHERE id = ?").run(JSON.stringify({ ...JSON.parse((db().prepare("SELECT delivery FROM ad_jobs WHERE id = ?").get(j.id) as { delivery: string }).delivery), facts: ["תספורת גברים — ₪65 [business details: services]"] }), j.id);
    const out = String(await adTools(ws).find((t) => t.name === "ask_concept_team")!.run({ question: "a new price only, the same post" } as never));
    expect(out).toMatch(/^Not asked/);
    expect(calls.filter((c) => c.feature === "design_concepts")).toHaveLength(0);
  });

  it("the creative lead's own turn: the cards come with the plan of a new piece, and only to him", async () => {
    const ws = business("it");
    const off = await captureTurn(ws);
    process.env.CREATIVE_CARDS = "on";
    const on = await captureTurn(ws);
    expect(JSON.stringify(on[0])).toBe(JSON.stringify(off[0])); // the turn's first request is untouched
    expect(toolResult(on)).toContain(JSON.stringify(IT.cards.C01).slice(1, -1));
    expect(toolResult(off)).not.toContain(JSON.stringify(IT.cards.C01).slice(1, -1));
    // No Hebrew comes with the knowledge: the tool result carries none, and the turn has no Hebrew the baseline did
    // not already have. (Pre-existing, not changed here: a business on language rule v1 gets the Hebrew grammar
    // clause in its system prompt, shared/locale.ts GRAMMAR_CLAUSES; team 2 LEAK.md §4.)
    const heb = (x: unknown) => (JSON.stringify(x).match(new RegExp(HEB.source, "g")) ?? []).length;
    expect(heb(on.at(-1)!.messages)).toBe(0);
    expect(heb(on)).toBe(heb(off));
    // Another agent planning a piece gets nothing (its key is not the creative lead's).
    const plan = productionTools(ws, "someone", undefined, { agentKey: "designer" }).find((t) => t.name === "plan_production")!;
    expect(String(await plan.run({ request: "a post", format: "post" } as never))).not.toContain(IT.cards.C01);
    // A revision never carries them.
    P.setEngines({ copyPiece: async () => ({ mediaIds: [], text: "a post" }) });
    const tools = productionTools(ws, "maker", undefined, { agentKey: "creative" });
    const made = String(await tools.find((t) => t.name === "produce_piece")!.run({ request: "a post for later", format: "post" } as never));
    expect(made).not.toContain(IT.cards.C01);
    const id = /post (pr_[\w-]+)/.exec(made)![1];
    expect(String(await tools.find((t) => t.name === "revise_piece")!.run({ id, notes: "price is now 20" } as never))).not.toContain(IT.cards.C01);
  });

  it("permission revoked (studio removed): no cards and no crash", async () => {
    process.env.CREATIVE_CARDS = "on";
    const ws = business("he");
    const alon = agentOf(ws, "creative");
    noteOwnerPermissionChange(alon.id, alon.tools, alon.tools.filter((t) => t !== "studio"));
    const r = await captureConcept(ws);
    expect(r.result.ok).toBe(true);
    expect(r.call.prompt).not.toContain(HE.cards.C01);
    const turn = await captureTurn(ws); // the model asks for plan_production, which he no longer has
    expect(((turn[0].tools as { name: string }[]) ?? []).map((t) => t.name)).not.toContain("plan_production");
    expect(JSON.stringify(turn)).not.toContain(HE.cards.C01);
    // Paused: the same.
    const ws2 = business("he");
    db().prepare("UPDATE agents SET paused = 'owner' WHERE id = ?").run(agentOf(ws2, "creative").id);
    expect((await captureConcept(ws2)).call.prompt).not.toContain(HE.cards.C01);
  });

  it("no knowledge available (an empty layer): the request does not change", async () => {
    const ws = business("he");
    const off = (await captureConcept(ws)).call;
    process.env.CREATIVE_CARDS = "on";
    K.setCreativeKnowledge({ core: { ...CORE, cards: [] }, layers: { he: { ...HE, cards: {}, local: [] }, it: { ...IT, cards: {}, local: [] } } });
    expect(K.problemsOf()).toEqual([]);
    const on = (await captureConcept(ws)).call;
    expect(JSON.stringify(on)).toBe(JSON.stringify(off));
    const turnOff = await (async () => {
      K.setCreativeKnowledge(null);
      delete process.env.CREATIVE_CARDS;
      return captureTurn(ws);
    })();
    process.env.CREATIVE_CARDS = "on";
    K.setCreativeKnowledge({ core: { ...CORE, cards: [] }, layers: { he: { ...HE, cards: {}, local: [] }, it: { ...IT, cards: {}, local: [] } } });
    expect(JSON.stringify(await captureTurn(ws))).toBe(JSON.stringify(turnOff));
  });

  it("context limit: the block is capped by size, whole cards only, in priority order", async () => {
    const long = (s: string) => Array.from({ length: 20 }, () => s).join(" ");
    const big = { ...HE, cards: { C01: long(HE.cards.C01.slice(0, 60)), C05: HE.cards.C05 } };
    const out = K.composeCards(CORE, big);
    expect(out.text.length).toBeLessThanOrEqual(K.MAX_CHARS);
    expect(out.ids).not.toContain("C01"); // too big alone: skipped whole, never cut
    expect(out.ids).toEqual(["C05", "he.L1"]);
    expect(K.composeCards(CORE, HE, 50).text).toBe(""); // nothing fits: nothing is sent
    expect(K.composeCards(CORE, HE).ids).toEqual(["C01", "C05", "he.L1"]);
    // At runtime, through the concept call.
    process.env.CREATIVE_CARDS = "on";
    K.setCreativeKnowledge({ core: CORE, layers: { he: big, it: IT } });
    const ws = business("he");
    const p = (await captureConcept(ws)).call.prompt;
    expect(p).toContain(HE.cards.C05);
    expect(p).not.toContain(big.cards.C01);
    expect(K.creativeCardsTrace().at(-1)!.chars).toBeLessThanOrEqual(K.MAX_CHARS);
  });
});

// ================================================================== the first idea is kept
describe("the first idea is kept across a second round", () => {
  it.each([undefined, "on"])("CREATIVE_FREEDOM=%s: the round-one directions record is unchanged after the designer rejects it and the team writes again", async (sw) => {
    if (sw) process.env.CREATIVE_FREEDOM = sw;
    if (sw) conceptCount = 1;
    const ws = business("he");
    const j = newJob(ws);
    const tools = adTools(ws);
    const ask = tools.find((t) => t.name === "ask_concept_team")!;
    const r1 = String(await ask.run({ question: "what is the idea for the morning post?" } as never));
    const id1 = /saved \((dd_[\w-]+)\)/.exec(r1)![1];
    const first = JSON.stringify(D.getDirections(ws, id1)!.directions);
    const rej = String(await tools.find((t) => t.name === "reject_concepts")!.run({ directions_id: id1, reason: "none of them speaks to the early opening hours that make this place", next: "ask_team_again" } as never));
    expect(rej).toMatch(/^Rejected and recorded/);
    calls.length = 0;
    const r2 = String(await ask.run({ question: "again, closer to the early hours" } as never));
    const id2 = /saved \((dd_[\w-]+)\)/.exec(r2)![1];
    expect(id2).not.toBe(id1);
    expect(calls[0].prompt).toContain("rejected your previous concepts");
    expect(JSON.stringify(D.getDirections(ws, id1)!.directions)).toBe(first); // the original concepts are kept as they were
    const log = J.getJob(ws, j.id)!.concepts.map((c) => [c.directionsId, c.outcome]);
    expect(log).toEqual([[id1, "offered"], [id1, "rejected"], [id2, "offered"]]);
  });
});
