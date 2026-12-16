/** 7D.13 E: the monthly forecast's arithmetic (scripts/studio-lab/phase7d13/E/forecast.ts). No network, no money. */
import { describe, expect, it } from "vitest";
import { ACTIONS, PROFILES, MIX, businessMonth, fleet, perReply, planRevenueUsd, savingsByRoute, unitUsd } from "../scripts/studio-lab/phase7d13/E/forecast";
import { ROUTES } from "./modules/economy/routing";

describe("7D.13 forecast", () => {
  it("unit prices are the list prices: a customer turn of 15K in / 1.5K out", () => {
    const t = ACTIONS.find((a) => a.id === "customer_turn")!;
    expect(unitUsd(t, "opus")).toBeCloseTo(0.09, 6);
    expect(unitUsd(t, "sonnet")).toBeCloseTo(0.045, 6);
    expect(unitUsd(t, "haiku")).toBeCloseTo(0.00225, 6);
    // cache reads at 0.05x on Opus: 60% read, 25% written at 1.25x
    expect(unitUsd(t, "opus", { read: 0.6, write: 0.25 })).toBeCloseTo((2250 * 4 + 9000 * 0.2 + 3750 * 5 + 1500 * 20) / 1e6, 6);
  });

  it("every action's route exists and its candidate is the one the route names", () => {
    for (const a of ACTIONS) {
      expect(ROUTES[a.route], a.route).toBeDefined();
      if (a.candidate) expect(ROUTES[a.route].model).toContain(a.candidate);
    }
  });

  it("a business month is the sum of its lines; a fleet is the mix of the three", () => {
    for (const p of PROFILES) {
      const b = businessMonth(p, "today");
      expect(b.modelUsd).toBeCloseTo(b.lines.reduce((s, l) => s + l.units * l.unitUsd, 0), 9);
      expect(businessMonth(p, "proven").modelUsd).toBeLessThan(b.modelUsd);
      expect(businessMonth(p, "aggressive").modelUsd).toBeLessThanOrEqual(businessMonth(p, "proven").modelUsd);
    }
    const f = fleet(1000, "today");
    const want = PROFILES.reduce((s, p) => s + 1000 * MIX[p.id] * businessMonth(p, "today").modelUsd, 0);
    expect(f.modelUsd).toBeCloseTo(want, 6);
    expect(fleet(10000, "today").modelUsd).toBeCloseTo(10 * f.modelUsd, 4);
  });

  it("plan revenue comes from the plan prices in the code (VAT removed in Israel)", () => {
    expect(planRevenueUsd("starter").he).toBeCloseTo(169 / 1.18 / 3.6, 6);
    expect(planRevenueUsd("business").it).toBeCloseTo(199 * 1.08, 6);
    expect(perReply().map((r) => r.aiReplies)).toEqual([600, 2000, 4000]);
  });

  it("savings are ranked and the customer turn leads", () => {
    const s = savingsByRoute();
    expect(s[0].route).toBe("agent-customer");
    for (let i = 1; i < s.length; i++) expect(s[i - 1].usdPerMonth).toBeGreaterThanOrEqual(s[i].usdPerMonth);
  });
});
