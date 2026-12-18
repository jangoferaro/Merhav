/** 7D.14 T3: the margin arithmetic (calculated; no money). */
import { describe, expect, it } from "vitest";
const M = await import("./margins");

describe("margin scenarios", () => {
  it("revenue before VAT and the allowed cost per margin, both markets", () => {
    expect(M.revenue("starter", "he").local).toBeCloseTo(169 / 1.18, 6);
    expect(M.revenue("starter", "it").usd).toBeCloseTo(39 * 1.08, 6);
    for (const plan of ["starter", "pro", "business"] as const)
      for (const market of ["he", "it"] as const)
        for (const m of [0.6, 0.7, 0.75, 0.8]) expect(M.allowedCost(plan, market, m).usd).toBeCloseTo(M.revenue(plan, market).usd * (1 - m), 9);
  });

  it("the turn model: a fully warm prefix costs less than a cold one; split never costs more than auto when the prefix is warm", () => {
    const s = M.SHAPES.customer;
    expect(M.turnUsd(s, "opus", "split5m", 0, 1)).toBeLessThan(M.turnUsd(s, "opus", "split5m", 0, 0));
    expect(M.turnUsd(s, "opus", "split5m", 0.45, 0)).toBeCloseTo(M.turnUsd(s, "opus", "auto", 0.45, 0), 9);
    expect(M.turnUsd(s, "opus", "split5m", 0.45, 0.6)).toBeLessThan(M.turnUsd(s, "opus", "auto", 0.45, 0));
    // A cold 1-hour write costs more than a cold 5-minute one.
    expect(M.turnUsd(s, "opus", "split1h", 0, 0)).toBeGreaterThan(M.turnUsd(s, "opus", "split5m", 0, 0));
  });

  it("output dominates a customer turn on Opus (calculated)", () => {
    const s = M.SHAPES.customer;
    const all = M.turnUsd(s, "opus", "auto", 0.45, 0);
    expect((s.out * 20) / 1e6 / all).toBeGreaterThan(0.5);
  });

  it("warm chance grows with traffic and TTL", () => {
    expect(M.warmChance(120, 5)).toBeGreaterThan(M.warmChance(8, 5));
    expect(M.warmChance(8, 60)).toBeGreaterThan(M.warmChance(8, 5));
  });
});
