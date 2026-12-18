/**
 * 7D.13-H (QA): what the owner reads when a stay is refused on the Calendar page. Found in the local run:
 * a taken night said "this TIME is no longer available, choose another time" (the appointments text) and
 * a party too big for the unit said only "invalid input". The agents' tools are unchanged (they read
 * the status code and offer alternatives).
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "../shared/i18n";

const { freshDb } = await import("./silent7b/errands.setup");
const lodging = await import("./modules/lodging");
const { UserError } = await import("./errors");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  freshDb();
  vi.setSystemTime(new Date(Date.UTC(2027, 5, 1, 9)));
});
afterAll(() => vi.useRealTimers());

const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof UserError) return e;
    throw e;
  }
  throw new Error("not refused");
};

describe.each(["he1", "it1"] as const)("stay refusals the owner reads (%s)", (ws) => {
  const locale = ws === "he1" ? "he" : "it";
  it("a taken night: 409, says nights / unit, not 'time'", () => {
    const u = lodging.saveUnit(ws, { name: "U1", max_adults: 2 });
    lodging.createStay(ws, { unit: u.id, guest_name: "A", adults: 2, check_in: "2027-07-01", check_out: "2027-07-03", source: "manual" });
    const e = refusal(() => lodging.createStay(ws, { unit: u.id, guest_name: "B", adults: 2, check_in: "2027-07-02", check_out: "2027-07-04", source: "manual" }));
    expect(e.status).toBe(409);
    expect(e.key).toBe("err.nightsTaken");
    expect(translate(locale, e.key)).not.toBe(translate(locale, "err.slotTaken"));
  });
  it("a party too big for the unit: 400, says who the unit sleeps", () => {
    const u = lodging.saveUnit(ws, { name: "U2", max_adults: 2, max_children: 0 });
    const e = refusal(() => lodging.createStay(ws, { unit: u.id, guest_name: "C", adults: 3, check_in: "2027-07-10", check_out: "2027-07-11", source: "manual" }));
    expect(e.status).toBe(400);
    expect(e.key).toBe("err.partyTooBig");
  });
});
