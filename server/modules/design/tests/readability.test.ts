/**
 * T5: the readability gate (owner decision). Real Chromium renders, no model: effective size after transforms and
 * fitting, scaling to other canvas sizes, thin weights, contrast, decorative marks (never for price, terms, brand
 * or call to action), the autofix toward 32/28 px, and the owner's explanation in both markets.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "readability-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../../env");
ENV.dataDir = tmp;
const L = await import("../../visual/layers");
const { inspectPage } = await import("../../studio/render");
const { techCheck, FORMAT_SPECS } = await import("../techCheck");
const { readThresholds, readability, readabilityBlocks, essentialWhy, decorativeMark } = await import("../readability");
const { fixDoc } = await import("../autofix");

const T = (id: string, box: number[], text: string, size: number, extra: Record<string, unknown> = {}) => ({ id, kind: "text", box, text, size, lang: "he", family: "Heebo", fill: "#141414", weight: 500, ...extra });
async function check(layers: unknown[], o: { w?: number; h?: number; intent?: Record<string, unknown>; brandName?: string } = {}) {
  const w = o.w ?? 1080, h = o.h ?? 1350;
  const doc = L.LayerDoc.parse({ width: w, height: h, background: "#F4EFE6", layers, intent: o.intent ?? {} });
  const ins = await inspectPage(L.compile("ws_read", doc).html, w, h, { prepare: L.FIT_AND_PROBE });
  const tech = techCheck(ins, { w, h }, "portrait", { intent: L.checkIntent(doc), brandName: o.brandName });
  return { ins, tech, doc, read: tech.filter((f) => f.check === "legibility" || f.check === "contrast") };
}
const blocksOn = (tech: { check: string; detail: string; severity: string }[], text: string) => tech.filter((f) => f.severity === "block" && f.detail.startsWith(`"${text}`));
const warnsOn = (tech: { check: string; detail: string; severity: string }[], text: string) => tech.filter((f) => f.severity === "warn" && f.detail.startsWith(`"${text}`));

describe("T5 readability gate", () => {
  it("thresholds: 28/32 at 1080, scaled by the narrow side for other sizes", () => {
    expect(readThresholds(1080, 1350)).toEqual({ min: 28, target: 32 });
    expect(readThresholds(1920, 1080)).toEqual({ min: 28, target: 32 });
    expect(readThresholds(540, 675)).toEqual({ min: 14, target: 16 });
    expect(readThresholds(2160, 2700).min).toBe(56);
    for (const f of Object.values(FORMAT_SPECS)) expect([f.minText, f.targetText]).toEqual([28, 32]);
  });

  it("1080 portrait: 24px blocks, 30px warns (under the 32px target), 34px passes", { timeout: 60_000 }, async () => {
    const { read } = await check([T("a", [80, 200, 900, 60], "שורה בגודל עשרים וארבע", 24), T("b", [80, 400, 900, 60], "שורה בגודל שלושים", 30), T("c", [80, 600, 900, 70], "שורה בגודל שלושים וארבע", 34)]);
    expect(blocksOn(read, "שורה בגודל עשרים וארבע")).toHaveLength(1);
    expect(blocksOn(read, "שורה בגודל שלושים")).toHaveLength(0);
    expect(read.some((f) => f.severity === "warn" && f.detail.includes("שורה בגודל שלושים\" at 30px"))).toBe(true);
    expect(read.filter((f) => f.detail.includes("וארבע\" at 34"))).toEqual([]);
  });

  it("measures the EFFECTIVE size: a 40px text in a group scaled 0.5 blocks; a layer scaled 2x lets 16px type pass", { timeout: 60_000 }, async () => {
    const grp = { id: "g", kind: "group", box: [80, 200, 900, 200], scale: 0.5, anchor: { x: 0, y: 0 }, children: [T("small", [0, 0, 900, 80], "טקסט בתוך קבוצה מוקטנת", 40)] };
    const big = T("big", [80, 700, 450, 60], "טקסט מוגדל", 16, { scale: 2, anchor: { x: 0, y: 0 } });
    const { ins, read } = await check([grp, big]);
    const run = ins.runs.find((r) => r.text.includes("מוקטנת"))!;
    expect(run.size).toBe(40);
    expect(run.eff).toBeCloseTo(20, 0);
    expect(blocksOn(read, "טקסט בתוך קבוצה מוקטנת")[0].detail).toMatch(/at 20px \(font 40px, drawn at 20px/);
    expect(ins.runs.find((r) => r.text.includes("מוגדל"))!.eff).toBeCloseTo(32, 0);
    expect(blocksOn(read, "טקסט מוגדל")).toEqual([]);
  });

  it("measures text after the engine fits it (fit: box in a small box ends small and blocks)", { timeout: 60_000 }, async () => {
    const { ins, read } = await check([T("fitted", [80, 300, 300, 30], "טקסט שהותאם לתיבה קטנה מאוד", 120, { fit: "box", wrap: "manual" })]);
    const run = ins.runs.find((r) => r.text.includes("שהותאם"))!;
    expect(run.eff!).toBeLessThan(28);
    expect(blocksOn(read, "טקסט שהותאם")).toHaveLength(1);
  });

  it("other canvas sizes: a 540px canvas checked as a 1080 portrait (export resize) needs 14px there", { timeout: 60_000 }, async () => {
    const { read } = await check([T("ok", [40, 100, 450, 40], "שורה תקינה", 16), T("bad", [40, 300, 450, 40], "שורה קטנה מדי", 12)], { w: 540, h: 675 });
    expect(blocksOn(read, "שורה תקינה")).toEqual([]);
    expect(blocksOn(read, "שורה קטנה מדי")[0].detail).toMatch(/at 24px/);
  });

  it("hairline weight at small size blocks; low contrast on meaningful text blocks", { timeout: 60_000 }, async () => {
    const { read } = await check([T("thin", [80, 200, 900, 60], "Thin weight line", 36, { lang: "en", family: "Inter Var", weight: 100, axes: { wght: 100 } }), T("pale", [80, 500, 900, 60], "טקסט חיוור על רקע בהיר", 40, { fill: "#D9D2C6" })]);
    expect(blocksOn(read, "Thin weight line").some((f) => /hairline/.test(f.detail))).toBe(true);
    expect(blocksOn(read, "טקסט חיוור").some((f) => f.check === "contrast")).toBe(true);
  });

  it("decorative text is exempt; marking the PRICE decorative fails (by role, by number, by brand name, by CTA role)", { timeout: 60_000 }, async () => {
    const { read } = await check(
      [
        T("orn", [80, 150, 300, 40], "קישוט", 16, { role: "decorative" }),
        T("price", [80, 300, 400, 40], "420 ₪", 16),
        T("priceWord", [80, 450, 400, 40], "מחיר מיוחד", 16, { role: "price" }),
        T("brand", [80, 600, 400, 40], "סטודיו תמר", 16),
        T("cta", [80, 750, 400, 40], "הזמינו עכשיו", 16, { role: "cta" }),
        T("terms", [80, 900, 400, 40], "בכפוף לתקנון", 16, { role: "terms" }),
      ],
      { intent: { lowContrast: ["price", "priceWord", "brand", "cta", "terms"] }, brandName: "סטודיו תמר" }
    );
    expect(read.filter((f) => f.detail.includes("קישוט"))).toEqual([]);
    for (const [txt, what] of [["420 ₪", "a number, price or percentage"], ["מחיר מיוחד", "the price"], ["סטודיו תמר", "the brand"], ["הזמינו עכשיו", "the call to action"], ["בכפוף לתקנון", "the terms"]]) {
      const b = blocksOn(read, txt.split(" ")[0]);
      expect(read.some((f) => f.detail.startsWith(`"${txt.split(" ")[0]}`) && f.detail.includes("is marked decorative") && f.detail.includes(what)), txt).toBe(true);
      expect(b.some((f) => f.detail.includes("under the 28px minimum")), txt).toBe(true);
    }
  });

  it("a pale price marked decorative (lowContrast) still blocks on contrast; a pale ornament does not", { timeout: 60_000 }, async () => {
    const { read } = await check([T("pp", [80, 300, 600, 70], "49 ₪", 44, { fill: "#E6DFD3", role: "price" }), T("orn", [80, 600, 600, 70], "קישוט חיוור", 44, { fill: "#E6DFD3" })], { intent: { lowContrast: ["pp", "orn"] } });
    expect(read.some((f) => f.check === "contrast" && f.severity === "block" && f.detail.startsWith('"49'))).toBe(true);
    expect(read.filter((f) => f.severity === "block" && f.detail.includes("קישוט"))).toEqual([]);
  });

  it("roles come only from structured facts, never from the wording", () => {
    const base = { size: 20, weight: 400, contrast: 10, inArt: false, inLogo: false, layer: "x" };
    expect(essentialWhy({ ...base, text: "הזמינו עכשיו" }, {})).toBeNull(); // CTA-like words, no role: not guessed
    expect(essentialWhy({ ...base, text: "הזמינו עכשיו" }, { roles: { x: "cta" } })).toBe("the call to action");
    expect(essentialWhy({ ...base, text: "Bottega", inLogo: true }, {})).toMatch(/brand/);
    expect(decorativeMark({ ...base, text: "~", inArt: true }, {})).toMatch(/artwork/);
    // An art-drawn price is still checked in full.
    const f = readability([{ ...base, text: "49 €", inArt: true }], { formatW: 1080, formatH: 1350, k: 1 });
    expect(f.some((x) => x.detail.includes("is marked decorative"))).toBe(true);
    expect(f.some((x) => x.severity === "block" && x.detail.includes("under the 28px minimum"))).toBe(true);
    expect(readabilityBlocks([{ check: "legibility", severity: "block", detail: '"49 €" at 20px is under' }, { check: "overlap", severity: "block", detail: '"a" and "b" overlap' }])).toEqual(["49 €"]);
  });

  it("the owner is told in their own language why the piece stays a draft", async () => {
    const { readabilityLine } = await import("../ownerMessage");
    expect(readabilityLine("he", ["89 ₪"])).toBe('טקסט חשוב בה לא ייקרא טוב בטלפון (קטן מדי, דק מדי או חלש מול הרקע): "89 ₪". לכן היא נשארת טיוטה, ועדיין אפשר לראות אותה.');
    expect(readabilityLine("it", ["Prenota al banco"])).toBe("Sul telefono si fa fatica a leggere «Prenota al banco». Puoi vedere l’annuncio, ma resta in bozza.");
    // T16 (Giada review G281): two items, Italian quotes and "e" before the last; the Hebrew line is as before.
    expect(readabilityLine("it", ["Prenota al banco", "45 €"])).toBe("Sul telefono si fa fatica a leggere «Prenota al banco» e «45 €». Puoi vedere l’annuncio, ma resta in bozza.");
    expect(readabilityLine("it", ["a", "b", "c", "d"])).toBe("Sul telefono si fa fatica a leggere «a», «b» e «c». Puoi vedere l’annuncio, ma resta in bozza.");
  });

  it("autofix raises meaningful text to the 32px target when it fits, to the 28px minimum when it does not, and reports what is left", { timeout: 120_000 }, async () => {
    const doc = L.LayerDoc.parse({
      width: 1080, height: 1350, background: "#F4EFE6",
      layers: [
        T("roomy", [80, 300, 900, 120], "טקסט עם מקום", 20),
        // A box where 32px overflows but 28px fits on one line.
        T("tight", [80, 700, 560, 46], "שורה ארוכה שתופסת כמעט את כל התיבה", 22, { wrap: "manual" }),
        { id: "g", kind: "group", box: [80, 1000, 900, 200], scale: 0.5, anchor: { x: 0, y: 0 }, children: [T("scaled", [0, 0, 900, 120], "בקבוצה מוקטנת", 40)] },
      ],
    });
    const fx = await fixDoc("ws_read", doc, "portrait");
    const all = fx.applied.join("\n");
    expect(all).toMatch(/roomy: type raised so it reads at 32px, the target/);
    const runs = fx.ins.runs;
    expect(runs.find((r) => r.text.includes("עם מקום"))!.eff!).toBeGreaterThanOrEqual(31.5);
    // The scaled group's text: its font size is raised so it READS at the target (≈64px font at scale 0.5).
    expect(runs.find((r) => r.text.includes("מוקטנת"))!.eff!).toBeGreaterThanOrEqual(27.5);
    expect(fx.tech.filter((f) => f.severity === "block" && f.check === "legibility")).toEqual([]);
  });
});
