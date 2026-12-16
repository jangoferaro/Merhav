/** 7D.13-H (QA): a stay's nights read as local dates (he / it), not ISO strings with an arrow. */
import { describe, expect, it } from "vitest";
import { stayRange } from "./dates";

describe("stayRange", () => {
  it("he: day and Hebrew month, no ISO dates", () => {
    const s = stayRange("he-IL", "2026-12-26", "2026-12-28");
    expect(s).toMatch(/26/);
    expect(s).toMatch(/28/);
    expect(s).toMatch(/[֐-׿]/);
    expect(s).not.toMatch(/2026-12/);
  });
  it("it: across months, Italian month names", () => {
    const s = stayRange("it-IT", "2026-12-30", "2027-01-02");
    expect(s).toMatch(/dic/);
    expect(s).toMatch(/gen/);
    expect(s).not.toMatch(/→|2026-12/);
  });
  it("a bad date is shown as written", () => {
    expect(stayRange("it-IT", "x", "y")).toBe("x – y");
  });
});
