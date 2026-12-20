/**
 * Spot2-1 (he G1, it K1, turn 2): every stop of a design turn ends with the system's own closing message to the owner,
 * written from the records with no model call; a ready, accessible piece is shown even when another piece of the same
 * request failed; the request's money is kept first for a requested format still missing; a price-only change of a
 * delivered post keeps its approved design. A scripted model, no key, no network, $0.
 *
 * The spot's root cause: the run's hard cap (evals/spendGuard.ts BudgetStop) was not taken for a budget stop by the
 * agent loop (llm.ts isBudgetStop), the exception left runAgentTurn, and no summary or status line ran: the owner got
 * nothing although a corrected post had been delivered ready.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "stopclosing-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../db");
setDb(openDb(path.join(tmp, "t.db")));
const B = await import("../modules/economy/budget");
const L = await import("../llm");
const J = await import("../modules/design/adJob");
const { BudgetStop } = await import("../evals/spendGuard");
const { deliveryLine, turnPieces, changesOf } = await import("../modules/design/deliveryLine");
const { withOwnerWords } = await import("../modules/design/ownerWords");
const { closeStoppedTurn } = await import("../modules/design/closing");
const RP = await import("../modules/design/requestPlan");
const { formatAheadUsd } = await import("../modules/economy/outputBudget");
const { priceUpdate } = await import("../modules/design/adapt");
const { mediaDir } = await import("../modules/studio");

const HE_PROFILE = { services: [{ name: "סדנת אובניים של בוקר", price: "₪260", duration: "3 שעות" }] };
const IT_PROFILE = { services: [{ name: "Corso di tortellini della domenica", price: "45 €", duration: "2 ore e mezza" }] };
const HE_T2 = "יצא יפה, תודה! טעות שלי במחיר: זה ₪240 ולא ₪260. תתקני בבקשה בפוסט, ותכיני לי גם גרסה לסטורי.";
const IT_T2 = "Bellissimo, grazie! Ho sbagliato il prezzo: è 40 €, non 45 €. Puoi correggerlo nel post e farmi anche la versione per le storie?";
const T2 = { he: HE_T2, it: IT_T2 } as const;
const brief = { sells: "a workshop", audience: "unknown", goal: "bookings", stopper: "hands in clay", desire: "a slow morning", unique: "small groups" };

const mkWs = (loc: "he" | "it", capUsd = 5) => {
  const id = `w_${loc}_${Math.random().toString(36).slice(2, 8)}`;
  db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(id, loc === "he" ? "סטודיו חומר ונהר" : "Pastificio Corte Rovere", "", loc, Date.now(), JSON.stringify(loc === "he" ? HE_PROFILE : IT_PROFILE));
  B.setCap("business_month", id, capUsd);
  return id;
};

let seq = 0;
/** A rendered piece: its production, its picture (a media row; the file on disk only when `file`), and its critique. */
function rendered(ws: string, format: "portrait" | "story", o: { verdict?: "ready_for_owner" | "fix_first"; fixes?: number; file?: boolean } = {}) {
  const at = Date.now() + seq++;
  const pid = `pr_${crypto.randomUUID()}`;
  const mid = `m_${seq}_${Math.random().toString(36).slice(2, 8)}`;
  db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, media, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run(pid, ws, "a", format, "{}", "draft", JSON.stringify([mid]), pid, at, at);
  if (o.file !== false) {
    const file = `${mid}.png`;
    fs.writeFileSync(path.join(mediaDir(ws), file), "png");
    db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, created_at) VALUES (?,?,?,?,?,?,?)").run(mid, ws, "image", file, "image/png", 3, at);
  }
  if (o.verdict) {
    const judgement = { verdict: o.verdict, topFixes: Array.from({ length: o.fixes ?? 0 }, (_, i) => `fix ${i + 1}`), dimensions: [{ dimension: "originality", score: 4, evidence: "e", fix: "f" }], intentGap: "No gap.", ad: { publishable: o.verdict === "ready_for_owner" } };
    db().prepare("INSERT INTO design_critiques (id, workspace_id, subject, round, media_id, tech, blind, judgement, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(`dc_${seq}`, ws, `s ${format}`, 1, mid, "[]", null, JSON.stringify(judgement), at);
  }
  return { pid, mid };
}
/** A job of the turn, its piece rendered, then delivered (ready or draft) or left open. */
function jobWith(ws: string, format: "portrait" | "story", o: { deliver?: "ready" | "draft"; verdict?: "ready_for_owner" | "fix_first"; fixes?: number; file?: boolean } = {}) {
  const j = J.startJob(ws, { kind: "adapt", request: `the ${format}`, mediaId: "", brief, platform: format === "story" ? "instagram_story" : "instagram_feed" });
  const p = rendered(ws, format, o);
  J.addPiece(ws, j.id, p.pid);
  if (o.deliver) J.finishJob(ws, j.id, { pieceId: p.pid, ready: o.deliver === "ready", why: "x", file: { width: 1080, height: format === "story" ? 1920 : 1350, mediaId: p.mid } });
  return { job: j.id, ...p };
}
const status = (ws: string) => db().prepare("SELECT status FROM ad_jobs WHERE workspace_id = ? ORDER BY created_at, rowid").all(ws).map((r) => (r as { status: string }).status);

// ------------------------------------------------------------------------------------------- the scripted model
type Call = { tools: string[] };
const calls: Call[] = [];
function script(steps: (unknown[] | Error)[]) {
  let k = 0;
  (L.llm().beta.messages as unknown as { stream: unknown }).stream = (p: { tools?: { name: string }[] }) => {
    calls.push({ tools: (p.tools ?? []).map((t) => t.name) });
    const step = steps[k++] ?? [{ type: "text", text: "MODEL-CLOSING-TEXT" }];
    if (step instanceof Error) throw step;
    const tool = step.some((b) => (b as { type: string }).type === "tool_use");
    return { on: () => undefined, finalMessage: async () => ({ id: `m${k}`, type: "message", role: "assistant", model: "claude-opus-5-5", content: step, stop_reason: tool ? "tool_use" : "end_turn", usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }) };
  };
}
const use = (id: string, name: string, input: unknown = {}) => ({ type: "tool_use", id, name, input });
const fake = (name: string, run: (i: Record<string, unknown>) => Promise<string>) =>
  ({ name, description: name, schema: z.object({}).passthrough(), inputSchema: { type: "object" as const }, run }) as unknown as import("../llm").ToolImpl;

const HEAD = { he: { budget: /^עצרתי כאן: הכסף שהוקצב/, cap: /^עצרתי כאן/, error: /^עצרתי כאן/ }, it: { budget: /^Il lavoro si è fermato qui: il budget/, cap: /^Il lavoro si è fermato qui/, error: /^Il lavoro si è fermato qui/ } };
const POST_READY = { he: /- פוסט לפיד \(4:5\): נמסר לאישורך\. הקובץ \(1080x1350\) נמצא בסטודיו\./, it: /- post per il feed \(4:5\): consegnato per la tua approvazione\. Il file \(1080x1350\) è nello Studio\./ };
const NO_INTERNALS = /aj_|pr_[0-9a-f]|m_\d|finish_ad_job|start_ad_job|compose_layers|revise_layers|critique_design|BudgetStop|\$\d/;

/* ------------------------------------------------------------------------------------------------------------ */
describe("task 1, 2: a stop on the run's hard cap (spendGuard BudgetStop) mid-turn ends with the system's message", () => {
  it("isBudgetStop takes the guard's BudgetStop for a budget stop (root cause of spot2-1: it was rethrown as a broken stream)", () => {
    expect(L.isBudgetStop(new BudgetStop(1.1514, 1.5025, 1.5))).toBe(true);
    expect(L.isBudgetStop(new Error("socket hang up"))).toBe(false);
  });
  for (const loc of ["he", "it"] as const) {
    it(`${loc}: post delivered ready, the story made and critiqued in an open job, then the cap refuses the next call`, async () => {
      const ws = mkWs(loc);
      const { adStagesFor } = await import("../modules/agents");
      let story = "";
      const tools = [
        fake("finish_ad_job", async () => (jobWith(ws, "portrait", { deliver: "ready", verdict: "ready_for_owner" }), "Delivered.")),
        fake("compose_layers", async () => ((story = jobWith(ws, "story", { verdict: "fix_first", fixes: 5 }).job), "Rendered.")),
      ];
      calls.length = 0;
      script([[use("a", "finish_ad_job")], [use("b", "compose_layers")], new BudgetStop(1.1514, 1.5025, 1.5)]);
      const res = await withOwnerWords(T2[loc], async () =>
        L.runToolLoop({ workspaceId: ws, feature: "agent:designer", system: "s", history: [{ role: "user", content: [{ type: "text", text: T2[loc] }] }], tools, stages: await adStagesFor(ws) }),
      );
      // No retry of the refused call and no model call to write the closing: the text is the system's own.
      expect(calls).toHaveLength(3);
      expect(res.text).not.toMatch(/MODEL-CLOSING-TEXT/);
      expect(res.text).toMatch(HEAD[loc].budget);
      expect(res.text).toMatch(POST_READY[loc]);
      // The open story was closed by the system on its best piece (a draft: the critic asked fixes).
      expect(status(ws)).toEqual(["ready", "not_ready"]);
      expect(res.text).toMatch(loc === "he" ? /- סטורי \(9:16\): נמסר כטיוטה, עוד לא מוכן לפרסום\. הקובץ \(1080x1920\) נמצא בסטודיו\. המבקר ביקש 5 תיקונים/ : /- storia \(9:16\): consegnata come bozza.*Il file \(1080x1920\) è nello Studio\./);
      void story;
    });
  }
});

describe("task 1: a turn stopped at its step limit ends with the system's summary only", () => {
  for (const loc of ["he", "it"] as const) {
    it(`${loc}: the stopped turn's text is the records summary (no half-written model text before it)`, async () => {
      const ws = mkWs(loc);
      const { adStagesFor } = await import("../modules/agents");
      const tools = [fake("finish_ad_job", async () => (jobWith(ws, "portrait", { deliver: "ready", verdict: "ready_for_owner" }), "Delivered.")), fake("compose_layers", async () => (rendered(ws, "story"), "Rendered."))];
      calls.length = 0;
      script([[{ type: "text", text: "HALF-WRITTEN" }, use("a", "finish_ad_job")], [use("b", "compose_layers")], [use("c", "compose_layers")]]);
      const res = await withOwnerWords(T2[loc], async () =>
        L.runToolLoop({ workspaceId: ws, feature: "agent:designer", system: "s", history: [{ role: "user", content: [{ type: "text", text: T2[loc] }] }], tools, stages: await adStagesFor(ws), maxIterations: 3 }),
      );
      expect(res.text).not.toMatch(/HALF-WRITTEN|MODEL-CLOSING-TEXT/);
      expect(res.text).toMatch(POST_READY[loc]);
      expect(res.text).toMatch(loc === "he" ? /סטורי \(9:16\): התבקש, נוצרה גרסה אחת שלא נמסרה|סטורי \(9:16\): התבקש/ : /storia \(9:16\): richiesta/);
    });
  }
});

describe("task 1: any error that ends a design turn: closeStoppedTurn (no model call)", () => {
  for (const loc of ["he", "it"] as const) {
    it(`${loc}: an error after the post was delivered: the post is shown, the open story stays open, nothing is promised`, async () => {
      const ws = mkWs(loc);
      const since = Date.now() - 1;
      jobWith(ws, "portrait", { deliver: "ready", verdict: "ready_for_owner" });
      jobWith(ws, "story", { verdict: "ready_for_owner" });
      const e = Object.assign(new Error("Connection error."), { toolNames: ["compose_layers", "finish_ad_job"] });
      const msg = await closeStoppedTurn(ws, since, e, T2[loc]);
      expect(msg).toMatch(HEAD[loc].error);
      expect(msg).toMatch(POST_READY[loc]);
      expect(msg).not.toMatch(NO_INTERNALS);
      expect(msg).not.toMatch(/אנסה שוב|ננסה שוב אוטומטית|riproverò|riprovo automaticamente/);
      expect(status(ws)).toEqual(["ready", "open"]);
    });
    it(`${loc}: a budget stop closes the open job on its best piece; ready only when it passed the critic`, async () => {
      const ws = mkWs(loc);
      const since = Date.now() - 1;
      jobWith(ws, "portrait", { deliver: "ready", verdict: "ready_for_owner" });
      jobWith(ws, "story", { verdict: "ready_for_owner" });
      const msg = await closeStoppedTurn(ws, since, new BudgetStop(1.1515, 1.5029, 1.5), T2[loc]);
      expect(msg).toMatch(HEAD[loc].budget);
      expect(status(ws)).toEqual(["ready", "ready"]);
      expect(msg).toMatch(loc === "he" ? /- סטורי \(9:16\): נמסר לאישורך\. הקובץ \(1080x1920\) נמצא בסטודיו\./ : /- storia \(9:16\): consegnata per la tua approvazione\. Il file \(1080x1920\) è nello Studio\./);
    });
    it(`${loc}: a turn with no design work is not closed here (the error goes on as before)`, async () => {
      const ws = mkWs(loc);
      expect(await closeStoppedTurn(ws, Date.now() - 1, new Error("x"), T2[loc])).toBeNull();
    });
  }
});

describe("task 1: through the real agent turn: a model call that fails mid-turn still answers the owner", () => {
  for (const [loc, kind] of [["he", "budget"], ["it", "budget"], ["he", "error"], ["it", "error"]] as const) {
    it(`${loc}, ${kind}: runAgentTurn returns the system's message instead of throwing`, async () => {
      const failure = kind === "budget" ? new BudgetStop(1.1514, 1.5025, 1.5) : Object.assign(new Error("Connection error."), { status: 500 });
      const ws = mkWs(loc);
      const { installTeam } = await import("../modules/team");
      const { runAgentTurn, getAgent } = await import("../modules/agents");
      installTeam(ws);
      const id = (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = 'designer'").get(ws) as { id: string }).id;
      // The first call's step delivers the post (as the post's job did in the spot), the next call fails every retry.
      let first = true;
      (L.llm().beta.messages as unknown as { stream: unknown }).stream = () => {
        if (first) {
          first = false;
          jobWith(ws, "portrait", { deliver: "ready", verdict: "ready_for_owner" });
          const msg = { id: "m1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [use("a", "list_pieces")], stop_reason: "tool_use", usage: { input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } };
          return { on: () => undefined, finalMessage: async () => msg, abort: () => undefined };
        }
        throw failure;
      };
      const res = (await runAgentTurn({ agent: getAgent(ws, id)!, channel: "web", history: [], userText: T2[loc], byOwner: true } as never)) as { text: string; appended: { role: string }[] };
      if (process.env.PEEK) console.log(res.text);
      expect(res.text).toMatch(HEAD[loc][kind]);
      expect(res.text).toMatch(POST_READY[loc]);
      expect(res.text).not.toMatch(NO_INTERNALS);
      // The owner's message and the closing answer are kept in the conversation.
      expect(res.appended[0].role).toBe("user");
      expect(JSON.stringify(res.appended.filter((m) => m.role === "assistant"))).toContain(res.text.split("\n")[0]);
    });
  }
});

/* ------------------------------------------------------------------------------------------------------------ */
describe("task 3: made, critiqued, delivered and accessible are separate states", () => {
  it("a delivered piece whose file is missing is never called available; a critiqued piece not delivered is never called delivered", () => {
    const ws = mkWs("he");
    const since = Date.now() - 1;
    jobWith(ws, "portrait", { deliver: "ready", verdict: "ready_for_owner", file: false });
    jobWith(ws, "story", { verdict: "fix_first", fixes: 2 });
    const t = turnPieces(ws, since, HE_T2);
    expect(t.delivered).toEqual([expect.objectContaining({ format: "portrait", delivered: "ready", critique: "ready_for_owner", accessible: null })]);
    expect(t.left).toEqual([expect.objectContaining({ format: "story", made: 1, critique: "fix_first", delivered: null, accessible: null })]);
    const line = deliveryLine(ws, since, { ownerText: HE_T2 });
    expect(line).toMatch(/פוסט לפיד \(4:5\): נמסר לאישורך\. הקובץ עוד לא זמין לך בסטודיו\./);
    expect(line).not.toMatch(/סטורי \(9:16\): נמסר/);
    expect(line).toMatch(/סטורי \(9:16\): התבקש, נוצרה גרסה שלא נמסרה \(הביקורת ביקשה תיקונים\)/);
  });
  for (const loc of ["he", "it"] as const) {
    it(`${loc}: the ready, accessible post is shown with its file although the story failed`, () => {
      const ws = mkWs(loc);
      const since = Date.now() - 1;
      const post = jobWith(ws, "portrait", { deliver: "ready", verdict: "ready_for_owner" });
      expect(turnPieces(ws, since, T2[loc]).delivered[0].accessible).toEqual({ mediaId: post.mid, size: "1080x1350" });
      const line = deliveryLine(ws, since, { ownerText: T2[loc], stopped: "error" });
      expect(line).toMatch(POST_READY[loc]);
      expect(line).toMatch(loc === "he" ? /סטורי \(9:16\): התבקש, לא נוצר, לא נמסר/ : /storia \(9:16\): richiesta, non creata, non consegnata/);
    });
  }
});

/* ------------------------------------------------------------------------------------------------------------ */
describe("task 4: the request's money is kept first for a requested format still missing", () => {
  const plan = async <T>(ws: string, loc: "he" | "it", fn: () => Promise<T> | T) => withOwnerWords(T2[loc], async () => fn(), [], Date.now() - 1);
  it("formatAheadUsd: a format's steps and critique, plus the worst case of the last step; nothing when nothing is missing", () => {
    const p = L.pricesOf("claude-opus-5-5");
    const a = formatAheadUsd({ formats: 1, conversationTokens: 50_000, model: p, critic: p });
    expect(a.total).toBeCloseTo(a.perFormat + a.lastStepWorst, 6);
    expect(a.perFormat).toBeCloseTo(4 * a.step + a.critique, 6);
    expect(formatAheadUsd({ formats: 0, conversationTokens: 50_000, model: p, critic: p }).total).toBe(0);
    expect(formatAheadUsd({ formats: 2, conversationTokens: 50_000, model: p, critic: p }).total).toBeGreaterThan(a.total);
  });
  for (const loc of ["he", "it"] as const) {
    it(`${loc}: an optional round of a post already critiqued ready is refused while the story's money would not stay free; caps unchanged`, async () => {
      const ws = mkWs(loc, 1.2);
      const capBefore = B.capFor("business_month", ws);
      await plan(ws, loc, () => jobWith(ws, "portrait", { verdict: "ready_for_owner" }));
      const p = await plan(ws, loc, () => RP.requestPlan(ws));
      expect(p).toMatchObject({ asked: expect.arrayContaining(["portrait", "story"]), open: "portrait", missing: ["story"] });
      expect(p!.keepUsd).toBeGreaterThan(0);
      const refusal = await plan(ws, loc, () => RP.optionalRoundRefusal(ws));
      expect(refusal).toMatch(/^Not rendered \(no round used\)/);
      expect(refusal).toMatch(/story 9:16/);
      expect(await plan(ws, loc, () => RP.planLine(ws))).toMatch(/Kept first for what is still missing \(story 9:16\)/);
      expect(B.capFor("business_month", ws)).toBe(capBefore);
    });
  }
  it("not refused: enough money for both; a piece not ready yet (a required fix); no format missing; outside an owner's request", async () => {
    const rich = mkWs("he", 50);
    await plan(rich, "he", () => jobWith(rich, "portrait", { verdict: "ready_for_owner" }));
    expect(await plan(rich, "he", () => RP.optionalRoundRefusal(rich))).toBeNull();
    const fix = mkWs("he", 1.2);
    await plan(fix, "he", () => jobWith(fix, "portrait", { verdict: "fix_first", fixes: 3 }));
    expect(await plan(fix, "he", () => RP.optionalRoundRefusal(fix))).toBeNull();
    const one = mkWs("he", 1.2);
    await withOwnerWords("תתקני בבקשה את המחיר בפוסט ל-₪240", async () => jobWith(one, "portrait", { verdict: "ready_for_owner" }), [], Date.now() - 1);
    expect(await withOwnerWords("תתקני בבקשה את המחיר בפוסט ל-₪240", async () => RP.optionalRoundRefusal(one), [], Date.now() - 10_000)).toBeNull();
    expect(await RP.optionalRoundRefusal(fix)).toBeNull();
  });
  it("DESIGN_REQUEST_PLAN=0 turns it off (the tools as they were)", async () => {
    const ws = mkWs("he", 1.2);
    await plan(ws, "he", () => jobWith(ws, "portrait", { verdict: "ready_for_owner" }));
    process.env.DESIGN_REQUEST_PLAN = "0";
    try {
      expect(await plan(ws, "he", () => RP.optionalRoundRefusal(ws))).toBeNull();
      const t = [{ name: "compose_layers", run: async () => "Rendered x" }];
      expect(RP.withRequestPlan(ws, t)).toBe(t);
    } finally {
      delete process.env.DESIGN_REQUEST_PLAN;
    }
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
describe("task 5: a price-only change of a delivered post keeps its approved design", () => {
  const doc = (price: string, headline = "שישי לאט", size = 64) => ({
    format: "portrait",
    background: { color: "#111" },
    layers: [
      { id: "headline", type: "text", text: headline, size, x: 80, y: 120 },
      { id: "price", type: "text", text: price, size: 48, x: 80, y: 1100 },
      { id: "photo", type: "image", src: "m1", x: 0, y: 0 },
    ],
  });
  for (const [loc, oldP, newP, words] of [["he", "₪260 למשתתף", "₪240 למשתתף", HE_T2], ["it", "45 € a persona", "40 € a persona", IT_T2]] as const) {
    it(`${loc}: the owner's new price is found on the delivered piece's price layer; only that layer is named`, async () => {
      const ws = mkWs(loc);
      const u = await withOwnerWords(words, async () => priceUpdate(ws, doc(oldP)));
      expect(u).toEqual({ prices: [loc === "he" ? "₪240" : "40 €"], layers: ["price"] });
      // Already shown: nothing to change.
      expect(await withOwnerWords(words, async () => priceUpdate(ws, doc(newP)))).toBeNull();
    });
    it(`${loc}: changing only that text is measured as price-only; any other change is named`, () => {
      const same = changesOf(doc(oldP), doc(newP), loc);
      expect(same.priceOnly).toBe(true);
      const more = changesOf(doc(oldP), doc(newP, "שישי לאט", 72), loc);
      expect(more.priceOnly).toBe(false);
      expect(more.items.length).toBeGreaterThan(more.prices.length);
    });
  }
});

beforeAll(() => {
  fs.mkdirSync(path.join(tmp, "media"), { recursive: true });
});
