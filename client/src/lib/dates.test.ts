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

describe("todayIn", () => {
  it("00:30 in Israel is already the next day there (UTC is still the day before)", async () => {
    const { todayIn } = await import("./dates");
    const at = Date.UTC(2026, 11, 15, 22, 30); // 16 Dec 00:30 in Jerusalem
    expect(todayIn("Asia/Jerusalem", at)).toBe("2026-12-16");
    expect(todayIn("Europe/Rome", at)).toBe("2026-12-15");
  });
});
