/**
 * 7D.6: reliability of the production engine. The 7D.5-D run of business 02 (חרסית) ended with no picture: the
 * first layer document was refused (viewBox written as SVG text, fill "none" inside vector paths) and the fix was
 * read as an empty document (the fix was sent inside "doc", where the tool's schema made the designer put it).
 * These tests replay the run's own inputs (docs/agents-audit/7d5/D/run02/turn.json) and the failure modes around
 * them, with no model call: what the engine must repair in code, what it must refuse and explain, and what must
 * survive a stop.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import sharp from "sharp";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "engine-rel-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const L = await import("./modules/visual/layers");
const { repairDoc, repairAndParse, explainIssues } = await import("./modules/visual/docRepair");
const { draftStore } = await import("./modules/economy/loopSavings");
const { makeQuota } = await import("./modules/design/tools");

const RUN = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../docs/agents-audit/7d5/D/run02/turn.json"), "utf8")) as { events: { type: string; name?: string; input?: Record<string, unknown> }[] };
const calls = RUN.events.filter((e) => e.type === "tool" && e.name === "compose_layers");
const FIRST = calls[0].input!; // the document Tamar sent
const FIX = calls[1].input!; // the fix she sent for it
const portrait = (doc: unknown) => ({ ...(doc as Record<string, unknown>), width: 1080, height: 1350 });

describe("7D.6 the 02 run's own inputs", () => {
  it("the first document: refused by the 7D.5 repair (the run), valid after the 7D.6 repair, design unchanged", () => {
    const old = L.LayerDoc.safeParse(repairDoc(portrait(FIRST.doc)).doc);
    expect(old.success).toBe(false); // what the run got
    const r = repairAndParse(portrait(FIRST.doc), L.LayerDoc);
    expect(r.ok).toBe(true);
    // Only the fields with one reading changed: 3 viewBoxes to numbers, 9 path fills "none" → transparent.
    expect(r.notes.filter((n) => /viewBox/.test(n))).toHaveLength(3);
    expect(r.notes.filter((n) => /fill: "none" → "transparent"/.test(n))).toHaveLength(9);
    const sent = JSON.stringify(FIRST.doc);
    for (const t of ["כלי קטן.", "בשבילך", "בשבילי", "420 ₪ לשניכם", "כתבו לנו בהודעה פרטית לתיאום מועד ←", "חרסית"]) expect(sent).toContain(t);
    const doc = r.ok ? (r.doc as { layers: { id: string; viewBox?: number[] }[] }) : null;
    expect(doc!.layers.map((l) => l.id)).toEqual((FIRST.doc as { layers: { id: string }[] }).layers.map((l) => l.id)); // no layer dropped
    expect(doc!.layers.find((l) => l.id === "cup")!.viewBox).toEqual([0, 0, 200, 220]);
  });

  it("the fix as she sent it (inside doc): the 7D.5-D loop read an empty document; now it is her fix of the draft", () => {
    const d = draftStore();
    const id = d.keep("compose_layers", FIRST)!;
    expect(id).toBe("fix1");
    const r = d.resolve("compose_layers", FIX);
    expect("input" in r).toBe(true);
    const input = (r as { input: { doc: Record<string, unknown>; request: string } }).input;
    // Her values were applied, the rest of the draft kept (also the full request: the fix's shortened one is not used).
    expect(input.request).toBe(FIRST.request);
    // As the engine reads it (the same repair as any document: here only the price's size from its runs).
    const parsed = repairAndParse(portrait(input.doc), L.LayerDoc);
    expect(parsed.ok).toBe(true);
    const cup = (input.doc as { layers: { id: string; viewBox: unknown; paths: { fill: string }[] }[] }).layers[4];
    expect(cup.viewBox).toEqual([0, 0, 200, 220]);
    expect(cup.paths[0].fill).toBe("transparent");
    expect((r as { notes: string[] }).notes.join(" ")).toMatch(/inside "doc"/);
  });

  it("a fix with paths written from inside the field it was sent in", () => {
    const d = draftStore();
    d.keep("compose_layers", FIRST);
    const r = d.resolve("compose_layers", { format: "portrait", doc: { fix_of: "fix1", set: { "layers.4.viewBox": [0, 0, 200, 220] } } });
    expect("input" in r && ((r.input as { doc: { layers: { viewBox: unknown }[] } }).doc.layers[4].viewBox)).toEqual([0, 0, 200, 220]);
  });

  it("a wrong fix is refused with the reason, never applied half-way", () => {
    const d = draftStore();
    d.keep("compose_layers", FIRST);
    expect(d.resolve("compose_layers", { fix_of: "fix9", set: {} })).toMatchObject({ error: expect.stringMatching(/No draft "fix9"/) });
    expect(d.resolve("compose_layers", { fix_of: "fix1", set: { "doc.layers.99.viewBox": [0, 0, 1, 1] } })).toMatchObject({ error: expect.stringMatching(/doc\.layers\.99\.viewBox" does not exist in the draft/) });
    expect(d.resolve("compose_layers", { fix_of: "fix1", set: "viewBox" })).toMatchObject({ error: expect.stringMatching(/"set" must be an object/) });
  });
});

const base = { width: 1080, height: 1350, background: "#F4EFE6" };
const text = (id: string, extra: Record<string, unknown> = {}) => ({ id, kind: "text", box: [80, 80, 900, 160], text: "כותרת", lang: "he", family: "Heebo", size: 72, fill: "#141414", ...extra });

describe("7D.6 repairs with one right reading, for every layer kind and depth", () => {
  const cases: [string, Record<string, unknown>, (d: any) => unknown, unknown][] = [
    ["vector viewBox as text", { id: "v", kind: "vector", box: [0, 0, 100, 100], viewBox: "0,0,24,24", paths: [{ d: "M0 0 L24 24", stroke: "#000000" }] }, (d) => d.layers[0].viewBox, [0, 0, 24, 24]],
    ["vector stroke 'none'", { id: "v", kind: "vector", box: [0, 0, 100, 100], viewBox: [0, 0, 24, 24], paths: [{ d: "M0 0 L24 24", fill: "#000000", stroke: "none" }] }, (d) => d.layers[0].paths[0].stroke, "transparent"],
    ["box as text", { ...text("t"), box: "80 80 900 160" }, (d) => d.layers[0].box, [80, 80, 900, 160]],
    ["text size '72px'", text("t", { size: "72px" }), (d) => d.layers[0].size, 72],
    ["text colour word", text("t", { fill: "white" }), (d) => d.layers[0].fill, "#ffffff"],
    ["text run colour 'none' (depth)", text("t", { text: undefined, runs: [{ text: "420 ₪", color: "none" }] }), (d) => d.layers[0].runs[0].color, "transparent"],
    ["image fit in capitals", { id: "i", kind: "image", box: [0, 0, 1080, 1350], assetId: "a".repeat(24), fit: "Cover" }, (d) => d.layers[0].fit, "cover"],
    ["mask inset as text", { id: "s", kind: "shape", shape: "rect", box: [0, 0, 200, 200], fill: "#000000", mask: { inset: "0 10 0 10" } }, (d) => d.layers[0].mask.inset, [0, 10, 0, 10]],
    ["gradient stop colour 'none'", { id: "g", kind: "gradient", box: [0, 0, 1080, 400], gradient: { stops: [{ color: "none", at: 0 }, { color: "#000000", at: 100 }] } }, (d) => d.layers[0].gradient.stops[0].color, "transparent"],
    ["effect colour word", { ...text("t"), effects: [{ type: "drop_shadow", color: "black" }] }, (d) => d.layers[0].effects[0].color, "#000000"],
    ["group child viewBox (depth)", { id: "grp", kind: "group", box: [0, 0, 400, 400], children: [{ id: "v", kind: "vector", box: [0, 0, 100, 100], viewBox: "0 0 24 24", paths: [{ d: "M0 0 L24 24", stroke: "#000000", fill: "none" }] }] }, (d) => d.layers[0].children[0].viewBox, [0, 0, 24, 24]],
    ["texture amount as text", { id: "x", kind: "texture", box: [0, 0, 1080, 1350], texture: "noise", amount: "0.2" }, (d) => d.layers[0].amount, 0.2],
    ["text align in capitals", text("t", { align: "Center" }), (d) => d.layers[0].align, "center"],
  ];
  for (const [name, layer, get, want] of cases) {
    it(name, () => {
      const raw = { ...base, layers: [JSON.parse(JSON.stringify(layer))] };
      const r = repairAndParse(raw, L.LayerDoc);
      expect(r.ok, r.ok ? "" : explainIssues(r.issues, r.doc)).toBe(true);
      expect(get(r.doc)).toEqual(want);
      expect(r.notes.length).toBeGreaterThan(0); // every change is said
    });
  }
});

describe("7D.6 what needs a choice is refused and explained, never guessed or dropped", () => {
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ["missing field (image without assetId)", { id: "photo", kind: "image", box: [0, 0, 1080, 1350] }, /layers\[0\]\.assetId \(image layer "photo"\): "assetId" is required and missing/],
    ["a colour word with no CSS value", text("t", { fill: "terracotta" }), /fill.*received "terracotta"/],
    ["a viewBox of three numbers", { id: "v", kind: "vector", box: [0, 0, 10, 10], viewBox: "0 0 24", paths: [{ d: "M0 0 L1 1" }] }, /viewBox/],
    ["a path with letters that are not commands", { id: "v", kind: "vector", box: [0, 0, 10, 10], viewBox: [0, 0, 24, 24], paths: [{ d: "M0 0 L1 1 url(x)" }] }, /an SVG path/],
    ["a size out of range", text("t", { size: 9000 }), /out of range/],
    ["an unknown kind", { id: "z", kind: "sticker", box: [0, 0, 10, 10] }, /unknown kind "sticker"/],
    ["an ambiguous option", { id: "i", kind: "image", box: [0, 0, 10, 10], assetId: "a".repeat(24), fit: "stretch" }, /fit/],
  ];
  for (const [name, layer, msg] of cases) {
    it(name, () => {
      const r = repairAndParse({ ...base, layers: [layer] }, L.LayerDoc);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(explainIssues(r.issues, r.doc)).toMatch(msg);
    });
  }
  it("every failing field is listed, not six and 'more'", () => {
    const layers = Array.from({ length: 10 }, (_, k) => ({ id: `v${k}`, kind: "vector", box: [0, 0, 10, 10], viewBox: "0 0 24", paths: [{ d: "M0 0 L1 1" }] }));
    const r = repairAndParse({ ...base, layers }, L.LayerDoc);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(explainIssues(r.issues, r.doc).match(/^- /gm)).toHaveLength(10);
  });
});

describe("7D.6 Hebrew, Italian, numbers and currency through the repair and the renderer", () => {
  const he = { ...base, layers: [text("h", { text: "סדנה לשניים · 420 ₪ · 10:00-12:00", size: "56", box: "80 200 920 200" })] };
  const it_ = { ...base, layers: [text("i", { text: "Pizza al taglio · € 3,50 · 12:00-15:00", lang: "it", family: "Inter", size: "56px", box: [80, 200, 920, 200] })] };
  for (const [name, doc] of [["he", he], ["it", it_]] as const) {
    it(`${name}: repaired and drawn, the price and the hours stay whole`, { timeout: 60_000 }, async () => {
      const r = repairAndParse(doc, L.LayerDoc);
      expect(r.ok).toBe(true);
      const c = await L.compose("rel", r.doc, "rel");
      expect(c.problems).toEqual([]);
      const t = c.probe.layers.find((l) => l.text)!.text!;
      expect(t.overflow).toBe(false);
      expect(t.loaded).toBe(true);
    });
  }
});

describe("7D.6 the font check reads each run in its own font", () => {
  it("the 02 price (\"420 ₪ לשניכם\" in Rubik, the rest in Heebo) is drawn and checked as loaded", { timeout: 60_000 }, async () => {
    const price = (FIRST.doc as { layers: { id: string }[] }).layers.find((l) => l.id === "price")!;
    const r = repairAndParse({ ...base, background: "#2a1710", defaults: { text: { lang: "he", fill: "#f6ead8", family: "Heebo" } }, layers: [price] }, L.LayerDoc);
    expect(r.ok).toBe(true);
    const c = await L.compose("rel", r.doc, "rel");
    const t = c.probe.layers.find((l) => l.id === "price")!.text!;
    expect(t.loaded).toBe(true);
    expect(c.problems.filter((p) => /did not load/.test(p))).toEqual([]);
  });
});

describe("7D.6 a critique asks for a fix: revise_layers changes go through the same repair", () => {
  it("a set with a viewBox as text and a colour word is repaired after the change, not refused", () => {
    const r0 = repairAndParse(portrait(FIRST.doc), L.LayerDoc);
    expect(r0.ok).toBe(true);
    const changes = [{ set: { id: "cup", viewBox: "0 0 210 230" } }, { set: { id: "label_cup", fill: "white" } }].map((c) => L.LayerChange.parse(c));
    const { doc, problems } = L.applyChanges(r0.doc as Record<string, unknown>, changes);
    expect(problems).toEqual([]);
    const r = repairAndParse(doc, L.LayerDoc);
    expect(r.ok).toBe(true);
    expect((r.doc as { layers: { id: string; viewBox?: unknown; fill?: unknown }[] }).layers.find((l) => l.id === "cup")!.viewBox).toEqual([0, 0, 210, 230]);
  });
  it("a change naming a layer that does not exist is reported with the ids", () => {
    const { problems } = L.applyChanges({ ...base, layers: [text("t")] }, [L.LayerChange.parse({ set: { id: "nope", size: 40 } })]);
    expect(problems).toEqual([`no layer "nope"`]);
  });
});

describe("7D.6 a production tool fails in the middle of the work", () => {
  it("a render the engine could not make gives its round back", () => {
    const q = makeQuota();
    expect(q.take("p")).toBeNull();
    q.refund("p");
    expect(q.take("p")).toBeNull(); // first round again
    q.done("p", []);
    expect(q.take("p")).toBeNull(); // the fix round
    q.done("p", []);
    expect(q.take("p")).toMatch(/already has a first round and one fix/);
  });
  it("a missing picture is a clear engine error (not a crash of the turn)", async () => {
    const r = repairAndParse({ ...base, layers: [{ id: "photo", kind: "image", box: [0, 0, 1080, 1350], assetId: "b".repeat(24), fit: "cover" }] }, L.LayerDoc);
    expect(r.ok).toBe(true);
    await expect(L.compose("rel", r.doc, "x")).rejects.toThrow(/./);
  });
});

describe("7D.6 work kept after a stop", () => {
  it("a refused document is saved with the open job, offered as draft \"job\" and in the job card; a render clears it", async () => {
    const { db } = await import("./db");
    void db();
    const J = await import("./modules/design/adJob");
    const ws = "rel-stop";
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, "חרסית", "he", "pro");
    J.startJob(ws, { request: "פוסט לסדנה", mediaId: "m1", brief: { sells: "סדנה", audience: "זוגות", goal: "פניות", stopper: "חימר", desire: "יחד", unique: "כל אחד לשני" } as never });
    J.saveLayerDraft(ws, FIRST);
    expect(J.layerDraft(ws)?.subject).toBe(FIRST.subject);
    // A new turn: the agent loop seeds the draft as "job", so the designer sends only the failing fields.
    const d = draftStore();
    d.put({ id: "job", tool: "compose_layers", input: J.layerDraft(ws)! });
    const r = d.resolve("compose_layers", { fix_of: "job", set: { "doc.layers.4.viewBox": [0, 0, 200, 220] } });
    expect("input" in r && ((r.input as { doc: { layers: unknown[] } }).doc.layers.length)).toBe(14);
    const { jobCard } = await import("./modules/design/adStages");
    J.enterPhase(ws, J.openJob(ws)!.id, "creative");
    const card = await jobCard(ws);
    expect(card).toMatch(/refused before rendering and is saved as draft "job" \(14 layers/);
    expect(card).toMatch(/passes the check now/); // the 7D.6 repair makes it valid as it is
    J.saveLayerDraft(ws, null);
    expect(J.layerDraft(ws)).toBeNull();
  });
});

describe("7D.6 budget near the cap (real ledger of the 02 run)", () => {
  it("the 02 run's calls: what was spent before the first render, and that a valid first document needs no extra call", () => {
    const ledger = fs.readFileSync(path.join(import.meta.dirname, "../docs/agents-audit/7d5/D/run02/ledger.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { usd: number });
    const total = ledger.reduce((s, x) => s + x.usd, 0);
    expect(Math.round(total * 10000) / 10000).toBe(0.5903);
    // The last two calls ($0.0538 + $0.0313) were the refused fix and the closing answer: with the 7D.6 repair the
    // first document renders, so neither is needed to reach a picture.
    expect(Math.round((ledger[8].usd + ledger[9].usd) * 10000) / 10000).toBe(0.0851);
  });
});

void sharp;
