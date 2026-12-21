/**
 * T9: the localisation defects T7 measured, fixed in structure (docs/agents-audit/tamar/T9/RESULTS.md).
 *  1. A market filter in retrieval: structured market tags on school units, references and the handbook, checked by
 *     the generic core (server/profession/core.ts), so it holds for every later profession. Both directions.
 *  2. The concept team is named from the business's own team, and the choose-stage note keys on the job's record,
 *     not on the result's wording.
 *  3-6. Fonts, shared tool texts, the owner's stop message and the owner's cost line, per market.
 * Scripted model only (no network, no money, no key): this proves wiring and code decisions, never design quality.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const LOOK: Record<string, string[]> = {
  "Price tag": ["the product centre, the price numeral bottom right", "a heavy grotesque price numeral", "red and white like a shop label", "matte card", "the owner's photo, cropped close"],
  Queue: ["a row of silhouettes along the bottom, sky above", "small italic serif caption", "cold blue dawn with one warm window", "wet pavement", "a wide street scene drawn in code"],
  Hands: ["hands fill the frame, the product at the centre", "handwritten marker words", "flour white on dark wood", "flour dust and wood grain", "a macro crop of the hands"],
};
const craft = (name: string, idea: string, seen: string) => ({ name, idea, composition: LOOK[name][0], typography: LOOK[name][1], color: LOOK[name][2], materiality: LOOK[name][3], imagery: LOOK[name][4], emotion: "trust", pros: "clear", cons: "plain", cost: "free" as const, concept: { insight: `insight of ${name}`, need: "to know it is real", promise: `promise of ${name}`, seen, copyRole: "one short line", execution: "the owner's photo set in code", costEstimate: "free" }, reference: null });
const TEAM = { concepts: [craft("Price tag", "the product with a large price tag", "the product and a big price"), craft("Queue", "a queue of neighbours outside at dawn", "silhouettes queueing in the blue dawn"), craft("Hands", "floured hands holding the product", "two hands around it")] };
vi.mock("../../llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { feature: string }) => {
    if (o.feature === "design_concepts") return TEAM;
    throw new Error(`scripted model: no answer for ${o.feature}`);
  }),
}));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t9-markets-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../env");
ENV.dataDir = tmp;
(ENV as { market?: unknown }).market = null;
const { openDb, setDb, db } = await import("../../db");
const core = await import("../core");
const { LOCALES } = await import("./locale");
const { domains, recallSchool, schoolPieces, resetSchool } = await import("../../modules/design/school");
const { refPieces, recallRefs, refScopes } = await import("../../modules/design/library");
const { retrieveRefs } = await import("../../modules/design/concepts");
const { schoolUnits } = await import("./school");
const { HANDBOOK_SCOPE } = await import("./heb");
const { rememberRecall } = await import("./advise");
const { chatCard, teamConceptsOnTable } = await import("./chat");
const { installTeam } = await import("../../modules/team");
const { buildTools } = await import("../../modules/tools");
const { saveUpload } = await import("../../modules/studio");
const { familiesText, FAMILIES } = await import("../../modules/design/fonts");
const { layerHelp, LAYER_HELP } = await import("../../modules/design/visualTools");
const { toolboxText } = await import("../../modules/design/toolbox");
const { jobStatusMessage } = await import("../../modules/design/ownerMessage");
const J = await import("../../modules/design/adJob");
const { IT } = await import("./locales/it");
const sharp = (await import("sharp")).default;

const MARKERS = Object.fromEntries(Object.entries(LOCALES).map(([k, L]) => [k, L.markers]));
const HE_HARD = LOCALES.he.markers!.hard;
const IT_HARD = LOCALES.it.markers!.hard;
const KEYS = ["TAMAR_GUIDANCE", "TAMAR_GUIDANCE_LOCALES"];
afterEach(() => {
  for (const k of KEYS) delete process.env[k];
});

beforeAll(() => {
  setDb(openDb(":memory:"));
  const ins = db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'pro',0,?)");
  ins.run("he_m", "מאפיית בדיקה", "he", JSON.stringify({ services: [{ name: "כיכר", price: "32 ₪" }] }));
  ins.run("it_m", "Officina Prova", "it", JSON.stringify({ services: [{ name: "Tagliando bici", price: "45 €" }] }));
  ins.run("it_bare", "Bottega Senza Team", "it", JSON.stringify({ services: [] }));
  installTeam("he_m");
  installTeam("it_m");
});

// ------------------------------------------------------------------------------------------------ 1. the generic core
describe("the generic market scope (server/profession/core.ts), for every profession", () => {
  const M = { he: { hard: /₪|[א-ת]/, soft: /\bHebrew\b/ }, it: { hard: /€/, soft: /\bItalian\b/ } };
  it("untagged = every market; a list = only those markets", () => {
    expect(core.reachesMarket(undefined, "it")).toBe(true);
    expect(core.reachesMarket({ markets: ["he"] }, "it")).toBe(false);
    expect(core.reachesMarket({ markets: ["he"] }, "he")).toBe(true);
  });
  it("a variant span becomes the market's own text, or goes; text without variants is untouched", () => {
    const v = [{ span: "in Israel and Italy", he: "in Israel", it: "in Italy" }, { span: " (49 ₪)", he: " (49 ₪)" }];
    expect(core.localizeText("Red sells in Israel and Italy (49 ₪).", v, "it")).toBe("Red sells in Italy.");
    expect(core.localizeText("Red sells in Israel and Italy (49 ₪).", v, "he")).toBe("Red sells in Israel (49 ₪).");
    expect(core.localizeText("  untouched  ", undefined, "it")).toBe("  untouched  ");
  });
  it("the audit fails an untagged local piece, a hard marker even in shared knowledge, and a span that does not exist", () => {
    const piece = (id: string, text: string, scope?: import("../core").MarketScope) => ({ id, scope, text: (m: string) => core.localizeText(text, scope?.variants, m), fields: [text] });
    expect(core.auditKnowledge([piece("a", "Set Hebrew right to left.")], M)).toEqual(["a -> it: he:soft:Hebrew"]);
    expect(core.auditKnowledge([piece("a", "Set Hebrew right to left.", { markets: ["he"] })], M)).toEqual([]);
    expect(core.auditKnowledge([piece("b", "Bodoni is an Italian didone.", { markets: ["he", "it"] })], M)).toEqual([]);
    expect(core.auditKnowledge([piece("c", "Write 49 ₪.", { markets: ["he", "it"] })], M)).toEqual(["c -> it: he:hard:₪"]);
    expect(core.auditKnowledge([piece("d", "Prices: 49 ₪ or 49 €.", { variants: [{ span: "49 ₪ or 49 €", he: "49 ₪", it: "49 €" }] })], M)).toEqual([]);
    expect(core.auditKnowledge([piece("e", "x", { variants: [{ span: "nowhere", he: "y" }] })], M)).toEqual(['e: variant span not found: "nowhere"']);
  });
  it("both design markets declare markers (a market without them could not be audited)", () => {
    for (const L of Object.values(LOCALES)) expect(L.markers).toBeDefined();
  });
});

// ------------------------------------------------------------------------------------------------ 1. the real knowledge
describe("the design knowledge base passes the market audit, in both directions", () => {
  it("every school unit and every reference, read in each market's version, carries no other market's knowledge", () => {
    expect(core.auditKnowledge(schoolPieces(), MARKERS)).toEqual([]);
    expect(core.auditKnowledge(refPieces(), MARKERS)).toEqual([]);
    // Every tag in refs/markets.json names a reference that exists.
    const ids = new Set(refPieces().map((p) => p.id.slice(4)));
    expect(Object.keys(refScopes()).filter((k) => !ids.has(k))).toEqual([]);
  });
  it("removing one tag makes the audit fail (the guard is live, not vacuous)", () => {
    const d = domains().find((x) => x.key === "hebrew_typography")!;
    const saved = d.markets;
    try {
      delete (d as { markets?: unknown }).markets;
      expect(core.auditKnowledge(schoolPieces(), MARKERS).some((x) => x.startsWith("hebrew_typography/") && x.includes("-> it"))).toBe(true);
    } finally {
      (d as { markets?: unknown }).markets = saved;
      resetSchool();
    }
  });
  it("T7's measured queries: Italian recall no longer returns the Hebrew typography unit or the price-bidi failure", () => {
    for (const q of ["officina biciclette tagliando prezzo", "gerarchia prezzo offerta tipografia", "leggibilità testo piccolo contrasto feed", "hebrew bidi price rtl numbers"]) {
      const hits = recallSchool(q, 6, "it");
      expect(hits.map((h) => h.domain)).not.toContain("hebrew_typography");
      expect(hits.map((h) => h.text).join("\n")).not.toMatch(/Broken price bidi|Tipografia ebraica|Bidi isolation/);
      for (const h of hits) expect(`${h.title} ${h.text}`).not.toMatch(HE_HARD);
    }
  });
  it("Hebrew recall keeps all of its Hebrew knowledge", () => {
    const t = recallSchool("hebrew bidi price rtl numbers", 6, "he").map((h) => h.text).join("\n");
    expect(t).toMatch(/Bidi isolation|Broken price bidi/);
  });
  it("Italian-only knowledge never reaches Tamar; it reaches Giada", () => {
    const q = "italian numbers decimal comma euro conventions";
    const he = recallSchool(q, 6, "he").map((h) => h.text).join("\n");
    const it = recallSchool(q, 6, "it").map((h) => h.text).join("\n");
    expect(it).toMatch(/Numbers and Italian conventions|Foreign number format/);
    expect(he).not.toMatch(/Numbers and Italian conventions|Foreign number format/);
    expect(he).not.toMatch(IT_HARD);
  });
  it("truly shared knowledge reaches both, each in its own version", () => {
    const pick = (m: "he" | "it") => recallSchool("price offer hierarchy", 6, m).find((h) => h.text.startsWith("Price and offer hierarchy"));
    const he = pick("he")!;
    const it = pick("it")!;
    expect(he.text).toContain("₪");
    expect(he.text).not.toContain("€");
    expect(it.text).toContain("49,90 €");
    expect(it.text).not.toMatch(HE_HARD);
    // The shared part is the same words in both.
    expect(he.text.slice(0, 120)).toBe(it.text.slice(0, 120));
  });
  it("code-chosen units: the Hebrew-script unit cannot be sent to Giada; the shared size unit is sent clean", () => {
    const it = schoolUnits(["compose"], ["mixed_script", "new_work"], 2, [], "it");
    const he = schoolUnits(["compose"], ["mixed_script", "new_work"], 2, [], "he");
    expect(he.map((u) => u.key)).toContain("hebrew_typography/Optical size matching with Latin");
    expect(it.map((u) => u.key).some((k) => k.startsWith("hebrew_typography/"))).toBe(false);
    const size = schoolUnits(["compose"], ["new_work"], 3, ["visual_hierarchy/Write the reading order first"], "it").find((u) => u.key === "social_design/Minimum type sizes at native resolution")!;
    expect(size.text).not.toMatch(/Hebrew/);
    const sizeHe = schoolUnits(["compose"], ["new_work"], 3, ["visual_hierarchy/Write the reading order first"], "he").find((u) => u.key === "social_design/Minimum type sizes at native resolution")!;
    expect(sizeHe.text).toContain("for Hebrew prefer regular-to-bold weights");
  });
  it("references: Hebrew-type references stay with Tamar; shared ones reach Giada without Hebrew engine notes", () => {
    const he = recallRefs("hebrew type letters script geometry", 8, { market: "he" }).map((r) => r.id);
    const it = recallRefs("hebrew type letters script geometry", 8, { market: "it" });
    expect(he.some((id) => /iontef|fontef|shenkar|hadar/.test(id))).toBe(true);
    expect(it.map((r) => r.id).some((id) => /iontef|fontef|shenkar|hadar|anderson|emunah/.test(id))).toBe(false);
    for (const r of recallRefs("kinetic type headline animation motion", 8, { market: "it" })) expect(JSON.stringify(r)).not.toMatch(/Hebrew|[א-ת]/);
    // The concept team's retrieval takes the same filter.
    for (const h of retrieveRefs({ brief: "hebrew type letters geometry", principle: "kinetic headline" }, 6, { market: "it" })) expect(JSON.stringify(h.ref)).not.toMatch(HE_HARD);
  });
  it("the handbook is scoped to its market", () => {
    expect(core.reachesMarket(HANDBOOK_SCOPE, "he")).toBe(true);
    expect(core.reachesMarket(HANDBOOK_SCOPE, "it")).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------------ 1. on the real path
describe("on the owner-chat path with the switch on: what reaches each designer", () => {
  it("Giada's recall tool and her make card carry nothing Hebrew; a record kept before the filter is dropped", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const tools = buildTools("it_m", ["knowledge", "studio", "design"], "designer") as unknown as { name: string; run: (i: unknown) => Promise<string> }[];
    const out = await tools.find((t) => t.name === "recall_design_knowledge")!.run({ query: "officina biciclette tagliando prezzo" });
    expect(out).not.toMatch(HE_HARD);
    expect(out).not.toMatch(/Tipografia ebraica|Broken price bidi/);
    const j = J.startJob("it_m", { request: "un post", mediaId: "", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" } });
    rememberRecall("it_m", j.id, [{ kind: "school", key: "Tipografia ebraica", text: "Set the document dir=rtl and lang=he; ₪ prices." }]);
    const card = await chatCard("it_m", j, "make");
    expect(card).toContain(IT.heads.local);
    expect(card).not.toMatch(HE_HARD);
    expect(card).not.toContain("Tipografia ebraica");
    J.finishJob("it_m", j.id);
  });
  it("Tamar's recall tool still carries her Hebrew knowledge", async () => {
    process.env.TAMAR_GUIDANCE = "apply";
    const tools = buildTools("he_m", ["knowledge", "studio", "design"], "designer") as unknown as { name: string; run: (i: unknown) => Promise<string> }[];
    const out = await tools.find((t) => t.name === "recall_design_knowledge")!.run({ query: "hebrew bidi price rtl numbers" });
    expect(out).toMatch(/Bidi isolation|Broken price bidi/);
    expect(out).not.toMatch(IT_HARD);
  });
});

// ------------------------------------------------------------------------------------------------ 2. the team's names
type Tool = { name: string; description: string; run: (i: unknown) => Promise<string> };
const tools = (ws: string) => buildTools(ws, ["knowledge", "studio", "design"], "designer") as unknown as Tool[];
/** The tool as the model reads it: its description and its input schema (where start_ad_job names the team). */
const desc = (ws: string, n: string) => { const t = tools(ws).find((x) => x.name === n)! as Tool & { inputSchema?: unknown }; return `${t.description}\n${JSON.stringify(t.inputSchema ?? {})}`; };
let k = 0;
async function toConcepts(ws: string) {
  const T = tools(ws);
  const run = (n: string, i: unknown) => T.find((t) => t.name === n)!.run(i);
  const png = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: { r: 140, g: 110, b: 80 } } }).jpeg().toBuffer();
  const photo = saveUpload(ws, `t9_${++k}`, png.toString("base64"), { from: "owner" });
  const brief = { sells: "x", audience: "y", goal: "z", stopper: "s", desire: "d", unique: "u" };
  expect(await run("start_ad_job", { request: ws.startsWith("it") ? "un annuncio" : "מודעה", media_id: photo.id, ...brief })).toMatch(/Job aj_/);
  const assetId = (await run("use_photo", { media_id: photo.id })).match(/Asset ([a-f0-9]{24})/)![1];
  const assessed = await run("assess_photo", { asset_id: assetId, composition: "centred, eye level", light: "flat window light", color_texture: "warm browns, grey table", product_quality: "clean and sharp", distractions: "none", commercial_potential: "a clear product shot", improvements: "a tighter crop", brand_fit: "fits" });
  return { assessed, team: await run("ask_concept_team", { question: "what makes a neighbour order ahead?" }) };
}

describe("the concept team is the business's own, in both markets", () => {
  it("tool descriptions name Luca and Noemi for Giada, Alon and Adi (in Hebrew) for Tamar", () => {
    for (const n of ["start_ad_job", "ask_concept_team", "reject_concepts"]) {
      const it = desc("it_m", n);
      expect(it).toMatch(/Luca/);
      expect(it).not.toMatch(/\bAlon\b|\bAdi\b|אלון|עדי/);
      const he = desc("he_m", n);
      expect(he).toMatch(/אלון/);
      expect(he).not.toMatch(/Luca|Noemi/);
    }
    expect(desc("it_m", "ask_concept_team")).toMatch(/Ask Luca \(creative lead\) and Noemi \(copywriter\)/);
  });
  it("an owner's rename reaches the texts; a business with no team gets its market's catalogue names", () => {
    db().prepare("UPDATE agents SET name = 'Marco · Grafica e studio' WHERE workspace_id = 'it_m' AND catalog_key = 'creative'").run();
    try {
      expect(desc("it_m", "ask_concept_team")).toMatch(/Ask Marco \(creative lead\) and Noemi/);
    } finally {
      db().prepare("UPDATE agents SET name = 'Luca · Grafica e studio' WHERE workspace_id = 'it_m' AND catalog_key = 'creative'").run();
    }
    expect(desc("it_bare", "ask_concept_team")).toMatch(/Ask Luca \(creative lead\) and Noemi \(copywriter\)/);
  });
  for (const [ws, names] of [["it_m", "Luca and Noemi"], ["he_m", "אלון and עדי"]] as const)
    it(`${ws}: the choose-stage note follows the team's concepts (switch on), whatever the result's wording`, async () => {
      process.env.TAMAR_GUIDANCE = "apply";
      const { assessed, team } = await toConcepts(ws);
      expect(assessed).toContain(`ask_concept_team (${names.split(" and ")[0]} finds the insight`);
      expect(team).toContain(`Concepts from ${names} saved`);
      // The note: the overrule rule and the style-word test, added by chat.ts on the job's own record.
      expect(team).toMatch(/Independent judgement: you may reject the team's concepts/);
      expect(team).toMatch(/Choosing one idea: in idea_test/);
      const j = J.openJob(ws)!;
      expect(teamConceptsOnTable(j)).toBe(true);
      expect(teamConceptsOnTable({ ...j, directionsId: "" })).toBe(false);
      expect(teamConceptsOnTable({ ...j, concepts: [...j.concepts, { ...j.concepts.at(-1)!, outcome: "rejected" }] })).toBe(false);
      J.finishJob(ws, j.id);
    });
  it("switch off: the same step adds no note", async () => {
    const { team } = await toConcepts("it_m");
    expect(team).toContain("Concepts from Luca and Noemi saved");
    expect(team).not.toMatch(/Independent judgement/);
    J.finishJob("it_m", J.openJob("it_m")!.id);
  });
});

// ------------------------------------------------------------------------------------------------ 3-6. local texts
describe("fonts, shared tool texts, the stop message and the cost line, per market", () => {
  it("fonts: Hebrew unchanged; Italian lists Latin-first families by use, Hebrew-first last, no note cut", () => {
    expect(familiesText()).toBe(Object.entries(FAMILIES).map(([k2, v]) => `${k2}${v.hebrew ? " (Hebrew)" : ""}: ${v.note}`).join("; "));
    const it = IT.fontsText();
    expect(it.indexOf("Inter")).toBeLessThan(it.indexOf("Heebo"));
    expect(it.indexOf("Cormorant Garamond")).toBeLessThan(it.indexOf("Frank Ruhl Libre"));
    expect(it).toContain("Bona Nova (Polish-tradition serif)");
    expect(it).not.toMatch(/\(Hebrew\)|with\)|serif with Hebrew/);
    // Every family the engine can set is still offered, once.
    for (const f of Object.keys(FAMILIES)) expect(it.split(`${f} (`).length - 1).toBe(1);
  });
  it("shared tool texts: Giada's are Latin; Tamar's are unchanged", () => {
    expect(layerHelp("he")).toBe(LAYER_HELP);
    expect(layerHelp("it")).not.toMatch(HE_HARD);
    expect(layerHelp("it")).not.toBe(LAYER_HELP);
    const compose = desc("it_m", "compose_layers");
    expect(compose).not.toMatch(/Hebrew direction|₪/);
    expect(desc("he_m", "compose_layers")).toContain("Hebrew direction and bidi of prices and times");
    expect(desc("it_m", "render_still")).not.toMatch(/\(Hebrew\)|Hebrew RTL/);
    expect(desc("he_m", "render_still")).toContain("Hebrew RTL");
    expect(toolboxText("it")).toContain("Typography (Latin with accented capitals, embedded fonts)");
    expect(toolboxText("it")).not.toMatch(/Hebrew display/);
    expect(toolboxText("he")).toBe(toolboxText());
    expect(toolboxText("he")).toContain("licensed commercial Hebrew display faces");
  });
  it("the owner's closing message: impersonal in Italian, and no dollar cost to any owner", async () => {
    const j = J.startJob("it_m", { request: "un post", mediaId: "", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" } });
    const st = (await jobStatusMessage("it_m", { jobId: j.id, stopped: "budget", costUsd: 0.58 }))!;
    expect(st.text).toContain("Il budget di questo lavoro non basta per il passaggio successivo, quindi il lavoro si è fermato.");
    expect(st.text).not.toMatch(/Mi sono fermat|\$|0\.58|0,58/);
    expect(st.costUsd).toBe(0.58);
    J.finishJob("it_m", j.id);
    const h = J.startJob("he_m", { request: "פוסט", mediaId: "", brief: { sells: "s", audience: "a", goal: "g", stopper: "s", desire: "d", unique: "u" } });
    const sh = (await jobStatusMessage("he_m", { jobId: h.id, stopped: "budget", costUsd: 0.58 }))!;
    expect(sh.text).toContain("עצרתי כי התקציב של העבודה הזאת לא מספיק לשלב הבא.");
    expect(sh.text).not.toMatch(/\$|0\.58/);
    J.finishJob("he_m", h.id);
  });
});
