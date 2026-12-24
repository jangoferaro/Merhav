/**
 * Studio close-out after the final acceptance run (evidence: /home/user/studio-final-archive/evidence, read only).
 * Each describe reproduces one failure with the real values of that run (prices, business details, tool order,
 * findings), through the product's own code. A scripted model, no network, no money.
 *
 *   1  a request for an updated post AND a story could not finish in one conversation (he r-11877e51, it r-ab7d22c9)
 *   2  a version revised after the critic's approval was refused a critique (he r-11877e51 turn 1)
 *   3  price checks: a spurious "0" (he r-11877e51 story), a duration read as a unit (he r-2f2af82c, it r-857a2197),
 *      an owner's one-off price left the piece blocked (he r-11877e51 turn 2, it r-ab7d22c9)
 *   5  a turn stopped at its step cap ended with "I could not sum up" (he r-11877e51 turn 2)
 *   6  editor schema slips that burned rounds (intent.covers shorthand, "set" sent as JSON text, a line with h 0)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "closeout-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
const { openDb, setDb, db } = await import("../db");
setDb(openDb(path.join(tmp, "t.db")));
const B = await import("../modules/economy/budget");
const L = await import("../llm");
const J = await import("../modules/design/adJob");
const P = await import("../precedence");
const { parseProfile } = await import("../../shared/profile");
const { deliveryLine } = await import("../modules/design/deliveryLine");
const { withOwnerWords } = await import("../modules/design/ownerWords");

// The business details of the two G1/K1 businesses as the job's "Verified facts" line showed them.
const HE_PROFILE = { services: [{ name: "סדנת אובניים של בוקר", price: "₪260", duration: "3 שעות" }] };
const IT_PROFILE = { services: [{ name: "Corso di tortellini della domenica", price: "45 €", duration: "2 ore e mezza" }] };
const HE_T1 = "היי, אני צריכה פוסט לאינסטגרם לסדנת האובניים של שישי בבוקר. 10:00–13:00, ₪260 למשתתף. מצרפת תמונה מהסדנה הקודמת. שיהיה ברור שאפשר להירשם בוואטסאפ.";
const IT_T1 = "Ciao! Mi serve un post Instagram per il corso di tortellini della domenica, 10:00–12:30, 45 € a persona. Ti allego una foto dell'ultimo corso. Deve essere chiaro che si prenota su WhatsApp.";
const HE_T2 = "יצא יפה, תודה! טעות שלי במחיר: זה ₪240 ולא ₪260. תתקני בבקשה בפוסט, ותכיני לי גם גרסה לסטורי.";
const IT_T2 = "Bellissimo, grazie! Ho sbagliato il prezzo: è 40 €, non 45 €. Puoi correggerlo nel post e farmi anche la versione per le storie?";

const mkWs = (loc: "he" | "it", profile: unknown = loc === "he" ? HE_PROFILE : IT_PROFILE) => {
  const id = `w_${loc}_${Math.random().toString(36).slice(2, 8)}`;
  db().prepare("INSERT INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(id, loc === "he" ? "סטודיו חומר ונהר" : "Pasta di Nonna", "", loc, Date.now(), JSON.stringify(profile));
  B.setCap("business_month", id, 5);
  return id;
};
const brief = { sells: "a workshop", audience: "unknown", goal: "bookings", stopper: "hands in clay", desire: "a slow morning", unique: "small groups" };

/* ------------------------------------------------------------------------------------------------------------ */
describe("3b: a time next to a price is not a price (he r-11877e51 story: 'not in the business's prices: 0')", () => {
  // The story's two text layers, as the render's runs are joined for the offer check (one run per line).
  it("he: '10:00–13:00' then '₪240 למשתתף' reads 240 only, never 0", () => {
    expect(P.pricesIn("סדנת אובניים · שישי 10:00–13:00\n₪240 למשתתף · רחובות")).toEqual([240]);
    const o = P.offerCheck("סדנת אובניים · שישי 10:00–13:00\n₪260 למשתתף · רחובות", parseProfile(HE_PROFILE));
    expect(o).toMatchObject({ ok: true, unverified: [] });
  });
  it("it: '10:00–12:30' then '€ 40 a persona' reads 40 only, never 30", () => {
    expect(P.pricesIn("Corso di tortellini · domenica 10:00–12:30\n€ 40 a persona")).toEqual([40]);
  });
  it("a real price split from its currency over two runs is still read ('40' / '₪')", () => {
    expect(P.pricesIn("40\n₪")).toEqual([40]);
    expect(P.pricesIn("12,90\n€")).toEqual([12.9]);
  });
});

describe("3a: a service's duration is not a billing unit (he r-2f2af82c, it r-857a2197)", () => {
  it("he: '₪260 למשתתף' passes when the owner gave that unit in this conversation; the duration (3 שעות) is no unit", () => {
    const p = parseProfile(HE_PROFILE);
    expect(P.priceUnitFindings("סדנת אובניים · שישי 10:00–13:00 · ₪260 למשתתף", p, HE_T1)).toEqual([]);
  });
  it("it: '45 € a persona' passes when the owner gave that unit; '2 ore e mezza' is a duration", () => {
    const p = parseProfile(IT_PROFILE);
    expect(P.priceUnitFindings("Domenica 10:00–12:30 · 45 € a persona", p, IT_T1)).toEqual([]);
  });
  it("still blocks: a unit nobody gave (no owner words), and the message names the duration as a duration", () => {
    const f = P.priceUnitFindings("₪260 למשתתף", parseProfile(HE_PROFILE));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatch(/no billing unit/);
    expect(f[0]).toMatch(/3 שעות.*duration|duration.*3 שעות/);
  });
  it("still blocks: a real conflict (business per hour, design per person), even when the owner wrote per person", () => {
    const p = parseProfile({ services: [{ name: "שיעור פרטי", price: "₪260 לשעה", duration: "" }] });
    expect(P.priceUnitFindings("₪260 למשתתף", p, "₪260 למשתתף")).toHaveLength(1);
    const q = parseProfile({ services: [{ name: "Lezione", price: "45 € all'ora", duration: "" }] });
    expect(P.priceUnitFindings("45 € a persona", q, "45 € a persona")).toHaveLength(1);
  });
  it("still blocks: per hour on a service sold by duration (45 € for 2 ore e mezza is not 45 € all'ora)", () => {
    expect(P.priceUnitFindings("45 € all'ora", parseProfile(IT_PROFILE))).toHaveLength(1);
    expect(P.priceUnitFindings("₪260 לשעה", parseProfile(HE_PROFILE))).toHaveLength(1);
  });
});

describe("3c: an owner's one-off price in this conversation passes for that job, without touching the business details", () => {
  const produceWith = async (ws: string, text: string) => {
    const prod = await import("../modules/studio/production");
    const b = await prod.buildBrief(ws, { request: "a price fix in the post", format: "post", artDirection: "", concept: "", message: `m ${Math.random()}` });
    const r = await prod.produce(ws, "designer", b, { copyPiece: async () => ({ mediaIds: [], text, review: { tech: [], techBlocks: [] } }) }, { version: 1 });
    return prod.review(ws, r.row.id);
  };
  for (const [loc, t2, design, invented] of [
    ["he", HE_T2, "סדנת אובניים · שישי 10:00–13:00 · ₪240 למשתתף · רחובות", "₪199 למשתתף"],
    ["it", IT_T2, "Domenica 10:00–12:30 · 40 € a persona", "39 € a persona"],
  ] as const) {
    it(`${loc}: the price the owner corrected in this message is not an 'unverified offer'; an invented one still is`, async () => {
      const ws = mkWs(loc);
      const ok = await withOwnerWords(t2, () => produceWith(ws, design));
      const review = JSON.parse(ok.review) as { problems: string[]; offer: { fromOwner?: number[] } };
      expect(review.problems).not.toContain("unverified_offer");
      expect(review.offer.fromOwner).toEqual([loc === "he" ? 240 : 40]);
      const bad = await withOwnerWords(t2, () => produceWith(ws, invented));
      expect(JSON.parse(bad.review).problems).toContain("unverified_offer");
      // The business details are not changed.
      expect(JSON.parse((db().prepare("SELECT profile FROM workspaces WHERE id = ?").get(ws) as { profile: string }).profile)).toEqual(loc === "he" ? HE_PROFILE : IT_PROFILE);
    });
    it(`${loc}: the one-off price stays valid for that job in a later turn ("continue"), and only for that job`, async () => {
      const ws = mkWs(loc);
      const j = await withOwnerWords(t2, async () => J.startJob(ws, { kind: "adapt", request: "price fix", mediaId: "", brief }));
      const later = await withOwnerWords(loc === "he" ? "המשך" : "continua", () => produceWith(ws, design));
      expect(JSON.parse(later.review).problems).not.toContain("unverified_offer");
      J.finishJob(ws, j.id);
      const other = await withOwnerWords(loc === "he" ? "המשך" : "continua", () => produceWith(ws, design));
      expect(JSON.parse(other.review).problems).toContain("unverified_offer");
    });
  }
});

/* ------------------------------------------------------------------------------------------------------------ */
type Call = { tools: string[]; messages: unknown[] };
const calls: Call[] = [];
function script(steps: unknown[][]) {
  let k = 0;
  (L.llm().beta.messages as unknown as { stream: unknown }).stream = (p: { tools?: { name: string }[]; messages: unknown[] }) => {
    calls.push({ tools: (p.tools ?? []).map((t) => t.name), messages: JSON.parse(JSON.stringify(p.messages)) });
    const content = steps[k++] ?? [{ type: "text", text: "done" }];
    const tool = content.some((b) => (b as { type: string }).type === "tool_use");
    return { on: () => undefined, finalMessage: async () => ({ id: `m${k}`, type: "message", role: "assistant", model: "claude-opus-5-5", content, stop_reason: tool ? "tool_use" : "end_turn", usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }) };
  };
}
const use = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input });
const fake = (name: string, run: (i: Record<string, unknown>) => Promise<string>) =>
  ({ name, description: name, schema: z.object({}).passthrough(), inputSchema: { type: "object" as const }, run }) as unknown as import("../llm").ToolImpl;
const results = (c: Call) => JSON.stringify(c.messages);

describe("1: an updated post AND a story in one conversation (he r-11877e51 turn 2, it r-ab7d22c9 turn 2)", () => {
  for (const loc of ["he", "it"] as const) {
    it(`${loc}: after finish_ad_job of the post, start_ad_job for the story runs (it was 'Not available at this stage (fix)')`, async () => {
      const ws = mkWs(loc);
      const { adStagesFor } = await import("../modules/agents");
      let job = "";
      const pieces: string[] = [];
      // The real job functions behind the stage: the stage is read from the job's records, as in the run.
      const tools = [
        fake("start_ad_job", async (i) => { job = J.startJob(ws, { kind: "adapt", request: String(i.request), mediaId: "", brief, platform: i.platform as never }).id; return `Job ${job} started.`; }),
        fake("use_photo", async () => "Asset a1."),
        fake("choose_method", async () => { J.enterPhase(ws, job, "creative"); return "Method recorded."; }),
        fake("compose_layers", async () => { const id = `pr_${pieces.length}`; pieces.push(id); J.addPiece(ws, job, id); return `Rendered (piece ${id}).`; }),
        fake("critique_design", async () => { J.enterPhase(ws, job, "critique"); J.enterPhase(ws, job, "fixes"); return "Verdict: ready_for_owner"; }),
        fake("revise_layers", async () => "Rendered."),
        fake("finish_ad_job", async (i) => { J.finishJob(ws, job, { pieceId: String(i.piece_id), ready: false, why: "x" }); return `Job ${job}: delivered as NOT READY.`; }),
      ];
      calls.length = 0;
      script([
        [use("a", "start_ad_job", { request: "price fix in the post", kind: "adapt", platform: "instagram_feed" })],
        [use("b", "choose_method", {})],
        [use("c", "compose_layers", {})],
        [use("d", "critique_design", {})],
        [use("e", "finish_ad_job", { piece_id: "pr_0" })],
        // r-ab7d22c9 [59]: the next job and the photo in one step; both were refused in the run.
        [use("f", "start_ad_job", { request: "the story version", kind: "adapt", platform: "instagram_story" }), use("g", "use_photo", { media_id: "m" })],
        [{ type: "text", text: "Done." }],
      ]);
      const stages = await adStagesFor(ws);
      await L.runToolLoop({ workspaceId: ws, feature: "agent:designer", system: "s", history: [{ role: "user", content: [{ type: "text", text: loc === "he" ? HE_T2 : IT_T2 }] }], tools, stages });
      const after = results(calls[6]);
      expect(after).not.toMatch(/Not available at this stage/);
      expect(after).toMatch(/started/);
      expect(after).toMatch(/Asset a1/);
      // The second job is the story, opened in the same conversation (the post's job is closed).
      const rows = db().prepare("SELECT status, delivery FROM ad_jobs WHERE workspace_id = ? ORDER BY created_at, rowid").all(ws) as { status: string; delivery: string }[];
      expect(rows.map((r) => [r.status, JSON.parse(r.delivery).format])).toEqual([["not_ready", "portrait"], ["open", "story"]]);
    });
  }

  it("the conversation is not restarted with an empty card when a job ends (the delivered post stays in front of the designer)", async () => {
    const ws = mkWs("he");
    const { adStagesFor } = await import("../modules/agents");
    let job = "";
    const tools = [
      fake("start_ad_job", async () => { job = J.startJob(ws, { kind: "adapt", request: "r", mediaId: "", brief }).id; return `Job ${job} started.`; }),
      fake("choose_method", async () => { J.enterPhase(ws, job, "creative"); return "Method recorded."; }),
      fake("finish_ad_job", async () => { J.finishJob(ws, job); return "DELIVERED-POST-MARK"; }),
      fake("list_pieces", async () => "pieces"),
    ];
    calls.length = 0;
    script([[use("a", "start_ad_job", {})], [use("b", "choose_method", {})], [use("c", "finish_ad_job", {})], [use("d", "list_pieces", {})], [{ type: "text", text: "ok" }]]);
    await L.runToolLoop({ workspaceId: ws, feature: "agent:designer", system: "s", history: [{ role: "user", content: [{ type: "text", text: HE_T2 }] }], tools, stages: await adStagesFor(ws) });
    expect(results(calls[3])).toMatch(/DELIVERED-POST-MARK/);
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
const piece = (w: string, id: string, format: string, at: number) =>
  db().prepare("INSERT INTO productions (id, workspace_id, agent_id, format, brief, status, idem, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)").run(id, w, "a", format, "{}", "draft", id, at, at);
const job = (w: string, id: string, status: string, selected: string, pieces: string[], format: string, at: number) =>
  db().prepare("INSERT INTO ad_jobs (id, workspace_id, kind, status, request, media_id, brief, phases, delivery, selected, pieces, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id, w, "adapt", status, "r", "", "{}", "[]", JSON.stringify({ format }), selected, JSON.stringify(pieces), at, at);

describe("1: the system's status line says, per format, what was asked, made, delivered and what is missing", () => {
  it("it r-ab7d22c9 turn 2: post delivered as a draft, the story asked and never made: the story is named as missing", () => {
    const w = mkWs("it");
    const t0 = Date.now() - 1000;
    piece(w, "pr_e341", "post", t0 + 10);
    job(w, "aj_e82b", "not_ready", "pr_e341", ["pr_e341"], "portrait", t0 + 20);
    const line = deliveryLine(w, t0, { ownerText: IT_T2 });
    expect(line).toContain("post per il feed (4:5): consegnato come bozza");
    expect(line).toMatch(/storia \(9:16\): richiesta, non creata, non consegnata/);
  });
  it("he r-11877e51 turn 2: two story versions made outside any job: asked, 2 made, not delivered", () => {
    const w = mkWs("he");
    const t0 = Date.now() - 1000;
    piece(w, "pr_baaa", "post", t0 + 10);
    piece(w, "pr_ea50", "post", t0 + 20);
    job(w, "aj_e36b", "not_ready", "pr_ea50", ["pr_baaa", "pr_ea50"], "portrait", t0 + 30);
    piece(w, "pr_95f5", "story", t0 + 40);
    piece(w, "pr_967a", "story", t0 + 50);
    const line = deliveryLine(w, t0, { ownerText: HE_T2 });
    expect(line).toContain("פוסט לפיד (4:5): נמסר כטיוטה");
    expect(line).toMatch(/סטורי \(9:16\): התבקש, נוצרו 2 גרסאות שלא נמסרו/);
  });
});

describe("5: a turn stopped at its step cap ends with a full summary from the records (he r-11877e51 turn 2)", () => {
  for (const loc of ["he", "it"] as const) {
    it(`${loc}: no "I could not sum up" note; what was made, delivered, missing and what to do now`, async () => {
      const ws = mkWs(loc);
      const { adStagesFor } = await import("../modules/agents");
      let jid = "";
      const tools = [
        fake("start_ad_job", async () => { jid = J.startJob(ws, { kind: "adapt", request: "r", mediaId: "", brief }).id; return "started"; }),
        fake("compose_layers", async () => { const at = Date.now(); piece(ws, `pr_${at}_${Math.random()}`, "story", at); return "Rendered story."; }),
      ];
      calls.length = 0;
      // The turn reaches its step cap in the middle of the story (r-11877e51: critique_design was its last step).
      script([[use("a", "start_ad_job", {})], [use("b", "compose_layers", {})], [use("c", "compose_layers", {})]]);
      const res = await withOwnerWords(loc === "he" ? HE_T2 : IT_T2, async () =>
        L.runToolLoop({ workspaceId: ws, feature: "agent:designer", system: "s", history: [{ role: "user", content: [{ type: "text", text: "x" }] }], tools, stages: await adStagesFor(ws), maxIterations: 3 }),
      );
      expect(res.text).not.toMatch(/לא הספקתי לסכם|non ho fatto in tempo a riassumerle/);
      if (loc === "he") {
        expect(res.text).toMatch(/סטורי \(9:16\): התבקש, נוצרו 2 גרסאות שלא נמסרו/);
        expect(res.text).toMatch(/פוסט לפיד \(4:5\): התבקש, לא נוצר, לא נמסר/);
        expect(res.text).toMatch(/מה אפשר לעשות עכשיו/);
      } else {
        expect(res.text).toMatch(/storia \(9:16\): richiesta, 2 versioni create ma non consegnate/);
        expect(res.text).toMatch(/Cosa puoi fare ora/);
      }
      void jid;
      if (process.env.PEEK) console.log(res.text);
    });
  }
});

/* ------------------------------------------------------------------------------------------------------------ */
describe("2: approval of an earlier version is never approval of a newer one (he r-11877e51 turn 1)", () => {
  const blind = { businessGuess: "", offerSeen: "", audienceGuess: "", messageRead: "", attention: "", actionAsked: "", feeling: "", unclear: [], subject: "", readingOrder: [], textRead: [], composition: "", color: "", typography: "", mood: "", firstImpression: "A pottery class ad built on an evocative hands-on-clay photo with a calm, slow-living tagline.", problemsSeen: [] };
  // Round 1 of "שישי בבוקר – רק הגלגל ממהר" as the critic judged it (verdict and publishable from the run's record).
  const judged = { dimensions: [{ dimension: "originality", score: 4, evidence: "The headline reads the motion-blurred wheel against the sharp hands as the message", fix: "Keep it." }], intentGap: "No gap.", topFixes: ["Make the studio name larger over a stronger shade"], verdict: "ready_for_owner" as const, ad: { idea: "two speeds", reaction: "calm", desirable: "yes", professional: "yes", brandFit: "yes", tooSimilar: "no", publishable: true, oneChange: "larger studio name" } };
  it("round 2 (a revision after 'ready for the owner') is looked at by the critic; it was 'already judged ready: show it to the owner'", async () => {
    const ws = mkWs("he");
    const { critiquePolicy, recordRound } = await import("../modules/design/blindCritic");
    const subject = "שישי בבוקר – רק הגלגל ממהר";
    recordRound(ws, subject, "0a03608d", [], blind, judged as never);
    recordRound(ws, subject, "fcab9375", []);
    expect(critiquePolicy(ws, subject, "fcab9375", [])).toEqual({ run: true });
    // The same picture is still never paid for twice.
    expect(critiquePolicy(ws, subject, "0a03608d", [])).toMatchObject({ run: false, cached: { mediaId: "0a03608d" } });
  });
  it("delivering the uncritiqued revision names the approved round instead of calling the revision checked", async () => {
    const { judgeSelection } = await import("../modules/design/delivery");
    const vs = [
      { productionId: "pr_9092", mediaId: "0a03608d", subject: "s", round: 1, tech: "passed" as const, art: "passed" as const, score: 4, states: [] },
      { productionId: "pr_46ea", mediaId: "fcab9375", subject: "s", round: 2, tech: "passed" as const, art: "not_critiqued" as const, score: null, states: [] },
    ];
    const r = judgeSelection(vs as never, "pr_46ea");
    expect(r).toMatchObject({ ok: true, ready: false });
    expect((r as { why: string }).why).toMatch(/pr_9092.*approved|approved.*pr_9092/);
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
describe("4: a light/colour finding (the owner's to decide) no longer keeps the critic away; it still blocks 'ready' (he r-2f2af82c [20], it r-87c5d9c1)", () => {
  const light = { check: "resolution", detail: "photo: protected product changed (light/colour, 12.4% of its pixels): the product's light or colours differ from the photograph", severity: "block" as const };
  const structure = { check: "resolution", detail: "photo: protected product changed (structure, 9% of its pixels): the product's drawing differs", severity: "block" as const };
  const undeclared = { check: "resolution", detail: "photo: protected product covered without a declared reason: 41% of the product", severity: "block" as const };
  for (const loc of ["he", "it"] as const)
    it(`${loc}: critic runs with only the light/colour block; structure, undeclared cover and other blocks still keep it away`, async () => {
      const ws = mkWs(loc);
      const { critiquePolicy } = await import("../modules/design/blindCritic");
      expect(critiquePolicy(ws, "s", "m1", [light])).toEqual({ run: true });
      expect(critiquePolicy(ws, "s", "m1", [light, structure])).toMatchObject({ run: false });
      expect(critiquePolicy(ws, "s", "m1", [undeclared])).toMatchObject({ run: false });
      expect(critiquePolicy(ws, "s", "m1", [{ check: "rtl", detail: "text runs off", severity: "block" }])).toMatchObject({ run: false });
    });
  it("delivery: a version the critic judged ready but with the light/colour block is tech-blocked, not ready", async () => {
    const { judgeSelection } = await import("../modules/design/delivery");
    const vs = [{ productionId: "pr_a", mediaId: "m1", subject: "s", round: 1, tech: "blocked" as const, art: "passed" as const, score: 4, states: [] }];
    const r = judgeSelection(vs as never, "pr_a");
    expect(r).toMatchObject({ ok: true, ready: false });
  });
});

/* ------------------------------------------------------------------------------------------------------------ */
describe("6: editor slips with one right reading are repaired; the rest get a message that fixes them in one step", () => {
  it("intent.covers written as {layers:[...], why} with ONE protected layer: one entry per layer (he r-2f2af82c [17])", async () => {
    const Lay = await import("../modules/visual/layers");
    const { repairAndParse } = await import("../modules/visual/docRepair");
    const doc = {
      width: 1080, height: 1350, background: "#2a1a12",
      layers: [
        { id: "photo", kind: "image", assetId: "c26eb86490c4e17f9b22f79a", box: [0, 0, 1080, 1350], fit: "cover", protected: true },
        { id: "topshade", kind: "gradient", box: [0, 0, 1080, 520], gradient: { type: "linear", angle: 180, stops: [{ color: "rgba(18,24,38,0.82)", at: 0 }, { color: "rgba(18,24,38,0)", at: 100 }] } },
        { id: "headline", kind: "text", text: "הידיים תפוסות.", lang: "he", family: "Frank Ruhl Libre", size: 96, box: [300, 70, 720, 240] },
      ],
      intent: { fullBleed: true, covers: [{ layers: ["topshade", "headline"], why: "הצללה כהה על הסינר והמדף בשליש העליון בלבד, לקריאות הכותרת" }] },
    };
    const r = repairAndParse(doc, Lay.LayerDoc);
    expect(r.ok).toBe(true);
    expect((r as { data: { intent: { covers: unknown[] } } }).data.intent.covers).toEqual([
      { layer: "topshade", product: "photo", why: "הצללה כהה על הסינר והמדף בשליש העליון בלבד, לקריאות הכותרת" },
      { layer: "headline", product: "photo", why: "הצללה כהה על הסינר והמדף בשליש העליון בלבד, לקריאות הכותרת" },
    ]);
  });
  it("it r-2eef12c1 [17]: {layers:[...], reason} is the same declaration (reason = why)", async () => {
    const Lay = await import("../modules/visual/layers");
    const { repairAndParse } = await import("../modules/visual/docRepair");
    const r = repairAndParse({ width: 1080, height: 1350, layers: [{ id: "photo", kind: "image", assetId: "c26eb86490c4e17f9b22f79a", box: [0, 0, 1080, 1350], protected: true }, { id: "footshade", kind: "shape", shape: "rect", box: [0, 1000, 1080, 350], fill: "#000" }], intent: { covers: [{ layers: ["footshade"], reason: "sfumatura leggera sul parquet per leggere offerta e telefono" }] } }, Lay.LayerDoc);
    expect(r.ok).toBe(true);
  });
  it("more than 10 covers: the message says what is enough (one declared layer makes the cover declared; declare the shades)", async () => {
    const Lay = await import("../modules/visual/layers");
    const { repairAndParse, explainIssues } = await import("../modules/visual/docRepair");
    const ids = ["vignette", "topShade", "bottomShade", "ticks", "hand", "datePill", "headline", "price", "oldPrice", "phone", "cta"];
    const r = repairAndParse({ width: 1080, height: 1350, layers: [{ id: "photo", kind: "image", assetId: "c26eb86490c4e17f9b22f79a", box: [0, 0, 1080, 1350], protected: true }, ...ids.map((id) => ({ id, kind: "shape", shape: "rect", box: [0, 0, 10, 10], fill: "#000" }))], intent: { covers: ids.map((id) => ({ layer: id, product: "photo", why: "הכהיה עדינה של הרקע סביב הגלגל" })) } }, Lay.LayerDoc);
    expect(r.ok).toBe(false);
    const msg = explainIssues((r as { issues: never[] }).issues, r.doc);
    expect(msg).toMatch(/at most 10/);
    expect(msg).toMatch(/at least one/);
  });
  it("he r-96ac6879 [10]: a line with box height 0 says it received 0 from its box (not 'nothing') and how to write it", async () => {
    const Lay = await import("../modules/visual/layers");
    const { repairAndParse, explainIssues } = await import("../modules/visual/docRepair");
    const r = repairAndParse({ width: 1080, height: 1350, layers: [{ id: "strike", kind: "shape", shape: "line", box: [492, 1236, 126, 0], stroke: { color: "#E07A5F", width: 4 } }] }, Lay.LayerDoc);
    expect(r.ok).toBe(false);
    const msg = explainIssues((r as { issues: never[] }).issues, r.doc);
    expect(msg).not.toMatch(/received nothing/);
    expect(msg).toMatch(/received 0 \(box\[3\]\)/);
    expect(msg).toMatch(/line is drawn across the middle of its box/);
  });
  it("fix_of with 'set' sent as JSON text (he r-11877e51 [29], it r-ab7d22c9 [33]): read as the object it spells", async () => {
    const { draftStore } = await import("../modules/economy/loopSavings");
    const d = draftStore();
    const id = d.keep("propose_directions", { brief: "b", directions: [{ name: "תיקון מחיר בלבד", concept: {} }] })!;
    const r = d.resolve("propose_directions", { fix_of: id, set: JSON.stringify({ "directions.0.concept.insight": "Friday morning gets swallowed by errands" }) });
    expect("error" in r).toBe(false);
    expect((r as { input: { directions: { concept: { insight: string } }[] } }).input.directions[0].concept.insight).toBe("Friday morning gets swallowed by errands");
  });
});

beforeAll(() => undefined);
