import { describe, expect, it } from "vitest";
import { PLANS } from "../shared/plans";
import { PAID, payback, worth } from "../shared/worth";

describe("what it saves", () => {
  it("counts only what they pay for, against the smallest plan that includes it", () => {
    expect(worth({ posts: 800, booking: 99 })).toEqual({ plan: "starter", today: 899, ours: 169, left: 730 });
    expect(worth(Object.fromEntries(PAID.map((p) => [p.key, p.month])))).toEqual({ plan: "pro", today: 3053, ours: 399, left: 2654 });
  });
  it("says so when it saves nothing", () => {
    expect(worth({ phone: 159 }).left).toBe(-240);
    expect(worth({})).toEqual({ plan: "starter", today: 0, ours: 169, left: -169 });
  });
  it("the plan it names really includes it", () => {
    expect(PLANS.pro.phoneMinutes).toBeGreaterThanOrEqual(60);
    expect(PLANS.starter.phoneMinutes).toBe(0);
    expect([PLANS.pro.customDomain, PLANS.starter.customDomain]).toEqual([true, false]);
    expect(PLANS.starter.media).toBeGreaterThan(0);
  });
  it("how many customers bring it back", () => {
    expect([payback(399, 250), payback(169, 200), payback(169, 0)]).toEqual([2, 1, null]);
  });
});
