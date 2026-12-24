/**
 * T6: the designer's professional review of the actual result after a fix, on the reduced path, in both markets.
 * Scripted model only (no network, no money, no key): this proves wiring, pictures and code decisions, never quality.
 *
 *  - all switches off: every request of a full run (plan, concepts, produce, critic x2, fix, critic x2) is identical
 *    whatever TAMAR_POSTFIX_LOOK says (it does nothing without TAMAR_GUIDANCE=apply);
 *  - TAMAR_GUIDANCE=apply: the existing re-critique of the post-fix render is read in full (no new call) and decided on;
 *  - + TAMAR_POSTFIX_LOOK=apply: one more call, in which SHE sees her post-fix render, the version before it and the
 *    owner's photo, with the full review; clamps; honest degradation when the money cannot pay it;
 *  - PIPELINE_FIXES=2: her second fix call is her look (no extra call), with the same three pictures.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// Every run here draws real pictures: up to 15 seconds each on a small machine, where the usual 5 cut them off.
vi.setConfig({ testTimeout: 60_000 });

type Img = { mime: string; data: string };
type Call = { feature: string; prompt: string; system: string; images?: Img[]; schema: { shape?: Record<string, unknown> } };
const calls: Call[] = [];
let reply: (c: Call) => unknown = () => ({});
vi.mock("../../llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: Call) => {
    calls.push(o);
    return reply(o);
  }),
}));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "design-postfix-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../../db");
const P = await import("../../modules/design/pipeline");
const J = await import("../../modules/design/adJob");
const B = await import("../../modules/economy/budget");
const { installTeam } = await import("../../modules/team");
const { saveUpload } = await import("../../modules/studio");
const { designerPhoto } = await import("./advise");
const { HE } = await import("./locales/he");
const { IT } = await import("./locales/it");
const { postFixLookOn, PostFixLookOut } = await import("./postfix");
const { ROUTES } = await import("../../modules/economy/routing");
const { SITES } = await import("../../modules/economy/callSites");
const sharp = (await import("sharp")).default;

const KEYS = ["TAMAR_GUIDANCE", "TAMAR_POSTFIX_LOOK", "PIPELINE_FIXES", "CONCEPT_PHOTO", "STUDIO_TRACK"];
afterEach(() => {
  for (const k of KEYS) delete process.env[k];
});

// Fictional businesses (not a learning sketch, not a certification brief).
const WS = ["he_pf", "it_pf"] as const;
beforeAll(() => {
  setDb(openDb(":memory:"));
});
/** A fresh business of the market for every run: no earlier pieces, rounds or ledger rows carry over between runs. */
let n = 0;
function fresh(market: string): string {
  const id = `${market}_${++n}`;
  const he = market.startsWith("he");
  db()
    .prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)")
    .run(id, he ? "חנות הדוגמה" : "Bottega Prova", he ? "he" : "it", JSON.stringify({ services: [he ? { name: "כיכר שאור", price: "32 ₪" } : { name: "Riparazione ombrelli", price: "12,00 €" }] }));
  installTeam(id);
  J.presetDelivery(id, { platform: "instagram_feed" as never, format: "portrait" as never });
  return id;
}

let k = 0;
async function photo(ws: string) {
  const png = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: { r: 150, g: 120, b: 90 } } }).png().toBuffer();
  return saveUpload(ws, `pf_${++k}`, png.toString("base64"));
}

const LOOK: Record<string, [string, string, string, string, string]> = {
  "Morning queue": ["a long horizontal line of figures across the lower third", "small condensed caps", "cold blue dawn with one warm window", "wet pavement", "a wide street photo"],
  "Crumb macro": ["one macro texture filling the frame, type in a corner", "large old-style serif", "golden crust browns", "open crumb and flour dust", "an extreme close-up"],
  "Price board": ["a frontal chalk board, three rows of prices", "hand-lettered numerals", "black board, white chalk, one red mark", "slate and chalk dust", "a flat-lay of the board"],
};
const craft = (name: string, idea: string, seen: string) => ({ name, idea, composition: LOOK[name][0], typography: LOOK[name][1], color: LOOK[name][2], materiality: LOOK[name][3], imagery: LOOK[name][4], emotion: "e", pros: "p", cons: "c", cost: "free" as const, concept: { insight: `insight of ${name}`, need: "n", promise: `promise of ${name}`, seen, copyRole: "r", execution: "x", costEstimate: "free" }, reference: null });
const TEAM = { concepts: [craft("Morning queue", "the line outside before opening", "people waiting at dawn"), craft("Crumb macro", "the crumb as a landscape", "a macro of the crumb"), craft("Price board", "the chalk board with today's prices", "the board with three prices")] };
const t = "a reading of it";
const PLAN = { kind: "new", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "unknown" }, photo: { composition: t, light: t, color_texture: t, product_quality: t, distractions: "none", commercial_potential: t, improvements: t, brand_fit: t }, team_question: "three concepts", refs: { principle: "", emotion: "", composition: "", execution: "" } };
const DOC = (lang: string) => ({ background: "#1c120c", layers: [{ id: "photo", kind: "image", assetId: "$photo", x: 0, y: 300, w: 1080, h: 1050, fit: "cover", protected: true }, { id: "w", kind: "text", lang, text: lang === "he" ? "ניסוי" : "Prova", family: "Heebo", size: 150, x: 500, y: 80, w: 520, h: 200, fill: "#f3d9a4" }] });
const yes = { answer: "yes", why: "visible" };
const no = { answer: "no", why: "visible" };
const BLIND = { businessGuess: "x", offerSeen: "an offer", audienceGuess: "x", messageRead: "x", attention: "x", actionAsked: "x", feeling: "x", unclear: [], subject: "x", readingOrder: [], textRead: [], composition: "x", color: "x", typography: "x", mood: "x", firstImpression: "a first impression", problemsSeen: [] };

/** One judge answer. `compare` (after a fix): the outcome and the critic's scores before/after. */
type Judge = { verdict: "ready_for_owner" | "fix_first" | "rethink"; compare?: { outcome: string; before: number; after: number; publishableAfter: boolean; next?: string } };
const judgeReply = (c: Call, j: Judge) => {
  const fixLabel = /Your blind description was of version (A|B)/.exec(c.prompt)?.[1] ?? "B";
  const orig = fixLabel === "A" ? "B" : "A";
  return {
    dimensions: [{ dimension: "composition", score: 3, evidence: "the headline sits over the photo's top edge", fix: "" }],
    intentGap: "the intended order is partly kept",
    topFixes: ["move the headline off the photo edge"],
    verdict: j.verdict,
    commercial: { stopsScroll: yes, emotionOrDesire: yes, ideaOwnedByBusiness: yes, wantsToContact: yes, studioWorthy: yes, restatesBrief: no },
    forOwner: "x",
    ...(j.compare && /two versions of the same ad/.test(c.prompt)
      ? {
          comparison: {
            versions: [
              { label: orig, score: j.compare.before, meetsRequirements: true, publishable: false, strengths: "s", problems: "p", material: [] },
              { label: fixLabel, score: j.compare.after, meetsRequirements: true, publishable: j.compare.publishableAfter, strengths: "s", problems: "p", material: [] },
            ],
            goals: [{ goal: "the headline 20 px higher", met: "yes", evidence: "it moved" }],
            newProblems: [],
            outcome: j.compare.outcome,
            next: j.compare.next ?? "composition",
            why: "SCRIPTED-COMPARISON-WHY",
          },
        }
      : {}),
  };
};
const FIX = { fix_type: "composition", rationale: "the headline 20 px higher", changes_json: JSON.stringify([{ set: { id: "w", box: [500, 60, 520, 200] } }]), doc_json: "" };
type Look = { action: "accept" | "fix" | "restart" | "stop"; look_verdict: "ready" | "draft" | "not_good_enough" };

/** A full reduced-path run with scripted answers. judges[i] answers the i-th judge call. */
async function run(market: string, o: { judges: Judge[]; look?: Look; onJudge?: (i: number, ws: string) => void } = { judges: [] }) {
  calls.length = 0;
  const ws = fresh(market);
  // Repeatable random choices (the team's shuffle, the critic's A/B order), so two runs can be compared request by request.
  let seed = 7;
  vi.spyOn(Math, "random").mockImplementation(() => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
  const m = await photo(ws);
  // A new subject per run: the smart critic never critiques again a subject already judged ready (critiquePolicy).
  const subject = `pf ad ${k}`;
  let judged = 0;
  let fixes = 0;
  reply = (c) => {
    if (c.feature === "design_plan") return PLAN;
    if (c.feature === "design_concepts") return TEAM;
    if (c.feature === "design_produce") return { decision: "choose", index: 0, name: "Morning queue", reason: "the queue is the proof", methods: ["local_processing", "creative_typography"], method_reason: "free methods: the photo and type carry it", prep: [], subject, rationale: "the queue at dawn is the proof of the bread", doc_json: JSON.stringify(DOC(ws.slice(0, 2))) };
    if (c.feature === "design_critic_blind") return BLIND;
    if (c.feature === "design_critic_judge") {
      const i = judged++;
      const j = o.judges[i] ?? o.judges.at(-1)!;
      o.onJudge?.(i, ws);
      return judgeReply(c, j);
    }
    if (c.feature === "design_fix") return fixes++ === 0 ? FIX : { ...FIX, rationale: "the headline 20 px further up", changes_json: JSON.stringify([{ set: { id: "w", box: [500, 40, 520, 200] } }]) };
    if (c.feature === "design_postfix_look") return { seen_first: "the queue", offer_as_read: "bread at dawn", against_before: "better", against_source: "the loaf as photographed", weakness: { level: "craft", where: "top", cause: "tight headline" }, action: o.look?.action ?? "accept", look_verdict: o.look?.look_verdict ?? "ready", reason: "SCRIPTED-LOOK-REASON", owner_sentence: "SCRIPTED-OWNER-SENTENCE" };
    throw new Error(`unscripted ${c.feature}`);
  };
  const r = await P.runPipeline(ws, { request: ws.startsWith("he") ? "פוסט" : "un post", mediaId: m.id });
  vi.mocked(Math.random).mockRestore();
  const step = (s: string) => r.steps.filter((x) => x.step === s);
  return { r, ws, step, photoId: m.id, of: (f: string) => calls.filter((c) => c.feature === f) };
}
const norm = (s: string) =>
  s
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, "<id>")
    .replace(/\b(aj|dd|pr|dc)_[\w-]+/g, "<id>")
    .replace(/\b[0-9a-f]{24}\b/g, "<asset>")
    .replace(/\(pf_\d+\)/g, "(pf)")
    .replace(/pf ad \d+/g, "pf ad N")
    .replace(/in \d+ ms/g, "in <t> ms")
    .replace(/(The team's concepts:\n[^\n]*\n)([\s\S]*?)(\n\n(?:As the art director|This is the team's second))/, (_m, a: string, body: string, c: string) => `${a}${body.split(/\n(?=\d+\. )/).map((b) => b.replace(/^\d+\. /, "")).sort().join("\n")}${c}`)
    .replace(/(Your blind description was of version )[AB]/g, "$1?")
    .replace(/(version )[AB]( against| \(| is)/g, "$1?$2");
const sig = (c: Call) => JSON.stringify([c.feature, norm(c.system), norm(c.prompt), (c.images ?? []).length, Object.keys(c.schema?.shape ?? {})]);
const TAKE: Judge[] = [{ verdict: "fix_first" }, { verdict: "ready_for_owner", compare: { outcome: "take_fix", before: 5, after: 7, publishableAfter: true } }];
const LOST: Judge[] = [{ verdict: "fix_first" }, { verdict: "fix_first", compare: { outcome: "neither_ready", before: 5, after: 5, publishableAfter: false } }];

// ------------------------------------------------------------------------------------------------ off
describe("off: byte-identical, both markets", () => {
  for (const ws of WS) {
    it(`${ws}: a full run (plan to the post-fix critique) sends the same requests whatever TAMAR_POSTFIX_LOOK says while TAMAR_GUIDANCE is off`, { timeout: 240_000 }, async () => {
      const base = await run(ws, { judges: TAKE });
      const r0 = base;
      const want = calls.map(sig);
      expect(base.of("design_fix").length).toBe(1);
      expect(base.of("design_critic_judge").length).toBe(2);
      for (const v of ["off", "apply", "APPLY", "yes"]) {
        process.env.TAMAR_POSTFIX_LOOK = v;
        expect(postFixLookOn(r0.ws)).toBe(false);
        const r = await run(ws, { judges: TAKE });
        const got = calls.map(sig);
        expect(got).toEqual(want);
        expect(r.of("design_postfix_look")).toEqual([]);
        expect(r.step("post_fix_review")).toEqual([]);
        expect(calls.length).toBe(8);
      }
    });
  }
  it("the same request list, call by call, with the switch unset and with TAMAR_POSTFIX_LOOK=apply (guidance off)", async () => {
    const a = await run("he_pf", { judges: TAKE });
    const A = calls.map(sig);
    process.env.TAMAR_POSTFIX_LOOK = "apply";
    await run("he_pf", { judges: TAKE });
    const Bs = calls.map(sig);
    expect(Bs).toEqual(A);
    expect(a.r.status).toBe("ready");
  });
  it("the call site is registered (route and inventory), and the look's answer can never be read as a critic's or a fix", () => {
    expect(ROUTES.design_postfix_look?.tier).toBe("advanced");
    expect(SITES.some((s) => s.route === "design_postfix_look")).toBe(true);
    const keys = Object.keys(PostFixLookOut.shape);
    for (const f of ["verdict", "changes_json", "doc_json", "comparison"]) expect(keys).not.toContain(f);
  });
});

// ------------------------------------------------------------------------------------------------ 1. the existing re-critique
describe("apply, no new call: the existing re-critique of the post-fix render reaches her decision", () => {
  for (const ws of WS) {
    it(`${ws}: the post-fix render is critiqued against the version before it and the owner's photo; read in full; accepted`, async () => {
      process.env.TAMAR_GUIDANCE = "apply";
      const x = await run(ws, { judges: TAKE });
      expect(x.of("design_postfix_look")).toEqual([]); // no new call
      expect(calls.length).toBe(8);
      const rv = JSON.parse(x.step("post_fix_review")[0].out);
      expect(rv.critiqued).toBe(true);
      expect(rv.outcome).toBe("take_fix");
      expect(rv.source).toBe(J.getJob(x.ws, x.r.jobId!)!.mediaId);
      expect(rv.criticSaw.judge).toEqual([rv.after, rv.before, `${rv.source} (owner photo)`]);
      // The critic's comparison call really had three pictures: the two versions and the owner's photo.
      const judge2 = x.of("design_critic_judge")[1];
      expect(judge2.images?.length).toBe(3);
      expect(judge2.prompt).toMatch(/two versions of the same ad/);
      expect(rv.decision.action).toBe("accept");
      expect(rv.delivered).toBe("after");
      expect(x.r.status).toBe("ready");
    });
    it(`${ws}: the fix lost and no round is left: stop as not good enough, said in the market's own words`, async () => {
      process.env.TAMAR_GUIDANCE = "apply";
      const x = await run(ws, { judges: LOST });
      const rv = JSON.parse(x.step("post_fix_review")[0].out);
      expect(rv.decision.action).toBe("stop");
      expect(x.r.status).toBe("not_ready");
      const L = ws.startsWith("he") ? HE : IT;
      const other = ws.startsWith("he") ? IT : HE;
      expect(x.r.message).toContain(L.afterFix.stop);
      expect(x.r.message).not.toContain(other.afterFix.stop);
    });
    it(`${ws}: the critic says the idea fails: restart (a new direction), never another cosmetic fix`, async () => {
      process.env.TAMAR_GUIDANCE = "apply";
      const x = await run(ws, { judges: [{ verdict: "fix_first" }, { verdict: "rethink", compare: { outcome: "idea_fails", before: 4, after: 4, publishableAfter: false, next: "back_to_team" } }] });
      expect(JSON.parse(x.step("post_fix_review")[0].out).decision.action).toBe("restart");
      expect(x.r.message).toContain((ws.startsWith("he") ? HE : IT).afterFix.restart);
    });
  }
});

// ------------------------------------------------------------------------------------------------ 2. her own look
describe("apply + TAMAR_POSTFIX_LOOK=apply: one more call, she looks at her actual post-fix render", () => {
  for (const ws of WS) {
    it(`${ws}: one call; pictures = her post-fix render, the version before it, the owner's photo (in that order); the full review and her market's card`, async () => {
      process.env.TAMAR_GUIDANCE = "apply";
      process.env.TAMAR_POSTFIX_LOOK = "apply";
      const x = await run(ws, { judges: TAKE });
      const looks = x.of("design_postfix_look");
      expect(looks.length).toBe(1);
      expect(calls.length).toBe(9);
      const rv = JSON.parse(x.step("post_fix_review")[0].out);
      const want = await Promise.all([rv.after, rv.before, x.photoId].map((id: string) => designerPhoto(x.ws, id)));
      expect(looks[0].images?.map((i) => i.data)).toEqual(want.map((w) => w!.data));
      expect(new Set(want.map((w) => w!.data)).size).toBe(3);
      const p = looks[0].prompt;
      expect(p).toMatch(/^Picture 1: your render after the fix\. Picture 2: the version before your fix\. Picture 3: the owner's original photo\./);
      expect(p).toContain("THE RESULT OF YOUR LAST FIX");
      expect(p).toContain("SCRIPTED-COMPARISON-WHY");
      expect(p).toContain("the headline 20 px higher: yes (it moved)");
      expect(p).toContain("Before your fix: 5/10");
      expect(p).toContain("Measured by code on your render");
      const L = ws.startsWith("he") ? HE : IT;
      const other = ws.startsWith("he") ? IT : HE;
      expect(p).toContain(L.cards["design.revise.compare"]);
      expect(p).not.toContain(other.cards["design.revise.compare"]);
      const note = JSON.parse(x.step("postfix_look")[0].out);
      expect(note.images).toEqual([rv.after, rv.before, x.photoId]);
      expect(x.r.status).toBe("ready");
    });
    it(`${ws}: her verdict is clamped: "ready" on a version the critic sent back stays a draft`, async () => {
      process.env.TAMAR_GUIDANCE = "apply";
      process.env.TAMAR_POSTFIX_LOOK = "apply";
      const x = await run(ws, { judges: LOST, look: { action: "accept", look_verdict: "ready" } });
      const note = JSON.parse(x.step("postfix_look")[0].out);
      expect(note.kept).toEqual({ action: "stop", verdict: "draft" });
      expect(note.clamped).toEqual({ action: true, verdict: true });
      expect(x.r.status).toBe("not_ready");
    });
    it(`${ws}: her independent judgement can only hold back: "not good enough" on a critic-ready version keeps it a draft, with her sentence`, async () => {
      process.env.TAMAR_GUIDANCE = "apply";
      process.env.TAMAR_POSTFIX_LOOK = "apply";
      const x = await run(ws, { judges: TAKE, look: { action: "stop", look_verdict: "not_good_enough" } });
      expect(x.r.status).toBe("not_ready");
      const L = ws.startsWith("he") ? HE : IT;
      expect(x.r.message).toContain(L.afterFix.lookWeaker);
      expect(x.r.message).toContain("SCRIPTED-OWNER-SENTENCE");
    });
    it(`${ws}: the money cannot pay her look: no call, the work stays a draft and the reason is said`, async () => {
      process.env.TAMAR_GUIDANCE = "apply";
      process.env.TAMAR_POSTFIX_LOOK = "apply";
      // The money runs short while the post-fix critique is being made (the scripted model writes no ledger rows).
      const x = await run(ws, { judges: TAKE, onJudge: (i, w) => i === 1 && B.setCap("business_month", w, 0.02, "test") });
      expect(x.of("design_postfix_look")).toEqual([]);
      expect(x.step("postfix_look_not_run")[0].out).toMatch(/^budget: the money left \(\$0\.0200, business_month\) cannot pay her look/);
      expect(x.r.status).toBe("not_ready");
      expect(x.r.message).toContain((ws.startsWith("he") ? HE : IT).afterFix.lookBudget);
    });
  }
  it("economy settings (one critique per piece, CONCEPT_PHOTO=0): the post-fix critique still runs and all three pictures reach her", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    process.env.TAMAR_POSTFIX_LOOK = "apply";
    process.env.STUDIO_TRACK = "professional";
    process.env.CONCEPT_PHOTO = "0";
    const x = await run("it_pf", { judges: TAKE });
    expect(x.of("design_critic_judge").length).toBe(2);
    expect(x.of("design_postfix_look")[0].images?.length).toBe(3);
    expect(x.of("design_fix")[0].images?.length).toBe(1);
  });
});

// ------------------------------------------------------------------------------------------------ a second fix round
describe("PIPELINE_FIXES=2: the second fix call is her look at the first fix; the render cap leaves no round to apply it", () => {
  for (const ws of WS) {
    it(`${ws}: the second fix call gets the review and three pictures; code knows no render round is left and does not try one; no extra look`, async () => {
      process.env.TAMAR_GUIDANCE = "apply";
      process.env.TAMAR_POSTFIX_LOOK = "apply";
      process.env.PIPELINE_FIXES = "2";
      const partial: Judge = { verdict: "fix_first", compare: { outcome: "partial_improvement", before: 5, after: 6, publishableAfter: false } };
      const x = await run(ws, { judges: [{ verdict: "fix_first" }, partial] });
      const fixes = x.of("design_fix");
      expect(fixes.length).toBe(2);
      expect(fixes[0].images?.length).toBe(1);
      expect(fixes[1].images?.length).toBe(3);
      expect(fixes[1].prompt).toContain("Picture 2 is the version before your last fix. Picture 3 is the owner's original photo.");
      expect(fixes[1].prompt).toContain("THE RESULT OF YOUR LAST FIX");
      expect(fixes[1].prompt).toContain("Comparison: partial_improvement");
      const reviews = x.step("post_fix_review").map((s) => JSON.parse(s.out));
      expect(reviews.length).toBe(1);
      // MAX_ROUNDS_PER_PIECE = 2 (a first round and one fix): no fix round is left after the first fix.
      expect(reviews[0].decision).toMatchObject({ action: "stop" });
      expect(fixes[1].images?.[0].data).toBe((await designerPhoto(x.ws, reviews[0].after))!.data);
      expect(fixes[1].images?.[1].data).toBe((await designerPhoto(x.ws, reviews[0].before))!.data);
      expect(fixes[1].images?.[2].data).toBe((await designerPhoto(x.ws, x.photoId))!.data);
      // Code does not ask the renderer for a round the cap refuses; she already saw the result, so no extra look is paid.
      expect(x.step("revise_layers").length).toBe(1);
      expect(x.step("fix_not_run").length).toBe(1);
      expect(x.of("design_postfix_look")).toEqual([]);
      expect(x.r.status).toBe("not_ready");
    });
  }
});
