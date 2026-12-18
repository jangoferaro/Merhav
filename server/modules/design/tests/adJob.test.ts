/**
 * 7D.4 part 6: an owner's photo to an ad, through the designer's real tool wiring, with a scripted critic
 * (no model, no money): the brief keeps unknowns, the photo is read before the method, a paid method needs a
 * reason, pieces and directions belong to the job, the critic answers as an ad with the measured similarity
 * to earlier work, spend is split by phase, and the owner's reasons become separate learnings.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
const judgePrompts: string[] = [];
const teamC = (name: string, idea: string, composition: string, insight: string, promise: string, seen: string) => ({
  name, idea, composition, typography: ({ "Price tag": "a heavy grotesque price numeral", Queue: "small italic serif caption", "Flour hands": "handwritten marker words" } as Record<string, string>)[name], color: ({ "Price tag": "supermarket red and white", Queue: "cold blue dawn and black", "Flour hands": "flour white and warm skin" } as Record<string, string>)[name], materiality: "paper", imagery: "the owner's photo", emotion: "trust", pros: "honest", cons: "quiet", cost: "free",
  concept: { insight, need: "to know the bread is real", promise, seen, copyRole: "one short line names the promise", execution: "the owner's photo set in code", costEstimate: "free" }, reference: null,
});
const TEAM = [
  teamC("Price tag", "the loaf with a large price tag", "loaf centre, price bottom right", "people compare bread by price", "a fair price for real sourdough", "the loaf and a big price"),
  teamC("Queue", "a queue of neighbours outside at dawn", "a row of silhouettes along the bottom", "a queue proves the bread is good", "come early, it sells out", "silhouettes queueing in the blue dawn"),
  teamC("Flour hands", "the baker's floured hands holding the loaf", "hands fill the frame, loaf at the centre", "hands show work done by a person", "made by hand every night", "two floured hands around the crust"),
];
const imagesSeen: Record<string, number[]> = { design_critic_blind: [], design_critic_judge: [] };
vi.mock("../../../llm", async (orig) => {
  const real = (await orig()) as object;
  return {
    ...real,
    generateStructured: vi.fn(async (o: { feature: string; prompt: string; workspaceId: string; images?: unknown[] }) => {
      imagesSeen[o.feature]?.push(o.images?.length ?? 0);
      const B = await import("../../economy/budget");
      const r = B.reserve({ ws: o.workspaceId, kind: "llm", what: o.feature, estUsd: 0.01 });
      if (r.ok) B.settle(r.id, 0.005);
      // 7D.5-D: the concept step of a new ad (Alon and Adi in one call): three concepts, scripted.
      if (o.feature === "design_concepts") return { concepts: TEAM };
      if (o.feature === "design_critic_blind")
        return { businessGuess: "a bakery", offerSeen: "a loaf", audienceGuess: "neighbours", messageRead: "fresh bread", attention: "the loaf", actionAsked: "none", feeling: "warm", unclear: [], subject: "bread", readingOrder: ["loaf", "headline"], textRead: ["לחם"], composition: "loaf low left", color: "dark warm", typography: "serif", mood: "warm", firstImpression: "a dark warm bread poster", problemsSeen: [] };
      judgePrompts.push(o.prompt);
      return {
        dimensions: [{ dimension: "composition", score: 4, evidence: "the loaf low left balances the word top right", fix: "" }],
        intentGap: "none",
        topFixes: ["let the crust catch more light"],
        verdict: "fix_first",
        ad: { idea: "bread as the morning's first light", reaction: "hunger", desirable: "yes, the crust", professional: "mostly", brandFit: "fits the warm palette", tooSimilar: "no", publishable: false, oneChange: "more light on the crust" },
      };
    }),
  };
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "adjob-"));
process.env.DATA_DIR = tmp;
const { db, openDb, setDb } = await import("../../../db");
const { ENV } = await import("../../../env");
ENV.dataDir = tmp;
const { buildTools } = await import("../../tools");
const { saveUpload, getMedia } = await import("../../studio");
const { ownerProductionTools } = await import("../../studio/productionTools");
const J = await import("../adJob");
const B = await import("../../economy/budget");
const sharp = (await import("sharp")).default;

(ENV as { market?: unknown }).market = null;
const WS = "bake";
beforeAll(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,'מאפייה','he','pro',0,?)").run(WS, JSON.stringify({ services: [{ name: "לחם מחמצת", price: "28 ₪" }] }));
});

type T = { name: string; run: (i: never) => Promise<string> };
const run = async (tools: T[], name: string, input: unknown) => tools.find((t) => t.name === name)!.run(input as never);
const tick = () => new Promise((r) => setTimeout(r, 5));
const spend = (kind: "llm" | "image", usd: number) => {
  const r = B.reserve({ ws: WS, kind, what: "test", estUsd: usd });
  if (r.ok) B.settle(r.id, usd);
};

const dir = (name: string, idea: string, composition: string, typography: string, color: string, materiality: string, imagery: string) => ({ name, idea, composition, typography, color, materiality, imagery, emotion: "warm hunger", pros: "clear and bold", cons: "needs a good crop", cost: "free" });
// 7D.5: in an ad job each direction is a concept (insight, need, promise, seen, copy's role, execution, cost).
const concept = (insight: string, need: string, promise: string, seen: string) => ({ insight, need, promise, seen, copyRole: "one word names the moment; the picture does the rest", execution: "the owner's photo relit locally, set in code", costEstimate: "free" });
const CONCEPTS = [
  concept("Friday morning starts when the bread arrives", "a ritual for the weekend table", "baked fresh on Friday dawn, order ahead", "the loaf glowing like a sunrise over a dark street"),
  concept("people trust a baker who counts every loaf by hand", "to know it is made in small honest batches", "a small batch, written down loaf by loaf", "a notebook page with slices pinned into its rows"),
  concept("the crumb tells you how good bread is before you taste it", "proof of real sourdough, not supermarket bread", "long fermentation you can see in the crumb", "the cut face of the loaf so close it becomes a landscape"),
];
const DIRECTIONS = [
  dir("Dawn", "the loaf as the first light of the morning street", "loaf low left, one word high right, wide dark space", "large condensed serif headline", "deep brown night with amber glow", "matte paper grain", "the owner's photo of the loaf, relit"),
  dir("Ledger", "a baker's handwritten ledger of what came out of the oven", "grid of numbered rows like a notebook page", "handwritten script with small mono numbers", "cream paper, graphite and one red tick", "ruled notebook texture", "cut-out slices pinned into the rows"),
  dir("Crumb", "extreme close crop where the crumb becomes a landscape", "full bleed macro, tiny caption bottom centre", "tiny sans caption only", "golden yellows and shadow", "photographic texture of the crumb itself", "macro crop of the loaf's cut face"),
];

describe("photo to ad, the designer's own job", () => {
  it("runs the whole job with the product's tools, keeps every decision, and splits spend by phase", async () => {
    const tools = buildTools(WS, ["knowledge", "studio", "design"], "designer") as unknown as T[];
    for (const n of ["start_ad_job", "assess_photo", "choose_method", "finish_ad_job"]) expect(tools.map((t) => t.name)).toContain(n);

    // An earlier piece of this business (another subject), for the similarity check.
    const older = await run(tools, "compose_layers", { format: "portrait", subject: "older post", request: "פוסט ישן", rationale: "an earlier piece", doc: { background: "#f3ead8", layers: [{ id: "t", kind: "text", lang: "he", text: "בוקר", family: "Heebo", size: 120, x: 100, y: 200, w: 880, h: 200, fill: "#222" }] } });
    expect(older).toMatch(/Rendered portrait/);

    const png = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: { r: 90, g: 80, b: 70 } } })
      .composite([{ input: Buffer.from('<svg width="1200" height="1500"><ellipse cx="600" cy="800" rx="420" ry="260" fill="#b5651d"/></svg>'), top: 0, left: 0 }])
      .jpeg()
      .toBuffer();
    const photo = saveUpload(WS, "loaf", png.toString("base64"), { from: "owner" });

    const start = await run(tools, "start_ad_job", { request: "תעשי מזה פרסומת", media_id: photo.id, sells: "לחם מחמצת", audience: "שכנים בשכונה", goal: "יותר הזמנות מראש לשישי", stopper: "הקרום הכהה באור חם", desire: "הריח של בוקר שישי", unique: "unknown" });
    expect(start).toMatch(/Job aj_/);
    expect(start).toMatch(/Not known: unique/);
    const job = J.openJob(WS)!;
    expect(job.brief.unknowns).toEqual(["unique"]);
    spend("llm", 0.02); // planning
    await tick();

    expect(await run(tools, "choose_method", { methods: ["original_photo"], reason: "the loaf is good as photographed, relit locally" })).toMatch(/read the photo first/);

    const used = await run(tools, "use_photo", { media_id: photo.id });
    const assetId = used.match(/Asset ([a-f0-9]{24})/)![1];
    const assessed = await run(tools, "assess_photo", { asset_id: assetId, composition: "loaf centred, eye level, too much floor", light: "flat window light from the left", color_texture: "brown crust, grey table", product_quality: "crust looks good, crumb hidden", distractions: "none", commercial_potential: "high if the crust is lit", improvements: "crop tighter, warm the light, darken the background", brand_fit: "warm, fits" });
    expect(assessed).toMatch(/Reading saved/);
    expect(J.getJob(WS, job.id)!.photo!.light).toMatch(/flat window/);

    expect(await run(tools, "choose_method", { methods: ["local_processing"], reason: "the loaf is good as photographed, relit locally" })).toMatch(/choose a direction first/);
    // 7D.5-D: a new ad starts with the concept step: Tamar's own concepts wait for the team (Alon and Adi).
    expect(await run(tools, "propose_directions", { brief: "loaf ad", directions: DIRECTIONS })).toMatch(/a new ad starts with the concept step: ask_concept_team first/);
    const team = await run(tools, "ask_concept_team", { question: "what makes a neighbour order ahead for Friday?" });
    // T9: the result names this business's own team (installed Hebrew team: אלון and עדי), never a fixed text.
    expect(team).toMatch(/Concepts from אלון and עדי saved \((dd_[^)]+)\)/);
    const teamId = team.match(/\((dd_[^)]+)\)/)![1];
    // Concepts on the table are not a choice: the method waits for one to be chosen, or for a written rejection.
    expect(await run(tools, "choose_method", { methods: ["local_processing"], reason: "the loaf is good as photographed, relit locally" })).toMatch(/no concept was chosen yet/);
    expect(await run(tools, "propose_directions", { brief: "loaf ad", directions: DIRECTIONS })).toMatch(/concepts are on the table/);
    expect(await run(tools, "ask_concept_team", { question: "again please" })).toMatch(/Not asked: concepts are on the table/);
    // A rejection is written, not a word: the tool loop checks the schema (30 characters at least) before it runs.
    expect((tools.find((t) => t.name === "reject_concepts") as unknown as { schema: { safeParse: (x: unknown) => { success: boolean } } }).schema.safeParse({ directions_id: teamId, reason: "too short", next: "write_own" }).success).toBe(false);
    const rejected = await run(tools, "reject_concepts", { directions_id: teamId, reason: "the price tag and the queue promise what the owner never said (a fair price, selling out); the hands hide the crust, which is what this photo has", next: "write_own" });
    expect(rejected).toMatch(/Rejected and recorded/);
    expect(J.getJob(WS, job.id)!.directionsId).toBe("");
    // 7D.5: looks without concepts are refused in an ad job; the same idea in another colour is not a new concept.
    expect(await run(tools, "propose_directions", { brief: "loaf ad", directions: DIRECTIONS })).toMatch(/has no concept/);
    const withConcepts = DIRECTIONS.map((d, k) => ({ ...d, concept: CONCEPTS[k] }));
    const recolour = { ...withConcepts[0], name: "Dawn blue", color: "cold blue night with silver light", typography: "thin geometric sans", materiality: "glossy screen", composition: "loaf centred, word bottom", imagery: "the same photo, cooled" };
    expect(await run(tools, "propose_directions", { brief: "loaf ad", directions: [withConcepts[0], recolour, withConcepts[2]] })).toMatch(/"Dawn" and "Dawn blue" are one concept/);
    const proposed = await run(tools, "propose_directions", { brief: "loaf ad", directions: withConcepts });
    const ddId = proposed.match(/\((dd_[^)]+)\)/)![1];
    expect(proposed).toMatch(/shuffled order/);
    expect(J.getJob(WS, job.id)!.directionsId).toBe(ddId);
    const shownDawn = Number(proposed.match(/(\d)\. Dawn:/)![1]);
    expect(await run(tools, "choose_direction", { directions_id: ddId, index: (shownDawn + 1) % 3, name: "Dawn", reason: "the most distinct, and the photo carries it without a paid picture" })).toMatch(/Not recorded: index \d is ".+", not "Dawn" \(that one is index \d\)/);
    await run(tools, "choose_direction", { directions_id: ddId, index: shownDawn, name: "Dawn", reason: "the most distinct, and the photo carries it without a paid picture" });
    // The concept step is kept in the job: who offered, the written rejection, Tamar's own, the choice and why.
    expect(J.getJob(WS, job.id)!.concepts.map((c) => `${c.source}:${c.outcome}`)).toEqual(["team:offered", "team:rejected", "designer:offered", "designer:chosen"]);
    expect(J.getJob(WS, job.id)!.concepts[1].reason).toMatch(/hide the crust/);
    expect(J.getJob(WS, job.id)!.concepts[3]).toMatchObject({ name: "Dawn", reason: expect.stringContaining("most distinct") });

    // A paid method needs an artistic reason and why the free tools are not enough.
    expect(await run(tools, "choose_method", { methods: ["ai_environment", "background_removal"], reason: "a new dawn street behind the real loaf" })).toMatch(/paid method needs an artistic reason/);
    // 7D.5: no SAM files here, so the cut-out works only in part: the method waits until alternatives are weighed.
    const choice = { methods: ["local_processing", "background_removal", "creative_typography"], reason: "the loaf is good as photographed: relight it, cut it out, set it on a dark field with one word" };
    expect(await run(tools, "choose_method", choice)).toMatch(/cut_out works only in part here .*Weigh at least two professional alternatives/);
    const method = await run(tools, "choose_method", {
      ...choice,
      alternatives: [
        { option: "creative crop", verdict: "keeps the table clutter at the edge: weaker than a clean field" },
        { option: "shape cut-out (ellipse)", verdict: "the loaf is nearly oval: a soft ellipse holds, used here" },
      ],
    });
    expect(method).toMatch(/All free/);
    spend("llm", 0.03); // creative
    await tick();

    const made = await run(tools, "compose_layers", {
      format: "portrait", subject: "loaf dawn", request: "תעשי מזה פרסומת", rationale: "the loaf as first light",
      doc: { background: "#1c120c", layers: [{ id: "loaf", kind: "image", assetId, x: 0, y: 300, w: 1080, h: 1050, fit: "cover", protected: true }, { id: "w", kind: "text", lang: "he", text: "שישי.", family: "Heebo", size: 150, x: 500, y: 80, w: 520, h: 200, fill: "#f3d9a4" }] },
    });
    expect(made, made).toMatch(/Rendered portrait/);
    const pieceId = made.match(/piece (pr_[0-9a-f-]+)/)![1];
    const mediaId = made.match(/picture ([0-9a-f-]{36})/)![1];
    expect(J.getJob(WS, job.id)!.pieces).toEqual([pieceId]);
    await tick();

    const crit = await run(tools, "critique_design", { media_id: mediaId, subject: "loaf dawn", brief: "loaf ad", rationale: "first light" });
    expect(crit).toMatch(/As an ad:/);
    expect(crit).toMatch(/The one change that would improve it most: more light on the crust/);
    expect(crit).toMatch(/Publishable as it is: no/);
    expect(judgePrompts.at(-1)).toMatch(/Closest earlier piece of this business \(measured, layout and colour\): similarity 0\.\d+/);
    // 7D.5 part 8 (proof 7): the blind viewer sees the ad only; the professional critic gets the owner's raw photo,
    // the verified facts and the real contact channels.
    // 7D.7: the ad twice, full size and at phone-feed size (still only the ad, never the raw photo).
    expect(imagesSeen.design_critic_blind.at(-1)).toBe(2);
    expect(imagesSeen.design_critic_judge.at(-1)).toBe(2);
    expect(judgePrompts.at(-1)).toMatch(/Picture 2 is the owner's original photo \(the raw material\)/);
    expect(judgePrompts.at(-1)).toMatch(/verified facts[^]*לחם מחמצת — 28 ₪/);
    expect(judgePrompts.at(-1)).toMatch(/Real contact channels:\n- Instagram DM/);
    await tick();
    spend("llm", 0.004); // fixes
    spend("image", 0.04); // images, whatever the phase
    await tick();

    expect(await run(tools, "finish_ad_job", { piece_id: "nope", summary: "the loaf as dawn" })).toMatch(/was not made in this job/);
    const fin = await run(tools, "finish_ad_job", { piece_id: pieceId, summary: "the loaf as the first light of Friday" });
    // The critic said fix_first: never delivered as ready, only as a draft with what is left.
    expect(fin).toMatch(/Not finished as ready: the critic said fix_first/);
    expect(J.openJob(WS)).not.toBeNull();
    const draft = await run(tools, "finish_ad_job", { piece_id: pieceId, summary: "the loaf as the first light of Friday", left: "more light on the crust" });
    expect(draft).toMatch(/delivered as NOT READY/);
    expect(draft).toMatch(/file 1080x1350 checked/);
    expect(J.getJob(WS, job.id)!.selected).toBe(pieceId);
    expect(J.getJob(WS, job.id)!.selection).toMatchObject({ ready: false, why: expect.stringContaining("left: more light on the crust") });
    const c = J.jobCost(WS, job.id)!;
    expect(c.by.planning).toBeCloseTo(0.025, 6); // with the team's one call ($0.005 here)
    expect(c.by.creative).toBeCloseTo(0.03, 6);
    expect(c.by.critique).toBeCloseTo(0.01, 6); // two critic calls of $0.005
    expect(c.by.fixes).toBeCloseTo(0.004, 6);
    expect(c.by.images).toBeCloseTo(0.04, 6);
    expect(J.getJob(WS, job.id)!.status).toBe("not_ready");
    expect(J.openJob(WS)).toBeNull();
  }, 90_000);

  it("keeps the owner's reasons apart: taste, brand, a quality fault to verify, unsure", async () => {
    const owner = ownerProductionTools(WS) as unknown as T[];
    const job = db().prepare("SELECT id, pieces FROM ad_jobs WHERE workspace_id = ?").get(WS) as { id: string; pieces: string };
    const pieceId = (JSON.parse(job.pieces) as string[])[0];
    const fix = await run(owner, "decide_piece", { id: pieceId, decision: "fix", reason: "אני לא אוהב שחור, תעשי חם יותר", kind: "taste" });
    expect(fix).toMatch(/Change asked/);
    expect(fix).toMatch(/the owner's taste/);
    expect(J.getJob(WS, job.id)!.status).toBe("fix_asked");

    const rows = () => db().prepare("SELECT layer, statement FROM design_learnings WHERE workspace_id = ? ORDER BY created_at, rowid").all(WS) as { layer: string; statement: string }[];
    expect(rows().at(-1)).toEqual({ layer: "owner_pref", statement: expect.stringContaining("תעשי חם יותר") });

    J.recordDecision(WS, { productionId: pieceId, decision: "reject", reason: "the price text is unreadable on the crust", kind: "quality" });
    const q = rows().at(-1)!;
    expect(q.layer).toBe("hypothesis");
    expect(q.statement).toMatch(/to verify across businesses before it is a rule/);
    expect(db().prepare("SELECT count(*) AS n FROM design_learnings WHERE workspace_id IS NULL").get()).toEqual({ n: 0 });

    const ctx = J.contextForJob(WS);
    expect(ctx).toMatch(/reject \(quality\): the price text is unreadable/);
    expect(ctx).toMatch(/fix \(taste\)/);
  });

  it("plans an AI edit at its real cost (input picture included), above a new picture's, and waits for the owner", async () => {
    const tools = buildTools(WS, ["knowledge", "studio", "design"], "designer") as unknown as T[];
    const A = await import("../../visual/assets");
    const src = await A.putAsset(WS, await sharp({ create: { width: 1024, height: 1280, channels: 3, background: "#654" } }).png().toBuffer(), { origin: "upload", parents: [] });
    const planned = await run(tools, "plan_ai_edit", { purpose: "clear the table around the loaf", spec: { kind: "remove_element", sourceId: src.id, box: { x: 100, y: 100, w: 200, h: 200 }, instruction: "remove the crumbs", quality: "medium" } });
    expect(planned).toMatch(/awaiting the owner's approval/);
    const editUsd = Number(planned.match(/Up to \$([\d.]+)/)![1]);
    const P = await import("../../visual/provider");
    const gen = P.estimate({ quality: "medium", size: P.customSize(1024, 1280) as string, model: P.imageModel() });
    expect(editUsd).toBeGreaterThan(gen.usd);
    const id = planned.match(/Spend request ([a-f0-9]{16})/)![1];
    expect(await run(tools, "edit_ai_image", { request_id: id, spec: { kind: "remove_element", sourceId: src.id, box: { x: 100, y: 100, w: 200, h: 200 }, instruction: "remove the crumbs", quality: "medium" } })).toMatch(/Not edited: spend request is awaiting_approval/);
  }, 60_000);

  it("keeps the owner's photo from a message so the team can use it by id", async () => {
    const { keepOwnerPhotos } = await import("../../agents");
    const jpg = (await sharp({ create: { width: 40, height: 40, channels: 3, background: "#c00" } }).jpeg().toBuffer()).toString("base64");
    const note = await keepOwnerPhotos(WS, [{ mime: "image/jpeg", base64: jpg }, { mime: "image/jpeg", base64: "bm90IGFuIGltYWdl" }]);
    const id = note.match(/media:([0-9a-f-]{36})/)![1];
    expect(note).toMatch(/The owner's photo is saved/);
    expect(JSON.parse(getMedia(WS, id)!.meta)).toEqual({ from: "owner" });
  });
});

describe("the owner approves a paid picture from the chat", () => {
  it("lists the designer's waiting request and approves it only through the owner's tool", async () => {
    const $ = await import("../../visual/spend");
    const r = $.requestSpend(WS, "generate", 0.05, "food: a dawn street for the loaf");
    expect(r.status).toBe("awaiting_approval");
    const owner = ownerProductionTools(WS) as unknown as T[];
    expect(await run(owner, "picture_spend", { action: "list" })).toMatch(new RegExp(`${r.id}: AI picture, up to \\$0.05`));
    expect(await run(owner, "picture_spend", { action: "approve", id: r.id })).toMatch(/Approved/);
    expect($.requests(WS).find((x) => x.id === r.id)!.status).toBe("approved");
    expect(await run(owner, "picture_spend", { action: "approve", id: r.id })).toMatch(/Not changed: request is approved/);
    // The designer has no such tool.
    expect((buildTools(WS, ["knowledge", "studio", "design"], "designer") as unknown as T[]).map((t) => t.name)).not.toContain("picture_spend");
  });
});
