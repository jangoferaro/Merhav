/** 7D.5-D part 5: the product layer checked on its own, and what covers it sorted apart (not called "structural"). */
import { describe, expect, it } from "vitest";
import { splitAt, coverOf, COVER } from "./modules/visual/preserve";
import { LayerDoc } from "./modules/visual/layers";

const doc = LayerDoc.parse({
  width: 100,
  height: 100,
  layers: [
    { id: "bg", kind: "shape", shape: "rect", x: 0, y: 0, w: 100, h: 100, fill: "#222" },
    { id: "g", kind: "group", x: 0, y: 0, w: 100, h: 100, children: [
      { id: "under", kind: "shape", shape: "rect", x: 0, y: 0, w: 10, h: 10, fill: "#333" },
      { id: "tape", kind: "image", assetId: "a".repeat(24), x: 10, y: 10, w: 80, h: 80, protected: true },
      { id: "sticker", kind: "shape", shape: "rect", x: 40, y: 40, w: 20, h: 20, fill: "#fff" },
    ] },
    { id: "cta", kind: "shape", shape: "rect", x: 0, y: 90, w: 100, h: 10, fill: "#f80" },
  ],
});
const hidden = (d: { layers: unknown[] }) => {
  const out: Record<string, boolean> = {};
  const walk = (ls: { id: string; hidden: boolean; children?: unknown[] }[]) => ls.forEach((l) => { out[l.id] = l.hidden; if (l.children) walk(l.children as never); });
  walk(d.layers as never);
  return out;
};

describe("split in paint order", () => {
  it("below keeps the product and what is under it; above keeps only what is painted over it", () => {
    const { below, above, aboveIds } = splitAt(doc, "tape");
    expect(hidden(below)).toEqual({ bg: false, g: false, under: false, tape: false, sticker: true, cta: true });
    expect(hidden(above)).toEqual({ bg: true, g: false, under: true, tape: true, sticker: false, cta: false });
    expect(aboveIds).toEqual(["sticker", "cta"]);
    expect(above.background).toBe("rgba(0,0,0,0)");
  });
});

const W = 100;
const masks = (product: (x: number, y: number) => boolean, over: (x: number, y: number) => boolean) => {
  const p = Buffer.alloc(W * W), a = Buffer.alloc(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { p[y * W + x] = product(x, y) ? 255 : 0; a[y * W + x] = over(x, y) ? 255 : 0; }
  return [p, a] as const;
};
const box = (x0: number, y0: number, x1: number, y1: number) => (x: number, y: number) => x >= x0 && x < x1 && y >= y0 && y < y1;
const product = box(10, 10, 90, 90);

describe("what covers the product", () => {
  it("nothing over it", () => {
    expect(coverOf(...masks(product, () => false), W, W, [], []).kind).toBe("none");
  });
  it("a small corner tag is an overlay (allowed)", () => {
    const r = coverOf(...masks(product, box(80, 80, 90, 90)), W, W, ["tag"], []);
    expect(r.kind).toBe("overlay");
    expect(r.coveredPct).toBeLessThanOrEqual(COVER.overlayPct);
  });
  it("a sticker on the centre that nobody declared is refused as a cover, with what to do", () => {
    const r = coverOf(...masks(product, box(35, 35, 65, 65)), W, W, ["sticker"], []);
    expect(r.kind).toBe("undeclared");
    expect(r.note).toMatch(/declare it in intent\.covers with why/);
  });
  it("the same sticker declared with why is allowed and reported", () => {
    const r = coverOf(...masks(product, box(35, 35, 65, 65)), W, W, ["sticker"], [{ layer: "sticker", why: "covers the blank label" }]);
    expect(r.kind).toBe("declared");
    expect(r.note).toMatch(/covers the blank label/);
  });
  it("a declared cover over most of the product, or its centre, goes to the owner", () => {
    const r = coverOf(...masks(product, box(10, 10, 90, 70)), W, W, ["big"], [{ layer: "big", why: "a large banner on purpose" }]);
    expect(r.kind).toBe("owner_review");
    expect(r.note).toMatch(/the owner decides before publishing/);
  });
  it("a declaration for another layer does not count", () => {
    const r = coverOf(...masks(product, box(35, 35, 65, 65)), W, W, ["sticker"], [{ layer: "other", why: "something else entirely" }]);
    expect(r.kind).toBe("undeclared");
  });
});
