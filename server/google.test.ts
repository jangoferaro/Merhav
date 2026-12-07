import { afterEach, describe, expect, it, vi } from "vitest";
import { openDb, setDb, db } from "./db";
import { seal, unseal, gmailTools, googleStatus, refreshGoogleBusy, syncBookingToGoogle, authUrl } from "./modules/google";
import { availability, createBooking, getBookingSettings, saveBookingSettings } from "./modules/booking";
import { zonedToUtc } from "../shared/booking";

setDb(openDb(":memory:"));
process.env.GOOGLE_CLIENT_ID = "cid";
process.env.GOOGLE_CLIENT_SECRET = "secret";
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('g','Studio','he',0)").run();
saveBookingSettings("g", { ...getBookingSettings("g").settings, enabled: true, stepMinutes: 60, minNoticeHours: 0 });

function nextMonday() {
  const d = new Date(Date.now() + 5 * 864e5);
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
const DAY = nextMonday();
const CAL = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy";

function connect(scopes = CAL) {
  db()
    .prepare("INSERT OR REPLACE INTO google_accounts (workspace_id, email, refresh_token, access_token, expires_at, scopes, created_at) VALUES ('g','o@x.com',?,?,?,?,0)")
    .run(seal("refresh"), seal("access"), Date.now() + 3600e3, scopes);
}
afterEach(() => vi.unstubAllGlobals());

describe("google connector", () => {
  it("keeps tokens sealed at rest", () => {
    const s = seal("1//token");
    expect(s).not.toContain("token");
    expect(unseal(s)).toBe("1//token");
  });

  it("asks only for what the owner chose, with a one-time state", () => {
    const u = new URL(authUrl("g", "u1", "https://x/api/google/callback", ["calendar"]));
    expect(u.searchParams.get("scope")).toContain("calendar.events");
    expect(u.searchParams.get("scope")).not.toContain("gmail");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(db().prepare("SELECT workspace_id FROM google_oauth_state WHERE state = ?").get(u.searchParams.get("state"))).toEqual({ workspace_id: "g" });
  });

  it("blocks booking slots that are busy in the owner's Google Calendar", async () => {
    connect();
    const free = () => availability("g", { fromDate: DAY, days: 1 }).slots.map((s) => s.time);
    expect(free()).toContain("10:00");
    const start = zonedToUtc(DAY, "10:00", "Asia/Jerusalem");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ calendars: { primary: { busy: [{ start: new Date(start).toISOString(), end: new Date(start + 3600e3).toISOString() }] } } }))));
    await refreshGoogleBusy("g", true);
    expect(free()).not.toContain("10:00");
    expect(free()).toContain("11:00");
  });

  it("adds a confirmed booking to Google and removes it when cancelled", async () => {
    connect();
    const calls: { url: string; method: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, method: init?.method ?? "GET" });
        return init?.method === "DELETE" ? new Response(null, { status: 204 }) : new Response(JSON.stringify({ id: "ev1" }));
      })
    );
    const b = createBooking("g", { service: "", date: DAY, time: "12:00", customer_name: "דנה", phone: "0501234567", source: "manual" });
    await syncBookingToGoogle("g", b.id); // a second sync while the first is running adds nothing
    await vi.waitFor(() => expect((db().prepare("SELECT google_event_id FROM bookings WHERE id = ?").get(b.id) as { google_event_id: string }).google_event_id).toBe("ev1"));
    expect(calls.filter((c) => c.method === "POST").length).toBe(1);
    db().prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(b.id);
    await syncBookingToGoogle("g", b.id);
    expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/events/ev1"))).toBe(true);
  });

  it("offers Gmail tools only with the owner's Gmail consent, and they never send", () => {
    connect();
    expect(gmailTools("g")).toEqual([]);
    connect(`${CAL} https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose`);
    expect(gmailTools("g").map((t) => t.name)).toEqual(["gmail_search", "gmail_read", "gmail_draft"]);
    expect(googleStatus("g")).toMatchObject({ connected: true, calendar: true, gmail: true });
  });
});
