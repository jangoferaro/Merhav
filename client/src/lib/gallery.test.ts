import { describe, expect, it } from "vitest";
import { placeFor, rowsOf } from "./gallery";

describe("the gallery's rows", () => {
  const width = (ratios: number[], r: { from: number; to: number; height: number }, gap: number) => ratios.slice(r.from, r.to).reduce((n, x) => n + x * r.height, 0) + gap * (r.to - r.from - 1);

  it("fill the page from side to side, hold every picture once, and are hardly ever higher than asked", () => {
    const ratios = [1, 0.56, 1.5, 1, 2, 0.75, 1, 1, 0.56, 1.33, 1.91, 1, 0.8, 0.56, 1];
    for (const [w, high] of [[358, 150], [1100, 220], [700, 200]]) {
      const rows = rowsOf(ratios, w, high, 8);
      expect(rows.map((r) => [r.from, r.to]).flat()).toEqual([0, ...rows.slice(0, -1).flatMap((r) => [r.to, r.to]), ratios.length]);
      for (const r of rows.slice(0, -1)) expect(r.height).toBeLessThanOrEqual(high);
      expect(rows.at(-1)!.height).toBeLessThanOrEqual(high * 1.2);
      for (const r of rows.slice(0, -1)) expect(width(ratios, r, 8)).toBeCloseTo(w, 3);
      expect(width(ratios, rows.at(-1)!, 8)).toBeLessThanOrEqual(w + 0.001);
    }
  });
  it("a last row that is nearly full is made full, and one picture alone is not blown up to the whole page", () => {
    const [r] = rowsOf([1, 1.5, 2], 1000, 200, 8);
    expect([r.to, width([1, 1.5, 2], r, 8)]).toEqual([3, 1000]);
    expect(rowsOf([1], 1000, 220, 8)).toEqual([{ from: 0, to: 1, height: 220 }]);
    expect(rowsOf([], 1000, 220, 8)).toEqual([]);
  });
  it("a strip and a tower are given an ordinary place", () => {
    expect([placeFor(8), placeFor(0.1), placeFor(1.5)]).toEqual([2.6, 0.5, 1.5]);
  });
});
