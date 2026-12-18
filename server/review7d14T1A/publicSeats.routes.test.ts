/**
 * 7D.14-T1A: seats in a class from the public booking page. The customer's agent refuses more than 4 places
 * at once ("arranged with the team", B decision 3), but the public page took up to 50 from an anonymous
 * visitor: one request could fill a whole class. Same rule on both entry points now. he + it, real routes.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "../db";
import { createApp } from "../index";
import { addDays } from "../../shared/booking";

setDb(openDb(":memory:"));
const weekly = [0, 1, 2, 3, 4, 5, 6].map(() => [{ start: "09:00", end: "18:00" }]);
const day = addDays(new Date().toISOString().slice(0, 10), 3);

describe("public page: places in a class", () => {
  let server: Server;
  let base = "";
  const jar: Record<string, string> = {};
  const call = async (who: string, path: string, method = "GET", body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(jar[who] ? { cookie: jar[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) jar[who] = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const tok: Record<string, string> = {};
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const [who, name, locale] of [["he", "סטודיו יוגה", "he"], ["it", "Studio Yoga", "it"]]) {
      await call(who, "/api/auth/register", "POST", { name: "o", email: `${who}@t1a.test`, password: "tramonto-verde-42", workspaceName: name, locale });
      const s = (await call(who, "/api/calendar/staff", "POST", { name: "Coach" })).json;
      expect((await call(who, "/api/calendar/services", "POST", { name: "Yoga", minutes: 60, capacity: 10, staff_ids: [s.id] })).status).toBe(200);
      const cal = (await call(who, "/api/calendar")).json;
      await call(who, "/api/calendar/settings", "PUT", { ...cal.settings, enabled: true, weekly, minNoticeHours: 0, maxDaysAhead: 30 });
      tok[who] = cal.publicToken;
    }
  });
  afterAll(() => server.close());

  for (const who of ["he", "it"]) {
    it(`${who}: 10 places in one anonymous request are refused; 2 are booked`, async () => {
      const body = { service: "Yoga", date: day, time: "10:00", customer_name: "Demo", phone: who === "he" ? "+972521110001" : "+393331110001" };
      const big = await call("anon", `/api/public/booking/${tok[who]}`, "POST", { ...body, seats: 10 });
      expect(big.status).toBe(400);
      const ws = (db().prepare("SELECT m.workspace_id AS id FROM members m JOIN users u ON u.id = m.user_id WHERE u.email = ?").get(`${who}@t1a.test`) as { id: string }).id;
      expect((db().prepare("SELECT count(*) AS n FROM bookings WHERE workspace_id = ?").get(ws) as { n: number }).n).toBe(0);
      const ok = await call("anon", `/api/public/booking/${tok[who]}`, "POST", { ...body, seats: 2 });
      expect(ok.status).toBe(200);
    });
  }
});
