/**
 * 7D.8: the reduced production path and its end. The owner's closing message is written by code from the records
 * (never more than they show); a job whose money ran out, or whose step failed, still ends with its pieces saved
 * and a true status; money is kept for the first critique only, so a fix is never held back for its own
 * re-critique; an uncritiqued fix is never "ready"; a call the money would cut is refused before it is paid.
 * Models are scripted: no money.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

type Call = { feature: string; prompt: string; minTokens?: number; task?: string };
const calls: Call[] = [];
let reply: (c: Call) => unknown = () => ({});
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: Call) => {
    calls.push(o);
    return reply(o);
  }),
}));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pipeline7d8-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("./db");
const J = await import("./modules/design/adJob");
const D = await import("./modules/design/delivery");
const M = await import("./modules/design/ownerMessage");
const P = await import("./modules/design/pipeline");
const OB = await import("./modules/economy/outputBudget");
const B = await import("./modules/economy/budget");
const L = await import("./llm");
const { UserError } = await import("./errors");
const { installTeam } = await import("./modules/team");
const { saveUpload } = await import("./modules/studio");
const sharp = (await import("sharp")).default;

beforeAll(() => {
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)");
  ins.run("he8", "חרסית", "he", JSON.stringify({ services: [{ name: "סדנה זוגית", price: "420 ₪" }] }));
  ins.run("it8", "Argilla", "it", JSON.stringify({ services: [] }));
  ins.run("pipe8", "חרסית", "he", JSON.stringify({ services: [{ name: "סדנה זוגית", price: "420 ₪" }] }));
  installTeam("pipe8");
});

let k = 0;
async function photo(ws: string) {
  const png = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: { r: 170, g: 110, b: 70 } } }).png().toBuffer();
  return saveUpload(ws, `p${++k}`, png.toString("base64"));
}
/** A job with pieces whose critic rounds are given (no render: the records only). */
async function jobWith(ws: string, rounds: { verdict?: string; tech?: "block"; forOwner?: string }[]) {
  const m = await photo(ws);
  const j = J.startJob(ws, { request: "פוסט לסדנה", mediaId: m.id, brief: { sells: "s", audience: "a", goal: "g", stopper: "x", desire: "d", unique: "u" } });
  const ids: string[] = [];
  for (const [i, r] of rounds.entries()) {
    const pic = await photo(ws);
    const id = `pr_${ws}_${++k}`;
    db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, media, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, ws, "a", "portrait", "{}", "in_review", JSON.stringify([pic.id]), id, Date.now(), Date.now());
    const judgement = r.verdict ? JSON.stringify({ dimensions: [], intentGap: "", topFixes: ["fix one", "fix two"], verdict: r.verdict, ...(r.forOwner ? { forOwner: r.forOwner } : {}) }) : null;
    db().prepare("INSERT INTO design_critiques (id, workspace_id, subject, round, media_id, tech, blind, judgement, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(`dc_${id}`, ws, "s", i + 1, pic.id, JSON.stringify(r.tech ? [{ severity: "block", check: "c", detail: "d" }] : []), r.verdict ? "{}" : null, judgement, Date.now());
    J.addPiece(ws, j.id, id);
    ids.push(id);
  }
  return { job: J.getJob(ws, j.id)!, ids };
}

describe("7D.8 the owner's closing message, written by code", () => {
  it("ready only when the piece passed the check and the critic; the critic's own words for the owner; the cost; nothing sent", async () => {
    const { job, ids } = await jobWith("he8", [{ verdict: "fix_first" }, { verdict: "ready_for_owner", forOwner: "הצילום חם והמחיר ברור." }]);
    const st = (await M.jobStatusMessage("he8", { jobId: job.id, close: true }))!;
    expect(st.ready).toBe(true);
    expect(st.pieceId).toBe(ids[1]);
    expect(st.text).toContain("המודעה מוכנה לאישורך.");
    expect(st.text).toContain("המבקר: הצילום חם והמחיר ברור.");
    // T9: the cost is returned for the record, never written to the owner (7D.16-M4: $ costs are the admin's only).
    expect(st.text).not.toMatch(/\$|עלות/);
    expect(typeof st.costUsd).toBe("number");
    expect(st.text).toContain("לא נשלח כלום");
    expect(J.getJob("he8", job.id)!.status).toBe("ready");
  });

  it("a piece the critic sent back is a draft, the stop is said, and the job is closed as not ready", async () => {
    const { job } = await jobWith("he8", [{ verdict: "fix_first" }]);
    const st = (await M.jobStatusMessage("he8", { jobId: job.id, stopped: "budget", close: true }))!;
    expect(st.ready).toBe(false);
    expect(st.text).toContain("המודעה עדיין לא מוכנה: זו טיוטה.");
    expect(st.text).toContain("המבקר ביקש 2 תיקונים");
    expect(st.text).toContain("התקציב של העבודה הזאת לא מספיק לשלב הבא");
    const done = J.getJob("he8", job.id)!;
    expect(done.status).toBe("not_ready");
    expect(done.selection.why).toMatch(/closed by the system when the job's money ran out/);
  });

  it("an uncritiqued fix after fix_first is never ready, and (7D.10) never shown over the critiqued version", async () => {
    const { job, ids } = await jobWith("he8", [{ verdict: "fix_first" }, {}]);
    const vs = await D.versionsOf("he8", ids);
    expect(D.judgeSelection(vs, ids[1])).toEqual({ ok: true, ready: false, why: "this version was not critiqued after the fix" });
    const st = (await M.jobStatusMessage("he8", { jobId: job.id, close: true }))!;
    // 7D.9 delivered the unseen fix (rank gave "not critiqued" 20 over "fix_first" 10). Unseen is not evidence.
    expect(st.pieceId).toBe(ids[0]);
    expect(st.ready).toBe(false);
  });

  it("no piece: says so, in Italian too, and a failed step is named as such", async () => {
    const m = await photo("it8");
    const j = J.startJob("it8", { request: "un post", mediaId: m.id, brief: { sells: "s", audience: "a", goal: "g", stopper: "x", desire: "d", unique: "u" } });
    const st = (await M.jobStatusMessage("it8", { jobId: j.id, stopped: "error" }))!;
    expect(st.pieceId).toBeNull();
    expect(st.text).toContain("Per ora in questo lavoro non c’è ancora nessun annuncio.");
    // T9: impersonal (not "Mi sono fermato", masculine), and no $ cost to the owner. T18 (G272): no "saved" when nothing
    // was made; T16: the job is still open (nothing made), so the owner may ask to continue.
    expect(st.text).toContain("Un passaggio non è riuscito e il lavoro si è interrotto.");
    expect(st.text).toContain("Il lavoro resta aperto: puoi chiedere di continuare.");
    expect(st.text).not.toMatch(/Mi sono fermat|[Ss]ono riuscit[ao]|\$|Costo|salvat|riprendere/);
    J.finishJob("it8", j.id);
  });
});

describe("7D.8 what is kept ahead", () => {
  it("before a piece the final answer is kept; once a piece exists code closes, so its money goes to the work", async () => {
    const m = await photo("he8");
    const j = J.startJob("he8", { request: "r", mediaId: m.id, brief: { sells: "s", audience: "a", goal: "g", stopper: "x", desire: "d", unique: "u" } });
    expect(J.stepFor("he8")!.reserveAhead).toEqual(["critique", "final"]);
    J.addPiece("he8", j.id, "pr_x");
    expect(J.stepFor("he8")!.reserveAhead).toEqual(["critique"]);
    process.env.DESIGN_CODE_CLOSE = "0";
    expect(J.stepFor("he8")!.reserveAhead).toEqual(["critique", "final"]);
    delete process.env.DESIGN_CODE_CLOSE;
    J.finishJob("he8", j.id);
  });

  it("a job of the pipeline keeps no final answer at all (its end is always code)", async () => {
    const m = await photo("he8");
    const j = J.startJob("he8", { request: "r", mediaId: m.id, brief: { sells: "s", audience: "a", goal: "g", stopper: "x", desire: "d", unique: "u" } });
    J.codeClosedJobs.add(j.id);
    expect(J.stepFor("he8")!.reserveAhead).toEqual(["critique"]);
    J.codeClosedJobs.delete(j.id);
    J.finishJob("he8", j.id);
  });

  it("the agent loop's budget closer writes the job's message when the job has a piece, and nothing otherwise", async () => {
    const { job } = await jobWith("he8", [{ verdict: "fix_first" }]);
    const text = await OB.closeInCode("he8");
    expect(text).toContain("המודעה עדיין לא מוכנה");
    expect(J.getJob("he8", job.id)!.status).toBe("not_ready");
    expect(await OB.closeInCode("he8")).toBeNull(); // no open job any more
  });
});

describe("7D.8 a structured call the money would cut is refused before it is paid", () => {
  it("minTokens above what is left: a budget stop, no call", async () => {
    const real = (await vi.importActual("./llm")) as typeof L;
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('cut8','x','he','pro',0)").run();
    B.setCap("business_month", "cut8", 0.06);
    process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
    const { z } = await import("zod");
    await expect(real.generateStructured({ workspaceId: "cut8", feature: "design_produce", schema: z.object({ a: z.string() }), system: "s", prompt: "p", maxTokens: 12000, minTokens: 8000, task: "creative" })).rejects.toSatisfy((e: unknown) => e instanceof UserError && (e as InstanceType<typeof UserError>).key === "err.budgetLimit");
  });
});

describe("7D.8 the pipeline", () => {
  it("fills $photo and prepared ids; reads the last verdict", () => {
    expect(P.fillAssets('{"assetId":"$p1","b":"$photo","c":"$none"}', { photo: "A", p1: "B" })).toBe('{"assetId":"B","b":"A","c":"$none"}');
    expect(P.verdictOf("Rendered portrait (piece pr_1, picture m1) ...\nVerdict: fix_first\n...Verdict: ready_for_owner")).toBe("ready_for_owner");
    expect(P.verdictOf("Rendered portrait (piece pr_1, picture m1)\n\nCRITIQUE: not run. The money left for this job cannot pay the critic")).toBe("not_critiqued_budget");
    expect(P.verdictOf("Not rendered: x")).toBe("not_rendered");
  });

  it("the money runs out at the first call: the run ends with a true message, no error", async () => {
    const m = await photo("pipe8");
    reply = () => {
      throw new UserError("err.budgetLimit", undefined, 402);
    };
    const r = await P.runPipeline("pipe8", { request: "פוסט לסדנה", mediaId: m.id });
    expect(r.status).toBe("stopped");
    expect(r.stoppedBy).toBe("budget");
    expect(r.message).toContain("לא נוצרה מודעה");
    expect(calls.at(-1)!.feature).toBe("design_plan");
    expect(calls.at(-1)!.minTokens).toBeGreaterThan(0);
  });

  it("a step that fails after the job started: the job is closed and the owner told, no exception", async () => {
    const m = await photo("pipe8");
    reply = (c) => {
      if (c.feature === "design_plan") {
        const t = "a reading of this photo";
        return { kind: "new", brief: { sells: "סדנה זוגית", audience: "זוגות", goal: "פניות", stopper: "x", desire: "d", unique: "unknown" }, photo: { composition: t, light: t, color_texture: t, product_quality: t, distractions: "none", commercial_potential: t, improvements: t, brand_fit: t }, team_question: "three concepts for a couples' workshop", refs: { principle: "", emotion: "", composition: "", execution: "" } };
      }
      throw new Error("the model answered something unusable");
    };
    const r = await P.runPipeline("pipe8", { request: "פוסט לסדנה", mediaId: m.id });
    expect(r.stoppedBy).toBe("error");
    expect(r.jobId).not.toBeNull();
    expect(r.message).toContain("עצרתי כי שלב בעבודה נכשל."); expect(r.message).toContain("העבודה עדיין פתוחה, ואפשר לבקש להמשיך.");
    // Nothing was made, so nothing is delivered: the job stays open to be continued (never marked ready).
    expect(J.getJob("pipe8", r.jobId!)!.status).toBe("open");
    expect(J.getJob("pipe8", r.jobId!)!.pieces).toEqual([]);
    expect(r.steps.map((s) => s.step)).toEqual(["plan", "start_ad_job", "use_photo", "assess_photo", "stopped"]);
    expect(J.codeClosedJobs.has(r.jobId!)).toBe(false);
  });

  it("the designer's system carries the owner's instructions to her and the brand, not our notes", () => {
    const s = P.designerSystem("pipe8");
    expect(s).toMatch(/designer and art director/);
    expect(s).not.toMatch(/score|human critique|headline idea/i);
  });
});

describe("7D.8 the critique is paid as a pair or not at all", () => {
  it("too little money for both calls: neither runs (no blind description paid for nothing)", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('pair8','x','he','pro',0)").run();
    B.setCap("business_month", "pair8", 0.05);
    const C = await import("./modules/design/blindCritic");
    const png = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: "#806040" } }).png().toBuffer();
    const before = calls.length;
    await expect(C.blindCritique("pair8", { subject: "s", mediaId: "m", picture: { mime: "image/png", data: png }, brief: "b", rationale: "r", tech: [] })).rejects.toSatisfy(L.isBudgetStop);
    expect(calls.length).toBe(before);
  });
});
