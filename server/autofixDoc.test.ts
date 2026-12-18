/**
 * 7D.5 part 1: technical fixes in code on a layer document, schema repair and explanation, and the split
 * between technical and design rounds. Real Chromium, no model.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "autofixdoc-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const L = await import("./modules/visual/layers");
const { fixDoc, relativeGroupChildren } = await import("./modules/design/autofix");
const { repairDoc, repairChanges, explainIssues } = await import("./modules/visual/docRepair");
const { makeQuota, MAX_TECH_ROUNDS_PER_PIECE } = await import("./modules/design/tools");

const base = { width: 1080, height: 1080, background: "#F4EFE6" };
const T = (id: string, box: number[], text: string, size: number, extra: Record<string, unknown> = {}) => ({ id, kind: "text", box, text, size, lang: "he", family: "Heebo", fill: "#141414", ...extra });

describe("7D.5 fixDoc: one-right-answer fixes in code", () => {
  it("raises small type, moves boxes out of the margin, separates overlapping blocks, fixes contrast; keeps the hierarchy", { timeout: 60_000 }, async () => {
    const doc = L.LayerDoc.parse({
      ...base,
      layers: [
        T("head", [20, 100, 1000, 140], "כותרת גדולה", 120, { weight: 800, align: "end" }),
        T("price", [300, 400, 480, 200], "420 ₪", 170, { weight: 800 }),
        T("note", [300, 520, 480, 60], "לשניכם, כולל חומרים", 40),
        T("small", [300, 800, 480, 40], "פרט קטן", 16),
        T("faint", [300, 880, 480, 60], "טקסט חיוור", 40, { fill: "#E8E2D8" }),
      ],
    });
    const fx = await fixDoc("ws_fix", doc, "post");
    const blocks = fx.tech.filter((f) => f.severity === "block");
    expect(blocks).toEqual([]);
    const all = fx.applied.join("\n");
    // T5: the readability gate raises meaningful text to the 32px target (it fits here), not the old 22px.
    expect(all).toMatch(/small: type raised so it reads at 32px, the target/);
    expect(all).toMatch(/head: (moved inside the 60px margin|box narrowed to the live area)/);
    expect(all).toMatch(/faint: colour #E8E2D8→#141414/);
    expect(all).toMatch(/note: moved \d+px down off "price"|price: .*no longer touches/);
    // Hierarchy: nothing went under 75% of the size the designer chose.
    const size = (id: string) => (fx.doc.layers.find((l) => l.id === id) as { size: number }).size;
    expect(size("head")).toBeGreaterThanOrEqual(90);
    expect(size("price")).toBeGreaterThanOrEqual(170 * 0.75);
    expect(fx.rounds.length).toBeLessThanOrEqual(3);
  });

  it("stops when nothing has one right answer, and never keeps a pass that made it worse", { timeout: 60_000 }, async () => {
    const doc = L.LayerDoc.parse({ ...base, layers: [T("a", [100, 100, 880, 200], "שלום", 80)] });
    const fx = await fixDoc("ws_fix", doc, "post");
    expect(fx.applied).toEqual([]);
    expect(fx.stopped).toBe("clean");
    for (const r of fx.rounds) expect(r.blocksAfter).toBeLessThanOrEqual(r.blocksBefore);
  });

  it("makes group children relative when they were written in canvas coordinates (the Scorza tag)", () => {
    const doc = L.LayerDoc.parse({ ...base, layers: [{ id: "tag", kind: "group", box: [560, 28, 490, 400], children: [{ id: "card", kind: "shape", shape: "rect", box: [560, 28, 490, 400], fill: "#8a7350" }, T("p", [580, 210, 450, 150], "18 €", 120, { lang: "it", family: "Inter" })] }] });
    expect(relativeGroupChildren(doc)).toEqual([expect.stringMatching(/tag: children were in canvas coordinates/)]);
    const g = doc.layers[0] as { children: { x: number; y: number }[] };
    expect(g.children.map((c) => [c.x, c.y])).toEqual([[0, 0], [20, 182]]);
    // Already relative: untouched.
    expect(relativeGroupChildren(doc)).toEqual([]);
  });
});

describe("7D.5 schema: repaired in code when there is one answer, explained field by field otherwise", () => {
  it("repairs size beside runs, fill none, and {add:{layer}}", () => {
    const r = repairDoc({ ...base, layers: [{ id: "p", kind: "text", box: [0, 0, 400, 200], lang: "he", family: "Heebo", runs: [{ text: "420", size: 160 }, { text: " ₪", size: 88 }] }, { id: "s", kind: "shape", shape: "rect", box: [0, 0, 10, 10], fill: "none" }] });
    expect(r.notes).toEqual(["p: size missing beside runs → 160 (the largest run's size)", 's: fill "none" → "transparent"']);
    expect(L.LayerDoc.safeParse(r.doc).success).toBe(true);
    const c = repairChanges([{ add: { layer: { id: "x", kind: "shape", shape: "rect", box: [0, 0, 1, 1] } }, after: "p" }]);
    expect((c.changes as { add: { id: string } }[])[0].add.id).toBe("x");
    expect(L.LayerChange.safeParse((c.changes as unknown[])[0]).success).toBe(true);
  });
  it("names the layer, the field, what is wrong, the value received, and gives an example", () => {
    const raw = { ...base, layers: [{ id: "price", kind: "text", box: [0, 0, 10, 10], text: "x", lang: "he", family: "Heebo" }, { id: "g", kind: "group", box: [0, 0, 10, 10] }] };
    const r = L.LayerDoc.safeParse(raw);
    expect(r.success).toBe(false);
    const msg = explainIssues(r.error!.issues, raw);
    expect(msg).toContain('layers[0].size (text layer "price"): "size" is required and missing');
    expect(msg).toContain("received nothing (the field is missing)");
    expect(msg).toContain('layers[1].children (group layer "g")');
    expect(msg).toMatch(/A valid example:\n  text: \{"id":"price"/);
    expect(msg).toContain("[0,0] is the group's top-left corner");
  });
});

describe("7D.5 rounds: technical rounds do not use the design rounds", () => {
  const block = [{ check: "overlap" as const, detail: '"a" and "b" overlap', severity: "block" as const }];
  it("a render after a blocked round (no critique since) is a technical round", () => {
    const q = makeQuota();
    expect(q.take("p")).toBeNull(); // design round 1
    q.done("p", block);
    expect(q.take("p")).toBeNull(); // technical round 1
    expect(q.state("p")).toMatchObject({ art: 1, tech: 1 });
    q.done("p", []);
    q.critiqued("p");
    expect(q.take("p")).toBeNull(); // design round 2 (the art fix)
    q.done("p", []);
    expect(q.take("p")).toMatch(/first round and one fix/);
  });
  it("stops when the same blocking findings come back, and after its own limit", () => {
    const q = makeQuota();
    q.take("p");
    q.done("p", block);
    q.take("p");
    q.done("p", block); // the same fault again
    expect(q.take("p")).toMatch(/same blocking findings/);
    const q2 = makeQuota();
    q2.take("x");
    for (let i = 0; i < MAX_TECH_ROUNDS_PER_PIECE; i++) { q2.done("x", [{ ...block[0], detail: `fault ${"abcdef"[i]}` }]); expect(q2.take("x")).toBeNull(); }
    q2.done("x", [{ ...block[0], detail: "fault z" }]);
    expect(q2.take("x")).toMatch(/technical fix rounds/);
  });
});
