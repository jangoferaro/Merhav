/**
 * 7D.14-T1A: a cancelled (or no-show) booking set back to "confirmed" through PATCH /calendar/bookings/:id
 * (REST, staff, an API key; the screen offers it only for requests) was re-activated without looking at the
 * calendar: its time had been given to someone else, so two customers held the same staff member at once
 * (partial overlap is not caught by the database's same-start guard), or a class went over its seats.
 * Stays already refuse this ("re-book instead"). he1 + it1. Level: code-proof (real booking code).
 */
import { beforeEach, describe, expect, it, vi, afterAll } from "vitest";
const { db } = await import("../db");
const { ENV } = await import("../env");
const { freshDb } = await import("../silent7b/errands.setup");
const { setFetch } = await import("../channels");
const booking = await import("../modules/booking");
const sched = await import("../modules/schedule");
const { zonedToUtc } = await import("../../shared/booking");

const DAY = "2027-01-12";
const zone = (ws: string) => (ws === "he1" ? "Asia/Jerusalem" : "Europe/Rome");
const at = (ws: string, d: string, t: string) => zonedToUtc(d, t, zone(ws));
const activeOf = (ws: string) => db().prepare("SELECT id, starts_at, ends_at, staff_id, seats FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') ORDER BY starts_at").all(ws) as { id: string; starts_at: number; ends_at: number; staff_id: string; seats: number }[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  freshDb();
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333" });
  setFetch((async () => new Response(JSON.stringify({ sid: "SM1" }), { status: 201 })) as unknown as typeof fetch);
  for (const ws of ["he1", "it1"]) booking.saveBookingSettings(ws, { ...booking.getBookingSettings(ws).settings, enabled: true, stepMinutes: 15, minNoticeHours: 1 });
  vi.setSystemTime(new Date(at("he1", "2027-01-10", "09:00")));
});
afterAll(() => vi.useRealTimers());

const overlapping = (rows: { starts_at: number; ends_at: number; staff_id: string }[]) =>
  rows.some((a, i) => rows.some((b, j) => i < j && a.staff_id === b.staff_id && a.starts_at < b.ends_at && b.starts_at < a.ends_at));

describe.each(["he1", "it1"] as const)("re-activating a booking whose time was given away (%s)", (ws) => {
  it("one calendar: cancelled 10:00 (60 min), someone books 10:15; confirming the old one again is refused", async () => {
    const a = booking.createBooking(ws, { service: "", date: DAY, time: "10:00", customer_name: "Demo A", phone: "+972521110001", source: "manual" });
    await booking.setBookingStatus(ws, a.id, "cancelled");
    booking.createBooking(ws, { service: "", date: DAY, time: "10:15", customer_name: "Demo B", phone: "+972521110002", source: "manual" });
    await expect(booking.setBookingStatus(ws, a.id, "confirmed")).rejects.toMatchObject({ status: 409 });
    expect(overlapping(activeOf(ws))).toBe(false);
    expect(booking.getBooking(ws, a.id)!.status).toBe("cancelled");
  });

  it("staff: a no-show marked by mistake can be undone while the time is still free; not once it was given away", async () => {
    const s = sched.saveStaff(ws, { name: "Dana" });
    sched.saveService(ws, { name: "Cut", minutes: 45 });
    const a = booking.createBooking(ws, { service: "Cut", date: DAY, time: "10:00", customer_name: "Demo A", phone: "+972521110001", staff: s.id, source: "manual" });
    await booking.setBookingStatus(ws, a.id, "no_show");
    // Still free: the owner undoes the mistake.
    expect((await booking.setBookingStatus(ws, a.id, "confirmed")).status).toBe("confirmed");
    await booking.setBookingStatus(ws, a.id, "cancelled");
    booking.createBooking(ws, { service: "Cut", date: DAY, time: "10:30", customer_name: "Demo B", phone: "+972521110002", staff: s.id, source: "manual" });
    await expect(booking.setBookingStatus(ws, a.id, "confirmed")).rejects.toMatchObject({ status: 409 });
    expect(overlapping(activeOf(ws))).toBe(false);
  });

  it("class: a cancelled seat does not come back over the class's capacity", async () => {
    const s = sched.saveStaff(ws, { name: "Coach" });
    sched.saveService(ws, { name: "Yoga", minutes: 60, capacity: 2 });
    const a = booking.createBooking(ws, { service: "Yoga", date: DAY, time: "11:00", customer_name: "Demo A", phone: "+972521110001", staff: s.id, source: "manual" });
    await booking.setBookingStatus(ws, a.id, "cancelled");
    booking.createBooking(ws, { service: "Yoga", date: DAY, time: "11:00", customer_name: "Demo B", phone: "+972521110002", staff: s.id, seats: 2, source: "manual" });
    await expect(booking.setBookingStatus(ws, a.id, "confirmed")).rejects.toMatchObject({ status: 409 });
    expect(activeOf(ws).reduce((n, b) => n + b.seats, 0)).toBe(2);
  });
});

describe.each(["he1", "it1"] as const)("the reminder of a booking made active again (%s)", (ws) => {
  it("cancelled after its reminder was prepared (withdrawn), confirmed again: one reminder is prepared again, never two", async () => {
    booking.saveBookingSettings(ws, { ...booking.getBookingSettings(ws).settings, reminders: true });
    const a = booking.createBooking(ws, { service: "", date: DAY, time: "10:00", customer_name: "Demo A", phone: "+972521110001", source: "manual" });
    const run = () => booking.prepareReminders(at(ws, DAY, "10:00") - 24 * 3600e3);
    await run();
    const live = () => (db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = ? AND ref LIKE ? AND status IN ('pending','sending','sent','failed')").get(ws, `booking:${a.id}@%`) as { n: number }).n;
    expect(live()).toBe(1);
    await booking.setBookingStatus(ws, a.id, "cancelled");
    expect(live()).toBe(0);
    await booking.setBookingStatus(ws, a.id, "confirmed");
    await run();
    expect(live()).toBe(1);
    await run();
    expect(live()).toBe(1);
  });
});
