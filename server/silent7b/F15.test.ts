/**
 * F15: the owner's Google Calendar could not be read (token, network). The failure was swallowed, and
 * once the account had an error all its busy times were deleted, so the agent offered and booked slots
 * that clash with the owner's own calendar. Now: busy times are kept, availability says it could not
 * check the calendar, and a booking made then waits for the owner's confirmation (not "Booked").
 * Businesses that use only the internal calendar are unchanged. Two customers on the same slot at the
 * same moment: one gets it, the other is told it is taken.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const { saveBookingSettings, getBookingSettings, bookingTools } = await import("../modules/booking");
const { listActions } = await import("../actionResults");
const { zonedToUtc } = await import("../../shared/booking");

type Tool = { name: string; run: (x: object) => Promise<string> };
const tools = (ws: string) => bookingTools(ws) as unknown as Tool[];
const t = (ws: string, name: string) => tools(ws).find((x) => x.name === name)!;

/** A Monday-Thursday a few days ahead. */
function day() {
  const d = new Date(Date.now() + 4 * 864e5);
  while (![1, 2, 3, 4].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

beforeEach(() => {
  freshDb();
  for (const ws of ["he1", "it1"]) {
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ name: "תספורת", price: "100", duration: "60" }] }), ws);
    saveBookingSettings(ws, { ...getBookingSettings(ws).settings, enabled: true, minNoticeHours: 0 });
  }
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
});

describe("F15 Google busy times could not be refreshed", () => {
  it("keeps the owner's busy times, warns, and does not book as certain (he)", async () => {
    const d = day();
    db().prepare("INSERT INTO google_accounts (workspace_id, email, refresh_token, scopes, created_at) VALUES ('he1','o@x.co','x','https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy',0)").run();
    const s = zonedToUtc(d, "10:00", "Asia/Jerusalem");
    db().prepare("INSERT INTO google_busy (workspace_id, start, end) VALUES ('he1', ?, ?)").run(s, s + 3600e3);
    await t("he1", "check_availability").run({ from_date: d, days: 1 }); // first refresh fails
    const out = await t("he1", "check_availability").run({ from_date: d, days: 1 }); // and again
    expect(out).not.toContain(`${d} 10:00`);
    expect(out).toMatch(/could not check the owner's Google Calendar/i);
    const booked = await t("he1", "book_appointment").run({ service: "תספורת", date: d, time: "12:00", customer_name: "דנה", phone: "0501234567" });
    expect(booked).not.toMatch(/^Booked/);
    expect(booked).toMatch(/team confirms/i);
    expect(listActions("he1").find((r) => r.kind === "calendar.sync")).toMatchObject({ status: "FAILED" });
  });

  it("internal calendar only: no warning, booked as before (it)", async () => {
    const d = day();
    const out = await t("it1", "check_availability").run({ from_date: d, days: 1 });
    expect(out).not.toMatch(/could not check/i);
    expect(await t("it1", "book_appointment").run({ service: "תספורת", date: d, time: "10:00", customer_name: "Anna", phone: "3331234567" })).toMatch(/^Booked/);
  });

  it("two customers on the same slot at the same moment: one booking only", async () => {
    const d = day();
    const a = { service: "תספורת", date: d, time: "11:00", phone: "3331234567" };
    const r = await Promise.allSettled([t("it1", "book_appointment").run({ ...a, customer_name: "Anna" }), t("it1", "book_appointment").run({ ...a, customer_name: "Bruno", phone: "3337654321" })]);
    expect(r.filter((x) => x.status === "fulfilled" && /^Booked/.test(x.value)).length).toBe(1);
    expect((db().prepare("SELECT count(*) AS n FROM bookings WHERE workspace_id = 'it1' AND status IN ('confirmed','pending')").get() as { n: number }).n).toBe(1);
  });
});

describe("F15 the same-start guard and old installs", () => {
  it("an old database that already holds two bookings at one start still opens (the guard is skipped)", async () => {
    const { openDb } = await import("../db");
    const os = await import("node:os");
    const path = await import("node:path");
    const file = path.join(os.tmpdir(), `7b-old-${Date.now()}.db`);
    const d1 = openDb(file);
    d1.exec("DROP INDEX bookings_one_active_start_res");
    d1.prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('o','x','he','pro',0)").run();
    for (const id of ["b1", "b2"]) d1.prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, email, notes, starts_at, ends_at, status, source, created_at) VALUES (?, 'o','s','n','','','',1000,2000,'confirmed','manual',0)").run(id);
    d1.close();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const d2 = openDb(file);
    expect((d2.prepare("SELECT count(*) AS n FROM bookings").get() as { n: number }).n).toBe(2);
    expect(warn).toHaveBeenCalled();
    d2.close();
  });
});
