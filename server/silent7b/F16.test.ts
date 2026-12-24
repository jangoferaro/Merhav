/**
 * F16: the Google Calendar event of a confirmed booking could not be created (console.warn only), or
 * the event of a cancelled booking could not be deleted (.catch(() => {}), and the link was dropped).
 * The owner's calendar then misses a booking or still shows a cancelled one, and nobody knows. Now the
 * failure is recorded, the scheduler retries, and a retry can never make a second event: the event id
 * is derived from the booking, so Google refuses a duplicate. Deleting keeps the link until it worked.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("./errands.setup");
const google = await import("../modules/google");
const { listActions } = await import("../actionResults");

let up = false;
const calls: { method: string; url: string; body?: string }[] = [];
const created = new Set<string>();
beforeEach(() => {
  freshDb();
  up = false;
  calls.length = 0;
  created.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { method?: string; body?: string } = {}) => {
      if (!up) throw new Error("network down");
      if (url.includes("oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }), { status: 200 });
      calls.push({ method: init.method ?? "GET", url, body: init.body });
      if (init.method === "POST") {
        const id = JSON.parse(init.body ?? "{}").id as string;
        if (created.has(id)) return new Response("duplicate", { status: 409 });
        created.add(id);
        return new Response(JSON.stringify({ id }), { status: 200 });
      }
      if (init.method === "DELETE") return new Response(null, { status: 204 });
      return new Response("{}", { status: 200 });
    })
  );
  for (const ws of ["he1", "it1"])
    db().prepare("INSERT INTO google_accounts (workspace_id, email, refresh_token, scopes, created_at) VALUES (?, 'o@x.co', ?, 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy', 0)").run(ws, google.seal("dummy-refresh"));
});

const booking = (ws: string, status: string, eventId: string | null = null) => {
  const id = `b${ws}${status}`;
  const s = Date.now() + 2 * 864e5;
  db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, starts_at, ends_at, status, created_at, google_event_id) VALUES (?,?,?,?,?,?,?,0,?)").run(id, ws, "Taglio", "Anna", s, s + 3600e3, status, eventId);
  return id;
};
const settle = () => new Promise((r) => setTimeout(r, 20));

describe("F16 the owner's Google Calendar and the bookings", () => {
  it("an event that could not be created is recorded, retried once Google answers, never doubled (he)", async () => {
    const id = booking("he1", "confirmed");
    google.syncBookingSoon("he1", id);
    await settle();
    expect(listActions("he1").find((r) => r.kind === "calendar.event")).toMatchObject({ status: "FAILED" });
    up = true;
    await google.retryGoogleEvents();
    await google.retryGoogleEvents();
    expect(calls.filter((c) => c.method === "POST").length).toBe(1);
    expect((db().prepare("SELECT google_event_id AS e FROM bookings WHERE id = ?").get(id) as { e: string }).e).toMatch(/^[a-v0-9]{5,}$/);
    expect(listActions("he1").find((r) => r.kind === "calendar.event")).toMatchObject({ status: "SUCCESS" });
  });

  it("a cancelled booking whose event could not be deleted keeps the link and is retried (it)", async () => {
    const id = booking("it1", "cancelled", "ev123");
    google.syncBookingSoon("it1", id);
    await settle();
    expect((db().prepare("SELECT google_event_id AS e FROM bookings WHERE id = ?").get(id) as { e: string | null }).e).toBe("ev123");
    expect(listActions("it1").find((r) => r.kind === "calendar.event")).toMatchObject({ status: "FAILED" });
    up = true;
    await google.retryGoogleEvents();
    expect(calls.some((c) => c.method === "DELETE" && c.url.endsWith("/ev123"))).toBe(true);
    expect((db().prepare("SELECT google_event_id AS e FROM bookings WHERE id = ?").get(id) as { e: string | null }).e).toBeNull();
  });
});
