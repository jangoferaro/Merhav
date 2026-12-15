/**
 * 7D.5 regression: mixed-direction tokens rendered for real (Chromium) inside Hebrew and Italian sentences.
 * Each token must reach the eye whole, in its own order, and the technical check must agree.
 */
import { describe, it, expect } from "vitest";
import { compile, LayerDoc } from "./modules/visual/layers";
import { inspectPage } from "./modules/studio/render";
import { techCheck } from "./modules/design/techCheck";
import { bidiFaults, ltrUnits } from "./modules/visual/bidi";

const TOKENS = ["420 ₪", "₪420", "18 €", "€1.60", "MP4", "VHS", "4K", "10:00-13:00", "50%", "WhatsApp"];
const HE = (t: string) => `אצלנו ${t}, וגם הלאה`;
const IT = (t: string) => `Da noi ${t}, e oltre`;

async function seen(lines: string[], lang: "he" | "it", w = 1080) {
  const doc = LayerDoc.parse({
    width: w, height: 1080, background: "#ffffff",
    layers: lines.map((text, i) => ({ id: `t${i}`, kind: "text", box: [60, 40 + i * 100, w - 120, 90], text, lang, family: lang === "he" ? "Heebo" : "Inter", size: 44, wrap: "manual" })),
  });
  const { html } = compile("ws-bidi-test", doc);
  return inspectPage(html, w, 1080);
}

describe("7D.5 bidi units", () => {
  it("finds whole units; trailing punctuation stays outside", () => {
    expect(ltrUnits("תמונות MP4, VHS ו-4K")).toEqual(["MP4", "VHS", "4K"]);
    // A spaced sign follows the Hebrew sentence (the eye sees "₪ 420", as Hebrew-locale formatting); attached, it is part of the unit.
    expect(ltrUnits("סדנה ב-420 ₪ לשניכם")).toEqual(["420"]);
    expect(ltrUnits("סדנה ב-₪420 לשניכם")).toEqual(["₪420"]);
    expect(ltrUnits("בין 10:00-13:00 ו-50% הנחה")).toEqual(["10:00-13:00", "50%"]);
    expect(ltrUnits("Only Italian €1.60")).toEqual([]);
  });
  it("a broken unit is a fault: '4,MP' is not 'MP4'", () => {
    expect(bidiFaults("ממירים MP4, VHS", ["VHS ,4,MP םיריממ"])).toEqual([{ unit: "MP4", seen: "VHS ,4,MP םיריממ" }]);
    expect(bidiFaults("ממירים MP4, VHS", ["VHS ,MP4 םיריממ"])).toEqual([]);
  });

  it("renders every token whole inside a Hebrew sentence and an Italian sentence", { timeout: 60_000 }, async () => {
    const he = await seen(TOKENS.map(HE), "he");
    const it_ = await seen(TOKENS.map(IT), "it");
    for (const [i, t] of TOKENS.entries()) {
      const hb = he.bidi!.find((b) => b.layer === `t${i}`)!;
      expect(hb.lines.length, `${t} on one line (he)`).toBe(1);
      const flat = hb.lines[0].replace(/\s/g, "");
      // A spaced currency sign may stand on either side of the number (same line); everything else exactly as written.
      const spaced = t.match(/^(\d[\d.,]*) ([₪€$])$/);
      if (spaced) expect(flat.includes(spaced[1] + spaced[2]) || flat.includes(spaced[2] + spaced[1]), `${t} whole (he): ${hb.lines[0]}`).toBe(true);
      else expect(flat, `${t} whole (he)`).toContain(t.replace(/\s/g, ""));
      const ib = it_.bidi!.find((b) => b.layer === `t${i}`)!;
      expect(ib.lines[0].replace(/\s/g, ""), `${t} whole (it)`).toContain(t.replace(/\s/g, ""));
    }
    const rtl = (ins: Awaited<ReturnType<typeof seen>>) => techCheck(ins, { w: 1080, h: 1080 }, "post").filter((f) => f.check === "rtl");
    expect(rtl(he)).toEqual([]);
    expect(rtl(it_)).toEqual([]);
  });

  it("the accept run's sentence: 'MP4,' stays 'MP4,' and a price never breaks across lines", { timeout: 60_000 }, async () => {
    const ins = await seen(["מעבירים VHS, MiniDV ו-Hi8 לקובץ MP4, באיכות 4K", "סדנה זוגית 420 ₪"], "he");
    expect(ins.bidi!.find((x) => x.layer === "t0")!.lines.join("")).toMatch(/MP4/);
    const b = ins.bidi!.find((x) => x.layer === "t0")!;
    expect(b.lines.join("").replace(/\s/g, "")).toContain("MP4");
    expect(bidiFaults(b.logical, b.lines)).toEqual([]);
    // A narrow box: the price wraps as one unit, never "420" on one line and "₪" on the next.
    const narrow = LayerDoc.parse({ width: 1080, height: 1080, layers: [{ id: "p", kind: "text", box: [60, 60, 230, 400], text: "סדנה זוגית לשניים 420 ₪ לשניכם", lang: "he", family: "Heebo", size: 44 }] });
    const n = await inspectPage(compile("ws-bidi-test", narrow).html, 1080, 1080);
    const nb = n.bidi!.find((x) => x.layer === "p")!;
    expect(nb.lines.some((l) => /420₪|₪420/.test(l.replace(/\s/g, "")))).toBe(true);
  });
});
