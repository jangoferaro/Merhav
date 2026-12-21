/**
 * T22: the story interface and the split price, on real Chromium renders (no model, no network).
 *   - price, terms, brand or call to action under a story's interface blocks "ready" (named), other text is a note;
 *   - the code autofix moves a top-level text box into the safe area, so the same piece passes after it;
 *   - a price whose number and currency are on two lines on screen blocks; one in two sizes on one baseline does not;
 *     the local fix of raw HTML keeps a wrapped price on one line.
 * Both markets.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "t22-gate-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../../../env");
ENV.dataDir = tmp;
const { openDb, setDb } = await import("../../../db");
setDb(openDb(":memory:"));
const L = await import("../../visual/layers");
const { inspectPage } = await import("../../studio/render");
const { techCheck } = await import("../techCheck");
const { fixDoc, measure, localFix } = await import("../autofix");

type M = "he" | "it";
const T = (lang: M, id: string, box: number[], text: string, size: number, x: Record<string, unknown> = {}) => ({ id, kind: "text", box, text, size, lang, family: lang === "he" ? "Heebo" : "Inter Var", fill: "#141414", weight: 600, ...x });
const story = (m: M, layers: unknown[]) => L.LayerDoc.parse({ width: 1080, height: 1920, background: "#F4EFE6", layers });
async function gate(doc: ReturnType<typeof story>) {
  const ins = await inspectPage(L.compile("ws_t22", doc).html, 1080, 1920, { prepare: L.FIT_AND_PROBE });
  return techCheck(ins, { w: 1080, h: 1920 }, "story", { intent: L.checkIntent(doc) });
}
const W = { he: { h: "ערב ג'אז", price: "כניסה 40 ₪", cta: "הזמנה בקישור בביו", note: "בכל יום שישי" }, it: { h: "Venerdì jazz", price: "Ingresso 8 €", cta: "Prenota al bancone", note: "Ogni venerdì sera" } };

describe.each(["he", "it"] as M[])("T22 story interface (%s)", (m) => {
  it("price and call to action under the interface block, named; a plain line there is a note", async () => {
    const doc = story(m, [T(m, "h", [80, 700, 920, 200], W[m].h, 120, { weight: 800, role: "headline" }), T(m, "note", [80, 80, 920, 80], W[m].note, 48, { role: "message" }), { id: "g", kind: "group", box: [80, 1660, 920, 200], children: [T(m, "price", [0, 20, 920, 90], W[m].price, 64, { role: "price" }), T(m, "cta", [0, 110, 920, 70], W[m].cta, 48, { role: "cta" })] }]);
    const f = (await gate(doc)).filter((x) => x.check === "safe_zone");
    const blocks = f.filter((x) => x.severity === "block").map((x) => x.detail);
    expect(blocks.some((d) => d.startsWith(`"${W[m].price}" is the price, under the app's interface`))).toBe(true);
    expect(blocks.some((d) => d.startsWith(`"${W[m].cta}" is the call to action`))).toBe(true);
    expect(f.filter((x) => x.severity === "warn").map((x) => x.detail).join(" ")).toContain(W[m].note.split(" ")[0]);
    expect(blocks.join(" ")).not.toContain(W[m].note);
  }, 60_000);

  it("the code autofix moves a top-level price box into the safe area; after it nothing blocks", async () => {
    const doc = story(m, [T(m, "h", [80, 700, 920, 200], W[m].h, 120, { weight: 800, role: "headline" }), T(m, "price", [80, 1720, 920, 90], W[m].price, 64, { role: "price" })]);
    expect((await gate(doc)).some((x) => x.check === "safe_zone" && x.severity === "block")).toBe(true);
    const fx = await fixDoc("ws_t22", doc, "story", { brandName: "x" });
    expect(fx.applied.join(" ")).toMatch(/price: moved \d+px up out of the story's interface/);
    expect(fx.tech.filter((x) => x.severity === "block")).toEqual([]);
  }, 90_000);
});

describe("T22 a price split over two lines", () => {
  const he = (body: string) => `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:Heebo;direction:rtl;color:#141414;padding:80px">${body}</div>`;
  const it_ = (body: string) => `<div style="position:absolute;inset:0;background:#F4EFE6;font-family:'Inter Var',Inter;color:#141414;padding:80px">${body}</div>`;

  it("he and it: number and currency on two lines block (named); a two-size price on one baseline does not", async () => {
    const a = await measure("he", "portrait", he(`<p style="font-size:64px;margin:0">זוגית 89<br>₪</p>`));
    expect(a.tech.find((x) => x.check === "price_split")?.detail).toMatch(/^"89 ₪" is split over two lines/);
    const b = await measure("it", "portrait", it_(`<p style="font-size:64px;margin:0">Spritz 12,90<br>€</p>`));
    expect(b.tech.find((x) => x.check === "price_split")?.detail).toMatch(/^"12,90 €" is split over two lines/);
    const c = await measure("he", "portrait", he(`<p style="margin:0;font-weight:800"><span style="font-size:220px">420</span> <span style="font-size:60px">₪</span></p>`));
    expect(c.tech.filter((x) => x.check === "price_split")).toEqual([]);
    const d = await measure("it", "portrait", it_(`<p style="margin:0;font-weight:800"><span style="font-size:200px">45</span><span style="font-size:60px">,00 €</span></p>`));
    expect(d.tech.filter((x) => x.check === "price_split")).toEqual([]);
  }, 90_000);

  it("he and it: a price that wrapped in raw HTML is kept on one line by the local fix", async () => {
    for (const [m, html, price] of [["it", it_(`<p style="font-size:56px;margin:0;width:470px">Spritz e stuzzichini 12,90 €</p>`), "12,90 €"], ["he", he(`<p style="font-size:52px;margin:0;width:520px">ארוחת בוקר זוגית רק 89 ₪ כולל שתייה</p>`), "89 ₪"]] as const) {
      const before = await measure(m, "portrait", html);
      expect(before.tech.some((x) => x.check === "price_split")).toBe(true);
      const fx = await localFix(m, "portrait", html);
      expect(fx.applied).toContain(`kept on one line "${price}"`);
      expect(fx.tech.filter((x) => x.check === "price_split")).toEqual([]);
    }
  }, 120_000);
});
