/**
 * T18 (Giada review G149-G155): can the same ad be "ready" when the critic says it cannot be published as it is?
 *
 * Measured on the product's own tools (the render's auto-critique, critique_design, finish_ad_job, the owner's
 * closing message), with a scripted critic (no network, no money), in both markets, for three cases:
 *  - defect: the critic's verdict is ready_for_owner, and in the same answer "publishable: no" (the G151/G152 capture);
 *  - draft:  the critic sends it back (fix_first, not publishable): a fine draft to look at, never ready;
 *  - ready:  ready_for_owner and publishable.
 * Each statement is tied to one job, one piece (version), one file and one critique id.
 * T20 (owner decisions 5, item 3): in BOTH modes (off and apply, the two arms of the blind test) the critic's own
 * "not publishable" blocks "ready" on that version; it is shown as a draft, said in the owner's language, and the
 * owner is not offered approval for publishing. Only the render's wording (no "then run critique_design", the
 * critique's id) stays apply-only. Checked on the chat path (finish_ad_job) and on the reduced path (pipeline.ts:
 * the critique text's verdict decides the fix, and the job is closed by code with jobStatusMessage close).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

type Call = { feature: string; prompt: string };
const calls: Call[] = [];
let judge: () => Record<string, unknown> = () => ({});
const BLIND = { businessGuess: "a bike workshop", offerSeen: "a service", audienceGuess: "riders", messageRead: "service", attention: "the headline", actionAsked: "book", feeling: "calm", unclear: [], subject: "a bike", readingOrder: ["headline"], textRead: ["Tagliando"], composition: "centred", color: "warm", typography: "sans", mood: "calm", firstImpression: "a service ad", problemsSeen: [], feed: "the price is small" };
vi.mock("../../../llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: Call) => {
    calls.push(o);
    if (o.feature === "design_critic_blind") return BLIND;
    if (o.feature === "design_critic_judge") return judge();
    throw new Error(`scripted model: no answer for ${o.feature}`);
  }),
}));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t18-ready-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../../../db");
const J = await import("../adJob");
const T = await import("../tools");
const B = await import("../blindCritic");
const M = await import("../ownerMessage");
const { installTeam } = await import("../../team");
const { listAgents } = await import("../../agents");
const { saveUpload } = await import("../../studio");
const sharp = (await import("sharp")).default;

const yes = { answer: "yes", why: "visible" };
const no = { answer: "no", why: "visible" };
const dims = [{ dimension: "composition", score: 4, evidence: "the bike fills the lower half of the frame", fix: "" }];
/** The critic's answer, scripted per case (placeholders, no judgement). */
const CASES = {
  defect: { verdict: "ready_for_owner", publishable: false, forOwner: { he: "המבנה עובד. המחיר במודעה שגוי.", it: "La composizione funziona. Il prezzo nell’annuncio è sbagliato." }, facts: ["the ad says 40 €, the verified price is 45 €"] },
  draft: { verdict: "fix_first", publishable: false, forOwner: { he: "הרעיון ברור. הכותרת קטנה מדי בטלפון.", it: "L’idea è chiara. Il titolo è piccolo sul telefono." }, facts: [] },
  ready: { verdict: "ready_for_owner", publishable: true, forOwner: { he: "המודעה ברורה ומזמינה.", it: "L’annuncio è chiaro e invita a prenotare." }, facts: [] },
} as const;
type Case = keyof typeof CASES;
const answer = (c: Case, m: "he" | "it") => ({
  dimensions: dims,
  intentGap: "small",
  topFixes: c === "ready" ? [] : ["make the price line larger"],
  verdict: CASES[c].verdict,
  ad: { idea: "a service you can trust", reaction: "calm", desirable: "yes", professional: "yes", brandFit: "yes", tooSimilar: "no", publishable: CASES[c].publishable, oneChange: "a larger price" },
  commercial: { stopsScroll: yes, emotionOrDesire: yes, ideaOwnedByBusiness: yes, wantsToContact: yes, studioWorthy: yes, restatesBrief: no },
  professional: { photoTreatment: "kept", productPreserved: "yes", brandFit: "yes", ideaQuality: "fair", credibility: CASES[c].facts.length ? "a price does not match" : "matches", facts: [...CASES[c].facts], hypotheses: [] },
  forOwner: CASES[c].forOwner[m],
});

const MARKETS = { he: "t18_he", it: "t18_it" } as const;
beforeAll(() => {
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)");
  ins.run(MARKETS.he, "סדנת בדיקה", "he", JSON.stringify({ services: [{ name: "סדנה", price: "380 ₪" }] }));
  ins.run(MARKETS.it, "Officina Prova", "it", JSON.stringify({ services: [{ name: "Tagliando bici", price: "45 €" }] }));
  installTeam(MARKETS.he);
  installTeam(MARKETS.it);
});
afterEach(() => {
  delete process.env.TAMAR_GUIDANCE;
});

const png = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 160, g: 120, b: 80 } } }).png().toBuffer();
let n = 0;
/** One job with one rendered piece (a real 1080x1350 file); the render's own result, as compose_layers writes it. */
async function rendered(ws: string) {
  J.presetDelivery(ws, { platform: "instagram_feed", format: "portrait" });
  const photo = saveUpload(ws, "owner.png", (await png(1200, 1500)).toString("base64"));
  const job = J.startJob(ws, { request: "an ad", mediaId: photo.id, brief: { sells: "s", audience: "a", goal: "g", stopper: "x", desire: "d", unique: "u" } });
  J.enterPhase(ws, job.id, "creative");
  const pic = saveUpload(ws, `render ${++n}`, (await png(1080, 1350)).toString("base64"), { design: true });
  const id = `pr_t18_${n}`;
  db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, media, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, ws, "a", "portrait", "{}", "in_review", JSON.stringify([pic.id]), id, Date.now(), Date.now());
  J.addPiece(ws, job.id, id);
  const subject = `ad ${n}`;
  B.recordRound(ws, subject, pic.id, []);
  const out = `Rendered portrait in 900 ms (piece ${id}, picture ${pic.id}, layered asset a${n}). Type as set: w 150px 1 line(s).\nTechnical findings:\nnone\nDraft waiting for the owner's approval; nothing was sent. Then run critique_design on picture ${pic.id}; for a fix send only the changes with revise_layers.\nThis is your render: look at it yourself before asking the critic.`;
  return { job, id, mediaId: pic.id, subject, out };
}

async function walk(m: "he" | "it", c: Case) {
  const ws = MARKETS[m];
  judge = () => answer(c, m);
  const r = await rendered(ws);
  const designer = listAgents(ws).find((a) => a.catalog_key === "designer")!;
  const real = T.designTools(ws, designer.id) as unknown as { name: string; run(i: unknown): Promise<string> }[];
  const critique = real.find((t) => t.name === "critique_design")!;
  const finish = real.find((t) => t.name === "finish_ad_job")!;
  const compose = T.autoCritique(ws, [{ name: "compose_layers", run: async () => r.out }, critique] as never)[0] as unknown as { run(i: unknown): Promise<string> };
  const before = calls.length;
  const composed = await compose.run({ subject: r.subject, rationale: "dry run", request: "an ad", format: "portrait", doc: {} });
  const paid = calls.length - before;
  const critiqueId = B.rounds(ws, r.subject).find((x) => x.mediaId === r.mediaId && x.judgement)!.id;
  // The designer (by mistake) asks for the critique of the same picture again: the stored one comes back, no new call.
  const again = await critique.run({ media_id: r.mediaId, subject: r.subject, brief: "b", rationale: "r" });
  const repaid = calls.length - before - paid;
  const fin = await finish.run({ piece_id: r.id, summary: "dry run: the one piece of this job" });
  const finLeft = /^Not finished as ready/.test(fin) ? await finish.run({ piece_id: r.id, summary: "dry run: the one piece of this job", left: "what the critic named, in its own words" }) : null;
  const st = (await M.jobStatusMessage(ws, { jobId: r.job.id }))!;
  // T18_EVIDENCE=<file>: the run's statements, tied to job, piece, file and critique (docs/agents-audit/tamar/T18/evidence).
  if (process.env.T18_EVIDENCE) fs.appendFileSync(process.env.T18_EVIDENCE, `${JSON.stringify({ market: m, case: c, switch: process.env.TAMAR_GUIDANCE ?? "off", job: r.job.id, piece: r.id, file: r.mediaId, critique: B.rounds(ws, r.subject).find((x) => x.mediaId === r.mediaId && x.judgement)!.id, criticCalls: { first: paid, askedAgain: calls.length - before - paid }, renderResultAsked: /Then run critique_design/.test(composed), finish: fin, finishWithLeft: finLeft, jobStatus: J.getJob(ws, r.job.id)!.status, owner: { state: st.state, actions: st.actions, ready: st.ready, pieceId: st.pieceId, text: st.text } })}\n`);
  return { ws, ...r, composed, paid, again, repaid, critiqueId, fin, finLeft, st, job2: J.getJob(ws, r.job.id)! };
}

/** The reduced path (pipeline.ts): the same render and auto-critique; no finish_ad_job, the job is closed by code. */
async function reduced(m: "he" | "it", c: Case) {
  const ws = MARKETS[m];
  judge = () => answer(c, m);
  const r = await rendered(ws);
  const designer = listAgents(ws).find((a) => a.catalog_key === "designer")!;
  const real = T.designTools(ws, designer.id) as unknown as { name: string; run(i: unknown): Promise<string> }[];
  const critique = real.find((t) => t.name === "critique_design")!;
  const compose = T.autoCritique(ws, [{ name: "compose_layers", run: async () => r.out }, critique] as never)[0] as unknown as { run(i: unknown): Promise<string> };
  const composed = await compose.run({ subject: r.subject, rationale: "dry run", request: "an ad", format: "portrait", doc: {} });
  const { verdictOf } = await import("../pipeline");
  const st = (await M.jobStatusMessage(ws, { jobId: r.job.id, close: true, costUsd: 0 }))!;
  return { ws, ...r, composed, verdict: verdictOf(composed), st, job2: J.getJob(ws, r.job.id)! };
}

const MODES = ["off", "apply"] as const;
const setMode = (mode: (typeof MODES)[number]) => (mode === "apply" ? (process.env.TAMAR_GUIDANCE = "apply") : delete process.env.TAMAR_GUIDANCE);
const DRAFT_ACTIONS = ["view", "ask_fix", "reject"];
const READY_ACTIONS = ["view", "approve", "reject", "ask_fix"];

describe("T18/T20: ready, draft and approved are kept apart in both modes, tied to one job, piece, file and critique", () => {
  for (const m of ["he", "it"] as const)
    for (const mode of MODES) {
      // The fail-first test (T18's core claim). At base 1d22f4d the off case fails: finish says "ready for the owner".
      it(`fail-first, ${m}, ${mode}: ready_for_owner + publishable no on one version is not delivered as ready`, async () => {
        setMode(mode);
        const w = await walk(m, "defect");
        expect(w.fin).not.toMatch(/ready for the owner/);
        expect(w.job2.status).toBe("not_ready");
        expect(w.st.ready).toBe(false);
      });
      it(`${m}, ${mode}: a critic that says "ready" and "not publishable" in one answer leaves the version a draft (G151/G152)`, async () => {
        setMode(mode);
        const w = await walk(m, "defect");
        // One critique for this version (two calls: blind + judge), stored with its id; asking again costs nothing,
        // in both modes.
        expect(w.paid).toBe(2);
        expect(w.repaid).toBe(0);
        expect(w.again).toMatch(/already critiqued/);
        expect(w.composed).toMatch(/Verdict: fix_first/);
        expect(w.composed).not.toMatch(/Verdict: ready_for_owner/);
        expect(w.composed).toContain(B.NOT_PUBLISHABLE_NOTE);
        expect(w.composed).toContain("Publishable as it is: no");
        if (mode === "apply") {
          // apply only: the render no longer asks her to run the critic that already ran; the critique names its id.
          expect(w.composed).not.toMatch(/Then run critique_design/);
          expect(w.composed).toContain(`CRITIQUE ${w.critiqueId} (round 1, picture ${w.mediaId})`);
        } else {
          expect(w.composed).toContain("Then run critique_design on picture");
          expect(w.composed).toContain("CRITIQUE (run by the system on this render, no call of yours was needed):");
        }
        // finish_ad_job refuses "ready" and names the reason; delivered as a draft only with what is left.
        expect(w.fin).toMatch(/^Not finished as ready: the critic answered that it cannot be published as it is/);
        expect(w.finLeft).toMatch(/delivered as NOT READY \(the critic answered that it cannot be published as it is/);
        expect(w.job2.status).toBe("not_ready");
        expect(w.job2.selected).toBe(w.id);
        expect(w.job2.selection.file).toEqual({ width: 1080, height: 1350, mediaId: w.mediaId });
        // The owner: a draft, the reason in their language, and no approval to publish offered.
        expect(w.st).toMatchObject({ ready: false, pieceId: w.id, mediaId: w.mediaId, state: "draft", actions: DRAFT_ACTIONS });
        if (m === "it") {
          expect(w.st.text).toContain("L’annuncio è ancora in bozza.");
          expect(w.st.text).toContain("Secondo il revisore, così com’è non si può pubblicare.");
          expect(w.st.text).toContain("Non è ancora pronto da approvare per la pubblicazione.");
          expect(w.st.text).not.toMatch(/pronto per la tua approvazione|Puoi approvare/);
        } else {
          expect(w.st.text).toContain("המודעה עדיין לא מוכנה: זו טיוטה.");
          expect(w.st.text).toContain("לפי המבקר, במצבה הנוכחי אי אפשר לפרסם אותה.");
          expect(w.st.text).toContain("היא עוד לא מוכנה לאישור לפרסום.");
          expect(w.st.text).not.toMatch(/מוכנה לאישורך|אפשר לאשר/);
        }
      });
      it(`${m}, ${mode}: a fine draft (sent back by the critic) is shown to look at, never as ready; asking for a fix or rejecting never brings approval`, async () => {
        setMode(mode);
        const w = await walk(m, "draft");
        expect(w.repaid).toBe(0);
        expect(w.fin).toMatch(/^Not finished as ready: the critic said fix_first/);
        expect(w.job2.status).toBe("not_ready");
        expect(w.st).toMatchObject({ ready: false, pieceId: w.id, state: "draft", actions: DRAFT_ACTIONS });
        expect(w.st.text).not.toContain(m === "it" ? "Secondo il revisore, così com’è" : "לפי המבקר, במצבה הנוכחי");
        expect(w.st.text).not.toMatch(m === "it" ? /Puoi approvare/ : /אפשר לאשר/);
        J.recordDecision(w.ws, { productionId: w.id, decision: "fix", reason: "the title is too small", kind: "quality" });
        const asked = (await M.jobStatusMessage(w.ws, { jobId: w.job.id }))!;
        expect(asked).toMatchObject({ state: "fix_asked", actions: DRAFT_ACTIONS });
        J.recordDecision(w.ws, { productionId: w.id, decision: "reject", reason: "not for us", kind: "taste" });
        const rejected = (await M.jobStatusMessage(w.ws, { jobId: w.job.id }))!;
        expect(rejected).toMatchObject({ state: "rejected", actions: DRAFT_ACTIONS });
      });
      it(`${m}, ${mode}: a ready ad is ready for the owner to approve; only the owner's approval makes it approved for publishing`, async () => {
        setMode(mode);
        const w = await walk(m, "ready");
        expect(w.repaid).toBe(0);
        expect(w.again).toMatch(/already critiqued/);
        expect(w.composed).toMatch(/Verdict: ready_for_owner/);
        expect(w.fin).toMatch(new RegExp(`^Job ${w.job.id}: piece ${w.id} ready for the owner, file 1080x1350 checked`));
        expect(w.st).toMatchObject({ ready: true, pieceId: w.id, state: "ready_for_approval", actions: READY_ACTIONS });
        expect(w.st.text).toContain(m === "it" ? "L’annuncio è pronto per la tua approvazione." : "המודעה מוכנה לאישורך.");
        // Finishing as ready did not approve anything: the piece waits for the owner.
        expect(db().prepare("SELECT status FROM productions WHERE id = ?").get(w.id)).toEqual({ status: "in_review" });
        // The owner approves (decide_piece records it): approved for publishing is a separate, later state.
        const { approve } = await import("../../studio/production");
        approve(w.ws, w.id, "owner");
        J.recordDecision(w.ws, { productionId: w.id, decision: "approve", reason: "ok", kind: "taste" });
        const after = (await M.jobStatusMessage(w.ws, { jobId: w.job.id }))!;
        expect(after).toMatchObject({ state: "approved_for_publish", actions: ["view", "send", "export"] });
      });
      it(`${m}, ${mode}: approve_piece (the owner's approval without a reason) also reaches approved for publishing`, async () => {
        setMode(mode);
        const w = await walk(m, "ready");
        const { approve } = await import("../../studio/production");
        approve(w.ws, w.id, "owner");
        const after = (await M.jobStatusMessage(w.ws, { jobId: w.job.id }))!;
        expect(after).toMatchObject({ state: "approved_for_publish", actions: ["view", "send", "export"] });
      });
      it(`${m}, ${mode}, reduced path: the defect is fixed first (verdict fix_first) and closed by code as a draft; a ready ad closes ready`, async () => {
        setMode(mode);
        const d = await reduced(m, "defect");
        expect(d.verdict).toBe("fix_first");
        expect(d.job2.status).toBe("not_ready");
        expect(d.st).toMatchObject({ ready: false, pieceId: d.id, state: "draft", actions: DRAFT_ACTIONS });
        expect(d.st.text).toContain(m === "it" ? "Secondo il revisore, così com’è non si può pubblicare." : "לפי המבקר, במצבה הנוכחי אי אפשר לפרסם אותה.");
        const f = await reduced(m, "draft");
        expect(f.verdict).toBe("fix_first");
        expect(f.st).toMatchObject({ ready: false, state: "draft", actions: DRAFT_ACTIONS });
        const r = await reduced(m, "ready");
        expect(r.verdict).toBe("ready_for_owner");
        expect(r.job2.status).toBe("ready");
        expect(r.st).toMatchObject({ ready: true, state: "ready_for_approval", actions: READY_ACTIONS });
        expect(db().prepare("SELECT status FROM productions WHERE id = ?").get(r.id)).toEqual({ status: "in_review" });
      });
    }
  it("the gate itself: only ready_for_owner with an explicit publishable false moves; older rounds without ad are unchanged; the same in every mode", () => {
    const base = answer("ready", "he") as never as import("../blindCritic").ArtJudgement;
    expect(B.publishableGate(base)).toBe(base);
    const { ad: _ad, ...old } = base;
    expect(B.publishableGate(old as never)).toEqual(old);
    expect(B.publishableGate({ ...base, ad: { ...base.ad!, publishable: false } }).verdict).toBe("fix_first");
    expect(B.publishableGate({ ...base, verdict: "rethink", ad: { ...base.ad!, publishable: false } }).verdict).toBe("rethink");
    const bad = { ...base, ad: { ...base.ad!, publishable: false } };
    delete process.env.TAMAR_GUIDANCE;
    expect(B.effectiveJudgement(MARKETS.it, bad).verdict).toBe("fix_first");
    process.env.TAMAR_GUIDANCE = "apply";
    expect(B.effectiveJudgement(MARKETS.he, bad).verdict).toBe("fix_first");
  });
});
