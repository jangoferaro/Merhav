/**
 * 7D.13-H2: a B&B / agriturismo with lodging units turns online booking on. Its public booking page offers
 * a STAY (check-in / check-out, party, units that fit and are free for every night), not hourly slots; a
 * business with units AND calendar services (restaurant, tours) offers both. A customer only ever creates a
 * stay REQUEST (pending, nights held); confirming it, and the one guest notice, stay the owner's (B's rules).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { createApp } from "./index";
import { addDays } from "../shared/booking";
import { getApprovals, saveApprovals } from "./approvals";

setDb(openDb(":memory:"));

const weekly = [0, 1, 2, 3, 4, 5, 6].map(() => [{ start: "09:00", end: "18:00" }]);
const day = (n: number) => addDays(new Date().toISOString().slice(0, 10), n);

describe("public booking page for lodging (7D.13-H2)", () => {
  let server: Server;
  let base: string;
  const jar: Record<string, string> = {};
  const call = async (who: string, path: string, method = "GET", body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(jar[who] ? { cookie: jar[who] } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) jar[who] = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const wsOf = (email: string) => (db().prepare("SELECT m.workspace_id AS id FROM members m JOIN users u ON u.id = m.user_id WHERE u.email = ?").get(email) as { id: string }).id;
  const open = async (who: string) => {
    const cal = (await call(who, "/api/calendar")).json;
    expect((await call(who, "/api/calendar/settings", "PUT", { ...cal.settings, enabled: true, weekly, minNoticeHours: 0, maxDaysAhead: 30 })).status).toBe(200);
    return cal.publicToken as string;
  };
  let heTok = "", itTok = "", heWs = "";
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await call("he", "/api/auth/register", "POST", { name: "o", email: "bnb@h2.test", password: "tramonto-verde-42", workspaceName: "צימר הגליל", locale: "he" });
    await call("it", "/api/auth/register", "POST", { name: "o", email: "agri@h2.test", password: "tramonto-verde-42", workspaceName: "Agriturismo Il Glicine", locale: "it" });
    await call("plain", "/api/auth/register", "POST", { name: "o", email: "salon@h2.test", password: "tramonto-verde-42", workspaceName: "Salone", locale: "it" });
    heWs = wsOf("bnb@h2.test");
    // The B&B's profile lists its rooms with prices (as templates and onboarding write them): still not hourly services.
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ name: "צימר זוגי", price: "850", duration: "" }] }), heWs);
    await call("he", "/api/calendar/units", "POST", { name: "בקתת האלון", max_adults: 2, max_children: 2, price_night: "850" });
    await call("he", "/api/calendar/units", "POST", { name: "סוויטת הנוף", max_adults: 4, pets: true, price_night: "1200" });
    heTok = await open("he");
    await call("it", "/api/calendar/units", "POST", { name: "Camera Rosa", max_adults: 2, max_children: 1, price_night: "95" });
    await call("it", "/api/calendar/services", "POST", { name: "Cena in fattoria", minutes: 90, price: "40" });
    itTok = await open("it");
  });
  afterAll(() => server.close());

  it("he B&B (units only): the page offers stays, never hourly slots", async () => {
    const info = (await call("anon", `/api/public/booking/${heTok}`)).json;
    expect(info.hourly).toBe(false);
    expect(info.units.map((u: { name: string }) => u.name)).toEqual(["בקתת האלון", "סוויטת הנוף"]);
    expect(info.units[1]).toMatchObject({ max_adults: 4, pets: true, price_night: "1200" });
    expect(info.services).toEqual([]);
    expect((await call("anon", `/api/public/booking/${heTok}/slots?date=${day(3)}`)).status).toBe(404);
    expect((await call("anon", `/api/public/booking/${heTok}`, "POST", { date: day(3), time: "10:00", customer_name: "x", phone: "0501234567" })).status).toBe(404);
  });

  it("search: only units that fit the party and are free for every night; check-out day is free", async () => {
    const q = (ci: string, co: string, a: number, c = 0) => call("anon", `/api/public/booking/${heTok}/stays?check_in=${ci}&check_out=${co}&adults=${a}&children=${c}`);
    let r = await q(day(5), day(7), 2, 2);
    expect(r.status).toBe(200);
    expect(r.json.nights).toBe(2);
    expect(r.json.units.map((u: { name: string }) => u.name)).toEqual(["בקתת האלון"]); // the suite takes no children
    r = await q(day(5), day(7), 3);
    expect(r.json.units.map((u: { name: string }) => u.name)).toEqual(["סוויטת הנוף"]);
    expect((await q(day(7), day(5), 2)).status).toBe(400);
    expect((await q(day(-2), day(1), 2)).status).toBe(400);
    // Book the oak cabin for nights 5,6: a request, pending, nights held.
    const oak = (await call("anon", `/api/public/booking/${heTok}`)).json.units[0].id;
    const b1 = await call("anon", `/api/public/booking/${heTok}/stay`, "POST", { unit: oak, guest_name: "דנה כהן", phone: "0501234567", adults: 2, children: 1, check_in: day(5), check_out: day(7), notes: "נגיע בערב www.evil.example" });
    expect(b1.status).toBe(200);
    expect(b1.json).toMatchObject({ ok: true, pending: true, nights: 2 });
    const row = db().prepare("SELECT status, source, notes FROM stays WHERE id = ?").get(b1.json.id) as { status: string; source: string; notes: string };
    expect(row).toMatchObject({ status: "pending", source: "public" });
    expect(row.notes).not.toMatch(/evil\.example/);
    expect((db().prepare("SELECT count(*) AS n FROM stay_nights WHERE stay_id = ?").get(b1.json.id) as { n: number }).n).toBe(2);
    // No notice to the guest before the owner confirms.
    expect((db().prepare("SELECT count(*) AS n FROM outbox WHERE ref LIKE ?").get(`stay:${b1.json.id}@%`) as { n: number }).n).toBe(0);
    // The held unit no longer appears for an overlapping night; the check-out day starts a new stay.
    expect((await q(day(6), day(8), 2)).json.units.map((u: { name: string }) => u.name)).toEqual(["סוויטת הנוף"]);
    expect((await q(day(7), day(8), 2)).json.units.map((u: { name: string }) => u.name)).toEqual(["בקתת האלון", "סוויטת הנוף"]);
    // One night sold twice: refused, in Hebrew.
    const b2 = await call("anon", `/api/public/booking/${heTok}/stay`, "POST", { unit: oak, guest_name: "רוני", phone: "0501234568", adults: 2, check_in: day(6), check_out: day(8) });
    expect(b2.status).toBe(409);
    expect(b2.json.error).toMatch(/לילות/);
    // Party too big for the unit.
    const b3 = await call("anon", `/api/public/booking/${heTok}/stay`, "POST", { unit: oak, guest_name: "רוני", phone: "0501234568", adults: 3, check_in: day(10), check_out: day(11) });
    expect(b3.status).toBe(400);
    expect(b3.json.error).toMatch(/ההרכב/);
    // Contact needed.
    expect((await call("anon", `/api/public/booking/${heTok}/stay`, "POST", { unit: oak, guest_name: "רוני", adults: 2, check_in: day(10), check_out: day(11) })).status).toBe(400);
    // A unit of another business: not found.
    const itUnit = (await call("anon", `/api/public/booking/${itTok}`)).json.units[0].id;
    expect((await call("anon", `/api/public/booking/${heTok}/stay`, "POST", { unit: itUnit, guest_name: "רוני", phone: "0501234568", adults: 1, check_in: day(12), check_out: day(13) })).status).toBe(404);
  });

  it("a customer can only request: pending even with bookings on 'auto', no status from the body; the owner confirms → one guest notice", async () => {
    saveApprovals(heWs, { ...getApprovals(heWs), bookings: "auto" });
    const suite = (await call("anon", `/api/public/booking/${heTok}`)).json.units[1].id;
    const r = await call("anon", `/api/public/booking/${heTok}/stay`, "POST", { unit: suite, guest_name: "יעל", phone: "0527654321", adults: 2, check_in: day(14), check_out: day(17), status: "confirmed" });
    expect(r.status).toBe(200);
    expect(r.json.pending).toBe(true);
    expect((db().prepare("SELECT status FROM stays WHERE id = ?").get(r.json.id) as { status: string }).status).toBe("pending");
    // No public way to confirm or change it.
    expect([401, 404]).toContain((await call("anon", `/api/public/booking/${heTok}/stay/${r.json.id}`, "PATCH", { status: "confirmed" })).status);
    expect((await call("anon", `/api/calendar/stays/${r.json.id}`, "PATCH", { status: "confirmed" })).status).toBe(401);
    expect((db().prepare("SELECT status FROM stays WHERE id = ?").get(r.json.id) as { status: string }).status).toBe("pending");
    // Same request again (double click): the same stay, not a second one.
    const again = await call("anon", `/api/public/booking/${heTok}/stay`, "POST", { unit: suite, guest_name: "יעל", phone: "0527654321", adults: 2, check_in: day(14), check_out: day(17) });
    expect(again.json.id).toBe(r.json.id);
    // The owner confirms: exactly one guest notice, bound to the stay, in Hebrew.
    expect((await call("he", `/api/calendar/stays/${r.json.id}`, "PATCH", { status: "confirmed" })).json.status).toBe("confirmed");
    const notes = db().prepare("SELECT body FROM outbox WHERE ref LIKE ?").all(`stay:${r.json.id}@%`) as { body: string }[];
    expect(notes).toHaveLength(1);
    expect(notes[0].body).toMatch(/אושרה/);
  });

  it("it agriturismo with units and a calendar service: both, each with its own rules", async () => {
    const info = (await call("anon", `/api/public/booking/${itTok}`)).json;
    expect(info.hourly).toBe(true);
    expect(info.units.map((u: { name: string }) => u.name)).toEqual(["Camera Rosa"]);
    expect(info.services.map((s: { name: string }) => s.name)).toEqual(["Cena in fattoria"]);
    const slots = (await call("anon", `/api/public/booking/${itTok}/slots?date=${day(3)}&service=Cena%20in%20fattoria`)).json.slots as string[];
    expect(slots).toContain("10:00");
    const s = await call("anon", `/api/public/booking/${itTok}/stays?check_in=${day(3)}&check_out=${day(4)}&adults=2&children=2`);
    expect(s.json.units).toEqual([]); // Camera Rosa takes one child
    const unit = info.units[0].id;
    const r = await call("anon", `/api/public/booking/${itTok}/stay`, "POST", { unit, guest_name: "Rossi", email: "rossi@example.com", adults: 2, check_in: day(3), check_out: day(4) });
    expect(r.json).toMatchObject({ ok: true, pending: true });
    const bad = await call("anon", `/api/public/booking/${itTok}/stay`, "POST", { unit, guest_name: "Bianchi", email: "b@example.com", adults: 2, children: 2, check_in: day(8), check_out: day(9) });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toMatch(/camera|ospiti|bambini|composizione/i);
  });

  it("a business without units: unchanged (hourly, no units, no stay route)", async () => {
    await call("plain", "/api/calendar/services", "POST", { name: "Piega", minutes: 30 });
    const tok = await open("plain");
    const info = (await call("anon", `/api/public/booking/${tok}`)).json;
    expect(info).toMatchObject({ hourly: true, units: [] });
    expect((await call("anon", `/api/public/booking/${tok}/stays?check_in=${day(3)}&check_out=${day(4)}&adults=1`)).status).toBe(404);
    expect((await call("anon", `/api/public/booking/${tok}/stay`, "POST", { unit: "x", guest_name: "A", phone: "3331112222", adults: 1, check_in: day(3), check_out: day(4) })).status).toBe(404);
  });

  it("online booking off: the stay routes are closed too", async () => {
    const cal = (await call("he", "/api/calendar")).json;
    await call("he", "/api/calendar/settings", "PUT", { ...cal.settings, enabled: false });
    expect((await call("anon", `/api/public/booking/${heTok}/stays?check_in=${day(20)}&check_out=${day(21)}&adults=1`)).status).toBe(404);
    await call("he", "/api/calendar/settings", "PUT", { ...cal.settings, enabled: true });
  });
});
