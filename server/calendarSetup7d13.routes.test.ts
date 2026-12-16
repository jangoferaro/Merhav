/** 7D.13-B: the owner's set-up screens' API: staff, services, rooms, time off, units, stays; members can't change the set-up. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { createUserWithMembership } from "./auth";
import { createApp } from "./index";

setDb(openDb(":memory:"));

describe("calendar set-up API (7D.13-B)", () => {
  let server: Server;
  let base: string;
  const jar: Record<string, string> = {};
  const call = async (who: string, path: string, method = "GET", body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(jar[who] ? { cookie: jar[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) jar[who] = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await call("owner", "/api/auth/register", "POST", { name: "o", email: "owner@cal.test", password: "tramonto-verde-42", workspaceName: "x", locale: "it" });
    const ws = (db().prepare("SELECT id FROM workspaces LIMIT 1").get() as { id: string }).id;
    createUserWithMembership("staff@cal.test", "s", "tramonto-verde-43", ws, "member");
    await call("staff", "/api/auth/login", "POST", { email: "staff@cal.test", password: "tramonto-verde-43" });
  });
  afterAll(() => server.close());

  it("the owner sets up staff, a service, a room, time off, a unit and a stay; a member can't change the set-up", async () => {
    const st = await call("owner", "/api/calendar/staff", "POST", { name: "Giulia" });
    expect(st.status).toBe(200);
    expect((await call("staff", "/api/calendar/staff", "POST", { name: "Hacker" })).status).toBe(403);
    const room = await call("owner", "/api/calendar/rooms", "POST", { name: "Cabina 1" });
    const svc = await call("owner", "/api/calendar/services", "POST", { name: "Massaggio", minutes: 50, staff_ids: [st.json.id], room_ids: [room.json.id] });
    expect(svc.json).toMatchObject({ name: "Massaggio", minutes: 50, capacity: 1 });
    // Someone else's staff id is refused.
    expect((await call("owner", "/api/calendar/services", "POST", { name: "X", minutes: 30, staff_ids: ["nope"] })).status).toBe(400);
    expect((await call("staff", "/api/calendar/timeoff", "POST", { staff_id: st.json.id, from_date: "2030-01-01", to_date: "2030-01-07", reason: "ferie" })).status).toBe(200);
    const unit = await call("owner", "/api/calendar/units", "POST", { name: "Camera Rosa", max_adults: 2, max_children: 1 });
    const stay = await call("staff", "/api/calendar/stays", "POST", { unit: unit.json.id, guest_name: "Rossi", phone: "3331234567", adults: 2, check_in: "2030-05-01", check_out: "2030-05-03" });
    expect(stay.status).toBe(200);
    expect((await call("staff", "/api/calendar/stays", "POST", { unit: unit.json.id, guest_name: "Bianchi", phone: "3331234568", adults: 1, check_in: "2030-05-02", check_out: "2030-05-04" })).status).toBe(409);
    expect((await call("staff", `/api/calendar/stays/${stay.json.id}`, "PATCH", { check_out: "2030-05-05" })).json).toMatchObject({ check_out: "2030-05-05" });
    const setup = (await call("staff", "/api/calendar/setup")).json;
    expect(setup).toMatchObject({ pro: true });
    expect(setup.staff.map((s: { name: string }) => s.name)).toEqual(["Giulia"]);
    expect(setup.timeoff).toHaveLength(1);
    expect(setup.stays).toHaveLength(1);
    expect((await call("owner", `/api/calendar/staff/${st.json.id}`, "DELETE")).status).toBe(200);
    expect((await call("owner", "/api/calendar/setup")).json.staff[0].active).toBe(false);
  });

  it("public booking page: lists staff names, slots per staff member, books with the chosen one", async () => {
    const a = (await call("owner", "/api/calendar/staff", "POST", { name: "Anna" })).json;
    const b = (await call("owner", "/api/calendar/staff", "POST", { name: "Bea" })).json;
    await call("owner", "/api/calendar/services", "POST", { name: "Piega", minutes: 30 });
    const cal = (await call("owner", "/api/calendar")).json;
    const weekly = [0, 1, 2, 3, 4, 5, 6].map(() => [{ start: "09:00", end: "18:00" }]);
    await call("owner", "/api/calendar/settings", "PUT", { ...cal.settings, enabled: true, weekly, minNoticeHours: 0, maxDaysAhead: 60 });
    const pub = (await call("anon", `/api/public/booking/${cal.publicToken}`)).json;
    expect(pub.staff.map((s: { name: string }) => s.name)).toEqual(["Anna", "Bea"]);
    const date = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
    const slots = (await call("anon", `/api/public/booking/${cal.publicToken}/slots?date=${date}&service=Piega&staff=${a.id}`)).json.slots as string[];
    expect(slots).toContain("10:00");
    expect((await call("anon", `/api/public/booking/${cal.publicToken}/slots?date=${date}&service=Piega&staff=nope`)).status).toBe(400);
    const r1 = await call("anon", `/api/public/booking/${cal.publicToken}`, "POST", { service: "Piega", date, time: "10:00", customer_name: "C1", phone: "3331110001", staff: a.id });
    expect(r1.status).toBe(200);
    expect((await call("anon", `/api/public/booking/${cal.publicToken}`, "POST", { service: "Piega", date, time: "10:00", customer_name: "C2", phone: "3331110002", staff: a.id })).status).toBe(409);
    expect((await call("anon", `/api/public/booking/${cal.publicToken}`, "POST", { service: "Piega", date, time: "10:00", customer_name: "C2", phone: "3331110002" })).status).toBe(200);
    const rows = db().prepare("SELECT staff_id FROM bookings ORDER BY created_at").all() as { staff_id: string }[];
    expect(rows.map((r) => r.staff_id)).toEqual([a.id, b.id]);
  });
});
