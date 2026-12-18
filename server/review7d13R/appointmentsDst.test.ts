/**
 * 7D.13-R: list_appointments reads whole LOCAL days. On the night the clocks go back (a 25-hour day:
 * Israel 2027-10-31, Italy 2027-10-31), an appointment late that evening is still that day's.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const { listAppointments } = await import("../modules/serviceCases");
const { zonedToUtc } = await import("../../shared/booking");

beforeEach(() => freshDb());

const add = (ws: string, id: string, at: number) =>
  db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, notes, starts_at, ends_at, status, source, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(id, ws, "Visit", "Dana", "", "", "", at, at + 30 * 60e3, "confirmed", "manual", 0);

describe.each([
  ["he1", "Asia/Jerusalem"],
  ["it1", "Europe/Rome"],
])("appointments on the day the clocks go back (%s)", (ws, zone) => {
  it("an appointment at 23:30 on that day is listed for that day, and not for the next", () => {
    add(ws, "late", zonedToUtc("2027-10-31", "23:30", zone));
    add(ws, "next", zonedToUtc("2027-11-01", "00:15", zone));
    expect(listAppointments(ws, { from_date: "2027-10-31" }).map((a) => a.id)).toEqual(["late"]);
    expect(listAppointments(ws, { from_date: "2027-11-01" }).map((a) => a.id)).toEqual(["next"]);
    expect(listAppointments(ws, { from_date: "2027-10-30", to_date: "2027-10-31" }).map((a) => a.id)).toEqual(["late"]);
  });
});
