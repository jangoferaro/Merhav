/**
 * 7D.11: separate text blocks too close to each other. Measured on the render (the letters, not the line boxes),
 * read by type size, by role and by the size the ad is seen at in a phone feed; declared lockups are not faults.
 * The Harsit case: after the fix the call to action ran into the brand name.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "spacing11-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const S = await import("./modules/visual/textSpacing");
const L = await import("./modules/visual/layers");
const V = await import("./modules/visual/verifyFix");

const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });
const blk = (id: string, text: string, size: number, b: ReturnType<typeof box>) => ({ id, text, size, ink: b });

describe("7D.11 the rule (pure)", () => {
  it("a call to action that runs into the brand is a fault that blocks (Harsit, 1080 canvas)", () => {
    const f = S.textSpacing([blk("cta", "כתבו לנו בהודעה פרטית ←", 34, box(70, 1217, 790, 1267)), blk("wordmark", "חרסית", 40, box(795, 1218, 1010, 1265))], { canvasW: 1080, brandName: "חרסית" });
    expect(f).toHaveLength(1);
    expect(f[0].roles).toEqual(["info", "brand"]);
    expect(f[0].severity).toBe("block");
    expect(f[0].detail).toContain("phone feed");
  });
  it("the same pair 25px apart is fine", () => {
    expect(S.textSpacing([blk("cta", "כתבו לנו", 34, box(70, 1250, 765, 1300)), blk("wordmark", "חרסית", 34, box(790, 1250, 1010, 1300))], { canvasW: 1080, brandName: "חרסית" })).toEqual([]);
  });
  it("a headline and its subline may sit closer than two separate units (role)", () => {
    const pair = (a: string, b: string, gap: number) => S.textSpacing([blk("h", a, 80, box(60, 100, 1000, 180)), blk("s", b, 40, box(60, 180 + gap, 1000, 220 + gap))], { canvasW: 1080 });
    expect(pair("Il pane di ieri", "fatto oggi, come allora", 14)).toEqual([]); // 0.3 × 40 = 12
    expect(pair("Il pane di ieri", "€ 4,50 al chilo", 14)).toHaveLength(1); // a price is a separate unit: 0.5 × 40 = 20
    expect(pair("Il pane di ieri", "€ 4,50 al chilo", 14)[0].severity).toBe("warn"); // tight, not touching
  });
  it("the need grows with the type size", () => {
    const at = (size: number) => S.textSpacing([blk("a", "שעות פתיחה", size, box(60, 100, 1000, 100 + size)), blk("b", "טלפון 03-5555555", size, box(60, 130 + size, 1000, 130 + 2 * size))], { canvasW: 1080 });
    expect(at(40)).toEqual([]); // 30 ≥ 0.5 × 40
    expect(at(90)).toHaveLength(1); // 30 < 0.5 × 90
  });
  it("the size the ad is seen at: the same gap on a smaller canvas is further apart in a feed", () => {
    const at = (w: number) => S.textSpacing([blk("a", "ciao", 10, box(0, 0, 100, 10)), blk("b", "mondo", 10, box(0, 18, 100, 28))], { canvasW: w });
    expect(at(2160)).toHaveLength(1); // 8px on a 2160 canvas ≈ 1.4 CSS px
    expect(at(540)).toEqual([]); // 8px on a 540 canvas ≈ 5.8 CSS px, and 8 ≥ 0.3 × 10
  });
  it("declared lockups and ink on ink are not spacing faults", () => {
    const a = blk("big", "ESTATE", 120, box(60, 100, 1000, 220));
    const b = blk("small", "saldi", 60, box(60, 222, 1000, 282));
    expect(S.textSpacing([a, b], { canvasW: 1080 })).toHaveLength(1);
    expect(S.textSpacing([a, b], { canvasW: 1080, lockups: [["big", "small"]] })).toEqual([]);
    expect(S.textSpacing([a, blk("on", "x", 60, box(100, 150, 300, 210))], { canvasW: 1080 })).toEqual([]);
  });
});

/** A small ad drawn for real: two text blocks side by side or one above the other. */
async function drawn(layers: unknown[], intent: Record<string, unknown> = {}) {
  const doc = L.LayerDoc.parse({ width: 1080, height: 1350, background: "#f4efe8", layers, intent });
  const c = await L.compose("ws11", doc);
  return { doc, probe: c.probe };
}
const text = (id: string, t: string, b: number[], size: number, extra: Record<string, unknown> = {}) => ({ kind: "text", id, text: t, lang: "he", family: "Heebo", size, weight: 700, fill: "#2a1a10", fit: "none", align: "end", box: b, ...extra });

describe("7D.11 measured on the render", () => {
  it("the glyph box is tighter than the line box (what the eye sees)", async () => {
    const { probe } = await drawn([text("a", "סדנה פרטית לשניים", [70, 300, 940, 60], 40)]);
    const t = probe.layers.find((l) => l.id === "a")!.text!;
    expect(t.glyph).toBeTruthy();
    expect(t.glyph!.y0).toBeGreaterThan(t.ink.y0);
    expect(t.glyph!.y1).toBeLessThanOrEqual(t.ink.y1);
  });
  it("a fix that pushes the call to action into the brand is reported; the same fix with room is not", async () => {
    // In Hebrew "start" is the right edge: the call to action ends where its box ends; the brand starts at its box's left.
    const brand = text("wordmark", "חרסית", [790, 1220, 220, 60], 40);
    const before = await drawn([text("cta", "כתבו לנו לתיאום ←", [70, 1250, 690, 56], 31, { align: "start" }), brand]);
    const tight = await drawn([text("cta", "כתבו לנו לתיאום ←", [70, 1224, 720, 56], 34, { align: "start" }), brand]);
    const roomy = await drawn([text("cta", "כתבו לנו לתיאום ←", [70, 1224, 690, 56], 34, { align: "start" }), brand]);
    const flat = (d: typeof before) => new Map(d.doc.layers.map((l) => [l.id, l as never]));
    const changes = [L.LayerChange.parse({ set: { id: "cta", box: [70, 1224, 720, 56], size: 34 } })];
    const r = V.verifyChanges({ before: before.doc, beforeProbe: before.probe, changes, after: tight.doc, afterProbe: tight.probe, brandName: "חרסית" });
    expect(r.checks.find((c) => c.what === "text spacing")?.ok).toBe(false);
    expect(r.text).toContain("NOT AS ASKED cta×wordmark text spacing");
    const ok = V.verifyChanges({ before: before.doc, beforeProbe: before.probe, changes: [L.LayerChange.parse({ set: { id: "cta", box: [70, 1224, 690, 56], size: 34 } })], after: roomy.doc, afterProbe: roomy.probe, brandName: "חרסית" });
    expect(ok.checks.find((c) => c.what === "text spacing")).toBeUndefined();
    expect(S.textSpacing(V.probeBlocks(tight.probe, flat(tight)), { canvasW: 1080, brandName: "חרסית" })[0]?.a).toBe("cta");
  });
  it("type sizes are measured as set on the render (the three Harsit sizes were unmeasured offline)", async () => {
    const before = await drawn([text("how", "גם אם מעולם לא נגעתם בחימר", [70, 1005, 940, 104], 29)]);
    const after = await drawn([text("how", "גם אם מעולם לא נגעתם בחימר", [70, 1005, 940, 104], 33)]);
    const r = V.verifyChanges({ before: before.doc, beforeProbe: before.probe, changes: [L.LayerChange.parse({ set: { id: "how", size: 33 } })], after: after.doc, afterProbe: after.probe });
    const c = r.checks.find((x) => x.what === "type size")!;
    expect(c.ok).toBe(true);
    expect(c.drawn).toBe("33px");
  });
});
