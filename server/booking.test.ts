import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { defaultSettings, freeSlots, parseDuration, utcToZoned, zonedToUtc } from "../shared/booking";
import { availability, bookingTools, createBooking, prepareReminders, saveBookingSettings, getBookingSettings } from "./modules/booking";
import { createApp } from "./index";

setDb(openDb(":memory:"));

/** A Monday 5–11 days from now (Israel works on Mondays), as YYYY-MM-DD. */
function nextMonday(skipWeeks = 0) {
  const d = new Date(Date.now() + 5 * 864e5);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCDate(d.getUTCDate() + 7 * skipWeeks);
  return d.toISOString().slice(0, 10);
}
const DAY_A = nextMonday(0);
const DAY_B = nextMonday(1);

describe("time zones and slots", () => {
  it("converts local times both ways, across daylight saving", () => {
    const winter = zonedToUtc("2026-12-08", "10:00", "Asia/Jerusalem");
    expect(new Date(winter).toISOString()).toBe("2026-12-08T08:00:00.000Z");
    const summer = zonedToUtc("2026-07-08", "10:00", "Europe/Rome");
    expect(new Date(summer).toISOString()).toBe("2026-07-08T08:00:00.000Z");
    expect(utcToZoned(winter, "Asia/Jerusalem")).toMatchObject({ date: "2026-12-08", time: "10:00", weekday: 2 });
  });

  it("reads durations in Hebrew, Italian and English", () => {
    expect(parseDuration("45 דק'", 60)).toBe(45);
    expect(parseDuration("1.5 שעות", 60)).toBe(90);
    expect(parseDuration("1h 30m", 60)).toBe(90);
    expect(parseDuration("90 minuti", 60)).toBe(90);
    expect(parseDuration("", 30)).toBe(30);
  });

  it("offers slots inside opening hours only, around existing bookings and the minimum notice", () => {
    const settings = { ...defaultSettings("he"), enabled: true, stepMinutes: 60, minNoticeHours: 2 };
    const now = zonedToUtc("2026-12-08", "08:30", "Asia/Jerusalem"); // Tuesday 08:30
    const busy = [{ start: zonedToUtc("2026-12-08", "13:00", "Asia/Jerusalem"), end: zonedToUtc("2026-12-08", "14:00", "Asia/Jerusalem") }];
    const slots = freeSlots({ settings, timeZone: "Asia/Jerusalem", fromDate: "2026-12-08", toDate: "2026-12-08", minutes: 60, busy, now });
    expect(slots.map((s) => s.time)).toEqual(["11:00", "12:00", "14:00", "15:00", "16:00", "17:00"]); // 9,10 too soon; 13 taken; last ends 18:00
    const saturday = freeSlots({ settings, timeZone: "Asia/Jerusalem", fromDate: "2026-12-12", toDate: "2026-12-12", minutes: 60, busy: [], now });
    expect(saturday).toEqual([]);
  });
});

describe("bookings", () => {
  const at = zonedToUtc("2026-12-08", "08:30", "Asia/Jerusalem");
  beforeAll(() => {
    db().prepare("INSERT INTO workspaces (id, name, locale, profile, created_at) VALUES ('w','סטודיו','he',?,0)").run(
      JSON.stringify({ services: [{ name: "לק ג'ל", price: "120 ₪", duration: "45 דק'" }] })
    );
    saveBookingSettings("w", { ...getBookingSettings("w").settings, enabled: true, stepMinutes: 30 });
  });

  it("books a free slot once, and refuses the same slot twice", () => {
    const b = createBooking("w", { service: "לק ג'ל", date: "2026-12-08", time: "11:00", customer_name: "רונית", phone: "052-1112233", source: "agent" }, { at });
    expect(b.ends_at - b.starts_at).toBe(45 * 60000);
    expect(b.phone).toBe("+972521112233");
    expect(() => createBooking("w", { service: "לק ג'ל", date: "2026-12-08", time: "11:30", customer_name: "x", phone: "050", source: "public" }, { at })).toThrow();
    const free = availability("w", { fromDate: "2026-12-08", days: 1, service: "לק ג'ל", at }).slots.map((s) => s.time);
    expect(free).not.toContain("11:00");
    expect(free).not.toContain("10:30"); // would overlap 11:00
    expect(free).toContain("12:00");
  });

  it("gives the agent tools to check, book, find and cancel", async () => {
    const [check, book, find, cancel] = bookingTools("w");
    expect(await check.run({ from_date: DAY_A, days: 1 } as never)).toContain(DAY_A);
    const r = await book.run({ service: "לק ג'ל", date: DAY_A, time: "10:00", customer_name: "דנה", phone: "050-1234567" } as never);
    expect(r).toContain("Booked");
    // 7D.17-N4 (deliberate change): a taken time is refused with free times instead of a thrown error text.
    expect(await book.run({ service: "לק ג'ל", date: DAY_A, time: "10:00", customer_name: "אחר", phone: "050-7654321" } as never)).toMatch(/^Not booked: .* is not free.*Nearest free times/);
    const found = await find.run({ contact: "050-1234567" } as never);
    const id = found.match(/id ([\w-]+)/)![1];
    await expect(cancel.run({ booking_id: id, contact: "050-0000000" } as never)).rejects.toThrow();
    expect(await cancel.run({ booking_id: id, contact: "050-1234567" } as never)).toContain("Cancelled");
  });

  it("prepares one reminder the day before, in the outbox", async () => {
    const b = createBooking("w", { service: "לק ג'ל", date: "2026-12-09", time: "10:00", customer_name: "מאיה", phone: "054-1112223", source: "public" }, { at });
    const dayBefore = b.starts_at - 24 * 3600e3;
    expect(await prepareReminders(dayBefore)).toBeGreaterThanOrEqual(1);
    expect(await prepareReminders(dayBefore)).toBe(0);
    const msg = db().prepare("SELECT channel, recipient, body FROM outbox WHERE recipient = '+972541112223'").get() as { channel: string; body: string };
    expect(msg.channel).toBe("whatsapp");
    expect(msg.body).toContain("מאיה");
    expect(msg.body).toContain("10:00");
  });
});

describe("public booking page", () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("shows services and free times and books, with the same rules as the agents", async () => {
    const token = getBookingSettings("w").publicToken;
    const info = await (await fetch(`${base}/api/public/booking/${token}`)).json();
    expect(info).toMatchObject({ business: "סטודיו", enabled: true, locale: "he" });
    expect(info.services[0]).toMatchObject({ name: "לק ג'ל", minutes: 45 });
    const slots = await (await fetch(`${base}/api/public/booking/${token}/slots?date=${DAY_B}&service=${encodeURIComponent("לק ג'ל")}`)).json();
    expect(slots.slots[0]).toBe("09:00");
    const post = (body: unknown) => fetch(`${base}/api/public/booking/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const ok = await post({ service: "לק ג'ל", date: DAY_B, time: "09:00", customer_name: "נועה", phone: "050-9998887" });
    expect(ok.status).toBe(200);
    expect((await post({ service: "לק ג'ל", date: DAY_B, time: "09:00", customer_name: "עוד", phone: "050-1112223" })).status).toBe(409);
    expect((await post({ service: "לק ג'ל", date: DAY_B, time: "07:00", customer_name: "מוקדם", phone: "050-1112223" })).status).toBe(409);
    expect((await fetch(`${base}/api/public/booking/nope`)).status).toBe(404);
  });
});
