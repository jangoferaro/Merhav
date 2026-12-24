/**
 * RC focused check B01: a business with NO staff/services/rooms set up must book exactly as production 458c58b.
 * Portable: the same file runs on 458c58b and on the candidate; each run writes what it saw (normalised) to
 * $B01_OUT, and the two files are compared (identical = pass). Production-shaped databases: the T1B fixtures
 * (production schema d6903c8 with real-shaped content, dummy people), one copy per run.
 * Paths: public booking page (info, slots, book), owner manual booking, availability, cancel, move (cancel + book),
 * day-before reminders, Google Calendar sync (create and delete event; fetch mocked). No network, no model.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, "..", "upgrade7d14T1B", "fixtures");
process.env.GOOGLE_CLIENT_ID ||= "test-client";
process.env.GOOGLE_CLIENT_SECRET ||= "test-secret";
const { openDb, setDb, db } = await import("../db");
const booking = await import("../modules/booking");
const google = await import("../modules/google");
const { createApp } = await import("../index");

const T = Date.UTC(2026, 11, 21, 8, 0); // Monday 21.12.2026 10:00 in Israel, 09:00 in Italy
const D1 = "2026-12-22";
const D2 = "2026-12-23";
const seen: Record<string, unknown> = {};
const google_calls: { method: string; url: string; body: unknown }[] = [];
let server: Server;
let base = "";
const realFetch = globalThis.fetch;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: T });
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("googleapis.com")) {
      google_calls.push({ method: init?.method ?? "GET", url: u.replace(/[0-9a-f-]{36}/g, "<id>"), body: init?.body ? JSON.parse(String(init.body)) : null });
      if (u.includes("freeBusy")) return new Response(JSON.stringify({ calendars: {} }), { status: 200 });
      if ((init?.method ?? "GET") === "DELETE") return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ id: `ev${google_calls.length}` }), { status: 200 });
    }
    return realFetch(url, init);
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  vi.useRealTimers();
  if (process.env.B01_OUT) fs.writeFileSync(process.env.B01_OUT, JSON.stringify(seen, null, 1));
});

for (const market of ["he", "it"] as const) {
  describe(`B01 no-staff business, production fixture (${market})`, () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(FIX, `prod-d6903c8-${market}.manifest.json`), "utf8")) as { businesses: { key: string; ws: string }[] };
    beforeAll(async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), `b01-${market}-`));
      const file = path.join(dir, "platform.db");
      fs.writeFileSync(file, zlib.gunzipSync(fs.readFileSync(path.join(FIX, `prod-d6903c8-${market}.db.gz`))));
      setDb(openDb(file));
      server = createApp().listen(0);
      await new Promise((r) => server.once("listening", r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });
    afterAll(() => server.close());

    for (const biz of manifest.businesses) {
      it(`${biz.key}: public page, owner booking, cancel, move, reminders, Google sync`, async () => {
        const ws = biz.ws;
        const out: Record<string, unknown> = {};
        const ids: string[] = [];
        const norm = (x: unknown) => JSON.parse(JSON.stringify(x, (_k, v) => (typeof v === "string" && ids.includes(v) ? `#${ids.indexOf(v)}` : v)));
        const { settings, publicToken } = booking.getBookingSettings(ws);
        out.settingsBefore = { enabled: settings.enabled, reminders: settings.reminders };
        booking.saveBookingSettings(ws, { ...settings, enabled: true });
        const info = (await (await realFetch(`${base}/api/public/booking/${publicToken}`)).json()) as Record<string, unknown>;
        out.page = { enabled: info.enabled, services: info.services, maxDaysAhead: info.maxDaysAhead, locale: info.locale };
        const service = ((info.services as { name: string }[]) ?? [])[0]?.name ?? "";
        const slots = (await (await realFetch(`${base}/api/public/booking/${publicToken}/slots?date=${D1}&service=${encodeURIComponent(service)}`)).json()) as { minutes: number; slots: string[] };
        out.slotsD1 = slots;
        out.availability = booking.availability(ws, { fromDate: D1, days: 2, at: T }).slots.map((s) => `${s.date} ${s.time}`);
        // Google connected with the calendar scope (sealed tokens, still valid): bookings are synced.
        db().prepare("DELETE FROM google_accounts WHERE workspace_id = ?").run(ws);
        db().prepare("INSERT INTO google_accounts (workspace_id, email, refresh_token, access_token, expires_at, scopes, calendar_id, busy_at, error, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
          .run(ws, "o@example.com", google.seal("r"), google.seal("a"), T + 3600e3, google.SCOPES.calendar.join(" "), "primary", T, "", T);
        if (slots.slots?.length) {
          const r = await realFetch(`${base}/api/public/booking/${publicToken}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.1.1.${market === "he" ? 1 : 2}` }, body: JSON.stringify({ service, date: D1, time: slots.slots[0], customer_name: "Demo Customer", phone: market === "he" ? "050-1234567" : "333 1234567" }) });
          const j = (await r.json()) as { ok?: boolean; id?: string; pending?: boolean; error?: string };
          if (j.id) ids.push(j.id);
          out.publicBook = { status: r.status, ok: j.ok, pending: j.pending, error: j.error ?? null };
          if (j.id) out.publicRow = norm(db().prepare("SELECT service, customer_name, phone, starts_at, ends_at, status, source FROM bookings WHERE id = ?").get(j.id));
          out.slotsAfterBook = (await (await realFetch(`${base}/api/public/booking/${publicToken}/slots?date=${D1}&service=${encodeURIComponent(service)}`)).json()) as unknown;
        }
        const free2 = booking.availability(ws, { fromDate: D2, days: 1, service, at: T }).slots;
        if (free2.length) {
          const m = booking.createBooking(ws, { service, date: D2, time: free2[0].time, customer_name: "Owner Entry", phone: market === "he" ? "052-7654321" : "347 7654321", source: "manual" }, { at: T });
          ids.push(m.id);
          out.manual = norm({ status: m.status, starts_at: m.starts_at, ends_at: m.ends_at });
          await google.syncBookingToGoogle(ws, m.id);
          // Cancel it, then "move": a new booking at another time (production's way to move).
          out.cancel = norm(await booking.setBookingStatus(ws, m.id, "cancelled"));
          await google.syncBookingToGoogle(ws, m.id);
          out.freedAgain = booking.availability(ws, { fromDate: D2, days: 1, service, at: T }).slots.some((s) => s.time === free2[0].time);
          const moved = booking.createBooking(ws, { service, date: D2, time: (free2[1] ?? free2[0]).time, customer_name: "Owner Entry", phone: market === "he" ? "052-7654321" : "347 7654321", source: "manual" }, { at: T });
          ids.push(moved.id);
          out.moved = norm({ status: moved.status, starts_at: moved.starts_at });
        }
        // Day-before reminders, prepared on the 22nd at 08:00 UTC for bookings the next day (the 23rd).
        const before = (db().prepare("SELECT COALESCE(MAX(id),0) AS n FROM outbox").get() as { n: number }).n;
        out.reminders = await booking.prepareReminders(Date.UTC(2026, 11, 22, 8, 0));
        out.reminderMessages = (db().prepare("SELECT workspace_id = ? AS mine, channel, recipient, body, status FROM outbox WHERE id > ? ORDER BY id").all(ws, before) as Record<string, unknown>[]).filter((r) => r.mine).map((r) => ({ channel: r.channel, recipient: r.recipient, body: r.body, status: r.status }));
        await new Promise((r) => setTimeout(r, 100)); // let the fire-and-forget syncs (syncBookingSoon) finish
        out.google = google_calls.splice(0).filter((c) => !c.url.includes("freeBusy"));
        seen[`${market}:${biz.key}`] = out;
        expect(out.page).toBeTruthy();
      });
    }
  });
}
