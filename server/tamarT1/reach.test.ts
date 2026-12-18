/**
 * Tamar track T1: what reaches the designer (Tamar) and what does not. Two kinds of pins:
 *  - code facts, read from the product code itself (fast, no model, no render);
 *  - captured facts, read from docs/agents-audit/tamar/T1/requests/matrix.json, written by scripts/tamar/capture.mts
 *    with a scripted model (wiring only, no judgement). When the product changes on purpose, re-run the capture and
 *    update the pins here and in docs/agents-audit/tamar/T1/REQUESTS.md together.
 * Nothing here proves quality. A fake model only proves wiring.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tamar-t1-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../db");
const ROOT = path.resolve(import.meta.dirname, "../..");
const src = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8");

const WS = "t1_clay";
beforeAll(async () => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,'סטודיו לדוגמה','he','business',0,?)").run(WS, JSON.stringify({ services: [{ name: "סדנה זוגית", price: "380 ₪" }] }));
  const { installTeam } = await import("../modules/team");
  installTeam(WS);
});

describe("code facts: what the designer can receive", () => {
  it("the role: Tamar, chief designer, Hebrew catalog entry with instructions and rules", async () => {
    const { TEAM_HE } = await import("../../shared/team/he");
    const d = TEAM_HE.members.find((m) => m.key === "designer")!;
    expect(d.person).toBe("תמר");
    expect(d.roleShort).toBe("מעצבת ראשית");
    expect(d.instructions!.length).toBeGreaterThan(1000);
    // The reduced path caps the instructions at 3000 characters: today nothing is cut.
    expect(d.instructions!.length).toBeLessThan(3000);
  });

  it("reduced path: Tamar's system has her instructions and rules, but no school, no references, no doctrine, no shared team rules", async () => {
    const { designerSystem } = await import("../modules/design/pipeline");
    const { TEAM_HE } = await import("../../shared/team/he");
    const { domains } = await import("../modules/design/school");
    const sys = designerSystem(WS);
    const d = TEAM_HE.members.find((m) => m.key === "designer")!;
    // A new business installs the catalog's latest designer method (T16: v3), not the team file's original text.
    const { catalogContent, latestVersion } = await import("../upgrades/catalog");
    expect(sys).toContain(catalogContent("designer", "he", latestVersion("designer"))!.instructions!.slice(0, 80));
    expect(sys).toContain(d.rules!.slice(0, 40));
    expect(sys).not.toContain(TEAM_HE.sharedRules.split("\n")[0].slice(0, 40));
    expect(sys).not.toContain(d.description!);
    for (const dom of domains()) expect(sys).not.toContain(dom.principles[0].rule.slice(0, 50));
    expect(sys).not.toMatch(/Design school|References \(/);
  });

  it("stages: the fix stage has no retrieval tool; the make stage keeps it", async () => {
    const { STAGE_TOOLS } = await import("../modules/design/adStages");
    expect(STAGE_TOOLS.make).toContain("recall_design_knowledge");
    for (const t of ["recall_design_knowledge", "design_toolbox", "visual_catalog", "use_photo"]) expect(STAGE_TOOLS.fix).not.toContain(t);
  });

  it("doctrine: the turn layer (K1) maps no situation to the designer; the studio layer (K2) is called only in the reduced path, the concept call and the critic", async () => {
    const { ROLE_SITUATION } = await import("../guidance/situations");
    expect(ROLE_SITUATION.designer).toBeUndefined();
    const callers = ["server/modules/design/pipeline.ts", "server/modules/design/concepts.ts", "server/modules/design/blindCritic.ts"];
    for (const f of callers) expect(src(f)).toMatch(/studioAdvice\(/);
    for (const f of ["server/modules/design/tools.ts", "server/modules/design/adTools.ts", "server/modules/design/visualTools.ts", "server/modules/agents.ts", "server/modules/design/adStages.ts"]) expect(src(f)).not.toMatch(/studioAdvice\(/);
  });

  it("the handbook (M/D/H/T/C/S cards, incl. M042) is in the repo but no design module reads it", async () => {
    const methods = JSON.parse(src("server/modules/studio/refs/lab/methods.json")) as { id: string; example: string }[];
    const m042 = methods.find((m) => m.id === "M042")!;
    expect(m042.example).toContain("טביעת אצבע");
    const designDir = path.join(ROOT, "server/modules/design");
    for (const f of fs.readdirSync(designDir).filter((x) => x.endsWith(".ts"))) expect(src(`server/modules/design/${f}`)).not.toMatch(/studio\/lab|refs\/lab|from "\.\.\/studio\/brief"/);
    expect(src("server/modules/studio/brief.ts")).toMatch(/from "\.\/lab"/);
  });

  it("retrieval: nothing in the school or the reference library answers a fingerprint-on-a-mug query in Hebrew", async () => {
    const { recallSchool } = await import("../modules/design/school");
    const { recallRefs } = await import("../modules/design/library");
    expect(recallSchool("טביעת אצבע על ספל", 6, "he")).toEqual([]);
    expect(recallRefs("טביעת אצבע על ספל", 3)).toEqual([]);
  });

  it("vision: the reduced path shows Tamar the photo through the concept team's photo function (CONCEPT_PHOTO=0 would blind her too)", async () => {
    const p = src("server/modules/design/pipeline.ts");
    // T2: the pipeline now asks designerPhoto (server/profession/design/advise.ts), which with TAMAR_GUIDANCE off (or
    // CONCEPT_PHOTO not 0) returns exactly photoForTeam's answer; only in apply does it ignore CONCEPT_PHOTO=0.
    expect(p).toMatch(/const photo = mediaId \? await designerPhoto\(ws, mediaId\)/);
    expect(p).toMatch(/const pic = picId \? await \(o\.tamar \? designerPhoto\(ws, picId\) : photoForTeam\(ws, picId\)\)/);
    expect(src("server/profession/design/advise.ts")).toMatch(/if \(tamarMode\(ws\) !== "apply" \|\| process\.env\.CONCEPT_PHOTO !== "0"\) return photoForTeam\(ws, mediaId\)/);
    const { photoForTeam, PHOTO_SIDE } = await import("../modules/design/concepts");
    expect(PHOTO_SIDE).toBe(768);
    const was = process.env.CONCEPT_PHOTO;
    process.env.CONCEPT_PHOTO = "0";
    try {
      expect(await photoForTeam(WS, "anything")).toBeNull();
    } finally {
      if (was === undefined) delete process.env.CONCEPT_PHOTO;
      else process.env.CONCEPT_PHOTO = was;
    }
  });

  it("reference pictures: none are stored, so every reference reaches the concept team as text only", async () => {
    expect(fs.existsSync(path.join(ROOT, "server/modules/design/refs/visuals"))).toBe(false);
  });

  it("peers (T1 finding, fixed by T5): the installed marketing head routes designed stills to the designer; decide_piece names delegate_task, not ask_teammate (which the CEO does not have)", async () => {
    const { TEAM_HE } = await import("../../shared/team/he");
    const cmo = TEAM_HE.members.find((m) => m.key === "cmo")!;
    // Version 1 (history) still has the old routing; the catalog's newest version, which installs, does not.
    expect(cmo.instructions).toContain("רק קריאייטיב וסטודיו יוצר אותם");
    const { catalogContent, latestVersion } = await import("../upgrades/catalog");
    const now = catalogContent("cmo", "he", latestVersion("cmo"))!.instructions;
    expect(now).not.toContain("רק קריאייטיב וסטודיו יוצר אותם");
    expect(now).toContain("עוברים למעצבת הראשית");
    const { PEER_KINDS } = await import("../modules/agents");
    expect(PEER_KINDS.has("ceo")).toBe(false);
    expect(src("server/modules/studio/productionTools.ts")).not.toContain("Now pass the change to the designer (ask_teammate)");
    expect(src("server/modules/studio/productionTools.ts")).toContain("Now hand the change on ${await handoffRoute(ws, row.agent_id)}");
  });
});

type Found = Record<string, { where: string[]; hits: number }>;
type Row = { n: number; who: string; kind: string; stage: string; images: number[]; found: Found };
const matrixFile = path.join(ROOT, "docs/agents-audit/tamar/T1/requests/matrix.json");
const M = fs.existsSync(matrixFile) ? (JSON.parse(fs.readFileSync(matrixFile, "utf8")) as { scenarios: Record<string, Row[]> }) : null;

describe.skipIf(!M)("captured facts (scripts/tamar/capture.mts, scripted model)", () => {
  const rows = (s: string) => M!.scenarios[s];
  const tamar = (s: string) => rows(s).filter((r) => r.who === "designer");

  it("chat: the school reaches Tamar only after she calls recall_design_knowledge, and is gone after the restart into make and fix", () => {
    const t = tamar("chat-owner-direct");
    expect(t[0].found.school).toBeUndefined();
    expect(t.some((r) => r.stage.startsWith("open") && r.found.school)).toBe(true);
    for (const r of t.filter((x) => /^(make|fix)/.test(x.stage))) expect(r.found.school).toBeUndefined();
  });

  it("chat: the first request of the fix stage carries only the owner's photo (not her render) and the job card, not the critic's full answer", () => {
    const first = tamar("chat-owner-direct").find((r) => r.stage.startsWith("fix"))!;
    expect(first.images.length).toBe(1);
    expect(first.found.jobCard).toBeDefined();
    expect(first.found.critique).toBeUndefined();
  });

  it("chat with PROFESSIONAL_GUIDANCE=apply: Tamar's own requests get no doctrine; the concept call (Alon + Adi) does", () => {
    for (const r of tamar("chat-guidance-apply")) for (const k of ["guidance.K1", "guidance.K2", "nineQuestions"]) expect(r.found[k]).toBeUndefined();
    const concepts = rows("chat-guidance-apply").find((r) => r.kind === "concepts")!;
    expect(concepts.found.nineQuestions).toBeDefined();
  });

  it("reduced path: no school and no references reach Tamar; references reach only the concept call", () => {
    for (const r of tamar("pipeline-off")) {
      expect(r.found.school).toBeUndefined();
      expect(r.found["refs.library"]).toBeUndefined();
    }
    expect(rows("pipeline-off").find((r) => r.kind === "concepts")!.found["refs.library"]).toBeDefined();
  });

  it("reduced path with guidance on: the produce call carries the doctrine and the nine questions", () => {
    const produce = tamar("pipeline-guidance-apply").find((r) => r.kind === "produce")!;
    expect(produce.found.nineQuestions).toBeDefined();
    expect(produce.found["guidance.K2"]).toBeDefined();
  });

  it("economy settings (CONCEPT_PHOTO=0): Tamar sees no picture in plan, produce or fix", () => {
    for (const r of tamar("pipeline-economy")) expect(r.images.length).toBe(0);
  });

  it("budget: at a $0.60 cap the fix is not paid; at $0.45 the job stops before Tamar produces", () => {
    expect(rows("pipeline-cap-060").map((r) => r.kind)).not.toContain("fix");
    expect(rows("pipeline-cap-045").map((r) => r.kind)).not.toContain("produce");
  });
});
