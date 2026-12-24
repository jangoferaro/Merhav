/**
 * 7B close-out checks on the booking guard:
 *  - bookings that only partly overlap (different start times) are refused, not only same-start ones;
 *  - the database guard is per business AND per resource, so a future staff or room calendar can take
 *    the same hour twice in one business without weakening the guard for today's single calendar.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const { saveBookingSettings, getBookingSettings, createBooking } = await import("../modules/booking");

function day() {
  const d = new Date(Date.now() + 4 * 864e5);
  while (![1, 2, 3, 4].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
/** The booking-taken answer: "this time is no longer free" in the business's language. */
const TAKEN = /כבר לא פנויה|non è più disponibile|no longer free/;
const active = (ws: string) => (db().prepare("SELECT count(*) AS n FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending')").get(ws) as { n: number }).n;

beforeEach(() => {
  freshDb();
  for (const ws of ["he1", "it1"]) {
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ name: "s", price: "100", duration: "60" }] }), ws);
    saveBookingSettings(ws, { ...getBookingSettings(ws).settings, enabled: true, minNoticeHours: 0 });
  }
});

describe("partly overlapping bookings at different start times", () => {
  it("10:00-11:00 is held: 10:30 is refused, by the rules and by a manual booking that skips them (he)", () => {
    const d = day();
    createBooking("he1", { service: "s", date: d, time: "10:00", customer_name: "דנה", source: "manual" });
    expect(() => createBooking("he1", { service: "s", date: d, time: "10:30", customer_name: "רון", source: "public" })).toThrow(TAKEN);
    expect(() => createBooking("he1", { service: "s", date: d, time: "09:30", customer_name: "רון", source: "manual" }, { ignoreRules: true })).toThrow(TAKEN);
    expect(active("he1")).toBe(1);
    // Back-to-back is fine: 11:00 starts when 10:00 ends.
    createBooking("he1", { service: "s", date: d, time: "11:00", customer_name: "רון", source: "manual" });
    expect(active("he1")).toBe(2);
  });

  it("the same in Italian, and the other business is not affected (it)", () => {
    const d = day();
    createBooking("it1", { service: "s", date: d, time: "10:00", customer_name: "Anna", source: "manual" });
    expect(() => createBooking("it1", { service: "s", date: d, time: "10:45", customer_name: "Bruno", source: "manual" }, { ignoreRules: true })).toThrow(TAKEN);
    createBooking("he1", { service: "s", date: d, time: "10:30", customer_name: "דנה", source: "manual" });
    expect(active("it1")).toBe(1);
    expect(active("he1")).toBe(1);
  });
});

describe("the guard leaves room for staff and resources in parallel", () => {
  const ins = (id: string, resource: string) =>
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, starts_at, ends_at, status, source, created_at, resource) VALUES (?, 'he1', 's', 'n', 1000, 2000, 'confirmed', 'manual', 0, ?)").run(id, resource);

  it("two staff at the same hour in one business are allowed at the database level", () => {
    ins("a", "staff:1");
    ins("b", "staff:2");
    expect(active("he1")).toBe(2);
  });

  it("but the same staff (or the shared calendar) twice at one start is still refused", () => {
    ins("a", "staff:1");
    expect(() => ins("b", "staff:1")).toThrow(/UNIQUE/);
    ins("c", "");
    expect(() => ins("d", "")).toThrow(/UNIQUE/);
  });
});
