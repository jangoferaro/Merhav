import { describe, expect, it } from "vitest";
import { MEANING_CHECKS } from "./modules/studio/artDirection";
import H from "./modules/studio/refs/ad/hypotheses.json";

describe("meaning of visual elements", () => {
  it("asks whether each element shows the exact service and whether it could mislead", () => {
    const t = MEANING_CHECKS.join(" ");
    expect(t).toMatch(/exact service/);
    expect(t).toMatch(/mislead/);
  });
});

describe("experiment results", () => {
  it("are kept as open hypotheses, never as rules", () => {
    expect(H.entries.length).toBeGreaterThanOrEqual(5);
    for (const e of H.entries) {
      expect(e.status).toBe("hypothesis");
      expect(e.next_test.length).toBeGreaterThan(10);
    }
  });
});
