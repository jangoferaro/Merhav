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

describe("Italian lunch break", () => {
  it("no calls between 13 and 15 in Italy", async () => {
    const { db, setDb, openDb } = await import("./db");
    setDb(openDb(":memory:"));
    const { inCallingHours } = await import("./modules/leadCallback");
    db().prepare("INSERT OR IGNORE INTO workspaces (id, name, locale, plan, created_at) VALUES ('lunch','Bar','it','business',0)").run();
    expect(inCallingHours("lunch", Date.UTC(2026, 11, 9, 12, 30))).toBe(false); // Wed 13:30 Rome
    expect(inCallingHours("lunch", Date.UTC(2026, 11, 9, 14, 30))).toBe(true); // Wed 15:30 Rome (8 Dec is a holiday)
  });
});
