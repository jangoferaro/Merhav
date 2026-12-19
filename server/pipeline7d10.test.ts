/**
 * 7D.10: the professional choice between the version before a fix and the fix, the measured check of a fix, the
 * strict readiness rule and the kinds of fix. Records only, no model, no money.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pipeline7d10-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("./db");
const J = await import("./modules/design/adJob");
const D = await import("./modules/design/delivery");
const M = await import("./modules/design/ownerMessage");
const V = await import("./modules/visual/verifyFix");
const L = await import("./modules/visual/layers");
const F = await import("./modules/design/fixTypes");
const { readiness } = await import("../scripts/studio-lab/phase7d10/readinessRule");
const { saveUpload } = await import("./modules/studio");
const sharp = (await import("sharp")).default;

beforeAll(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES ('h10','חרסית','he','pro',0,'{}')").run();
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES ('i10','Argilla','it','pro',0,'{}')").run();
});

let k = 0;
const photo = async (ws: string) => saveUpload(ws, `p${++k}`, (await sharp({ create: { width: 1080, height: 1350, channels: 3, background: { r: 170, g: 110, b: 70 } } }).png().toBuffer()).toString("base64"));
type Cmp = { outcome: string; before: number; after: number; pubBefore?: boolean; pubAfter?: boolean; flip?: boolean; matBefore?: { kind: string; what: string }[]; matAfter?: { kind: string; what: string }[] };
/** A job: the original (critiqued fix_first), then a fix whose critique compared both versions. */
async function fixed(ws: string, c: Cmp, fixVerdict = "ready_for_owner") {
  const m = await photo(ws);
  const j = J.startJob(ws, { request: "פוסט", mediaId: m.id, brief: { sells: "s", audience: "a", goal: "g", stopper: "x", desire: "d", unique: "u" } });
  const ids: string[] = [];
  const media: string[] = [];
  for (let i = 0; i < 2; i++) {
    const pic = await photo(ws);
    const id = `pr_${ws}_${++k}`;
    db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, media, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, ws, "a", "portrait", "{}", "in_review", JSON.stringify([pic.id]), id, Date.now(), Date.now());
    ids.push(id);
    media.push(pic.id);
    J.addPiece(ws, j.id, id);
  }
  const fixL = c.flip ? "A" : "B";
  const origL = c.flip ? "B" : "A";
  const dims = (n: number) => [{ dimension: "composition", score: n, evidence: "e", fix: "" }];
  const first = { dimensions: dims(3), intentGap: "", topFixes: ["a"], verdict: "fix_first", forOwner: "הקודמת." };
  const resolved = {
    versions: [
      { label: origL, score: c.before, meetsRequirements: true, publishable: c.pubBefore ?? false, strengths: "", problems: "", material: c.matBefore ?? [] },
      { label: fixL, score: c.after, meetsRequirements: true, publishable: c.pubAfter ?? false, strengths: "", problems: "", material: c.matAfter ?? [] },
    ],
    goals: [],
    newProblems: [],
    outcome: c.outcome,
    next: "copy_rewrite",
    why: "w",
    originalMediaId: media[0],
    fixMediaId: media[1],
    originalLabel: origL,
    fixLabel: fixL,
  };
  const second = { dimensions: dims(4), intentGap: "", topFixes: [], verdict: fixVerdict, forOwner: "המתוקנת.", resolved };
  for (const [i, jd] of [first, second].entries()) db().prepare("INSERT INTO design_critiques (id, workspace_id, subject, round, media_id, tech, blind, judgement, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(`dc_${ids[i]}`, ws, "s", i + 1, media[i], "[]", "{}", JSON.stringify(jd), Date.now());
  return { job: J.getJob(ws, j.id)!, ids };
}

describe("7D.10 the version shown is chosen professionally, not because it is newer", () => {
  it("keep_original: the version before the fix is shown, and said", async () => {
    const { job, ids } = await fixed("h10", { outcome: "keep_original", before: 7, after: 6 });
    const vs = await D.versionsOf("h10", ids);
    expect(D.chooseVersion(vs)!.productionId).toBe(ids[0]);
    expect(D.judgeSelection(vs, ids[1]).ok).toBe(false); // the designer cannot deliver the fix the comparison dropped
    const st = (await M.jobStatusMessage("h10", { jobId: job.id, close: true }))!;
    expect(st.pieceId).toBe(ids[0]);
    expect(st.ready).toBe(false);
    expect(st.text).toContain("ההשוואה לא הראתה שהתיקון שיפר את המודעה");
    expect(st.text).toContain("הצעד הבא המומלץ: כתיבה מחדש של הטקסט.");
  });
  it("take_fix with evidence (publishable, meets the requirements, its own verdict ready): ready", async () => {
    const { job, ids } = await fixed("h10", { outcome: "take_fix", before: 5, after: 8, pubAfter: true, flip: true });
    const st = (await M.jobStatusMessage("h10", { jobId: job.id, close: true }))!;
    expect(st.pieceId).toBe(ids[1]);
    expect(st.ready).toBe(true);
    expect(st.text).toContain("ההשוואה הראתה שיפור, ולכן מוצגת הגרסה המתוקנת.");
    expect(st.text).toContain("המודעה מוכנה לאישורך.");
  });
  it("take_fix that is not publishable: the fix is shown, never as ready", async () => {
    const { ids } = await fixed("h10", { outcome: "take_fix", before: 5, after: 6 });
    const c = D.chooseVersion(await D.versionsOf("h10", ids))!;
    expect(c.productionId).toBe(ids[1]);
    expect(c.ready).toBe(false);
  });
  it("neither_ready: the better one as a draft, and the owner is told no version is ready", async () => {
    const { job, ids } = await fixed("h10", { outcome: "neither_ready", before: 4, after: 5 });
    const st = (await M.jobStatusMessage("h10", { jobId: job.id, close: true }))!;
    expect(st.pieceId).toBe(ids[1]);
    expect(st.ready).toBe(false);
    expect(st.text).toContain("אף אחת מהגרסאות לא מוכנה לפרסום. מוצגת הגרסה שנבחרה, כטיוטה.");
    expect(st.text).not.toContain("מוכנה לאישורך");
  });
  it("7D.11: a material defect is never hidden by a better score (the brand crowded in the fix)", async () => {
    const { ids } = await fixed("h10", { outcome: "take_fix", before: 6, after: 8, pubAfter: true, matAfter: [{ kind: "brand", what: "the brand name runs into the call to action" }] });
    const c = D.chooseVersion(await D.versionsOf("h10", ids))!;
    expect(c.productionId).toBe(ids[0]);
    expect(c.ready).toBe(false);
    expect(c.why).toContain("material defect");
    expect(c.why).toContain("brand");
  });
  it("7D.11: a wrong fact in the version before the fix sends the fix forward even with a lower score", async () => {
    const { ids } = await fixed("h10", { outcome: "keep_original", before: 7, after: 6, matBefore: [{ kind: "facts", what: "price 400 instead of 420" }] });
    const c = D.chooseVersion(await D.versionsOf("h10", ids))!;
    expect(c.productionId).toBe(ids[1]);
    expect(c.why).toContain("facts");
  });
  it("7D.11: both versions defective: nothing is ready, both defects are said", async () => {
    const { ids } = await fixed("h10", { outcome: "take_fix", before: 5, after: 7, pubAfter: true, matBefore: [{ kind: "commercial", what: "no action" }], matAfter: [{ kind: "legibility", what: "price unreadable in feed" }] });
    const c = D.chooseVersion(await D.versionsOf("h10", ids))!;
    expect(c.ready).toBe(false);
    expect(c.why).toContain("both versions have material defects");
  });
  it("7D.11: keep_original contradicted by its own scores keeps the original (a number never overrides a reason)", async () => {
    const { ids } = await fixed("h10", { outcome: "keep_original", before: 5, after: 8 });
    const c = D.chooseVersion(await D.versionsOf("h10", ids))!;
    expect(c.productionId).toBe(ids[0]);
    expect(c.inconsistent).toBe(true);
    expect(c.ready).toBe(false);
  });
  it("an outcome its own scores contradict: the version before the fix is kept, and the contradiction is recorded", async () => {
    const { ids } = await fixed("h10", { outcome: "take_fix", before: 7, after: 5 });
    const c = D.chooseVersion(await D.versionsOf("h10", ids))!;
    expect(c.productionId).toBe(ids[0]);
    expect(c.inconsistent).toBe(true);
    expect(c.ready).toBe(false);
  });
  it("idea_fails: said plainly, in Italian too", async () => {
    const { job } = await fixed("i10", { outcome: "idea_fails", before: 3, after: 3 });
    const st = (await M.jobStatusMessage("i10", { jobId: job.id, close: true }))!;
    expect(st.ready).toBe(false);
    expect(st.text).toContain("Il revisore consiglia di ripartire da un’idea diversa.");
  });
  it("a version's score is the mean of the critic's dimensions (it was always empty before)", async () => {
    const { ids } = await fixed("h10", { outcome: "keep_original", before: 7, after: 6 });
    const vs = await D.versionsOf("h10", ids);
    expect(vs.map((v) => v.score)).toEqual([3, 4]);
  });
});

describe("7D.10 a fix is measured against what it asked", () => {
  const doc = (layers: unknown[]) => L.LayerDoc.parse({ width: 1080, height: 1350, background: "#fff", layers });
  const probe = (ls: { id: string; y0: number; size?: number; ink?: [number, number, number, number] }[]): import("./modules/visual/layers").Probe => ({
    width: 1080,
    height: 1350,
    layers: ls.map((l) => ({ id: l.id, kind: l.size ? "text" : "shape", protected: false, box: { x0: 0, x1: 1080, y0: l.y0, y1: l.y0 + 100 }, text: l.size ? { family: "Heebo", loaded: true, size: l.size, lines: 1, overflow: false, ink: { x0: l.ink![0], x1: l.ink![1], y0: l.ink![2], y1: l.ink![3] } } : null })),
  });
  it("the 7D.9 case: a band asked at 900 but drawn at 820 is reported as not done", () => {
    const before = doc([{ kind: "shape", id: "bandfade", shape: "rect", box: [0, 820, 1080, 530], fill: "#000" }]);
    const changes = [{ set: { id: "bandfade", box: [0, 900, 1080, 450] } }] as import("./modules/visual/layers").LayerChangeT[];
    const r = V.verifyChanges({ before, changes, after: before, afterProbe: probe([{ id: "bandfade", y0: 820 }]) });
    expect(r.notApplied).toBeGreaterThan(0);
    expect(r.text).toMatch(/NOT AS ASKED bandfade y: asked 900, drawn 820/);
  });
  it("done as asked, type that grew, an overlap removed, and an untouched layer that moved", () => {
    const before = doc([
      { kind: "text", lang: "he", family: "Heebo", id: "h", text: "א", box: [0, 100, 1080, 100], size: 60 },
      { kind: "text", lang: "he", family: "Heebo", id: "p", text: "ב", box: [0, 150, 1080, 100], size: 40 },
      { kind: "shape", id: "logo", shape: "rect", box: [10, 10, 50, 50], fill: "#000" },
    ]);
    const after = doc([
      { kind: "text", lang: "he", family: "Heebo", id: "h", text: "א", box: [0, 40, 1080, 100], size: 80 },
      { kind: "text", lang: "he", family: "Heebo", id: "p", text: "ב", box: [0, 150, 1080, 100], size: 40 },
      { kind: "shape", id: "logo", shape: "rect", box: [10, 30, 50, 50], fill: "#000" },
    ]);
    const changes = [{ set: { id: "h", box: [0, 40, 1080, 100], size: 80 } }] as import("./modules/visual/layers").LayerChangeT[];
    const r = V.verifyChanges({
      before,
      beforeProbe: probe([{ id: "h", y0: 100, size: 60, ink: [0, 500, 110, 190] }, { id: "p", y0: 150, size: 40, ink: [0, 500, 160, 200] }, { id: "logo", y0: 10 }]),
      changes,
      after,
      afterProbe: probe([{ id: "h", y0: 40, size: 74, ink: [0, 500, 50, 130] }, { id: "p", y0: 150, size: 40, ink: [0, 500, 160, 200] }, { id: "logo", y0: 30 }]),
    });
    const by = (w: string) => r.checks.find((c) => c.what === w)!;
    expect(by("y").ok).toBe(true);
    expect(by("type size").ok).toBe(true); // asked 80, set at 74 by the fit: it grew, as asked
    expect(by("text overlap").ok).toBe(true);
    expect(by("untouched layer")).toMatchObject({ layer: "logo", ok: false });
  });
});

describe("7D.10 readiness checks the whole path the money buys", () => {
  const good = {
    stopped: null,
    spentUsd: 0.36,
    critiques: [{ round: 1, blind: true, verdict: "fix_first" }, { round: 2, blind: true, verdict: "ready_for_owner", compared: true }],
    scripted: [{ kind: "blind" }, { kind: "judge", images: 2 }, { kind: "fix" }, { kind: "blind" }, { kind: "judge", images: 3 }],
    steps: [{ step: "revise_layers", out: "Measured after the fix (code, on the render): 5 of 5" }],
    choice: { productionId: "a", ready: false, outcome: "keep_original" },
    delivered: { pieceId: "a", status: "not_ready" },
  };
  const env = { STUDIO_TRACK: "professional" };
  it("passes the whole path", () => expect(readiness(good, { capUsd: 0.45, realEnv: env, dryEnv: env })).toEqual({ ok: true, why: [] }));
  it("7D.9's check would have passed this; this one does not: one critique, no comparison", () => {
    const r = readiness({ ...good, critiques: [good.critiques[0], { round: 2, blind: false, verdict: null }], scripted: good.scripted.slice(0, 3) }, { capUsd: 0.45, realEnv: env, dryEnv: env });
    expect(r.ok).toBe(false);
    expect(r.why.join(" ")).toMatch(/no second FULL critique/);
  });
  it("a different environment is a failed check", () => {
    const r = readiness(good, { capUsd: 0.45, realEnv: env, dryEnv: {} });
    expect(r.why).toEqual(["environment differs: STUDIO_TRACK is professional in the real run, unset in the check"]);
  });
});

describe("7D.10 the kinds of fix are open by money, approval and rounds", () => {
  it("a paid AI edit needs the owner's approval; a new round needs a round left; the price must fit", () => {
    const open = F.fixTypesOpen({ roomUsd: 0.2, callUsd: 0.14, imageKey: true, imageApproved: false, roundsLeft: 0 });
    const of = (t: string) => open.find((x) => x.type === t)!;
    expect(of("typography").open).toBe(true);
    expect(of("copy_rewrite").open).toBe(true);
    expect(of("ai_edit")).toMatchObject({ open: false, why: "needs the owner's approval of its cost" });
    expect(of("back_to_team").open).toBe(false);
    const poor = F.fixTypesOpen({ roomUsd: 0.05, callUsd: 0.14, imageKey: false, imageApproved: false, roundsLeft: 1 });
    expect(poor.find((x) => x.type === "composition")!.open).toBe(false);
    expect(poor.find((x) => x.type === "technical")!.open).toBe(true); // free
    expect(F.fixTypesText(open)).toMatch(/Not open now/);
  });
});
