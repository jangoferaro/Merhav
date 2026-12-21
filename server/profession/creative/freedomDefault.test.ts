/** Release 2026-12-21: CREATIVE_FREEDOM is on unless the operator sets it off (the rollback). */
import { afterAll, describe, expect, it } from "vitest";
import { creativeFreedom } from "./switches";

const was = process.env.CREATIVE_FREEDOM;
afterAll(() => void (process.env.CREATIVE_FREEDOM = was));

describe("CREATIVE_FREEDOM default", () => {
  it("unset or empty: on", () => {
    delete process.env.CREATIVE_FREEDOM;
    expect(creativeFreedom()).toBe(true);
    process.env.CREATIVE_FREEDOM = "";
    expect(creativeFreedom()).toBe(true);
  });
  it("off, 0 or false: off (rollback)", () => {
    for (const v of ["off", "OFF", "0", "false", "no"]) {
      process.env.CREATIVE_FREEDOM = v;
      expect(creativeFreedom()).toBe(false);
    }
  });
  it("on: on", () => {
    process.env.CREATIVE_FREEDOM = "on";
    expect(creativeFreedom()).toBe(true);
  });
});
