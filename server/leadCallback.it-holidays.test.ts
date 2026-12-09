import { describe, expect, it } from "vitest";
import { italianHoliday } from "./modules/leadCallback";

describe("Italian callback holidays", () => {
  it("knows the fixed feste nazionali and Easter Monday", () => {
    expect(italianHoliday("2026-12-25")).toBe(true);
    expect(italianHoliday("2027-04-25")).toBe(true);
    expect(italianHoliday("2026-04-06")).toBe(true); // Pasquetta 2026
    expect(italianHoliday("2027-03-29")).toBe(true); // Pasquetta 2027
    expect(italianHoliday("2026-12-09")).toBe(false);
  });
});
