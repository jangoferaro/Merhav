/**
 * 7D.13-R: a date that is not on the calendar ("June 31", "Feb 30") is refused for a stay. Before, the
 * nights were counted from it by date arithmetic that skipped a real night: a stay "2027-06-31 → 2027-07-03"
 * held 06-31 and 07-02 but not 07-01, so the unit could be sold twice for the night of July 1.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const lodging = await import("../modules/lodging");

type Tool = { name: string; run: (x: object) => Promise<string> };
const t = (ws: string, conv: string, name: string) => (lodging.stayTools(ws, conv, {}) as unknown as Tool[]).find((x) => x.name === name)!;
const active = (ws: string) => (db().prepare("SELECT count(*) AS n FROM stays WHERE workspace_id = ? AND status IN ('pending','confirmed')").get(ws) as { n: number }).n;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  freshDb();
  vi.setSystemTime(new Date(Date.UTC(2027, 5, 1, 9)));
});
afterAll(() => vi.useRealTimers());

describe.each([
  ["he1", "+972521110001", "+972521110002"],
  ["it1", "+393331110001", "+393331110002"],
])("impossible dates for a stay (%s)", (ws, a, b) => {
  it("the night of July 1 is never sold twice through a 'June 31' check-in", async () => {
    lodging.saveUnit(ws, { name: "Unit A", max_adults: 2 });
    expect(await t(ws, "cA", "book_stay").run({ unit: "Unit A", guest_name: "A", phone: a, adults: 2, check_in: "2027-07-01", check_out: "2027-07-02" })).toMatch(/^Booked/);
    const r = await t(ws, "cB", "book_stay").run({ unit: "Unit A", guest_name: "B", phone: b, adults: 2, check_in: "2027-06-31", check_out: "2027-07-03" }).catch((e: Error) => `threw: ${e.message}`);
    expect(r).not.toMatch(/^Booked/);
    expect(active(ws)).toBe(1);
    expect(() => lodging.createStay(ws, { unit: "Unit A", guest_name: "B", phone: b, adults: 2, check_in: "2027-06-31", check_out: "2027-07-03", source: "manual" })).toThrow();
    expect(active(ws)).toBe(1);
  });

  it("availability and changes refuse it too; real dates still work", async () => {
    lodging.saveUnit(ws, { name: "Unit A", max_adults: 2 });
    expect(await t(ws, "c", "check_stay_availability").run({ check_in: "2027-02-29", check_out: "2027-03-02", adults: 2 })).not.toMatch(/free for all/);
    const s = lodging.createStay(ws, { unit: "Unit A", guest_name: "C", phone: a, adults: 2, check_in: "2027-06-28", check_out: "2027-06-30", source: "manual" });
    expect(() => lodging.changeStay(ws, s.id, { check_out: "2027-06-31" })).toThrow();
    expect(lodging.changeStay(ws, s.id, { check_out: "2027-07-01" }).check_out).toBe("2027-07-01");
    expect(lodging.nightsOf("2027-06-30", "2027-07-02")).toEqual(["2027-06-30", "2027-07-01"]);
  });
});
