/**
 * The design profession (Tamar in Hebrew, Giada in Italian): one core, two locale layers, behind TAMAR_GUIDANCE.
 * Scripted model only (no network, no money, no key): this proves wiring and code decisions, never design quality.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

type Call = { feature: string; prompt: string; system: string; schema: { shape?: Record<string, unknown> }; images?: unknown[] };
const calls: Call[] = [];
let reply: (c: Call) => unknown = () => ({});
vi.mock("../../llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: Call) => {
    calls.push(o);
    return reply(o);
  }),
}));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "design-core-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../../db");
const P = await import("../../modules/design/pipeline");
const J = await import("../../modules/design/adJob");
const { installTeam } = await import("../../modules/team");
const { saveUpload } = await import("../../modules/studio");
const G = await import("../../studio7d15/studioGuidance");
const sharp = (await import("sharp")).default;
const { checkProfession } = await import("../core");
const { CORE, CARDS, SIGNALS } = await import("./core");
const { LOCALES, PROBLEMS, cardsFor } = await import("./locale");
const { HE } = await import("./locales/he");
const { IT } = await import("./locales/it");
const { selectCards, CAP } = await import("./select");
const { stageBlock, structuredSystem, designerPhoto, fullCritique } = await import("./advise");
const { tamarMode } = await import("./mode");
const { produceSignals, briefSignals, reviseSignals, businessState } = await import("./signals");
const Jd = await import("./judgment");
const { measureRender } = await import("./measure");
const { heForms, recallHandbook } = await import("./heb");
const { recallOpts, afterRecall } = await import("./recall");
const { recalled } = await import("./advise");
const { chatCard, withChatNotes } = await import("./chat");
const { tamarTrace, clearTamarTrace } = await import("./log");
const { recallSchool } = await import("../../modules/design/school");

const KEYS = ["TAMAR_GUIDANCE", "TAMAR_GUIDANCE_LOCALES", "TAMAR_GUIDANCE_SCHOOL", "PROFESSIONAL_GUIDANCE", "CONCEPT_PHOTO"];
afterEach(() => {
  for (const k of KEYS) delete process.env[k];
  clearTamarTrace();
});

// Fictional businesses of different trades (none is a learning sketch or a certification brief).
beforeAll(() => {
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)");
  ins.run("he_a", "מאפיית הדוגמה", "he", JSON.stringify({ services: [{ name: "כיכר שאור", price: "32 ₪" }, { name: "עוגת שמרים", price: "58 ₪" }, { name: "קרואסון", price: "12 ₪" }] }));
  ins.run("he_b", "Studio Bet מחיר", "he", JSON.stringify({ services: [{ name: "ייעוץ", price: "" }] }));
  ins.run("it_c", "Ferramenta Prova", "it", JSON.stringify({ services: [{ name: "Duplicazione chiavi", price: "4,50 €" }] }));
  for (const w of ["he_a", "he_b", "it_c"]) installTeam(w);
});

let k = 0;
async function photo(ws: string) {
  const png = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: { r: 150, g: 120, b: 90 } } }).png().toBuffer();
  return saveUpload(ws, `pd_${++k}`, png.toString("base64"));
}
const LOOK: Record<string, [string, string, string, string, string]> = {
  "Morning queue": ["a long horizontal line of figures across the lower third", "small condensed caps", "cold blue dawn with one warm window", "wet pavement", "a wide street photo"],
  "Crumb macro": ["one macro texture filling the frame, type in a corner", "large old-style serif", "golden crust browns", "open crumb and flour dust", "an extreme close-up"],
  "Price board": ["a frontal chalk board, three rows of prices", "hand-lettered numerals", "black board, white chalk, one red mark", "slate and chalk dust", "a flat-lay of the board"],
};
const craft = (name: string, idea: string, seen: string) => ({ name, idea, composition: LOOK[name][0], typography: LOOK[name][1], color: LOOK[name][2], materiality: LOOK[name][3], imagery: LOOK[name][4], emotion: "e", pros: "p", cons: "c", cost: "free" as const, concept: { insight: `insight of ${name}`, need: "n", promise: `promise of ${name}`, seen, copyRole: "r", execution: "x", costEstimate: "free" }, reference: null });
const TEAM = { concepts: [craft("Morning queue", "the line outside before opening", "people waiting at dawn"), craft("Crumb macro", "the crumb as a landscape", "a macro of the crumb"), craft("Price board", "the chalk board with today's prices", "the board with three prices")] };
const PLAN = { kind: "new", brief: { sells: "bread", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "unknown" }, photo: { composition: "a reading of it", light: "a reading of it", color_texture: "a reading of it", product_quality: "a reading of it", distractions: "none", commercial_potential: "a reading of it", improvements: "a reading of it", brand_fit: "a reading of it" }, team_question: "three concepts", refs: { principle: "", emotion: "", composition: "", execution: "" } };
async function runToProduce(ws: string) {
  calls.length = 0;
  const m = await photo(ws);
  reply = (c) => {
    if (c.feature === "design_plan") return PLAN;
    if (c.feature === "design_concepts") return TEAM;
    throw new Error("scripted stop after produce");
  };
  const r = await P.runPipeline(ws, { request: ws.startsWith("it") ? "un post" : "פוסט", mediaId: m.id });
  const by = (f: string) => calls.find((c) => c.feature === f)!;
  if (!by("design_produce")) throw new Error(`did not reach produce: ${JSON.stringify(r.steps.map((s) => [s.step, s.out.slice(0, 300)]))}`);
  return { plan: by("design_plan"), produce: by("design_produce") };
}
/** This run's own ids and the team's shuffled order (the concepts are compared as a set). */
const strip = (s: string) =>
  s
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>")
    .replace(/\b(aj|dd|pr)_[\w-]+/g, "<id>")
    .replace(/\b[0-9a-f]{24}\b/g, "<asset>")
    .replace(/\(pd_\d+\)/g, "(pd)")
    .replace(/(The team's concepts:\n[^\n]*\n)([\s\S]*?)(\n\n(?:As the art director|This is the team's second))/, (_m, a: string, body: string, c: string) => `${a}${body.split(/\n(?=\d+\. )/).map((b) => b.replace(/^\d+\. /, "")).sort().join("\n")}${c}`);

// ------------------------------------------------------------------------------------------------ architecture
describe("one core, two locale layers, no drift", () => {
  it("the real core and both layers pass the drift check", () => {
    expect(PROBLEMS).toEqual([]);
    expect(Object.keys(LOCALES).sort()).toEqual(["he", "it"]);
    const live = CARDS.filter((c) => !c.dormant).map((c) => c.id).sort();
    expect(Object.keys(HE.cards).sort()).toEqual(live);
    expect(Object.keys(IT.cards).sort()).toEqual(live);
  });
  it("a core card missing its Italian (or Hebrew) rendering fails", () => {
    const { ["design.compose.price_fact"]: _gone, ...rest } = IT.cards;
    expect(checkProfession(CORE, [HE, { ...IT, cards: rest }]).join("\n")).toMatch(/it: core card design\.compose\.price_fact has no rendering/);
    const { ["design.revise.material"]: _g2, ...restHe } = HE.cards;
    expect(checkProfession(CORE, [{ ...HE, cards: restHe }, IT]).join("\n")).toMatch(/he: core card design\.revise\.material has no rendering/);
    expect(checkProfession(CORE, [HE, { ...IT, cards: { ...IT.cards, "design.compose.price_fact": "  " } }]).length).toBeGreaterThan(0);
  });
  it("the two locales cannot drift: an extra card, a dormant card worded, a local card on a core signal all fail", () => {
    expect(checkProfession(CORE, [HE, { ...IT, cards: { ...IT.cards, "design.compose.made_up": "x" } }]).join("\n")).toMatch(/unknown card/);
    expect(checkProfession(CORE, [HE, { ...IT, cards: { ...IT.cards, "design.choose.handmade": "x" } }]).join("\n")).toMatch(/dormant card/);
    const bad = { ...IT, local: [{ id: "it.compose.price_fact", stage: "compose", signal: "price_fact", refs: [], pairs: [], domain: "x", priority: 1, text: "x" }] };
    expect(checkProfession(CORE, [HE, bad]).join("\n")).toMatch(/core signal/);
    const unverified = { ...IT, local: [{ id: "it.compose.feel", stage: "compose", signal: "feel", refs: [], pairs: [], domain: "x", priority: 1, text: "x" }] };
    expect(checkProfession(CORE, [HE, unverified]).join("\n")).toMatch(/unverified local signal/);
  });
  it("the core holds no wording and no business; the wording is native, not the Hebrew transliterated", () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, "core.ts"), "utf8");
    expect(src).not.toMatch(/[א-ת]/);
    for (const [id, he] of Object.entries(HE.cards)) {
      const it = IT.cards[id];
      expect(it).not.toMatch(/[א-ת]/);
      expect(he).toMatch(/[א-ת]/);
      expect(it.length / he.length).toBeGreaterThan(0.8);
    }
    // Market conventions live in the market's layer only.
    expect(IT.craft).toMatch(/virgola decimale/);
    expect(IT.craft).not.toMatch(/₪/);
    expect(HE.craft).toMatch(/₪/);
    expect(HE.fontsText()).not.toMatch(/Inter \(/);
    expect(IT.fontsText()).toMatch(/Inter \(/);
  });
  it("selection is the core's: for any verified signals both markets select the same card ids (local cards aside)", () => {
    const signals = Object.keys(SIGNALS).filter((s) => SIGNALS[s].source);
    for (const stages of [["brief"], ["choose", "compose"], ["compose"], ["revise"]] as const)
      for (let i = 0; i < 40; i++) {
        const pick = signals.filter((_, j) => (i * 7 + j * 3) % 5 < 2);
        for (const remaining of [1, 2]) {
          const he = selectCards({ locale: "he", stages: [...stages], signals: pick, remaining }).items.map((c) => c.id);
          const it = selectCards({ locale: "it", stages: [...stages], signals: pick, remaining }).items.map((c) => c.id);
          expect(it).toEqual(he);
          expect(he.length).toBeLessThanOrEqual(Math.min(CAP, remaining));
        }
      }
    // The Hebrew layer's own card fires only in Hebrew.
    expect(selectCards({ locale: "he", stages: ["compose"], signals: ["mixed_script"], remaining: 2 }).items.map((c) => c.id)).toContain("he.compose.mixed_script");
    expect(selectCards({ locale: "it", stages: ["compose"], signals: ["mixed_script"], remaining: 2 }).items.map((c) => c.id)).not.toContain("he.compose.mixed_script");
  });
  it("dormant cards never fire, whatever a caller passes", () => {
    const dormant = CARDS.filter((c) => c.dormant);
    expect(dormant.length).toBeGreaterThan(5);
    for (const l of ["he", "it"]) {
      const ids = new Set(cardsFor(l).map((c) => c.id));
      for (const c of dormant) expect(ids.has(c.id)).toBe(false);
      const sel = selectCards({ locale: l, stages: ["brief", "choose", "compose", "revise", "handoff"], signals: dormant.map((c) => c.signal), remaining: 2 });
      expect(sel.signals).toEqual([]);
    }
  });
});

// ------------------------------------------------------------------------------------------------ off is identical
describe("off: both markets, byte-identical", () => {
  for (const ws of ["he_a", "it_c"]) {
    it(`${ws}: unset, off, an unknown value and shadow give the same plan and produce requests`, async () => {
      const base = await runToProduce(ws);
      for (const v of ["off", "APPLY", "shadow"]) {
        process.env.TAMAR_GUIDANCE = v;
        const r = await runToProduce(ws);
        expect(r.plan.prompt).toBe(base.plan.prompt);
        expect(r.plan.system).toBe(base.plan.system);
        expect(strip(r.produce.prompt)).toBe(strip(base.produce.prompt));
        expect(r.produce.system).toBe(base.produce.system);
        expect(Object.keys(r.produce.schema.shape ?? {})).toEqual(Object.keys(base.produce.schema.shape ?? {}));
      }
      // shadow records ids only (no text), off records nothing.
      const t = tamarTrace();
      expect(t.every((x) => x.mode === "shadow" && x.chars === 0 && x.sent.length === 0)).toBe(true);
      expect(JSON.stringify(t)).not.toMatch(/[א-ת]{4}/);
    });
  }
  it("off: the switch reads nothing; tools and photo helper unchanged", async () => {
    expect(tamarMode("he_a")).toBe("off");
    expect((await stageBlock("he_a", { path: "chat", stage: "x", cardStages: ["brief"], signals: [] })).text).toBe("");
    expect(structuredSystem("he_a", "use recall_design_knowledge now")).toBe("use recall_design_knowledge now");
    const j = J.startJob("he_a", { request: "r", mediaId: "", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" } });
    expect(await chatCard("he_a", j, "make")).toBe("");
    const t = { name: "start_ad_job", description: "", schema: {} as never, inputSchema: {} as never, run: async () => "Job x started." };
    expect(await withChatNotes("he_a", [t])[0].run({})).toBe("Job x started.");
    process.env.CONCEPT_PHOTO = "0";
    expect(await designerPhoto("he_a", "nothing")).toBeNull();
    db().prepare("UPDATE ad_jobs SET status = 'rejected' WHERE id = ?").run(j.id);
  });
});

// ------------------------------------------------------------------------------------------------ apply
describe("apply: the same core reaches both designers, in each market's words", () => {
  for (const ws of ["he_a", "it_c"]) {
    it(`${ws}: plan and produce carry the cards, the units, the fonts and the local conventions; the system loses loop tool names`, async () => {
      const off = await runToProduce(ws);
      process.env.TAMAR_GUIDANCE = "apply";
      const on = await runToProduce(ws);
      const L = ws.startsWith("he") ? HE : IT;
      expect(on.plan.prompt.startsWith(off.plan.prompt)).toBe(true);
      expect(on.plan.prompt).toContain(L.heads.cards);
      expect(on.plan.prompt).toContain(L.cards["design.brief.new_work"]);
      expect(on.produce.prompt).toContain(L.heads.local);
      expect(on.produce.prompt).toContain(L.craft);
      expect(on.produce.prompt).toContain("idea_test");
      expect(Object.keys(on.produce.schema.shape ?? {})).toEqual(expect.arrayContaining(["idea_test", "reading_order", "overrule"]));
      expect(on.plan.system).not.toMatch(/recall_design_knowledge|propose_directions|critique_design/);
      // At most two cards per request (N6), counted from the selection record.
      for (const r of tamarTrace()) expect(r.sent.length).toBeLessThanOrEqual(2);
      // Never the other market's words.
      const other = ws.startsWith("he") ? IT : HE;
      for (const t of Object.values(other.cards)) {
        expect(on.plan.prompt).not.toContain(t);
        expect(on.produce.prompt).not.toContain(t);
      }
      if (ws.startsWith("it")) expect(on.produce.prompt.slice(off.produce.prompt.length - 200)).not.toMatch(/[א-ת]{3}/);
    });
  }
  it("the cap is shared with Prime Brains: with it on, one card and Prime Brains gets the rest; 0 rules sends nothing of it", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    const b = await stageBlock("he_a", { path: "pipeline", stage: "plan", cardStages: ["brief"], signals: ["no_photo"], pbStage: "plan", pbState: { hasPhoto: false } });
    expect(b.cards.length).toBe(1);
    expect(b.pbMax).toBe(1);
    expect(G.studioAdvice("he_a", "plan", { hasPhoto: false }, { maxRules: 0 })).toBe("");
    const one = G.studioAdvice("he_a", "plan", { hasPhoto: false }, { maxRules: 1 });
    const two = G.studioAdvice("he_a", "plan", { hasPhoto: false });
    expect(one.length).toBeLessThan(two.length);
  });
  it("TAMAR_GUIDANCE_LOCALES narrows the markets; a drifted profession stays off", () => {
    process.env.TAMAR_GUIDANCE = "apply";
    process.env.TAMAR_GUIDANCE_LOCALES = "he";
    expect(tamarMode("he_a")).toBe("apply");
    expect(tamarMode("it_c")).toBe("off");
  });
  it("CONCEPT_PHOTO=0 no longer blinds the designer in apply (the concept team stays as it was)", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    process.env.CONCEPT_PHOTO = "0";
    const m = await photo("he_a");
    expect(await designerPhoto("he_a", m.id)).not.toBeNull();
    const { photoForTeam } = await import("../../modules/design/concepts");
    expect(await photoForTeam("he_a", m.id)).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------------ business isolation
describe("each business's data stays its own", () => {
  it("signals come from the business's own structured records; the name's meaning is never read", () => {
    expect(businessState("he_a").prices).toBe(3);
    // "מחיר" (price) in a business name creates no price signal; Latin letters only make the Hebrew-layer signal.
    expect(businessState("he_b").prices).toBe(0);
    const job = { id: "x", kind: "new", concepts: [], delivery: null } as never;
    const sigB = produceSignals("he_b", { layer: HE, job, hasPhoto: false, photoWeak: false, concepts: null });
    expect(sigB).not.toContain("price_fact");
    expect(sigB).toContain("mixed_script");
    const sigC = produceSignals("it_c", { layer: IT, job, hasPhoto: false, photoWeak: false, concepts: null });
    expect(sigC).not.toContain("mixed_script");
    // T17: new_work is the job's kind (no longer implicit); the plan step before the kind is known counts as new.
    expect(briefSignals({ hasPhoto: true })).toEqual(["new_work"]);
    expect(briefSignals({ hasPhoto: true, kind: "adapt" })).toEqual([]);
  });
  it("recall records, digests and logs are keyed by business: nothing crosses between businesses or markets", () => {
    process.env.TAMAR_GUIDANCE = "apply";
    afterRecall("he_a", null, { query: "לחם", school: [{ title: "A-only unit", kind: "principle", text: "MARK-A" }], refs: [], text: "x" });
    afterRecall("it_c", null, { query: "pane", school: [{ title: "C-only unit", kind: "principle", text: "MARK-C" }], refs: [], text: "x" });
    const job = { id: "none", createdAt: Date.now() };
    expect(recalled("he_a", job).map((r) => r.text)).toEqual(["MARK-A"]);
    expect(recalled("it_c", job).map((r) => r.text)).toEqual(["MARK-C"]);
    expect(recalled("he_b", job)).toEqual([]);
    const rows = db().prepare("SELECT workspace_id, locale FROM design_guidance_log WHERE stage = 'recall'").all() as { workspace_id: string; locale: string }[];
    expect(rows).toEqual(expect.arrayContaining([{ workspace_id: "he_a", locale: "he" }, { workspace_id: "it_c", locale: "it" }]));
  });
  it("the chat card of one business never shows another's job, recall or critique", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const ja = J.startJob("he_a", { request: "r", mediaId: "", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" } });
    const jc = J.startJob("it_c", { request: "r", mediaId: "", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" } });
    const a = await chatCard("he_a", ja, "make");
    const c = await chatCard("it_c", jc, "make");
    expect(a).toContain("MARK-A");
    expect(a).not.toContain("MARK-C");
    expect(c).toContain("MARK-C");
    expect(c).not.toContain("MARK-A");
    expect(c).toContain(IT.heads.local);
    expect(c).not.toMatch(/[א-ת]{4}/);
  });
});

// ------------------------------------------------------------------------------------------------ judgement
describe("judgement: principle or its opposite, one idea, the self-look, the decision", () => {
  it("the style-word test: style-only and collapsing concepts fail; concrete distinct ideas pass", () => {
    expect(Jd.styleWordTest(TEAM.concepts as never).fails).toBe(false);
    const same = [
      { name: "A", idea: "modern warm bread hero shot", concept: { seen: "bread on a table", promise: "fresh bread" } },
      { name: "B", idea: "elegant premium bread hero shot", concept: { seen: "bread on a table", promise: "fresh bread" } },
    ];
    expect(Jd.styleWordTest(same as never).fails).toBe(true);
    expect(Jd.styleWordTest([{ name: "S", idea: "modern clean elegant bold" }] as never).styleOnly).toEqual(["S"]);
  });
  it("the biggest weakness follows the material-first order; the decision is fix, restart or stop", () => {
    const j = (o: Record<string, unknown>) => ({ verdict: "fix_first", intentGap: "", topFixes: [], dimensions: [], ...o }) as never;
    expect(Jd.biggestWeakness({ tech: [{ check: "offer", severity: "block", detail: "" }] as never, judgement: null }).level).toBe("material");
    expect(Jd.biggestWeakness({ tech: [{ check: "contrast", severity: "block", detail: "" }] as never, judgement: null }).level).toBe("tech_block");
    expect(Jd.biggestWeakness({ tech: [], judgement: null, measured: { blurKeepsOrder: true, smallestInfoPx: 20, minText: 22 } }).level).toBe("material");
    expect(Jd.biggestWeakness({ tech: [], judgement: j({ commercial: { restatesBrief: { answer: "yes", why: "" } } }) }).level).toBe("owned");
    expect(Jd.decideAction({ level: "owned", roundsLeft: 1, fixOpen: true, newRoundPossible: false }).action).toBe("stop");
    expect(Jd.decideAction({ level: "owned", roundsLeft: 1, fixOpen: true, newRoundPossible: true }).action).toBe("restart");
    expect(Jd.decideAction({ level: "craft", roundsLeft: 1, fixOpen: true, newRoundPossible: false }).action).toBe("fix");
    expect(Jd.decideAction({ level: "craft", roundsLeft: 0, fixOpen: true, newRoundPossible: false }).action).toBe("stop");
    expect(Jd.decideAction({ level: "craft", roundsLeft: 1, fixOpen: false, newRoundPossible: false }).action).toBe("stop");
    // Her action may be weaker than code's, never stronger.
    expect(Jd.clampAction("fix", "stop")).toBe("stop");
    expect(Jd.clampAction("stop", "fix")).toBe("stop");
  });
  it("her verdict is never stronger than the critic's", () => {
    for (const critic of ["ready_for_owner", "fix_first", "rethink", null])
      for (const hers of ["ready", "draft", "not_good_enough"] as const) {
        const v = Jd.clampVerdict(hers, critic);
        const rank = { not_good_enough: 0, draft: 1, ready: 2 };
        expect(rank[v]).toBeLessThanOrEqual(rank[Jd.criticAsSelf(critic)]);
        expect(rank[v]).toBeLessThanOrEqual(rank[hers]);
      }
  });
  it("the full critique is ordered by the biggest weakness: blocking findings and 'no' answers first", () => {
    const t = fullCritique({
      tech: [{ check: "spacing", severity: "warn", detail: "tight" }, { check: "contrast", severity: "block", detail: "low" }] as never,
      blind: { offerSeen: "", messageRead: "m", attention: "a", actionAsked: "x", unclear: [], feed: "" } as never,
      judgement: { verdict: "fix_first", intentGap: "gap", topFixes: ["f1"], dimensions: [], commercial: { stopsScroll: { answer: "yes", why: "" }, restatesBrief: { answer: "no", why: "" } } } as never,
    });
    expect(t.indexOf("[block] contrast")).toBeLessThan(t.indexOf("[warn] spacing"));
    expect(t.indexOf("restatesBrief: no")).toBeLessThan(t.indexOf("stopsScroll: yes"));
    expect(t).toMatch(/code reads it as: tech_block/);
  });
  it("revise signals come only from structured records", () => {
    expect(reviseSignals({ tech: [], blind: null, judgement: null })).toEqual([]);
    expect(reviseSignals({ tech: [], blind: null, judgement: null, blurKeepsOrder: false })).toEqual(["no_stop"]);
  });
});

// ------------------------------------------------------------------------------------------------ measurements, retrieval
describe("free measurements and retrieval", () => {
  it("measures a synthetic render: text size at feed scale (both minimums reported), focal contrast, blur order, text cover", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="100%" height="100%" fill="#e8e2d6"/><rect x="340" y="400" width="400" height="400" fill="#2a1d14"/><rect x="100" y="1150" width="500" height="60" fill="#333"/></svg>`;
    const png = await sharp(Buffer.from(svg)).png().toBuffer();
    const m = await measureRender(png, {
      format: "portrait" as never,
      layers: [
        { id: "hero", kind: "image", box: [340, 400, 400, 400] },
        { id: "price", kind: "text", box: [100, 1150, 500, 60], size: 24, text: "32 ₪" },
      ] as never,
      intent: { focal: "hero", offer: "price" },
    });
    expect(m.feedText.smallestInfo?.id).toBe("price");
    expect(m.feedText.schoolMin).toBe(28);
    // T5 (owner-approved): the format check now binds at 28px for 1080 wide, the school minimum.
    expect(m.feedText.techMin).toBe(28);
    expect(m.focal.id).toBe("hero");
    expect(m.focal.ringDelta).toBeGreaterThan(0.2);
    expect(m.blur.keepsOrder).toBe(true);
    expect(m.textCover).toBeGreaterThan(0);
  });
  it("Hebrew retrieval finds inflected words; the Italian layer does not use Hebrew stems", () => {
    expect(heForms("והספלים")).toContain("ספל");
    expect(recallHandbook("טביעת אצבע על ספל").length).toBeGreaterThan(0);
    process.env.TAMAR_GUIDANCE = "apply";
    expect(recallOpts("he_a")?.forms).toBeDefined();
    // T17 (G259-G262): Italian gets its own morphology (ita.ts), never the Hebrew stems.
    expect(recallOpts("it_c")?.forms).toBeDefined();
    expect(recallOpts("it_c")?.forms).not.toBe(recallOpts("he_a")?.forms);
    // The sketch-era brief words are read literally in both markets, under apply only.
    expect(recallOpts("he_a")?.override["חום"]).toBe("warmth");
    expect(recallOpts("it_c")?.override["mani"]).toBe("hands");
    delete process.env.TAMAR_GUIDANCE;
    expect(recallOpts("he_a")).toBeNull();
    expect(recallSchool("לחם", 6, "he")).toEqual(recallSchool("לחם", 6, "he", undefined));
  });
});
