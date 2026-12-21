/**
 * T14: the overlap check and bidi-isolated text (real Chromium renders, no model).
 *
 * The layer engine puts every Latin word, number and price of a Hebrew line in its own element (bidi isolation). When
 * such a line wraps, the run that wraps is measured by the box around both of its lines, and that box "covered" the
 * isolated word on the next line: a correctly set Hebrew contact line was blocked as an overlap (T14 proof pack,
 * fixture he-bidi-layers). Runs of one text layer are no longer compared with each other. Two different layers on top
 * of each other still block, in both markets.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "overlap-bidi-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../../env");
ENV.dataDir = tmp;
const L = await import("../../visual/layers");
const { inspectPage } = await import("../../studio/render");
const { techCheck } = await import("../techCheck");

const T = (lang: "he" | "it", id: string, box: number[], text: string, size: number) => ({ id, kind: "text", box, text, size, lang, family: lang === "he" ? "Heebo" : "Inter Var", fill: "#141414", weight: 500 });
async function overlaps(layers: unknown[]) {
  const doc = L.LayerDoc.parse({ width: 1080, height: 1350, background: "#F4EFE6", layers });
  const ins = await inspectPage(L.compile("ws_t14", doc).html, 1080, 1350, { prepare: L.FIT_AND_PROBE });
  return { ins, found: techCheck(ins, { w: 1080, h: 1350 }, "portrait", { intent: L.checkIntent(doc) }).filter((f) => f.check === "overlap") };
}

describe("T14 overlap check with bidi-isolated text", () => {
  it("he: a wrapped line with isolated Latin words is not an overlap with itself", async () => {
    const { ins, found } = await overlaps([T("he", "p3", [80, 610, 920, 140], "הזמנות ב-WhatsApp או ב-Instagram (@cafe_demo).", 44)]);
    // The premise: the line really wraps and is drawn as several runs of one layer.
    expect(ins.runs.filter((r) => r.layer === "p3").length).toBeGreaterThan(2);
    expect(new Set(ins.runs.filter((r) => r.layer === "p3").map((r) => Math.round(r.box.y0))).size).toBeGreaterThan(1);
    expect(found).toEqual([]);
  }, 60_000);

  it("it: a wrapped line with a price kept whole is not an overlap with itself", async () => {
    const { found } = await overlaps([T("it", "p1", [80, 330, 420, 200], "Due caffè e un cornetto a soli 3,50 € fino a domenica", 48)]);
    expect(found).toEqual([]);
  }, 60_000);

  it("he and it: two different layers on top of each other still block", async () => {
    for (const m of ["he", "it"] as const) {
      const { found } = await overlaps([T(m, "h", [80, 300, 920, 160], m === "he" ? "קפה קר בקיץ" : "Caffè freddo", 120), T(m, "price", [80, 340, 920, 80], m === "he" ? "רק 16 ₪" : "Solo 3 €", 64)]);
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((f) => f.severity === "block")).toBe(true);
    }
  }, 60_000);
});
