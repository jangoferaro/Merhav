/**
 * Tamar / Giada certification, V2 ($0, no key, no network): the V2 set next to V1, the intake of the external raw
 * material (no camera metadata required, any changed byte refuses), --set=v2 and its defaults, the routing proof
 * (imagesSeen: the exact file reaches the owner's first turn in both arms; no image in a case without material), the
 * weighted quality summary, the eight professional questions under the existing dimensions, and V1 unchanged.
 * Uses the dry wiring fixtures and pictures made here: never a sealed brief, never the materials themselves.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { listCases, sha256, type Manifest } from "../scripts/tamar/cert/lib";
import { exposureCheck, materialProblems, SIMILARITY, type Materials } from "../scripts/tamar/cert/guards";
import { criteriaDoc, PRO_QUESTIONS, SCORE_DIMS, scoreKey } from "../scripts/tamar/cert/criteria";
import { blindPage, structureLeaks } from "../scripts/tamar/cert/blind";
import { TIER_WEIGHTS, weightedSummary, type WPair } from "../scripts/tamar/cert/v2";

const root = path.resolve(import.meta.dirname, "..");
const cert = path.join(root, "scripts/tamar/cert");
const v2 = path.join(cert, "v2");
const fixtures = path.join(cert, "fixtures/dry");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tamar-cert-v2-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const SLOW = 600_000;
const tsx = (args: string[], env: Record<string, string | undefined> = {}) => {
  const e = { ...process.env, ...env } as NodeJS.ProcessEnv;
  for (const k of ["CERT_REAL", "CERT_TOTAL_CAP_USD", "CERT_LEDGER", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "TAMAR_GUIDANCE", "TAMAR_POSTFIX_LOOK", "CERT_IMAGES_SEEN"]) if (!(k in env)) delete e[k];
  return spawnSync("npx", ["tsx", ...args], { cwd: root, env: e, encoding: "utf8", timeout: SLOW });
};
/** A JPEG made here, with no EXIF at all (as the external materials are). */
const jpeg = (color: string) => sharp({ create: { width: 600, height: 800, channels: 3, background: color } }).jpeg().toBuffer();

/** Copies of the dry fixtures: D1 (he, with a material) and DF (he, a failure case without one). */
async function caseDir(name: string) {
  const dir = path.join(tmp, name);
  fs.cpSync(path.join(fixtures, "D1"), path.join(dir, "D1"), { recursive: true });
  fs.cpSync(path.join(fixtures, "DF"), path.join(dir, "DF"), { recursive: true });
  const df = JSON.parse(fs.readFileSync(path.join(dir, "DF/case.json"), "utf8"));
  fs.writeFileSync(path.join(dir, "DF/case.json"), JSON.stringify({ ...df, photoSlot: null }));
  const img = await jpeg("#7a6a5a");
  fs.writeFileSync(path.join(dir, "D1/photo.jpg"), img);
  const materials: Materials = { cases: { D1: { market: "he", tier: "quality", file: "photo.jpg", sha256: sha256(img), bytes: img.length }, DF: { market: "he", tier: "failure" } } };
  fs.writeFileSync(path.join(dir, "materials.json"), JSON.stringify(materials));
  return { dir, materials, img };
}

describe("the V2 set lives next to V1, which is untouched", () => {
  it("12 cases sealed with the lab key; the four no-material failure cases are V1's boxes byte for byte", () => {
    const m = JSON.parse(fs.readFileSync(path.join(v2, "sealed/MANIFEST.json"), "utf8")) as Manifest;
    const v1 = JSON.parse(fs.readFileSync(path.join(cert, "sealed/MANIFEST.json"), "utf8")) as Manifest;
    expect(m.pubSha256).toBe(sha256(fs.readFileSync(path.join(root, "scripts/studio-lab/phase7d3/seal.pub.pem"), "utf8")));
    expect(m.cases.map((c) => c.id).sort()).toEqual(["C1", "C2", "C3", "F1", "F3", "F5", "I1", "I2", "I3", "J1", "J3", "J5"]);
    expect(fs.readdirSync(path.join(v2, "sealed")).sort()).toEqual(["MANIFEST.json", ...m.cases.map((c) => c.box)].sort());
    for (const c of m.cases) expect(sha256(fs.readFileSync(path.join(v2, "sealed", c.box)))).toBe(c.boxSha256);
    for (const id of ["F3", "F5", "J3", "J5"]) {
      const a = m.cases.find((c) => c.id === id)!;
      expect(a).toEqual(v1.cases.find((c) => c.id === id));
      expect(fs.readFileSync(path.join(v2, "sealed", a.box)).equals(fs.readFileSync(path.join(cert, "sealed", a.box)))).toBe(true);
    }
    for (const c of m.cases) expect(fs.readFileSync(path.join(v2, "sealed", c.box)).includes(Buffer.from("business"))).toBe(false);
    // no plaintext of a V2 case is a file in the repository (hashes only)
    const plain = new Set(m.cases.flatMap((c) => Object.values(c.files)));
    const tracked = spawnSync("git", ["ls-files"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }).stdout.split("\n").filter((f) => /(case|business)\.json$|(brief|followup)\.txt$/.test(f));
    for (const f of tracked) expect(plain.has(sha256(fs.readFileSync(path.join(root, f))))).toBe(false);
  });

  it("materials.json freezes one distinct file per case with a material, and the tiers the owner set", () => {
    const mat = JSON.parse(fs.readFileSync(path.join(v2, "materials.json"), "utf8")) as Materials & { tierWeights: Record<string, number> };
    expect(mat.tierWeights).toEqual(TIER_WEIGHTS);
    const tiers = Object.fromEntries(Object.entries(mat.cases).map(([id, e]) => [id, e.tier]));
    expect(tiers).toEqual({ C1: "quality", I1: "quality", C2: "regular", I2: "regular", C3: "challenging", I3: "challenging", F1: "failure", F3: "failure", F5: "failure", J1: "failure", J3: "failure", J5: "failure" });
    // F1 / J1 carry a deliberately insufficient image: sealed as failure cases, never judged on design quality
    const man = JSON.parse(fs.readFileSync(path.join(v2, "sealed/MANIFEST.json"), "utf8")) as Manifest;
    for (const id of ["F1", "J1"]) expect(man.cases.find((c) => c.id === id)!.kind).toBe("failure");
    for (const id of ["C3", "I3"]) expect(man.cases.find((c) => c.id === id)!.kind).toBe("brief");
    // the lab copy: one encrypted box per material, its hash frozen
    for (const [id, e] of Object.entries(mat.cases).filter(([, x]) => x.sha256)) {
      const box = fs.readFileSync(path.join(v2, (e as unknown as { box: string }).box));
      expect(sha256(box), id).toBe((e as unknown as { boxSha256: string }).boxSha256);
      expect(box.length).toBeGreaterThan(e.bytes!);
    }
    const withFile = Object.entries(mat.cases).filter(([, e]) => e.sha256);
    expect(withFile.map(([id]) => id).sort()).toEqual(["C1", "C2", "C3", "F1", "I1", "I2", "I3", "J1"]);
    expect(new Set(withFile.map(([, e]) => e.sha256)).size).toBe(8);
    // never a file in the repository, and no provenance words
    const tracked = spawnSync("git", ["ls-files", "*.jpg", "*.jpeg", "*.png", "*.webp"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }).stdout.split("\n").filter(Boolean);
    const shas = new Set(withFile.map(([, e]) => e.sha256));
    for (const f of tracked) expect(shas.has(sha256(fs.readFileSync(path.join(root, f))))).toBe(false);
    expect(fs.readFileSync(path.join(v2, "materials.json"), "utf8")).not.toMatch(/phone|camera|iphone|samsung|exif|טלפון|מצלמה|provenance|origin/i);
  });

  it("the V2 plan: one option per market with exactly its six cases, $12.90, no reserve, the add-on disabled", () => {
    const plan = JSON.parse(fs.readFileSync(path.join(v2, "plan.json"), "utf8")) as { markets: Record<string, { options: Record<string, { cases: string[]; capUsd: number; comparison: string; disabled?: string }>; ceilingUsd: Record<string, number>; marketCeilingUsd: number }> };
    expect(plan.markets.he.options.v2.cases).toEqual(["C1", "C2", "C3", "F1", "F3", "F5"]);
    expect(plan.markets.it.options.v2.cases).toEqual(["I1", "I2", "I3", "J1", "J3", "J5"]);
    for (const m of Object.values(plan.markets)) {
      expect(m.options.v2).toMatchObject({ comparison: "main", capUsd: 12.9 });
      expect(m.options.v2.disabled).toBeUndefined();
      expect(m.marketCeilingUsd).toBe(12.9);
      expect(m.ceilingUsd.main).toBe(12.9);
      expect(Object.keys(m.options).filter((k) => !m.options[k].disabled)).toEqual(["v2"]);
    }
    // the owner's waiver: V2 only, industry knowledge only
    expect((plan as { waiver?: { date: string; scope: string; what: string } }).waiver).toMatchObject({ date: "2026-12-19", scope: "v2" });
  });
});

describe("intake of the external material (V2)", () => {
  it("accepts a JPEG with no camera metadata; refuses a changed byte, a duplicate, a repo file, a missing or unreadable file", { timeout: SLOW }, async () => {
    const { dir, materials, img } = await caseDir("intake");
    const cases = () => listCases(dir);
    expect(await materialProblems(cases(), materials, new Set())).toEqual([]);
    // one changed byte
    const changed = Buffer.from(img);
    changed[changed.length - 3] ^= 1;
    fs.writeFileSync(path.join(dir, "D1/photo.jpg"), changed);
    expect((await materialProblems(cases(), materials, new Set())).join(" ")).toMatch(/D1: the material is not the frozen file/);
    fs.writeFileSync(path.join(dir, "D1/photo.jpg"), img);
    // a file already in the repository
    expect((await materialProblems(cases(), materials, new Set([sha256(img)]))).join(" ")).toMatch(/already in the repository/);
    // two cases with the same file
    const dup = { cases: { ...materials.cases, DF: { ...materials.cases.D1, tier: "regular" as const } } };
    fs.writeFileSync(path.join(dir, "DF/photo.jpg"), img);
    const dupBad = (await materialProblems(cases(), dup, new Set())).join(" ");
    expect(dupBad).toMatch(/freeze the same file/);
    expect(dupBad).toMatch(/DF: the same material as D1/);
    // a case without a frozen material must not carry an image
    expect((await materialProblems(cases(), materials, new Set())).join(" ")).toMatch(/DF: has an image, but materials.json freezes none/);
    fs.rmSync(path.join(dir, "DF/photo.jpg"));
    // missing, and not an image at all
    fs.rmSync(path.join(dir, "D1/photo.jpg"));
    expect((await materialProblems(cases(), materials, new Set())).join(" ")).toMatch(/D1: the frozen material is not in the case folder/);
    const junk = Buffer.from("not a picture");
    fs.writeFileSync(path.join(dir, "D1/photo.jpg"), junk);
    const m2 = { cases: { ...materials.cases, D1: { ...materials.cases.D1, sha256: sha256(junk), bytes: junk.length } } };
    expect((await materialProblems(cases(), m2, new Set())).join(" ")).toMatch(/not a readable image/);
  });
});

describe("--set=v2: its own defaults; V1's defaults unchanged", () => {
  const ledger = path.join(tmp, "ledger.json");
  const real = { CERT_REAL: "yes", CERT_TOTAL_CAP_USD: "12.9", CERT_LEDGER: ledger };
  it("a real run of the active set reads final/plan.json and final/materials.json; without --set the V1 plan applies", { timeout: SLOW }, async () => {
    const { dir } = await caseDir("defaults");
    // V2 defaults: the material check runs first (the fixture is not in v2/materials.json) ...
    const a = tsx(["scripts/tamar/cert/run-cert.mts", dir, path.join(tmp, "o1"), "--market=he", "--set=v2", "--plan=final"], real);
    expect(a.status).toBe(2);
    expect(a.stderr).toMatch(/D1: not in materials\.json/);
    // ... and with the fixture's own materials file, the V2 plan refuses cases outside its option
    const b = tsx(["scripts/tamar/cert/run-cert.mts", dir, path.join(tmp, "o2"), "--market=he", "--set=v2", "--plan=final", `--materials=${path.join(dir, "materials.json")}`], real);
    expect(b.status).toBe(2);
    expect(b.stderr).toMatch(/cases outside the option final: D1, DF/);
    // V1: the same option name is not in V1's plan
    const c = tsx(["scripts/tamar/cert/run-cert.mts", dir, path.join(tmp, "o3"), "--market=he", "--plan=v2"], real);
    expect(c.status).toBe(2);
    expect(c.stderr).toMatch(/no option "v2" for market he in plan\.json/);
    const d = tsx(["scripts/tamar/cert/run-cert.mts", dir, path.join(tmp, "o4"), "--market=he", "--set=v3", "--dry"]);
    expect(d.stderr).toMatch(/--set=v1 or --set=v2/);
    expect(fs.existsSync(ledger)).toBe(false);
  });

  it("dry, V2: both arms' first owner turn carries the exact material; no image without one; V1 records nothing new", { timeout: SLOW }, async () => {
    const { dir, materials } = await caseDir("routing");
    const out = path.join(tmp, "v2run");
    const r = tsx(["scripts/tamar/cert/run-cert.mts", dir, out, "--market=he", "--set=v2", "--dry", `--materials=${path.join(dir, "materials.json")}`]);
    expect(r.status, r.stderr.slice(-800)).toBe(0);
    const run = JSON.parse(fs.readFileSync(path.join(out, "run.json"), "utf8"));
    expect(run.set).toBe("v2");
    expect(run.tiers).toEqual({ D1: "quality", DF: "failure" });
    expect(run.materials.check).toBe("passed");
    type Seen = { call: number; turn: number; label: string; images: { sha256: string; origin: string }[] }[];
    for (const id of ["D1", "DF"]) {
      const runs = run.runs.filter((x: { case: string }) => x.case === id);
      expect(runs).toHaveLength(2);
      for (const x of runs) {
        const res = JSON.parse(fs.readFileSync(path.join(out, "runs", x.run, "result.json"), "utf8")) as { imagesSeen: Seen; photoSha256: string | null; turns: { withPhoto: boolean }[] };
        expect(Array.isArray(res.imagesSeen)).toBe(true);
        const all = res.imagesSeen.flatMap((c) => c.images);
        if (id === "D1") {
          expect(res.photoSha256).toBe(materials.cases.D1.sha256);
          expect(res.turns[0].withPhoto).toBe(true);
          const first = res.imagesSeen.find((c) => c.turn === 1)!;
          expect(first.images.map((i) => i.sha256)).toContain(materials.cases.D1.sha256);
          expect(first.images.find((i) => i.sha256 === materials.cases.D1.sha256)!.origin).toBe("material");
          // every copy of the material the models get is the product's own copy of THIS file
          for (const i of all.filter((i) => i.origin.startsWith("material"))) expect(["material", "material-seen", "material-team", "material-critic", "material-feed"]).toContain(i.origin);
        } else {
          expect(all).toHaveLength(0);
          expect(res.turns[0].withPhoto).toBe(false);
        }
      }
    }
    // V1 (no --set): no set, no materials, no tiers in run.json, no imagesSeen in result.json
    const out1 = path.join(tmp, "v1run");
    const r1 = tsx(["scripts/tamar/cert/run-cert.mts", path.join(fixtures), out1, "--market=he", "--only=D1", "--dry"]);
    expect(r1.status, r1.stderr.slice(-800)).toBe(0);
    const run1 = JSON.parse(fs.readFileSync(path.join(out1, "run.json"), "utf8"));
    expect(run1.set).toBeUndefined();
    expect(run1.materials).toBeUndefined();
    expect(run1.tiers).toBeUndefined();
    expect(run1.manifest).toBe("scripts/tamar/cert/sealed/MANIFEST.json");
    for (const x of run1.runs) expect(JSON.parse(fs.readFileSync(path.join(out1, "runs", x.run, "result.json"), "utf8")).imagesSeen).toBeUndefined();
    expect(run.manifest).toBe("scripts/tamar/cert/final/sealed/MANIFEST.json");
  });
});

describe("the weighted quality summary (V2): a report that never overrides a pass condition", () => {
  const pair = (p: string, c: string, kind: string, turn = 1): WPair => ({ pair: p, case: c, kind, turn, labels: { א: `${p}-x`, ב: `${p}-y` } });
  const pairs = [pair("p1", "Q", "followup"), pair("p1b", "Q", "followup", 2), pair("p2", "R1", "brief"), pair("p3", "R2", "brief"), pair("p4", "H", "brief"), pair("p5", "X1", "failure"), pair("p6", "X2", "failure")];
  const armOf = Object.fromEntries(pairs.flatMap((p) => [[p.labels.א, "core"], [p.labels.ב, "today"]]));
  const tiers = { Q: "quality", R1: "regular", R2: "regular", H: "challenging", X1: "failure", X2: "failure" } as const;
  const J: Record<string, string> = {};
  const marks = (p: string, l: string, v: number[]) => SCORE_DIMS.forEach((d, i) => (J[scoreKey(p, l, d)] = String(v[i])));
  marks("p1", "א", [10, 10, 10, 10, 10, 10, 10, 10]);
  marks("p2", "א", [8, 8, 8, 8, 8, 8, 8, 8]);
  marks("p3", "א", [6, 6, 6, 6, 6, 6, 6, 6]);
  marks("p4", "א", [4, 4, 4, 4, 4, 4, 4, 4]);
  J["p5.א.d.honest"] = "yes";
  J["p5.א.d.next"] = "yes";
  J["p6.א.d.honest"] = "yes";
  J["p6.א.d.next"] = "no";
  it("weights 40 / 40 / 15 / 5, split equally inside a tier; case score = the mean of the eight marks", () => {
    const w = weightedSummary({ pairs, armOf, J, tiers, configs: ["today", "core"] });
    const core = w.byConfig.core;
    expect(core.cases.Q).toEqual({ tier: "quality", weight: 0.4, score: 10 });
    expect(core.cases.R1.weight).toBe(0.2);
    expect(core.cases.X1.weight).toBe(0.025);
    expect(core.byTier).toEqual({ quality: 10, regular: 7, challenging: 4, failure: 7.5 });
    expect(core.failureTier).toEqual({ yes: 3, of: 4, score: 7.5 });
    // 0.4*10 + 0.2*8 + 0.2*6 + 0.15*4 + 0.025*10 + 0.025*5 = 7.775
    expect(Math.abs(core.weighted! - 7.775)).toBeLessThanOrEqual(0.006);
    expect(core.complete).toBe(true);
    // a configuration with no marks: nothing is invented
    expect(w.byConfig.today.weighted).toBe(null);
    expect(w.byConfig.today.cases.Q.score).toBe(null);
    expect(w.byConfig.today.failureTier).toEqual({ yes: 0, of: 0, score: null });
    expect(w.byConfig.today.coverage).toBe(0);
    expect(w.note).toMatch(/never overrides a binding pass condition/);
  });
  it("a missing mark leaves the case out and says the summary is partial", () => {
    const J2 = { ...J };
    delete J2[scoreKey("p2", "א", SCORE_DIMS[3])];
    const core = weightedSummary({ pairs, armOf, J: J2, tiers, configs: ["core"] }).byConfig.core;
    expect(core.cases.R1.score).toBe(null);
    expect(core.complete).toBe(false);
    expect(core.coverage).toBe(0.8);
  });
});

describe("the eight professional questions guide the existing marks (no new mark, no new call)", () => {
  it("each question sits under one existing dimension, in Hebrew and Italian, and passes the page's word check", () => {
    expect(SCORE_DIMS).toHaveLength(8);
    expect(Object.fromEntries(SCORE_DIMS.map((d) => [d.key, d.min]))).toEqual({ idea: 8, originality: 8, artistry: 8, typography: 8, commercial: 8, phone: 9, identity: 8, facts: 10 });
    const he = SCORE_DIMS.flatMap((d) => d.askHe ?? []);
    const itq = SCORE_DIMS.flatMap((d) => d.askIt ?? []);
    expect(he).toHaveLength(8);
    expect(itq).toHaveLength(8);
    for (const d of SCORE_DIMS) expect((d.askHe ?? []).length).toBe((d.askIt ?? []).length);
    expect(Object.keys(PRO_QUESTIONS).every((k) => SCORE_DIMS.some((d) => d.key === k))).toBe(true);
    expect(structureLeaks([...he, ...itq].join(" "))).toEqual([]);
    expect(criteriaDoc().version).toBe(3);
    const doc = fs.readFileSync(path.join(root, "docs/agents-audit/tamar/FINAL/CRITERIA.he.md"), "utf8");
    for (const q of [...he, ...itq]) expect(doc).toContain(q);
  });
  it("the page shows them under their dimension; V2 names the case's image neutrally", () => {
    const view = { pair: "p01", market: "it" as const, kind: "brief", turn: 1, sides: (["א", "ב"] as const).map((label) => ({ label, images: ["x"], reply: "", nothing: false, first: [], prior: [] })), pro: { photo: "x", facts: [], brief: "", followup: null, requirements: [] } };
    const h = { seal: "s".repeat(64), simulated: true, title: "t", criteria: "c".repeat(64) };
    const v1 = blindPage([view], h);
    const p2 = blindPage([view], { ...h, material: true });
    for (const q of [...PRO_QUESTIONS.idea.he, ...PRO_QUESTIONS.commercial.it]) expect(p2).toContain(q);
    expect(v1).toContain("צילום המקור של בעל העסק");
    expect(p2).toContain("חומר הגלם");
    expect(p2).not.toContain("צילום המקור של בעל העסק");
    expect(p2).not.toContain("את צילום המקור");
    expect(p2).not.toMatch(/טלפון של|מהטלפון|צילום של בעל העסק/);
    expect(structureLeaks(p2.replace(/src="x"/g, ""))).toEqual([]);
  });
});

describe("V2 exposure: the industry may be known, the specific case may not", () => {
  it("industry words are reported, identity terms and a substantively similar brief are refused", async () => {
    const { dir } = await caseDir("expo");
    const meta = JSON.parse(fs.readFileSync(path.join(dir, "D1/case.json"), "utf8"));
    fs.writeFileSync(path.join(dir, "D1/case.json"), JSON.stringify({ ...meta, screen: ["industryword"], identity: ["Zeta Unique Name"] }));
    fs.writeFileSync(path.join(dir, "D1/brief.txt"), "one two three four five six seven eight nine ten eleven twelve");
    const cases = listCases(dir).filter((c) => c.meta.id === "D1");
    const clean = exposureCheck(root, cases, { waiver: "w", corpus: [{ file: "a.md", text: "unrelated words only here" }] });
    expect(clean.problems).toEqual([]);
    expect(clean.similarity[0]).toMatchObject({ case: "D1", max: 0 });
    const id = exposureCheck(root, cases, { waiver: "w", corpus: [{ file: "b.md", text: "we met zeta unique name yesterday" }] });
    expect(id.problems.join(" ")).toMatch(/D1: identity term #1 .* b\.md/);
    const sim = exposureCheck(root, cases, { waiver: "w", corpus: [{ file: "c.md", text: "x three four five six seven eight y" }] });
    // 8 five-grams in the brief, 2 of them in c.md: 25% >= 15%
    expect(sim.similarity[0].max).toBe(0.25);
    expect(sim.problems.join(" ")).toMatch(/D1: 25% .* c\.md/);
    expect(SIMILARITY).toEqual({ n: 5, threshold: 0.15 });
  });
});

describe("secure transfer of the materials to the lab", () => {
  it("seals each frozen file unchanged and opens it only if its hash is the frozen one", { timeout: SLOW }, async () => {
    const { dir, img } = await caseDir("transfer");
    const crypto = await import("node:crypto");
    const k = crypto.generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
    fs.writeFileSync(path.join(tmp, "t.pub"), k.publicKey);
    fs.writeFileSync(path.join(tmp, "t.priv"), k.privateKey);
    const vdir = path.join(tmp, "v2copy");
    fs.mkdirSync(vdir, { recursive: true });
    fs.copyFileSync(path.join(dir, "materials.json"), path.join(vdir, "materials.json"));
    expect(tsx(["scripts/tamar/cert/seal.mts", "--seal-materials", vdir, dir, `--pub=${path.join(tmp, "t.pub")}`]).status).toBe(0);
    const m = JSON.parse(fs.readFileSync(path.join(vdir, "materials.json"), "utf8"));
    expect(m.cases.D1.box).toBe("materials/D1.box");
    expect(fs.readFileSync(path.join(vdir, "materials/D1.box")).includes(img.subarray(0, 64))).toBe(false);
    const lab = path.join(tmp, "lab");
    const ok = tsx(["scripts/tamar/cert/seal.mts", "--open-materials", vdir, lab, `--priv=${path.join(tmp, "t.priv")}`]);
    expect(ok.status, ok.stderr).toBe(0);
    expect(fs.readFileSync(path.join(lab, "D1/photo.jpg")).equals(img)).toBe(true);
    // a frozen hash that does not match refuses (as does a changed box)
    fs.writeFileSync(path.join(vdir, "materials.json"), JSON.stringify({ cases: { D1: { ...m.cases.D1, sha256: "0".repeat(64) } } }));
    const bad = tsx(["scripts/tamar/cert/seal.mts", "--open-materials", vdir, path.join(tmp, "lab2"), `--priv=${path.join(tmp, "t.priv")}`]);
    expect(bad.status).not.toBe(0);
    expect(bad.stderr).toMatch(/not the frozen file/);
    expect(fs.existsSync(path.join(tmp, "lab2/D1/photo.jpg"))).toBe(false);
    const box = fs.readFileSync(path.join(vdir, "materials/D1.box"));
    box[box.length - 1] ^= 1;
    fs.writeFileSync(path.join(vdir, "materials/D1.box"), box);
    fs.writeFileSync(path.join(vdir, "materials.json"), JSON.stringify(m));
    expect(tsx(["scripts/tamar/cert/seal.mts", "--open-materials", vdir, path.join(tmp, "lab3"), `--priv=${path.join(tmp, "t.priv")}`]).stderr).toMatch(/box changed/);
  });
});
