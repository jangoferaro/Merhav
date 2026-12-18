/**
 * 7D.15 K2: professional guidance in the studio (Tamar, Alon and Adi; the critic only behind its own switch).
 * Through the real routes of the studio (runPipeline, the concept team, the fix step, the critic) with a scripted
 * model: no network, no money, no key.
 *   - off (unset, "off", or anything unknown) and shadow: every prompt byte-identical to the switch-off prompt;
 *   - apply: the right rules (at most two) reach the right stage, in Hebrew and in Italian, appended at the end of the
 *     user prompt (the system prompt, the cached prefix, never changes); the nine questions only where a work is made;
 *   - the critic stays frozen unless STUDIO_CRITIC_GUIDANCE is on, which the system switch never does.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

type Call = { feature: string; prompt: string; system: string };
const calls: Call[] = [];
let reply: (c: Call) => unknown = () => ({});
vi.mock("../llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: Call) => {
    calls.push(o);
    return reply(o);
  }),
}));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio7d15-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../db");
const J = await import("../modules/design/adJob");
const P = await import("../modules/design/pipeline");
const C = await import("../modules/design/blindCritic");
const { installTeam } = await import("../modules/team");
const { saveUpload } = await import("../modules/studio");
const G = await import("./studioGuidance");
const PO = await import("./policy");
const sharp = (await import("sharp")).default;
// The package's own reference selector, as received (the port must agree with it).
const REF_URL = pathToFileURL(path.resolve("docs/agents-audit/7d15/source/prime-brains-v1/select.mjs")).href;
const REF = (await import(/* @vite-ignore */ REF_URL)) as { selectGuidance: (i: unknown) => { version: string; reason: string; ids: string[]; text: string } };
const policy = JSON.parse(fs.readFileSync("docs/agents-audit/7d15/source/prime-brains-v1/policy.json", "utf8")) as { rules: Record<string, { he: string; it: string }>; routes: Record<string, string[]> };

const ENV_KEYS = ["PROFESSIONAL_GUIDANCE", "PROFESSIONAL_GUIDANCE_STUDIO", "PROFESSIONAL_GUIDANCE_STAGES", "PROFESSIONAL_GUIDANCE_WORKSPACES", "PROFESSIONAL_GUIDANCE_MAX_RULES", "PROFESSIONAL_GUIDANCE_STUDIO_QUESTIONS", "PROFESSIONAL_GUIDANCE_STUDIO_ROUTES", "STUDIO_CRITIC_GUIDANCE"];
afterEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
  G.setStudioModeResolver(null);
  G.clearStudioGuidanceTrace();
  PO.__setPolicyForTest(undefined);
});

beforeAll(() => {
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)");
  ins.run("he15", "חרסית", "he", JSON.stringify({ services: [{ name: "סדנה זוגית", price: "420 ₪" }] }));
  ins.run("it15", "Argilla", "it", JSON.stringify({ services: [{ name: "Laboratorio di coppia", price: "45 €" }] }));
  installTeam("he15");
  installTeam("it15");
});

const R = (id: string, l: "he" | "it") => policy.rules[id][l];
let k = 0;
async function photo(ws: string) {
  const png = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: { r: 170, g: 110, b: 70 } } }).png().toBuffer();
  return saveUpload(ws, `p15_${++k}`, png.toString("base64"));
}
// The scripted team's answer: the fixture of server/concepts.test.ts (three concepts that differ in substance), with
// no reference. Dummies only: the model is scripted, and nothing of it is advice to any agent.
const craft = (name: string, idea: string, composition: string, typography: string, color: string, materiality: string, imagery: string) => ({ name, idea, composition, typography, color, materiality, imagery, emotion: "closeness", pros: "warm and clear", cons: "needs a tight crop", cost: "free" as const });
const TEAM = {
  concepts: [
    { ...craft("A gift from the hands", "each partner makes a cup for the other", "two hands on one pot, headline above", "large humanist serif", "terracotta and cream", "raw clay grain", "the owner's photo of the pot"), concept: { insight: "couples remember what they made for each other", need: "a shared evening that is not another dinner", promise: "a two-person workshop with all materials", seen: "two pairs of hands around one wet pot", copyRole: "names the gift", execution: "the photo cut out, warm local grade", costEstimate: "free" }, reference: null },
    { ...craft("Three steps in clay", "the evening as three numbered moments", "three stacked panels like a comic strip", "condensed sans numbers", "black, white and one clay accent", "paper print texture", "three crops of the same photo"), concept: { insight: "beginners fear they will not know what to do", need: "to know the evening is guided step by step", promise: "a guided workshop, no experience needed", seen: "three moments: centring, shaping, the finished pot", copyRole: "numbers carry the reassurance", execution: "three crops set in code", costEstimate: "free" }, reference: null },
    { ...craft("Never touched clay?", "a question that turns the fear into the invitation", "type only on a clay-coloured field with a thumbprint", "very large question", "clay orange field", "a pressed thumbprint texture", "no photo, a thumbprint drawn in code"), concept: { insight: "curiosity beats fear when it is named", need: "permission to be a beginner", promise: "a first time in clay, together", seen: "a huge question and one thumbprint", copyRole: "the question is the whole ad", execution: "typography and a vector thumbprint", costEstimate: "free" }, reference: null },
  ],
};
const PLAN = (l: "he" | "it") => {
  const t = "a reading of this photo";
  return { kind: "new", brief: { sells: l === "he" ? "סדנה זוגית" : "laboratorio", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "unknown" }, photo: { composition: t, light: t, color_texture: t, product_quality: t, distractions: "none", commercial_potential: t, improvements: t, brand_fit: t }, team_question: "three concepts please", refs: { principle: "", emotion: "", composition: "", execution: "" } };
};

/** One run of the real reduced pipeline up to the produce call (scripted: plan, the team's concepts; produce stops it). */
async function runToProduce(ws: string, l: "he" | "it") {
  calls.length = 0;
  const m = await photo(ws);
  reply = (c) => {
    if (c.feature === "design_plan") return PLAN(l);
    if (c.feature === "design_concepts") return TEAM;
    throw new Error("scripted stop after the produce call");
  };
  const r = await P.runPipeline(ws, { request: l === "he" ? "פוסט לסדנה" : "un post per il laboratorio", mediaId: m.id });
  const byFeature = (f: string) => calls.find((c) => c.feature === f)!;
  if (!byFeature("design_produce")) throw new Error(`the scripted run did not reach produce: ${JSON.stringify(r.steps.map((s) => [s.step, s.out.slice(0, 300)]))}`);
  return { r, plan: byFeature("design_plan"), concepts: byFeature("design_concepts"), produce: byFeature("design_produce") };
}

describe("the port agrees with the package's own selector", () => {
  it("every route, both locales, every mode, and the guards", () => {
    const base = { locale: "he", policyChecked: true, blocked: false, salesSuppressed: false, contactPermitted: true, followupDue: true, usefulUpdate: true };
    for (const task of [...Object.keys(policy.routes), "other", "", "__proto__", "constructor"])
      for (const locale of ["he", "it", "fr"])
        for (const mode of [undefined, "off", "shadow", "apply", "enabled"])
          for (const change of [{}, { policyChecked: false }, { blocked: true }, { salesSuppressed: true }, { salesSuppressed: undefined }, { contactPermitted: false }]) {
            const input = { ...base, ...change, task, locale, mode };
            expect(PO.selectGuidance(input), `${task} ${locale} ${mode} ${JSON.stringify(change)}`).toEqual(REF.selectGuidance(input));
          }
  });
  it("a missing package gives nothing, even in apply", () => {
    PO.__setPolicyForTest(null);
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    expect(G.studioAdvice("he15", "produce")).toBe("");
    expect(G.selectForStage("he15", "concepts").ids).toEqual([]);
  });
});

describe("off and shadow: the studio's prompts are byte-identical", () => {
  it("unset, off and an unknown value are all off: nothing selected, nothing recorded", () => {
    for (const v of [undefined, "off", "enabled", "APPLY", ""]) {
      if (v === undefined) delete process.env.PROFESSIONAL_GUIDANCE;
      else process.env.PROFESSIONAL_GUIDANCE = v;
      for (const s of ["plan", "concepts", "produce", "fix", "critic_blind", "critic_judge"] as const) {
        expect(G.studioMode("he15", s)).toBe("off");
        expect(G.studioAdvice("he15", s)).toBe("");
        expect(G.withStudioAdvice("he15", s, "Describe this design.")).toBe("Describe this design.");
      }
    }
    expect(G.studioGuidanceTrace()).toHaveLength(0);
  });

  it("through the real pipeline (he): shadow equals off, prompt for prompt and system for system; shadow records ids only", async () => {
    const off = await runToProduce("he15", "he");
    process.env.PROFESSIONAL_GUIDANCE = "shadow";
    const sh = await runToProduce("he15", "he");
    expect(sh.plan.prompt).toBe(off.plan.prompt);
    expect(sh.concepts.prompt).toBe(off.concepts.prompt);
    for (const f of ["plan", "concepts", "produce"] as const) expect(sh[f].system).toBe(off[f].system);
    // The produce prompt carries this run's own ids and a shuffled order; it carries no rule either way.
    for (const id of Object.keys(policy.rules)) expect(sh.produce.prompt).not.toContain(R(id, "he"));
    const t = G.studioGuidanceTrace();
    expect(t.map((x) => [x.stage, x.mode, x.ids])).toEqual([
      ["plan", "shadow", ["benefit", "proof"]],
      ["concepts", "shadow", ["audience", "scene"]],
      ["produce", "shadow", ["presentation", "layout"]],
    ]);
    expect(JSON.stringify(t)).not.toMatch(/סדנה|פוסט|three concepts/);
  });
});

describe("apply: the right principles reach the right stage", () => {
  for (const l of ["he", "it"] as const) {
    it(`through the real pipeline (${l}): Tamar's brief, Alon and Adi's concepts, Tamar's production`, async () => {
      const ws = `${l}15`;
      const off = await runToProduce(ws, l);
      process.env.PROFESSIONAL_GUIDANCE = "apply";
      const on = await runToProduce(ws, l);
      const adv = {
        plan: G.selectForStage(ws, "plan", { hasPhoto: true }).text,
        concepts: G.selectForStage(ws, "concepts", { hasPhoto: true, kind: "new" }).text,
        produce: G.selectForStage(ws, "produce", { hasPhoto: true, kind: "new" }).text,
      };
      // Appended at the very end of the user prompt; everything before it is the switch-off prompt; the system
      // prompt (the cached prefix) is unchanged.
      expect(on.plan.prompt).toBe(`${off.plan.prompt}\n\n${adv.plan}`);
      expect(on.concepts.prompt).toBe(`${off.concepts.prompt}\n\n${adv.concepts}`);
      expect(on.produce.prompt.endsWith(`\n\n${adv.produce}`)).toBe(true);
      for (const f of ["plan", "concepts", "produce"] as const) expect(on[f].system).toBe(off[f].system);
      // Which rules, per stage.
      for (const id of ["benefit", "proof"]) expect(adv.plan).toContain(R(id, l));
      for (const id of ["audience", "scene"]) expect(adv.concepts).toContain(R(id, l));
      for (const id of ["presentation", "layout"]) expect(adv.produce).toContain(R(id, l));
      // The nine questions and the line on artistic freedom: where a work is made (concepts, production), not in the brief.
      for (const q of G.NINE_QUESTIONS[l]) {
        expect(adv.concepts).toContain(q);
        expect(adv.produce).toContain(q);
        expect(adv.plan).not.toContain(q);
      }
      expect(adv.concepts).toContain(G.FREEDOM[l]);
      expect(adv.produce).toContain(G.FREEDOM[l]);
      // At most two rules per stage; nothing about sales, service, money or bookings.
      const ids = Object.keys(policy.rules).filter((id) => on.produce.prompt.includes(R(id, l)) || on.concepts.prompt.includes(R(id, l)) || on.plan.prompt.includes(R(id, l)));
      expect(ids.sort()).toEqual(["audience", "benefit", "layout", "presentation", "proof", "scene"]);
      for (const a of Object.values(adv)) {
        if (l === "it") expect(a).not.toMatch(/[א-ת]/);
        else expect(a).toMatch(/[א-ת]/);
        expect(a).not.toMatch(/facebook|Prime Brains|reel/i);
      }
    });
  }

  it("the owner's nine questions are his words, verbatim", () => {
    expect(G.NINE_QUESTIONS.he.join(" ")).toBe(
      "האם יש רעיון שגורם לעצור? האם הלקוח יכול לזהות את עצמו? האם מומחשת התועלת? האם יש הוכחה אמינה? האם הפרסומת מובנת גם בלי קול? האם אפשר לזהות את העסק בלי הלוגו? האם נוצר רצון במוצר? האם ברור מה עושים עכשיו? האם היצירה הייתה נשארת מעניינת גם בלי האפקטים?"
    );
    expect(G.FREEDOM.he).toBe("שמור על חופש אמנותי, מקוריות וגיוון. אל תהפוך את הכללים לתבניות עיצוב חוזרות.");
  });

  it("chosen from the job's state: no photo -> the illustration is not shown as proof; an adaptation gets no concept questions", () => {
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    const noPhoto = G.selectForStage("he15", "produce", { hasPhoto: false, kind: "new" });
    expect(noPhoto.ids).toEqual(["visual", "proof"]);
    expect(noPhoto.text).toContain(R("visual", "he"));
    const adapt = G.selectForStage("he15", "produce", { hasPhoto: true, kind: "adapt" });
    expect(adapt.ids).toEqual(["presentation", "layout"]);
    expect(adapt.questions).toBe(false);
    expect(adapt.text).not.toContain(G.NINE_QUESTIONS.he[0]);
    expect(G.selectForStage("he15", "concepts", { kind: "adapt" }).questions).toBe(false);
  });

  it("the fix step (Tamar after the critique) gets the phone-reading rules and keeps the idea: no concept questions", async () => {
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    calls.length = 0;
    reply = () => ({ fix_type: "none", rationale: "r", changes_json: "", doc_json: "" });
    const o = { call: async () => "", system: "S", subject: "s", made: "Not rendered: x", format: "portrait", request: "r" };
    await P.fixOnce("it15", o);
    const p = calls[0].prompt;
    const adv = G.selectForStage("it15", "fix").text;
    expect(calls[0].feature).toBe("design_fix");
    for (const id of ["layout", "presentation"]) expect(p).toContain(R(id, "it"));
    expect(p).not.toContain(G.NINE_QUESTIONS.it[0]);
    delete process.env.PROFESSIONAL_GUIDANCE;
    calls.length = 0;
    await P.fixOnce("it15", o);
    expect(p.startsWith(calls[0].prompt)).toBe(true);
    expect(p.slice(calls[0].prompt.length)).toBe(`\n\n${adv}`);
  });

  it("one rule when the switch says so; stages and businesses can be switched one by one", () => {
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    process.env.PROFESSIONAL_GUIDANCE_MAX_RULES = "1";
    expect(G.selectForStage("he15", "concepts").ids).toEqual(["audience"]);
    delete process.env.PROFESSIONAL_GUIDANCE_MAX_RULES;
    process.env.PROFESSIONAL_GUIDANCE_STAGES = "produce";
    expect(G.studioAdvice("he15", "concepts")).toBe("");
    expect(G.studioAdvice("he15", "produce")).not.toBe("");
    delete process.env.PROFESSIONAL_GUIDANCE_STAGES;
    process.env.PROFESSIONAL_GUIDANCE_WORKSPACES = "it15";
    expect(G.studioAdvice("he15", "produce")).toBe("");
    expect(G.studioAdvice("it15", "produce")).not.toBe("");
    delete process.env.PROFESSIONAL_GUIDANCE_WORKSPACES;
    // The studio can be tried alone while the system switch stays off.
    delete process.env.PROFESSIONAL_GUIDANCE;
    process.env.PROFESSIONAL_GUIDANCE_STUDIO = "apply";
    expect(G.studioAdvice("he15", "produce")).not.toBe("");
    process.env.PROFESSIONAL_GUIDANCE_STUDIO = "off";
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    expect(G.studioAdvice("he15", "produce")).toBe("");
  });

  it("a stage can be pointed at another creative route, never at sales, service, money or the blind viewer's rule", () => {
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    process.env.PROFESSIONAL_GUIDANCE_STUDIO_ROUTES = "concepts=marketing.headline,produce=sales.price,plan=operations.payment,critic_blind=marketing.concept";
    expect(G.routeFor("concepts")).toBe("marketing.headline");
    expect(G.selectForStage("he15", "concepts").ids).toEqual(["scene", "benefit"]);
    expect(G.routeFor("produce")).toBe("studio.art");
    expect(G.routeFor("plan")).toBe("marketing.offer");
    expect(G.routeFor("critic_blind")).toBe("review.blind");
  });

  it("the per-business / per-agent / per-task resolver (K1's registry) decides the creative stages, never the critic", () => {
    G.setStudioModeResolver((ws, stage, agents) => (ws === "it15" && agents.includes("creative") ? "apply" : "off"));
    expect(G.studioAdvice("it15", "concepts")).not.toBe("");
    expect(G.studioAdvice("it15", "produce")).toBe("");
    expect(G.studioAdvice("he15", "concepts")).toBe("");
    G.setStudioModeResolver(() => "apply");
    expect(G.studioMode("he15", "critic_judge")).toBe("off");
    expect(G.studioMode("he15", "critic_blind")).toBe("off");
  });
});

describe("the critic stays frozen unless its own switch is on", () => {
  const BLIND = { businessGuess: "b", offerSeen: "o", audienceGuess: "a", messageRead: "m", attention: "a", actionAsked: "x", feeling: "f" };
  async function critique(ws: string) {
    calls.length = 0;
    reply = (c) => {
      if (c.feature === "design_critic_blind") return new Proxy(BLIND, { get: (t, p) => (p in t ? t[p as keyof typeof t] : "x") });
      throw new Error("scripted stop after the judge call");
    };
    const png = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: "#806040" } }).png().toBuffer();
    await C.blindCritique(ws, { subject: `s${++k}`, mediaId: "m", picture: { mime: "image/png", data: png }, brief: "b", rationale: "r", tech: [], facts: ["f"], contact: [] }).catch(() => null);
    return { blind: calls.find((c) => c.feature === "design_critic_blind")!, judge: calls.find((c) => c.feature === "design_critic_judge")! };
  }

  it("the system switch on apply does not reach the blind viewer or the judge", async () => {
    const off = await critique("he15");
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    process.env.PROFESSIONAL_GUIDANCE_STUDIO = "apply";
    const on = await critique("he15");
    expect(on.blind.prompt).toBe(off.blind.prompt);
    expect(on.blind.system).toBe(off.blind.system);
    expect(on.judge.prompt).toBe(off.judge.prompt);
    expect(on.judge.system).toBe(off.judge.system);
  });

  it("STUDIO_CRITIC_GUIDANCE=apply (a separate experiment): the blind viewer gets the review rule alone; the judge the commercial rules and the questions", async () => {
    const off = await critique("it15");
    process.env.STUDIO_CRITIC_GUIDANCE = "apply";
    const on = await critique("it15");
    expect(on.blind.prompt).toBe(`${off.blind.prompt}\n\n${R("review", "it")}`);
    expect(on.blind.system).toBe(off.blind.system);
    expect(on.judge.prompt.startsWith(off.judge.prompt)).toBe(true);
    for (const id of ["distinct", "proof"]) expect(on.judge.prompt).toContain(R(id, "it"));
    expect(on.judge.prompt).toContain(G.NINE_QUESTIONS.it[5]);
    expect(on.judge.system).toBe(off.judge.system);
    process.env.STUDIO_CRITIC_GUIDANCE = "shadow";
    const sh = await critique("it15");
    expect(sh.blind.prompt).toBe(off.blind.prompt);
    expect(sh.judge.prompt).toBe(off.judge.prompt);
  });
});

describe("Tamar's agent loop (the owner talks to her directly, or the CEO hands her the job): the same concept step", () => {
  it("ask_concept_team, the tool her loop calls, carries the advice when on and nothing when off (he, no photo: an AI/illustration job)", async () => {
    const { designTools } = await import("../modules/design/tools");
    const ws = "he15";
    const askTeam = async () => {
      calls.length = 0;
      reply = () => TEAM;
      const j = J.startJob(ws, { request: "מודעה לסדנה בלי תמונה", mediaId: "", brief: { sells: "סדנה", audience: "זוגות", goal: "הרשמות", stopper: "x", desire: "d", unique: "u" } as never });
      const t = designTools(ws, "designer").find((x) => x.name === "ask_concept_team")!;
      const out = String(await t.run({ question: "three concepts for a workshop without a photo" } as never));
      J.finishJob(ws, j.id);
      return { out, call: calls.find((c) => c.feature === "design_concepts")! };
    };
    const off = await askTeam();
    expect(off.out).toMatch(/^Concepts from/);
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    const on = await askTeam();
    const adv = G.selectForStage(ws, "concepts", { hasPhoto: false, kind: "new" }).text;
    expect(on.call.prompt).toBe(`${off.call.prompt}\n\n${adv}`);
    expect(on.call.system).toBe(off.call.system);
    expect(adv).toContain(R("audience", "he"));
    expect(adv).toContain(G.NINE_QUESTIONS.he[8]);
  });
});

describe("principle records and the nine questions read from the frozen critic", () => {
  it("every studio rule has its source, layer, roles, switch, when not to apply it and how to check it", async () => {
    const { STUDIO_PRINCIPLES, NOT_TAKEN } = await import("./principles");
    for (const p of STUDIO_PRINCIPLES) for (const k of ["source", "layer", "switch", "notWhen", "check"] as const) expect(p[k].length, `${p.id} ${k}`).toBeGreaterThan(5);
    // Every rule a studio stage can select by default is recorded.
    process.env.PROFESSIONAL_GUIDANCE = "apply";
    process.env.STUDIO_CRITIC_GUIDANCE = "apply";
    const used = new Set<string>();
    for (const st of [{ hasPhoto: true, kind: "new" as const }, { hasPhoto: false, kind: "new" as const }]) for (const s of ["plan", "concepts", "produce", "fix", "critic_blind", "critic_judge"] as const) for (const id of G.selectForStage("he15", s, st).ids) used.add(id);
    expect([...used].every((id) => STUDIO_PRINCIPLES.some((p) => p.id === id))).toBe(true);
    expect(NOT_TAKEN.length).toBeGreaterThan(0);
  });
  it("answers only what the critic said; the rest is unmeasured, never guessed", async () => {
    const { nineFromCritique } = await import("./principles");
    const none = nineFromCritique(null, null);
    expect(none.every((q) => q.answer === "unmeasured")).toBe(true);
    const a = nineFromCritique({ audienceGuess: "couples", offerSeen: "none", actionAsked: "book" }, { commercial: { stopsScroll: { answer: "partly", why: "" }, emotionOrDesire: { answer: "yes", why: "" }, ideaOwnedByBusiness: { answer: "no", why: "" }, wantsToContact: { answer: "yes", why: "" }, studioWorthy: { answer: "partly", why: "" }, restatesBrief: { answer: "no", why: "" } } });
    expect(a.map((q) => q.answer)).toEqual(["partly", "yes", "no", "unmeasured", "unmeasured", "no", "yes", "yes", "unmeasured"]);
  });
});
