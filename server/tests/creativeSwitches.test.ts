/**
 * The creative lead's switches (server/profession/creative): CREATIVE_FREEDOM (team 7's product fixes E1-E5) and
 * CREATIVE_CARDS (the small he/it knowledge layer at a new concept). Mock model only: generateStructured is replaced
 * by a recorder that checks its answer against the asked schema (as the real call does), and agent turns go to a
 * scripted fake stream (economy7d14/capture.ts). No key, no network, no money.
 *
 * Nothing here says anything about creative quality: these tests prove wiring only (what text reaches which call,
 * what is accepted, what is kept).
 *
 * Round 2 (owner decisions, round 2): the four idea-continuity gaps behind CREATIVE_FREEDOM (a revision keeps the idea,
 * the creative lead's concept is developed not replaced, the rejected set goes back in round two, a paused or
 * unpermitted member does not speak), the Italian handbook behind STUDIO_LAB_IT, and the plan log (task D). The film
 * makers are replaced by a recorder (no rendering); production, the video ad and crackBrief are the real code.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "creative-sw-"));
process.env.DATA_DIR = tmp;
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
process.env.CREATIVE_FREEDOM = "off";
delete process.env.CREATIVE_CARDS;
delete process.env.STUDIO_LAB_IT;

// ------------------------------------------------------------------ the mock model (structured calls)
type Call = { feature: string; system: string; prompt: string; schema: unknown };
const calls: Call[] = [];
let answer: (feature: string, prompt: string) => unknown = () => ({});
vi.mock("../llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: async (o: { feature: string; system: string; prompt: string; schema: z.ZodType }) => {
    calls.push({ feature: o.feature, system: o.system, prompt: o.prompt, schema: z.toJSONSchema(o.schema, { io: "input", unrepresentable: "any" }) });
    return o.schema.parse(answer(o.feature, o.prompt));
  },
}));
// Round 2: the film makers record what they were handed and keep the brief in the film's meta, as the real ones do
// (wordFilm.ts / chatFilm.ts); a word film without a given brief cracks one, as the real one does. No rendering.
type Film = { maker: "word" | "chat"; topic: string; given: { concepts: { idea: string }[]; chosen: number } | null; opts: unknown };
const films: Film[] = [];
let filmN = 0;
async function stubFilm(maker: Film["maker"], ws: string, topic: string, given?: Film["given"] | null, opts?: { concept?: string }) {
  films.push({ maker, topic, given: given ?? null, opts: opts ?? null });
  const { crackBrief } = await import("../modules/studio/brief");
  const brief = given ?? (maker === "word" ? await (opts ? crackBrief(ws, topic, opts) : crackBrief(ws, topic)) : null);
  const id = `film_${++filmN}`;
  (await import("../db")).db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, ws, "video", `${id}.mp4`, "video/mp4", 1, "t", "c", JSON.stringify({ format: `${maker}-film`, ...(brief ? { brief } : {}) }), 0);
  const b = brief as (Film["given"] & { ideaBy?: string }) | null;
  return { id, title: "t", caption: "c", ...(maker === "word" ? { idea: b ? (b.concepts[b.chosen] ?? b.concepts[0]).idea : "film idea" } : {}), ...(b?.ideaBy ? { ideaBy: b.ideaBy } : {}), gaps: [] as string[] };
}
vi.mock("../modules/studio/wordFilm", async (orig) => ({ ...((await orig()) as object), makeWordFilm: (ws: string, topic: string, given?: Film["given"], _notes?: string, opts?: { concept?: string }) => stubFilm("word", ws, topic, given, opts) }));
vi.mock("../modules/studio/chatFilm", async (orig) => ({ ...((await orig()) as object), makeChatFilm: (ws: string, topic: string, given?: Film["given"]) => stubFilm("chat", ws, topic, given) }));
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
const briefAnswer = (n: number, round = "") => ({ customer: "c", moment: "m", tension: "t", truth: "tr", promise: "p", concepts: Array.from({ length: n }, (_, i) => ({ idea: `idea ${i}${round}`, how: "h", onlyUs: "o" })), chosen: 0, format: "words", why: "w", avoid: [] });
let conceptCount = 3;
/** Round 2: with varyBrief, every crackBrief answer carries a new idea text (an engine that re-ideates writes a new idea each time). */
let briefRound = 0;
let varyBrief = false;
/** Round 3: the studio copy call (writeCopy) answers with these words when set (a post's approved words). */
let copyAnswer: Record<string, unknown> | null = null;
answer = (f, prompt) =>
  f === "studio" && copyAnswer
    ? copyAnswer
    : f === "design_concepts"
    ? { concepts: Array.from({ length: conceptCount }, (_, i) => concept(i)) }
    : f === "creative-brief"
      ? prompt.includes("THE CREATIVE LEAD'S IDEA")
        ? { ...briefAnswer(1), concepts: [{ idea: "the engine's own rewording", how: "developed", onlyUs: "o" }] }
        : briefAnswer(conceptCount, varyBrief ? ` (engine round ${++briefRound})` : "")
      : {};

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

/** Round 2 (gap 2): the designer rejects the team's first set and asks again; the second concept call is kept. */
async function captureRound2(ws: string) {
  const j = newJob(ws);
  const tools = adTools(ws);
  const ask = tools.find((t) => t.name === "ask_concept_team")!;
  const r1 = String(await ask.run({ question: "what is the idea for the morning post?" } as never));
  const id1 = /saved \((dd_[\w-]+)\)/.exec(r1)![1];
  await tools.find((t) => t.name === "reject_concepts")!.run({ directions_id: id1, reason: "none of them speaks to the early opening hours that make this place", next: "ask_team_again" } as never);
  calls.length = 0;
  const r2 = String(await ask.run({ question: "again, closer to the early hours" } as never));
  J.finishJob(ws, j.id);
  return { call: calls.find((c) => c.feature === "design_concepts")!, n: calls.filter((c) => c.feature === "design_concepts").length, first: D.getDirections(ws, id1)!.directions, result: r2 };
}
/** Round 2 (gap 4): the concept call while the creative lead is paused (restored after). */
async function capturePaused(ws: string) {
  const a = agentOf(ws, "creative");
  db().prepare("UPDATE agents SET paused = 'owner' WHERE id = ?").run(a.id);
  try {
    return await captureConcept(ws);
  } finally {
    db().prepare("UPDATE agents SET paused = '' WHERE id = ?").run(a.id);
  }
}
/** Round 2 (gaps 1 and 3): a video ad made by the creative lead with his concept, then a price-only revision. */
async function captureRevise(m: M, opts: { concept?: string; idea?: "keep" | "new" } = { concept: "the shutter going up at dawn" }, reuse?: string) {
  // A reused business starts clean (no pieces, films or reference uses), so two captures see the same state.
  const ws = reuse ?? business(m);
  for (const t of ["productions", "media", "studio_ref_uses"])
    try {
      db().prepare(`DELETE FROM ${t} WHERE workspace_id = ?`).run(ws);
    } catch {
      /* studio_ref_uses is made on first use */
    }
  P.setEngines(null);
  calls.length = 0;
  films.length = 0;
  // The reference bank's run id and the handbook's day are fixed, so two captures can be compared (as captureBrief).
  fixedUUID = "00000000-0000-4000-8000-000000000000";
  const spy = vi.spyOn(Date, "now").mockReturnValue(FIXED_NOW);
  try {
    return await reviseFlow(ws, m, opts);
  } finally {
    spy.mockRestore();
    fixedUUID = null;
  }
}
async function reviseFlow(ws: string, m: M, opts: { concept?: string; idea?: "keep" | "new" }) {
  const tools = productionTools(ws, agentOf(ws, "creative").id, undefined, { agentKey: "creative" });
  const made = String(await tools.find((t) => t.name === "produce_piece")!.run({ request: "a video ad for the morning haircut", format: "ad", ...(opts.concept ? { concept: opts.concept } : {}) } as never));
  const id = /ad (pr_[\w-]+)/.exec(made)![1];
  const firstCalls = calls.filter((c) => c.feature === "creative-brief").length;
  const revised = String(await tools.find((t) => t.name === "revise_piece")!.run({ id, notes: m === "he" ? "המחיר עכשיו 75 ₪" : "il prezzo ora è 20 €", ...(opts.idea ? { idea: opts.idea } : {}) } as never));
  const rows = P.listProductions(ws, 5);
  const strip = (x: unknown) => JSON.parse(JSON.stringify(x).split(ws).join("WS").replace(/film_\d+/g, "FILM").replace(/pr_[\w-]+/g, "PR"));
  return { ws, id, made, revised, firstCalls, cracks: calls.filter((c) => c.feature === "creative-brief"), calls: strip(calls.map((c) => ({ ...c }))), films: strip(films.map((f) => ({ ...f }))), rows };
}

beforeAll(async () => {
  sink = await installFakeModel((p, k) => script(p, k));
});
afterEach(() => {
  process.env.CREATIVE_FREEDOM = "off";
  delete process.env.CREATIVE_CARDS;
  delete process.env.STUDIO_LAB_IT;
  varyBrief = false;
  conceptCount = 3;
  K.setCreativeKnowledge(null);
  P.setEngines(null);
  copyAnswer = null;
});

// ================================================================== both switches off
describe("both switches off: requests identical to the baseline", () => {
  it.each(["he", "it"] as M[])("%s: the concept call, crackBrief and the creative lead's turn are byte-identical with the switches unset and set to off", async (m) => {
    const ws = business(m);
    // Round 2 adds three captures: the second concept round (gap 2), the concept call with the creative lead paused
    // (gap 4) and a video ad with a price-only revision (gaps 1 and 3); STUDIO_LAB_IT joins the switches.
    const wr = business(m);
    const all = async () => ({ concept: await captureConcept(ws), brief: await captureBrief(ws), turn: await captureTurn(ws), round2: (await captureRound2(ws)).call, paused: (await capturePaused(ws)).call, revise: await captureRevise(m, undefined, wr) });
    const base = await all();
    expect(base.concept.result.ok).toBe(true);
    expect(base.turn.length).toBe(2);
    process.env.CREATIVE_FREEDOM = "off";
    process.env.CREATIVE_CARDS = "0";
    process.env.STUDIO_LAB_IT = "off";
    const off = await all();
    expect(JSON.stringify(off.concept.call)).toBe(JSON.stringify(base.concept.call));
    expect(JSON.stringify(off.brief.call)).toBe(JSON.stringify(base.brief.call));
    expect(JSON.stringify(off.turn)).toBe(JSON.stringify(base.turn));
    expect(JSON.stringify(off.round2)).toBe(JSON.stringify(base.round2));
    expect(JSON.stringify(off.paused)).toBe(JSON.stringify(base.paused));
    expect(JSON.stringify([off.revise.calls, off.revise.films])).toBe(JSON.stringify([base.revise.calls, base.revise.films]));
    // The captures are sensitive: with the switches on, every one of them changes.
    process.env.CREATIVE_FREEDOM = "on";
    process.env.CREATIVE_CARDS = "on";
    process.env.STUDIO_LAB_IT = "on";
    const on = await all();
    expect(JSON.stringify(on.concept.call)).not.toBe(JSON.stringify(base.concept.call));
    expect(JSON.stringify(on.brief.call)).not.toBe(JSON.stringify(base.brief.call));
    expect(JSON.stringify(on.turn)).not.toBe(JSON.stringify(base.turn));
    expect(JSON.stringify(on.round2)).not.toBe(JSON.stringify(base.round2));
    expect(JSON.stringify(on.paused)).not.toBe(JSON.stringify(base.paused));
    expect(JSON.stringify([on.revise.calls, on.revise.films])).not.toBe(JSON.stringify([base.revise.calls, base.revise.films]));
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
    // Switch separation: the leak is fixed with the switch off too (see "product fixes are on with every training switch off").
    const off = await captureBrief(ws);
    expect(off.call.prompt).not.toMatch(HEB);
    expect(off.brief.references).toBeUndefined();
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
    // Switch separation: routing and the engine's notes are product fixes, the same with the switch off.
    const off = await make();
    expect(off.row.agent_id).toBe(alon.id);
    expect(off.out).toContain("Engine notes: The idea behind it: ENGINE-IDEA.");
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
    expect(String(await rev.run({ id: a, notes: "a shorter headline" } as never))).toContain("Engine notes: The idea behind it: REVISED-IDEA."); // switch separation: off too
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
    expect(await named()).toEqual([up]); // switch separation: off too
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
    // R3 close: C02, C07, C10 and a second local card were added; still small, and whole under the cap.
    expect(heText.join("").length).toBeLessThan(K.MAX_CHARS - 200);
    expect(itText.join("").length).toBeLessThan(K.MAX_CHARS - 200);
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
    const long = (s: string) => Array.from({ length: 60 }, () => s).join(" ");
    const big = { ...HE, cards: { ...HE.cards, C01: long(HE.cards.C01.slice(0, 60)) } };
    const out = K.composeCards(CORE, big);
    expect(out.text.length).toBeLessThanOrEqual(K.MAX_CHARS);
    expect(out.ids).not.toContain("C01"); // too big alone: skipped whole, never cut
    expect(out.ids).toEqual(["C05", "he.L1", "C02", "C07", "he.L2", "C10"]);
    expect(K.composeCards(CORE, HE, 50).text).toBe(""); // nothing fits: nothing is sent
    expect(K.composeCards(CORE, HE).ids).toEqual(["C01", "C05", "he.L1", "C02", "C07", "he.L2", "C10"]);
    expect(K.composeCards(CORE, IT).ids).toEqual(["C01", "C05", "it.L1", "it.L2", "C02", "C07", "C10"]);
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

// ================================================================== round 2: the four idea-continuity gaps
describe("round 2, gap 1: a price-only revision of a video keeps the chosen idea (CREATIVE_FREEDOM)", () => {
  it.each(["he", "it"] as M[])("%s: off reproduces the gap (crackBrief runs again, a new idea); on keeps the idea with no crackBrief call", async (m) => {
    varyBrief = true; // each crackBrief answer writes a new idea, as a re-ideating engine does
    const off = await captureRevise(m, {});
    expect(off.firstCalls).toBe(1);
    expect(off.cracks).toHaveLength(2); // the revision cracked the brief again
    const offIdeas = off.films.map((f: Film) => f.given!.concepts[f.given!.chosen].idea);
    expect(offIdeas[1]).not.toBe(offIdeas[0]); // ... and the piece carries a new idea
    expect(off.cracks[1].prompt).toContain("Fix: ");

    process.env.CREATIVE_FREEDOM = "on";
    const on = await captureRevise(m, {});
    expect(on.firstCalls).toBe(1);
    expect(on.cracks).toHaveLength(1); // no crackBrief call on the revision
    const [v1, v2] = on.films as Film[];
    expect(v2.given).toEqual(v1.given); // the brief cracked for v1, handed back whole
    const idea1 = JSON.parse((db().prepare("SELECT meta FROM media WHERE workspace_id = ? ORDER BY rowid LIMIT 1").get(on.ws) as { meta: string }).meta).brief;
    expect(v2.given!.concepts[v2.given!.chosen].idea).toBe(idea1.concepts[idea1.chosen].idea); // the same idea text
    expect(v2.topic).toContain("Fix: "); // only the words and the render are redone, with the fix
    // The production rows: v2 points to v1 and records that the idea was kept, unchanged.
    const [r2, r1] = on.rows;
    expect(r2.parent_id).toBe(r1.id);
    const i1 = JSON.parse(r1.review).idea;
    const i2 = JSON.parse(r2.review).idea;
    expect(i2).toMatchObject({ text: i1.text, by: i1.by, kept: true, from: r1.id });
    expect(on.revised).toContain(`The idea behind it: ${i1.text}.`);
  });

  it("on: the maker may still ask for a new idea (idea: new), and then the brief is cracked again", async () => {
    process.env.CREATIVE_FREEDOM = "on";
    varyBrief = true;
    const r = await captureRevise("it", { idea: "new" });
    expect(r.cracks).toHaveLength(2);
    expect(JSON.parse(r.rows[0].review).idea.kept).toBeUndefined();
  });

  it("on: the revise_piece tool says the idea is kept, and offers idea: new; off: the tool is as before", () => {
    const ws = business("he");
    const t = () => productionTools(ws, "m").find((x) => x.name === "revise_piece")! as unknown as { description: string; inputSchema: { properties: Record<string, unknown> } };
    expect(t().description).toBe("Make a new version of a piece from notes (fix a price, a word, the look). The old version stays.");
    expect(Object.keys(t().inputSchema.properties)).toEqual(["id", "notes"]);
    process.env.CREATIVE_FREEDOM = "on";
    expect(t().description).toContain("The piece keeps its idea");
    // Round 3 adds price and format (a price-only change and another format keep the approved words).
    expect(Object.keys(t().inputSchema.properties)).toEqual(["id", "notes", "idea", "price", "format"]);
  });

  it("a price changed in the business's list reaches the revised brief, on and off (switch separation; before, off kept the old price)", async () => {
    const run = async () => {
      const ws = business("it");
      P.setEngines({ copyPiece: async () => ({ mediaIds: [], text: "a post" }) });
      const tools = productionTools(ws, "maker");
      const id = /post (pr_[\w-]+)/.exec(String(await tools.find((t) => t.name === "produce_piece")!.run({ request: "un post per il Taglio uomo", format: "post" } as never)))![1];
      db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ ...BIZ.it.profile, services: [{ name: "Taglio uomo", price: "20 €" }] }), ws);
      await tools.find((t) => t.name === "revise_piece")!.run({ id, notes: "il prezzo ora è 20 €" } as never);
      return JSON.parse(P.listProductions(ws, 1)[0].brief).verifiedOffer;
    };
    expect(await run()).toEqual([{ service: "Taglio uomo", price: "20 €" }]);
    process.env.CREATIVE_FREEDOM = "on";
    expect(await run()).toEqual([{ service: "Taglio uomo", price: "20 €" }]);
  });
});

describe("round 2, gap 3: the video engine develops the creative lead's concept instead of replacing it (CREATIVE_FREEDOM)", () => {
  it.each(["he", "it"] as M[])("%s: off, the engine invents three new ideas from the one-line concept; on, it keeps the concept and fills out the execution, in the same single call", async (m) => {
    const off = await captureRevise(m);
    expect(off.cracks[0].prompt).not.toContain("THE CREATIVE LEAD'S IDEA");
    expect(JSON.stringify(off.cracks[0].schema)).toContain('"minItems":3');
    expect(off.films[0].given.concepts[0].idea).toBe("idea 0"); // the engine's idea, not "the shutter going up at dawn"
    expect(JSON.parse(off.rows[1].review).idea).toBeUndefined(); // nothing records the author

    process.env.CREATIVE_FREEDOM = "on";
    const on = await captureRevise(m);
    expect(on.firstCalls).toBe(off.firstCalls); // the same number of calls: one
    const c = on.cracks[0];
    expect(c.prompt).toContain("THE CREATIVE LEAD'S IDEA (keep it; develop it): the shutter going up at dawn");
    expect(c.system).toContain("do not replace it and write no alternatives");
    expect(JSON.stringify(c.schema)).toContain('"maxItems":1');
    // The mock engine answered with its own rewording; the code keeps the creative lead's words as THE idea.
    const first = on.films[0].given;
    expect(first.concepts).toHaveLength(1);
    expect(first.concepts[0]).toMatchObject({ idea: "the shutter going up at dawn", how: "developed" });
    expect(JSON.parse(on.rows[1].review).idea).toEqual({ text: "the shutter going up at dawn", by: "creator" });
    // A film with no concept from the maker: the engine's idea, recorded as the engine's.
    const engine = await captureRevise(m, {});
    expect(engine.cracks[0].prompt).not.toContain("THE CREATIVE LEAD'S IDEA");
    expect(JSON.parse(engine.rows[1].review).idea).toEqual({ text: "idea 0", by: "engine" });
    // And the revision of the creator's film keeps both the idea and its author.
    expect(JSON.parse(on.rows[0].review).idea).toMatchObject({ text: "the shutter going up at dawn", by: "creator", kept: true });
  });
});

describe("round 2, gap 2: in the second concept round the team gets its first concepts back (CREATIVE_FREEDOM)", () => {
  it.each(["he", "it"] as M[])("%s: off, round two carries only the rejection; on, it also carries the earlier set with permission to keep, improve or replace it, in the same one call", async (m) => {
    const ws = business(m);
    const off = await captureRound2(ws);
    expect(off.call.prompt).toContain("rejected your previous concepts");
    for (const d of off.first) expect(off.call.prompt).not.toContain(d.idea); // the gap: the first set is not sent back
    process.env.CREATIVE_FREEDOM = "on";
    const on = await captureRound2(ws);
    expect(on.n).toBe(1); // no new model call: it rides on the existing round-two call
    expect(on.call.prompt).toContain("you may keep one as it is, improve it, or replace them all");
    for (const d of on.first) expect(on.call.prompt).toContain(`${d.name}: ${d.idea}`);
    expect(on.call.prompt.indexOf("rejected your previous concepts")).toBeLessThan(on.call.prompt.indexOf("Your concepts from the round before"));
    if (m === "it") expect(on.call.prompt).not.toMatch(HEB);
  });

  it("on: the first round itself is unchanged (no earlier set), and a set the designer wrote herself is never sent back as the team's", async () => {
    process.env.CREATIVE_FREEDOM = "on";
    const ws = business("he");
    expect((await captureConcept(ws)).call.prompt).not.toContain("Your concepts from the round before");
    expect(C.earlierConceptsText([])).toBe("");
  });
});

describe("round 2, gap 4: a paused or unpermitted member does not speak in the concept call (CREATIVE_FREEDOM)", () => {
  it.each(["he", "it"] as M[])("%s: on and off (switch separation), a neutral voice speaks for the paused creative lead and nobody's name is on the concepts", async (m) => {
    const ws = business(m);
    const lead = agentOf(ws, "creative");
    const off = await capturePaused(ws);
    expect(off.call.system).not.toContain(`${lead.name}, the creative lead`);
    expect(off.call.system).not.toContain(lead.instructions.slice(0, 80));
    process.env.CREATIVE_FREEDOM = "on";
    const on = await capturePaused(ws);
    expect(on.result.ok).toBe(true);
    expect(on.call.system).not.toContain(lead.name);
    expect(on.call.system).not.toContain(lead.instructions.slice(0, 80));
    expect(on.call.system).toContain("A neutral creative voice, the creative lead");
    expect(on.call.system).toContain(agentOf(ws, "copywriter").name); // the copywriter, who may work, still speaks
    if (on.result.ok) {
      const src = (db().prepare("SELECT source FROM design_directions WHERE id = ?").get(on.result.id) as { source: string } | undefined)?.source ?? JSON.stringify(D.getDirections(ws, on.result.id));
      expect(src).toContain("the creative is paused: a neutral voice, not the agent");
    }
    // Not paused: he speaks as before.
    expect((await captureConcept(ws)).call.system).toContain(`${lead.name}, the creative lead`);
  });

  it("on: the same without the permission (studio denied), and for the copywriter (paused); the designer's tool result credits nobody who did not work", async () => {
    process.env.CREATIVE_FREEDOM = "on";
    const ws = business("it");
    const lead = agentOf(ws, "creative");
    noteOwnerPermissionChange(lead.id, lead.tools, lead.tools.filter((t) => t !== "studio"));
    const r = await captureConcept(ws);
    expect(r.call.system).not.toContain(lead.name);
    expect(C.conceptMembers(ws)[0]).toMatchObject({ neutral: "no_permission", agentId: null });
    const copy = agentOf(ws, "copywriter");
    db().prepare("UPDATE agents SET paused = 'owner' WHERE id = ?").run(copy.id);
    const both = await captureConcept(ws);
    expect(both.call.system).not.toContain(copy.name);
    expect(both.call.system).toContain("A neutral copy voice, the copywriter");
    // Through the designer's tool: the result names the neutral voices and says why.
    newJob(ws);
    const out = String(await adTools(ws).find((t) => t.name === "ask_concept_team")!.run({ question: "what is the idea for the morning post?" } as never));
    expect(out).toMatch(/^Concepts from a neutral creative voice \(Luca is without permission\) and a neutral copy voice \(Noemi is paused\) saved/);
  });
});

// ================================================================== round 2: STUDIO_LAB_IT (task C)
describe("round 2, task C: STUDIO_LAB_IT, the Italian handbook by relevance to the brief", async () => {
  const L = await import("../modules/studio/lab");
  it("the Italian tokenizer keeps accented letters and splits at apostrophes; the Hebrew one did not", () => {
    expect(L.wordsIt("Perché la città è più comoda dell’attività, caffè")).toEqual(["città", "comoda", "attività", "caffè"]);
    expect([...L.words("perché la città è più comoda")]).toEqual(["perch", "la", "citt", "pi", "comoda"]);
    expect(L.stemsIt("piumoni").has(L.stemsIt("piumone").values().next().value!)).toBe(true);
  });

  it("different Italian briefs get different, relevant items; ties only are seeded; no Hebrew", () => {
    const desc = "una piccola attività di quartiere";
    const briefs = [
      ["corso di tortellini", "Corso di pasta fresca"],
      ["prova di yoga per principianti", "Lezione di yoga"],
      ["lavaggio dei piumoni per l'inverno", "Lavaggio piumone"],
    ];
    const draws = briefs.map((t) => L.labDrawIt("ws_same", `${t[0]} ${desc}`, t, 20442));
    expect(new Set(draws.map((d) => d.ids.join(" "))).size).toBe(3); // same business, same day, three different draws
    draws.forEach((d, i) => {
      const own = L.labScoreIt(d.ids[2], `${briefs[i][0]} ${desc}`, briefs[i]); // the best device for this brief
      const other = L.labScoreIt(d.ids[2], `${briefs[(i + 1) % 3][0]} ${desc}`, briefs[(i + 1) % 3]);
      expect(own).toBeGreaterThan(0);
      expect(own).toBeGreaterThan(other);
      expect(L.labText(d)).not.toMatch(HEB);
    });
    // The seed changes only the order of equally relevant items and the far device: the best item stays the best.
    const other = L.labDrawIt("ws_other", `${briefs[0][0]} ${desc}`, briefs[0], 1);
    expect(L.labScoreIt(other.ids[2], `${briefs[0][0]} ${desc}`, briefs[0])).toBe(L.labScoreIt(draws[0].ids[2], `${briefs[0][0]} ${desc}`, briefs[0]));
    // The Italian handbook has no opening patterns or study sites: those lines are left out, the critique is Italian.
    const t = L.labText(draws[0]);
    expect(t).not.toContain("Opening patterns");
    expect(t).toContain(L.critiqueIt[0].question);
  });

  it("in crackBrief: an Italian business gets the Italian handbook only with STUDIO_LAB_IT on; Hebrew is untouched; off is byte-identical", async () => {
    const it1 = business("it");
    const base = await captureBrief(it1);
    process.env.STUDIO_LAB_IT = "off";
    expect(JSON.stringify((await captureBrief(it1)).call)).toBe(JSON.stringify(base.call));
    process.env.STUDIO_LAB_IT = "on";
    const on = await captureBrief(it1);
    expect(on.call.prompt).toContain("From the studio's handbook");
    expect(on.call.prompt).not.toMatch(/Questions to crack it: [^\n]*[\u0590-\u05FF]/); // the handbook part is Italian
    expect(on.brief.references!.filter((r) => /^[MD]\d/.test(r)).length).toBe(6);
    // With CREATIVE_FREEDOM as well (the reference cards are off for Italy): no Hebrew at all.
    process.env.CREATIVE_FREEDOM = "on";
    const both = await captureBrief(it1);
    expect(both.call.prompt).not.toMatch(HEB);
    expect(both.call.prompt).toContain(L.critiqueIt[0].question);
    // Hebrew: identical with the switch on and off.
    process.env.CREATIVE_FREEDOM = "off";
    const he = business("he");
    delete process.env.STUDIO_LAB_IT;
    const heOff = await captureBrief(he);
    process.env.STUDIO_LAB_IT = "on";
    expect(JSON.stringify((await captureBrief(he)).call)).toBe(JSON.stringify(heOff.call));
  });
});

// ================================================================== round 2: the plan log (task D, measurement only)
describe("round 2, task D: plan v1 and the produced brief are recorded apart, with provenance (CREATIVE_FREEDOM)", async () => {
  const PL = await import("../profession/creative/planLog");
  it("off: nothing is recorded; on: the plan before the cards and the brief after them, paired by task", async () => {
    const ws = business("it");
    await captureTurn(ws);
    expect(PL.plansOf(ws)).toEqual([]);
    process.env.CREATIVE_FREEDOM = "on";
    process.env.CREATIVE_CARDS = "on";
    const turn = await captureTurn(ws);
    expect(toolResult(turn)).toContain(JSON.stringify(IT.cards.C01).slice(1, -1)); // the cards came in the result
    const [plan] = PL.plansOf(ws);
    expect(plan).toMatchObject({ stage: "plan", seq: 1, agent_key: "creative", cards_before: "[]" });
    expect(JSON.parse(plan.cards_with)).toEqual(["C01", "C05", "it.L1", "it.L2", "C02", "C07", "C10"]); // seen only AFTER this plan was written
    expect(JSON.parse(plan.idea)).toEqual({ request: "a post for the morning haircut", format: "post", concept: "the shutter going up at dawn" });
    // The piece produced after it in the same task: the cards were seen before this brief.
    P.setEngines({ copyPiece: async () => ({ mediaIds: [], text: "a post" }) });
    const tools = productionTools(ws, agentOf(ws, "creative").id, undefined, { agentKey: "creative" });
    await tools.find((t) => t.name === "plan_production")!.run({ request: "a post for later", format: "post", concept: "first idea" } as never);
    await tools.find((t) => t.name === "produce_piece")!.run({ request: "a post for later", format: "post", concept: "a better idea" } as never);
    const rows = PL.plansOf(ws).slice(1);
    expect(rows.map((r) => r.stage)).toEqual(["plan", "produce"]);
    expect(rows[0].task).toBe(rows[1].task);
    expect(rows[0].request_key).toBe(rows[1].request_key);
    expect(JSON.parse(rows[1].cards_before)).toEqual(["C01", "C05", "it.L1", "it.L2", "C02", "C07", "C10"]);
    expect([JSON.parse(rows[0].idea).concept, JSON.parse(rows[1].idea).concept]).toEqual(["first idea", "a better idea"]);
  });
});

// ================================================================== round 3 (owner decisions, round 3)
describe("round 3: a price-only revision of a post keeps the approved words and design (CREATIVE_FREEDOM)", async () => {
  const { withOwnerWords } = await import("../modules/design/ownerWords");
  const { getMedia } = await import("../modules/studio");
  const { priceOnlyCopy } = await import("../modules/studio/keepWords");
  const WORDS3 = {
    he: { setup: "בוקר טוב", headline: "הכיסא ליד החלון", sub: "תספורת גברים · ₪70 · בלי תור", cta: "קבעו עכשיו", caption: "תספורת ב-₪70.", hashtags: ["מספרה"], scenes: [{ headline: "a", sub: "b" }], music: "calm", imagePrompt: "a chair" },
    it: { setup: "Buongiorno", headline: "La sedia alla finestra", sub: "Taglio uomo · 18 € · senza appuntamento", cta: "Scrivici", caption: "Taglio a 18 €.", hashtags: ["barbiere"], scenes: [{ headline: "a", sub: "b" }], music: "calm", imagePrompt: "a chair" },
  } as const;
  const NEXT3 = { he: "₪75", it: "20 €" } as const;
  const OWNER3 = { he: "המחיר עכשיו ₪75", it: "il prezzo ora è 20 €" } as const;
  const keptOf = (ws: string, id: string) => {
    const mid = (JSON.parse(P.getProduction(ws, id)!.media) as string[])[0];
    return { media: getMedia(ws, mid)!, kept: (JSON.parse(getMedia(ws, mid)!.meta) as { kept?: { copy: Record<string, string>; layers: { layer: string; text: string; x: number; y: number; w: number; h: number }[]; fit: { shrunk: boolean }[] } }).kept };
  };
  async function postThenRevise(m: M, revise: Record<string, unknown>, words: Record<string, unknown> = WORDS3[m]) {
    const ws = business(m);
    copyAnswer = words;
    const tools = productionTools(ws, agentOf(ws, "creative").id, undefined, { agentKey: "creative" });
    const made = String(await tools.find((t) => t.name === "produce_piece")!.run({ request: "a post for the morning haircut", format: "post", concept: "the chair by the window" } as never));
    const id = /post (pr_[\w-]+)/.exec(made)![1];
    calls.length = 0;
    const out = String(await withOwnerWords(OWNER3[m], async () => tools.find((t) => t.name === "revise_piece")!.run({ id, notes: OWNER3[m], ...revise } as never)));
    return { ws, id, out, copyCalls: calls.filter((c) => c.feature === "studio").length, next: /(?:post|story) (pr_[\w-]+)/.exec(out)?.[1] };
  }

  it.each(["he", "it"] as M[])("%s on: no copy call; only the price changes; the headline and every other layer keep their words and their box", async (m) => {
    process.env.CREATIVE_FREEDOM = "on";
    const r = await postThenRevise(m, { price: { new: NEXT3[m] } });
    expect(r.copyCalls).toBe(0);
    expect(r.out).toContain("Kept as approved");
    const a = keptOf(r.ws, r.id).kept!;
    const b = keptOf(r.ws, r.next!).kept!;
    for (const f of ["setup", "headline", "cta"]) expect(b.copy[f]).toBe(a.copy[f]);
    expect(b.copy.sub).toBe(a.copy.sub.replace(m === "he" ? "₪70" : "18 €", NEXT3[m]));
    expect(b.copy.caption).toBe(a.copy.caption.replace(m === "he" ? "₪70" : "18 €", NEXT3[m]));
    expect(keptOf(r.ws, r.next!).media.title).toBe(keptOf(r.ws, r.id).media.title);
    for (const la of a.layers) {
      const lb = b.layers.find((x) => x.layer === la.layer)!;
      expect([lb.x, lb.y, lb.w, lb.h], la.layer).toEqual([la.x, la.y, la.w, la.h]);
      if (la.layer !== "sub") expect(lb.text).toBe(la.text);
    }
    expect(b.layers.find((l) => l.layer === "sub")!.text).toContain(NEXT3[m].replace(/[₪€ ]/g, ""));
    // The product's own price check reads the owner's words: the new price is theirs, so the piece is not sent back.
    expect(P.getProduction(r.ws, r.next!)!.status).toBe("in_review");
    expect(JSON.parse(P.getProduction(r.ws, r.next!)!.review).wordsKeptFrom).toBe(r.id);
  });

  it.each(["he", "it"] as M[])("%s on: the same piece as a story keeps the words (no copy call); a piece with no price, or with two and no old, is refused and nothing is made", async (m) => {
    process.env.CREATIVE_FREEDOM = "on";
    const st = await postThenRevise(m, { format: "story" });
    expect(st.copyCalls).toBe(0);
    expect(P.getProduction(st.ws, st.next!)!.format).toBe("story");
    expect(keptOf(st.ws, st.next!).kept!.copy).toEqual(keptOf(st.ws, st.id).kept!.copy);
    const none = await postThenRevise(m, { price: { new: NEXT3[m] } }, { ...WORDS3[m], sub: "x", caption: "y" });
    expect(none.out).toMatch(/^Not made: the approved piece shows no price/);
    expect(none.copyCalls).toBe(0);
    expect(P.listProductions(none.ws, 5).length).toBe(1);
    const two = await postThenRevise(m, { price: { new: NEXT3[m] } }, { ...WORDS3[m], caption: m === "he" ? "₪70, ובשבת ₪90" : "18 €, il sabato 22 €" });
    expect(two.out).toContain("several prices");
    const chosen = await postThenRevise(m, { price: { new: NEXT3[m], old: m === "he" ? "₪70" : "18 €" } }, { ...WORDS3[m], caption: m === "he" ? "₪70, ובשבת ₪90" : "18 €, il sabato 22 €" });
    expect(keptOf(chosen.ws, chosen.next!).kept!.copy.caption).toBe(m === "he" ? "₪75, ובשבת ₪90" : "20 €, il sabato 22 €");
  });

  it("flags, never rewrites: a price in the headline, a sentence whose meaning depends on the amount, a price that does not fit", async () => {
    const c = { ...WORDS3.it, headline: "Solo 18 € per il taglio", sub: "senza appuntamento", caption: "x" } as never;
    const p = priceOnlyCopy(c, "20 €");
    expect(p.ok && p.copy.headline).toBe("Solo 20 € per il taglio");
    expect(p.ok && p.flags.join(" ")).toMatch(/headline/);
    expect(p.ok && p.flags.join(" ")).toMatch(/still says what it should/);
    process.env.CREATIVE_FREEDOM = "on";
    // One line that fills its box: a longer price would wrap, so only that element's own type is made smaller.
    const long = { ...WORDS3.it, sub: "Taglio uomo con shampoo e barba · 18 € tutto compreso" };
    const r = await postThenRevise("it", { price: { new: "1180,50 €" } }, long);
    expect(r.out, r.out).toContain("Kept as approved");
    const a = keptOf(r.ws, r.id).kept!;
    const b = keptOf(r.ws, r.next!).kept!;
    if (b.fit.some((f) => f.shrunk)) expect(r.out).toContain("did not fit");
    for (const la of a.layers.filter((l) => l.layer !== "sub")) {
      const lb = b.layers.find((x) => x.layer === la.layer)!;
      expect([lb.x, lb.y, lb.w, lb.h], la.layer).toEqual([la.x, la.y, la.w, la.h]);
    }
    expect(b.layers.find((l) => l.layer === "sub")!.h).toBeLessThanOrEqual(a.layers.find((l) => l.layer === "sub")!.h + 0.5);
  });

  it.each(["he", "it"] as M[])("%s off: revise_piece is the tool it was, and a price change writes the copy again (the copy call is identical unset/off)", async (m) => {
    const run = async () => {
      const r = await postThenRevise(m, {});
      return { r, calls: JSON.parse(JSON.stringify(calls.filter((c) => c.feature === "studio")).split(r.ws).join("WS")) };
    };
    const base = await run();
    expect(base.r.copyCalls).toBe(1);
    process.env.CREATIVE_FREEDOM = "off";
    const off = await run();
    expect(JSON.stringify(off.calls)).toBe(JSON.stringify(base.calls));
    const def = productionTools(business(m), "x").find((t) => t.name === "revise_piece") as unknown as { description: string; inputSchema: unknown };
    expect(JSON.stringify(def.inputSchema)).not.toContain("price");
    expect(keptOf(off.r.ws, off.r.id).kept).toBeUndefined();
  });
});

describe("round 3: no forced three for the designer (CREATIVE_FREEDOM)", async () => {
  const { designerSystem } = await import("../modules/design/pipeline");
  const { FREE_DESIGNER_SWAPS, freeDesignerInstructions } = await import("../profession/creative/freeText");
  const { DESIGNER_METHOD_V3 } = await import("../upgrades/releases");
  const { TEAM_HE } = await import("../../shared/team/he");
  const { TEAM_IT } = await import("../../shared/team/it");
  const THREE = /(?<!da una a )(?:almeno tre|chiedi tre|\btre (?:proposte|direzioni))|(?<!בין \S+ אחד ל)(?:לפחות שלושה|שלושה (?:כיוונים|קונספטים))/;
  const designerTurn = async (ws: string) => {
    sink.length = 0;
    script = () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
    await runAgentTurn({ agent: agentOf(ws, "designer"), channel: "routine", history: [], userText: "a new ad for the morning haircut" });
    return sink.map(norm);
  };

  it("every shipped designer text (v1/v2 market file, v3) loses its forced three, and every swap matches the shipped text exactly", () => {
    const texts = [DESIGNER_METHOD_V3.he, DESIGNER_METHOD_V3.it, TEAM_HE.members.find((x) => x.key === "designer")!.instructions, TEAM_IT.members.find((x) => x.key === "designer")!.instructions];
    for (const t of texts) {
      expect(THREE.test(t)).toBe(true);
      expect(THREE.test(freeDesignerInstructions(t))).toBe(false);
    }
    for (const [from] of [...FREE_DESIGNER_SWAPS.he, ...FREE_DESIGNER_SWAPS.it]) expect(texts.some((t) => t.includes(from)), from).toBe(true);
    // The Italian v3 sentences are the review's, with the tool names that exist.
    const it3 = freeDesignerInstructions(DESIGNER_METHOD_V3.it);
    expect(it3).toContain("Se ce n'è una sola, giudicala per quello che vale.");
    expect(it3).toContain("da una a tre proposte (idea e testi) in un'unica chiamata con ask_concept_team. Un'idea forte può bastare");
    const ws = business("it");
    const des = agentOf(ws, "designer");
    const names = buildTools(ws, des.tools, `agent ${des.name}`, undefined, false, { agentId: des.id, agentKey: "designer" }).map((t) => t.name);
    for (const tool of ["ask_concept_team", "choose_direction", "reject_concepts", "propose_directions"]) expect(names, tool).toContain(tool);
  });

  it.each(["he", "it"] as M[])("%s: the designer's own turn and her structured system: on, no forced three; off, byte-identical to unset", async (m) => {
    const ws = business(m);
    const base = { turn: await designerTurn(ws), sys: designerSystem(ws) };
    expect(THREE.test(JSON.stringify(base.turn))).toBe(true);
    process.env.CREATIVE_FREEDOM = "off";
    const off = { turn: await designerTurn(ws), sys: designerSystem(ws) };
    expect(JSON.stringify(off)).toBe(JSON.stringify(base));
    process.env.CREATIVE_FREEDOM = "on";
    const on = { turn: await designerTurn(ws), sys: designerSystem(ws) };
    expect(THREE.test(on.sys)).toBe(false);
    const system = JSON.stringify(on.turn.map((r) => r.system));
    expect(THREE.test(system)).toBe(false);
    // propose_directions says one to three, and the owner-edited text is left as the owner wrote it.
    expect(JSON.stringify(on.turn[0].tools)).toContain("give one to three directions");
    const a = agentOf(ws, "designer");
    db().prepare("UPDATE agents SET instructions = ? WHERE id = ?").run("Proponi sempre tre direzioni, è una mia regola.", a.id);
    expect(JSON.stringify(await designerTurn(ws))).toContain("Proponi sempre tre direzioni, è una mia regola.");
  });

  it.each(["he", "it"] as M[])("%s on: a single valid proposal never triggers a second concept call just to reach three, and can be chosen", async (m) => {
    process.env.CREATIVE_FREEDOM = "on";
    conceptCount = 1;
    const ws = business(m);
    const j = newJob(ws);
    const tools = adTools(ws);
    calls.length = 0;
    const r1 = String(await tools.find((t) => t.name === "ask_concept_team")!.run({ question: "what is the idea for the morning post?" } as never));
    expect(calls.filter((c) => c.feature === "design_concepts").length).toBe(1);
    const id = /saved \((dd_[\w-]+)\)/.exec(r1)![1];
    expect(D.getDirections(ws, id)!.directions.length).toBe(1);
    const step = J.conceptStep(J.getJob(ws, j.id)!);
    expect(step.askTeam).toBe(false);
    expect(step.why).toMatch(/choose one/);
    expect(calls.filter((c) => c.feature === "design_concepts").length).toBe(1);
    J.finishJob(ws, j.id);
  });

  it("on: propose_directions accepts one direction for a new piece; off: three are still required", async () => {
    const ws = business("it");
    const des = agentOf(ws, "designer");
    const pd = () => buildTools(ws, des.tools, `agent ${des.name}`, undefined, false, { agentId: des.id, agentKey: "designer" }).find((t) => t.name === "propose_directions")!;
    const one = { brief: "a post for the morning haircut", directions: [concept(0)] };
    expect(String(await pd().run(one as never))).toMatch(/^Not accepted:.*at least 3/s);
    process.env.CREATIVE_FREEDOM = "on";
    expect(String(await pd().run(one as never))).toMatch(/^Directions saved/);
  });
});

describe("round 3: the Italian review's material fixes (CREATIVE_FREEDOM) and the identity (new installs)", async () => {
  const { CREATIVE_IDENTITY, RELEASES } = await import("../upgrades/releases");
  const { catalogContent } = (await import("../upgrades/catalog")) as unknown as { catalogContent: (k: string, l: string, v: number) => { instructions: string } | null };
  const { ownerNotice } = await import("../actionResults");
  const { deliveryLine } = await import("../modules/design/deliveryLine");
  const { adChecksFor, AD_CHECKS } = await import("../modules/studio/artDirection");

  it.each(["he", "it"] as M[])("%s: a new install opens with the owner's words; the rest of the method and v1-v3 are kept; no release targets v4; an owner's own text is never patched", async (m) => {
    const ws = business(m);
    const a = agentOf(ws, "creative");
    expect(a.instructions.startsWith(CREATIVE_IDENTITY[m].to)).toBe(true);
    const v3 = catalogContent("creative", m, 3)!.instructions;
    expect(v3.startsWith(CREATIVE_IDENTITY[m].from)).toBe(true);
    expect(a.instructions.slice(CREATIVE_IDENTITY[m].to.length)).toBe(v3.slice(CREATIVE_IDENTITY[m].from.length));
    const v4 = RELEASES.filter((r) => r.key === "creative").at(-1)!.version;
    const own = { name: "x", description: "y", instructions: "Il mio creativo: solo idee semplici.", rules: "", greeting: "", tools: [] } as never;
    expect(v4.patch!(own, m)).toBe(own);
    const rel = await import("../upgrades/releases");
    for (const v of Object.values(rel)) if (v && typeof v === "object" && "targets" in (v as object)) expect(((v as { targets: Record<string, number> }).targets.creative ?? 0) < 4).toBe(true);
  });

  it.each(["he", "it"] as M[])("%s: the tone is scoped to conversation for the ad makers only, with the switch on; off is byte-identical", async (m) => {
    const ws = business(m);
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ ...BIZ[m].profile, tone: "warm" }), ws);
    const sys = async (key: string) => {
      sink.length = 0;
      script = () => ({ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" });
      await runAgentTurn({ agent: agentOf(ws, key), channel: "routine", history: [], userText: "hello" });
      return String(sink[0].system ? JSON.stringify(sink[0].system) : "");
    };
    const all = async () => ({ creative: await sys("creative"), designer: await sys("designer"), copywriter: await sys("copywriter"), ceo: await sys("ceo") });
    const base = await all();
    expect(base.creative).toContain("like a helpful person at the front desk");
    process.env.CREATIVE_FREEDOM = "off";
    expect(JSON.stringify(await all())).toBe(JSON.stringify(base));
    process.env.CREATIVE_FREEDOM = "on";
    const on = await all();
    for (const k of ["creative", "designer", "copywriter"] as const) {
      expect(on[k]).toContain("Tone of voice in conversation");
      expect(on[k]).toContain("is not a rule for ads");
    }
    expect(on.ceo).not.toContain("Advertising voice");
    expect(on.ceo).toContain("Tone of voice: Warm and friendly, like a helpful person at the front desk.");
  });

  it("Italian owner texts: the review's wording, on and off (switch separation); Hebrew untouched", async () => {
    const w = business("it");
    const t0 = Date.now() - 1000;
    db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)").run("p_r3", w, "a", "portrait", "{}", "draft", "p_r3", t0 + 10, t0 + 10);
    const rs = [{ id: "r1", workspaceId: w, kind: "studio.render", agentId: null, delegatedBy: null, status: "PARTIAL_SUCCESS", delivery: "none", proof: {}, failure: null, reason: "", recovery: "" }] as never;
    const off = { line: deliveryLine(w, t0), notice: await ownerNotice(w, rs) };
    expect(off.line).toContain("Aggiornamento dal sistema:");
    expect(off.notice).toContain("grafica dello studio: riuscita solo in parte");
    process.env.CREATIVE_FREEDOM = "off";
    expect(JSON.stringify({ line: deliveryLine(w, t0), notice: await ownerNotice(w, rs) })).toBe(JSON.stringify(off));
    process.env.CREATIVE_FREEDOM = "on";
    expect(deliveryLine(w, t0)).toContain("Aggiornamento dal sistema:");
    expect(await ownerNotice(w, rs)).toContain("grafica dello studio: riuscita solo in parte");
    const h = business("he");
    const rh = [{ ...(rs as unknown as object[])[0], workspaceId: h }] as never;
    process.env.CREATIVE_FREEDOM = "off";
    const hoff = await ownerNotice(h, rh);
    process.env.CREATIVE_FREEDOM = "on";
    expect(await ownerNotice(h, rh)).toBe(hoff);
  });

  it("the word-film critic: Italian checks accents and elisions, not Hebrew final letters (switch separation: whatever the switch); Hebrew is as before", () => {
    expect(adChecksFor("he")).toBe(AD_CHECKS);
    const it = adChecksFor("it");
    expect(it.join(" ")).not.toContain("Hebrew");
    expect(it.join(" ")).toContain("elisions");
    expect(it.length).toBe(AD_CHECKS.length);
  });
});

// ================================================================== R3 close (diagnostic findings, behind CREATIVE_FREEDOM)
describe("R3 close: presentation, photo ids, service notes, the market line", () => {
  const presentedAnswer = () => ({
    concepts: Array.from({ length: conceptCount }, (_, i) => ({ ...concept(i), concept: { ...concept(i).concept, keyLine: `key line ${i}`, offerCue: `offer cue ${i}` } })),
  });

  it("off: the concept call is unchanged (no presentation fields, no rule, no market line)", async () => {
    const ws = business("it");
    const { call } = await captureConcept(ws);
    const s = JSON.stringify(call.schema);
    expect(s).not.toContain("keyLine");
    expect(s).not.toContain("offerCue");
    const { PRESENTATION_RULE, marketLine } = await import("../profession/creative/presentation");
    expect(call.system).not.toContain(PRESENTATION_RULE.trim());
    expect(call.system).not.toContain(marketLine("it"));
  });

  it.each(["he", "it"] as const)("on (%s): the schema explains each field to the model; the key line and the offer cue are optional; the market line is this market's own", async (m) => {
    process.env.CREATIVE_FREEDOM = "on";
    const ws = business(m);
    const { call } = await captureConcept(ws);
    const s = JSON.stringify(call.schema);
    for (const k of ["keyLine", "offerCue", "insight", "seen", "copyRole"]) expect(s).toContain(`"${k}"`);
    expect(s).toContain("an idea does not need words");
    // Optional: the default concept (no key line, no cue) is still accepted.
    const req = JSON.stringify(s.match(/"required":\[[^\]]*"insight"[^\]]*\]/)?.[0] ?? "");
    expect(req).not.toContain("keyLine");
    expect(req).not.toContain("offerCue");
    const { PRESENTATION_RULE, marketLine } = await import("../profession/creative/presentation");
    expect(call.system).toContain(PRESENTATION_RULE.trim());
    expect(call.system).toContain(marketLine(m));
    expect(call.system).not.toContain(marketLine(m === "he" ? "it" : "he"));
  });

  it("on: the designer reads the key line and the offer cue the team wrote; none is invented when the team wrote none", async () => {
    process.env.CREATIVE_FREEDOM = "on";
    const ws = business("he");
    const j = newJob(ws);
    const ask = adTools(ws).find((t) => t.name === "ask_concept_team")!;
    const plain = String(await ask.run({ question: "what is the idea?" } as never));
    expect(plain).not.toContain("key line:");
    J.finishJob(ws, j.id);
    const prev = answer;
    answer = (f, p) => (f === "design_concepts" ? presentedAnswer() : prev(f, p));
    try {
      const j2 = newJob(ws);
      const out = String(await adTools(ws).find((t) => t.name === "ask_concept_team")!.run({ question: "what is the idea?" } as never));
      J.finishJob(ws, j2.id);
      for (let i = 0; i < 3; i++) {
        expect(out).toContain(`key line: key line ${i}`);
        expect(out).toContain(`what tells a stranger the offer: offer cue ${i}`);
      }
    } finally {
      answer = prev;
    }
  });

  it("presentedLines reads only what is there", async () => {
    const { presentedLines } = await import("../profession/creative/presentation");
    expect(presentedLines(undefined)).toEqual([]);
    expect(presentedLines({ insight: "x" })).toEqual([]);
    expect(presentedLines({ keyLine: "  ", offerCue: "" })).toEqual([]);
    expect(presentedLines({ keyLine: "a", offerCue: "b" })).toEqual(["key line: a", "what tells a stranger the offer: b"]);
  });

  it("plan_production / produce_piece: on, the concept and message fields say an idea may need no words; off, unchanged", async () => {
    const ws = business("he");
    const schemaOf = () => JSON.stringify(productionTools(ws, agentOf(ws, "creative").id, undefined, { agentKey: "creative" }).filter((t) => ["plan_production", "produce_piece"].includes(t.name)).map((t) => t.inputSchema));
    const off = schemaOf();
    expect(off).not.toContain("needs no words");
    process.env.CREATIVE_FREEDOM = "on";
    const on = schemaOf();
    expect(on).toContain("An idea that needs no words is fine.");
    expect(on).toContain("what is offered, by whom");
  });

  it("a photo named \"media:<id>\" is kept (R3: the prefix dropped every named photo), on and off (switch separation)", async () => {
    const ws = business("it");
    const sharp = (await import("sharp")).default;
    const jpg = await sharp({ create: { width: 40, height: 40, channels: 3, background: { r: 90, g: 120, b: 60 } } }).jpeg().toBuffer();
    const up = saveUpload(ws, "owner photo", jpg.toString("base64"), { from: "owner" }).id;
    const named = async () => (await P.buildBrief(ws, { request: "un post", format: "post", existingAssets: [`media:${up}`, ` MEDIA:${up}`, "media:not-a-real-id"] })).existingAssets;
    expect([...new Set(await named())]).toEqual([up]);
    process.env.CREATIVE_FREEDOM = "on";
    expect([...new Set(await named())]).toEqual([up]);
    expect(P.assetId(" media:abc ")).toBe("abc");
    expect(P.assetId("abc")).toBe("abc");
    // Another business's photo, prefixed or not, is never accepted.
    expect((await P.buildBrief(business("it"), { request: "un post", format: "post", existingAssets: [`media:${up}`] })).existingAssets).toEqual([]);
  });

  it("a service's notes are verified facts, on and off (R3: the critic called the owner's own words invented; switch separation)", async () => {
    const { businessFacts } = await import("../modules/design/delivery");
    const { parseProfile } = await import("../../shared/profile");
    const p = parseProfile(JSON.stringify({ services: [{ name: "כיוון פסנתר", price: "₪420", notes: "כולל בדיקה כללית של המנגנון" }, { name: "הגבהת טון", price: "₪150" }] }));
    const off = businessFacts(p, "instagram_feed").facts;
    process.env.CREATIVE_FREEDOM = "on";
    const on = businessFacts(p, "instagram_feed").facts;
    expect(on).toEqual(off);
    expect(on).toContain("כיוון פסנתר: כולל בדיקה כללית של המנגנון [business details: services, notes]");
    expect(on.filter((f) => f.startsWith("הגבהת טון:"))).toEqual([]); // no notes, no line
    expect(on[0]).toBe("כיוון פסנתר — ₪420 [business details: services]"); // the price line first, as before
  });
});

// ================================================================== switch separation (release candidate)
/**
 * The owner's rule (release 2026-12-21): a product fix (data loss, wrong language, routing, permissions, facts reaching
 * the work) is on for everyone, whatever the training switches say. Every training switch is unset here (afterEach),
 * and each case below was behind one before. Training content (cards, handbooks, method texts, counts) is not.
 */
describe("product fixes are on with every training switch off (switch separation)", async () => {
  const { ownerNotice } = await import("../actionResults");
  const { deliveryLine } = await import("../modules/design/deliveryLine");
  const { adChecksFor } = await import("../modules/studio/artDirection");

  it("(a) an owner photo named by id, with or without \"media:\", is used; another business's never; the default list is unchanged", async () => {
    const ws = business("it");
    const sharp = (await import("sharp")).default;
    const jpg = await sharp({ create: { width: 40, height: 40, channels: 3, background: { r: 30, g: 140, b: 90 } } }).jpeg().toBuffer();
    const up = saveUpload(ws, "owner photo", jpg.toString("base64"), { from: "owner" }).id;
    expect([...new Set((await P.buildBrief(ws, { request: "un post", format: "post", existingAssets: [`media:${up}`, "media:not-a-real-id"] })).existingAssets)]).toEqual([up]);
    expect((await P.buildBrief(ws, { request: "un post", format: "post", existingAssets: [up] })).existingAssets).toEqual([up]);
    expect((await P.buildBrief(ws, { request: "un post", format: "post" })).existingAssets).toEqual([]);
    expect((await P.buildBrief(business("it"), { request: "un post", format: "post", existingAssets: [`media:${up}`] })).existingAssets).toEqual([]);
  });

  it("(b) an Italian video brief gets no Hebrew handbook and no Hebrew reference cards; Hebrew keeps both", async () => {
    const it1 = business("it");
    const off = await captureBrief(it1);
    expect(off.call.prompt).not.toMatch(HEB);
    expect(off.call.system).not.toMatch(HEB);
    expect(off.call.prompt).not.toContain("From the studio's handbook");
    expect(off.call.prompt).not.toContain("On the studio's table");
    expect(off.brief.references).toBeUndefined();
    const he = await captureBrief(business("he"));
    expect(he.call.prompt).toContain("From the studio's handbook");
    expect(he.call.prompt).toContain("On the studio's table");
  });

  it("Italian never receives Hebrew material in the creative paths (concept call, crackBrief, the creative lead's turn, a video ad and its revision)", async () => {
    const ws = business("it");
    // As at sign-up: a new Italian business starts on the newest language rule (v2, its own grammar clause only). An
    // existing business on v1 moves through the core-text release (upgrades/coreTexts.ts), not through a training switch.
    (await import("../upgrades/coreTexts")).initCoreTexts(ws, "it");
    const parts = [JSON.stringify((await captureConcept(ws)).call), JSON.stringify((await captureBrief(ws)).call), JSON.stringify(await captureTurn(ws)), JSON.stringify((await captureRevise("it")).calls)];
    for (const p of parts) expect(p).not.toMatch(HEB);
    // The word-film critic of an Italian film checks Italian type, not Hebrew final letters.
    expect(adChecksFor("it").join(" ")).not.toContain("Hebrew");
    expect(adChecksFor("it").join(" ")).toContain("elisions");
  });

  it("Italian owner texts: the review's corrections (\"Aggiornamento dal sistema\", a feminine status)", async () => {
    const w = business("it");
    const t0 = Date.now() - 1000;
    db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)").run("p_sep", w, "a", "portrait", "{}", "draft", "p_sep", t0 + 10, t0 + 10);
    const rs = [{ id: "r1", workspaceId: w, kind: "studio.render", agentId: null, delegatedBy: null, status: "PARTIAL_SUCCESS", delivery: "none", proof: {}, failure: null, reason: "", recovery: "" }] as never;
    expect(deliveryLine(w, t0)).toContain("Aggiornamento dal sistema:");
    expect(await ownerNotice(w, rs)).toContain("grafica dello studio: riuscita solo in parte");
  });

  it("a service's notes reach the work as verified facts", async () => {
    const { businessFacts } = await import("../modules/design/delivery");
    const { parseProfile } = await import("../../shared/profile");
    const p = parseProfile(JSON.stringify({ services: [{ name: "Accordatura pianoforte", price: "90 €", notes: "include un controllo generale della meccanica" }] }));
    expect(businessFacts(p, "instagram_feed").facts).toContain("Accordatura pianoforte: include un controllo generale della meccanica [business details: services, notes]");
  });

  it("a paused creative lead does not speak in the concept call (permissions)", async () => {
    const ws = business("he");
    const lead = agentOf(ws, "creative");
    const r = await capturePaused(ws);
    expect(r.call.system).not.toContain(lead.name);
    expect(r.call.system).toContain("A neutral creative voice, the creative lead");
  });

  it("routing: a piece made by the creative lead stores his id, and the engine's notes reach him", async () => {
    const ws = business("he");
    const alon = agentOf(ws, "creative");
    P.setEngines({ copyPiece: async () => ({ mediaIds: [], text: "a post", notes: " NOTE: the cover photo could not be made. Say so to the owner." }) });
    const t = buildTools(ws, alon.tools, `agent ${alon.name}`, undefined, false, { agentId: alon.id, agentKey: "creative" }).find((x) => x.name === "produce_piece")!;
    const out = String(await t.run({ request: "a post for the morning", format: "post" } as never));
    expect(P.listProductions(ws, 1)[0].agent_id).toBe(alon.id);
    expect(await handoffRoute(ws, alon.id)).toContain(alon.name);
    expect(out).toContain("Engine notes: NOTE: the cover photo could not be made.");
  });

  it("a revision reads the business's current prices (a price changed in the list reaches the revised brief)", async () => {
    const ws = business("it");
    P.setEngines({ copyPiece: async () => ({ mediaIds: [], text: "a post" }) });
    const tools = productionTools(ws, "maker");
    const id = /post (pr_[\w-]+)/.exec(String(await tools.find((t) => t.name === "produce_piece")!.run({ request: "un post per il Taglio uomo", format: "post" } as never)))![1];
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ ...BIZ.it.profile, services: [{ name: "Taglio uomo", price: "20 €" }] }), ws);
    await tools.find((t) => t.name === "revise_piece")!.run({ id, notes: "il prezzo ora è 20 €" } as never);
    expect(JSON.parse(P.listProductions(ws, 1)[0].brief).verifiedOffer).toEqual([{ service: "Taglio uomo", price: "20 €" }]);
  });
});
