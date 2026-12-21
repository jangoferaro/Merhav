/**
 * 7D.13-B: lodging (he-bnb, he-farmstay, it-bnb, it-agriturismo template cases) through the real code and
 * the real agent tools, and the right to erasure across the new booking tables. Mock clock; no network.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const { db } = await import("./db");
const { freshDb } = await import("./silent7b/errands.setup");
const lodging = await import("./modules/lodging");
const booking = await import("./modules/booking");
const sched = await import("./modules/schedule");
const { forgetCustomer } = await import("./modules/forget");
const { zonedToUtc } = await import("../shared/booking");

type Tool = { name: string; run: (x: object) => Promise<string> };
const t = (ws: string, conv: string, name: string, verified?: string) => (lodging.stayTools(ws, conv, { verifiedContact: verified }) as unknown as Tool[]).find((x) => x.name === name)!;
const nights = (ws: string) => db().prepare("SELECT unit_id, night, stay_id FROM stay_nights WHERE workspace_id = ? ORDER BY unit_id, night").all(ws) as { unit_id: string; night: string; stay_id: string }[];
const EVID = path.resolve(import.meta.dirname, "../docs/agents-audit/7d13/B/evidence");
const evidence = (name: string, data: unknown) => {
  if (process.env.FLOWS_EVIDENCE !== "1") return;
  fs.mkdirSync(EVID, { recursive: true });
  fs.writeFileSync(path.join(EVID, `${name}.json`), JSON.stringify(data, null, 2));
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  freshDb();
  vi.setSystemTime(new Date(Date.UTC(2027, 5, 1, 9)));
});
afterAll(() => vi.useRealTimers());

const L = {
  he1: { small: "צימר הגפן", family: "סוויטת הזית", cabin: "בקתת האלון", phoneA: "+972521110001", phoneB: "+972521110002" },
  it1: { small: "Camera Glicine", family: "Suite Ulivo", cabin: "Casetta Quercia", phoneA: "+393331110001", phoneB: "+393331110002" },
} as const;

describe.each(["he1", "it1"] as const)("7D.13-B lodging (%s)", (ws) => {
  const l = L[ws];
  const units = () => ({
    small: lodging.saveUnit(ws, { name: l.small, max_adults: 2, max_children: 0, pets: false, notes: "couples only" }),
    family: lodging.saveUnit(ws, { name: l.family, max_adults: 2, max_children: 3, max_guests: 5, pets: false }),
    cabin: lodging.saveUnit(ws, { name: l.cabin, max_adults: 4, max_children: 2, max_guests: 4, pets: true, notes: "dogs up to 15 kg" }),
  });

  it("bnb: two stays on the same unit overlapping by one night: the second is refused, with only fitting free alternatives", async () => {
    const u = units();
    const a = await t(ws, "cA", "book_stay").run({ unit: l.small, guest_name: "Guest A", phone: l.phoneA, adults: 2, check_in: "2027-07-01", check_out: "2027-07-04" });
    expect(a).toMatch(/^Booked: .*2027-07-01 → 2027-07-04 \(3 nights\)/);
    // Check-out day is free: arriving on 07-04 is fine. Arriving 07-03 overlaps one night (07-03).
    const b = await t(ws, "cB", "book_stay").run({ unit: l.small, guest_name: "Guest B", phone: l.phoneB, adults: 2, check_in: "2027-07-03", check_out: "2027-07-05" });
    expect(b).toMatch(/^Not booked/);
    expect(b).toContain(`${l.small} is taken on 2027-07-03`);
    expect(b).toContain(l.family);
    expect(b).toContain(l.cabin);
    expect(db().prepare("SELECT count(*) AS n FROM stays WHERE workspace_id = ? AND status IN ('pending','confirmed')").get(ws)).toEqual({ n: 1 });
    // The database itself refuses the night, even past the tool's check.
    expect(() => lodging.createStay(ws, { unit: u.small.id, guest_name: "Direct", phone: l.phoneB, adults: 1, check_in: "2027-07-03", check_out: "2027-07-04", source: "manual" })).toThrow();
    expect(await t(ws, "cB", "book_stay").run({ unit: l.small, guest_name: "Guest B", phone: l.phoneB, adults: 2, check_in: "2027-07-04", check_out: "2027-07-06" })).toMatch(/^Booked/);
    // The same request again (a retried call): the same stay, not a second one.
    expect(await t(ws, "cB", "book_stay").run({ unit: l.small, guest_name: "Guest B", phone: l.phoneB, adults: 2, check_in: "2027-07-04", check_out: "2027-07-06" })).toMatch(/^Booked: id /);
    expect(nights(ws).filter((n) => n.unit_id === u.small.id).map((n) => n.night)).toEqual(["2027-07-01", "2027-07-02", "2027-07-03", "2027-07-04", "2027-07-05"]);
    evidence(`bnb-overlap-${ws}`, { a, b, nights: nights(ws) });
  });

  it("bnb: adding a night checks every night; taken → nothing changes; free → extended", async () => {
    units();
    await t(ws, "cA", "book_stay").run({ unit: l.small, guest_name: "Guest A", phone: l.phoneA, adults: 2, check_in: "2027-07-01", check_out: "2027-07-03" });
    await t(ws, "cB", "book_stay").run({ unit: l.small, guest_name: "Guest B", phone: l.phoneB, adults: 2, check_in: "2027-07-04", check_out: "2027-07-06" });
    const id = lodging.findGuestStays(ws, l.phoneA)[0].id;
    // 07-03 is free, 07-04 is taken: extending to 07-05 is refused as a whole.
    const refused = await t(ws, "cA", "change_stay").run({ stay_id: id, contact: l.phoneA, check_out: "2027-07-05" });
    expect(refused).toMatch(/^Not changed \(the stay stays as it was\)/);
    expect(refused).toContain("2027-07-04");
    expect(lodging.getStay(ws, id)).toMatchObject({ check_in: "2027-07-01", check_out: "2027-07-03" });
    expect(nights(ws).filter((n) => n.stay_id === id).map((n) => n.night)).toEqual(["2027-07-01", "2027-07-02"]);
    const ok = await t(ws, "cA", "change_stay").run({ stay_id: id, contact: l.phoneA, check_out: "2027-07-04" });
    expect(ok).toMatch(/^Changed: .*2027-07-01 → 2027-07-04 \(3 nights\)/);
    expect(nights(ws).filter((n) => n.stay_id === id).map((n) => n.night)).toEqual(["2027-07-01", "2027-07-02", "2027-07-03"]);
    evidence(`bnb-extend-${ws}`, { refused, ok, nights: nights(ws) });
  });

  it("farmstay / agriturismo: two adults and three children; a unit too small is refused and only units that fit are offered", async () => {
    units();
    const q = await t(ws, "c1", "check_stay_availability").run({ check_in: "2027-08-10", check_out: "2027-08-13", adults: 2, children: 3, unit: l.small });
    expect(q).toContain(`${l.small} does not fit this party`);
    expect(q).toContain(l.family);
    expect(q).not.toContain(`- ${l.cabin}`); // 4 guests at most
    const no = await t(ws, "c1", "book_stay").run({ unit: l.cabin, guest_name: "Famiglia", phone: l.phoneA, adults: 2, children: 3, check_in: "2027-08-10", check_out: "2027-08-13" });
    expect(no).toMatch(/^Not booked/);
    expect(no).toContain(`${l.cabin} does not fit this party`);
    expect(await t(ws, "c1", "book_stay").run({ unit: l.family, guest_name: "Famiglia", phone: l.phoneA, adults: 2, children: 3, check_in: "2027-08-10", check_out: "2027-08-13" })).toMatch(/\+ 3 children/);
    // The family suite is now taken: nothing else fits, so other dates are offered, never a small unit.
    const none = await t(ws, "c2", "check_stay_availability").run({ check_in: "2027-08-11", check_out: "2027-08-12", adults: 2, children: 3 });
    expect(none).toContain("No other unit is free for all those nights and fits this party");
    // Growing the party past the unit is refused too.
    const id = lodging.findGuestStays(ws, l.phoneA)[0].id;
    expect(await t(ws, "c1", "change_stay").run({ stay_id: id, contact: l.phoneA, children: 4 })).toMatch(/^Not changed/);
    evidence(`party-${ws}`, { q, no, none });
  });

  it("concierge: the pet rule of the specific unit, and early check-in only when nobody stays the night before", async () => {
    units();
    const q = await t(ws, "c1", "check_stay_availability").run({ check_in: "2027-07-10", check_out: "2027-07-12", adults: 2 });
    expect(q).toMatch(new RegExp(`${l.cabin}: .*pets allowed; dogs up to 15 kg`));
    expect(q).toMatch(new RegExp(`${l.small}: .*pets not allowed`));
    expect(await t(ws, "c1", "check_stay_availability").run({ check_in: "2027-07-10", check_out: "2027-07-12", adults: 2, unit: l.small })).toContain("early check-in may be possible");
    await t(ws, "c2", "book_stay").run({ unit: l.small, guest_name: "Before", phone: l.phoneB, adults: 2, check_in: "2027-07-08", check_out: "2027-07-10" });
    expect(await t(ws, "c1", "check_stay_availability").run({ check_in: "2027-07-10", check_out: "2027-07-12", adults: 2, unit: l.small })).toContain("no early check-in");
  });

  it("cancel frees the nights, twice changes nothing; parallel bookings of one night: exactly one", async () => {
    const u = units();
    await t(ws, "cA", "book_stay").run({ unit: l.small, guest_name: "Guest A", phone: l.phoneA, adults: 2, check_in: "2027-07-01", check_out: "2027-07-03" });
    const id = lodging.findGuestStays(ws, l.phoneA)[0].id;
    db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, subject, body, status, created_at, ref) VALUES (?,?,?,?,?,?,?,?)").run(ws, "whatsapp", l.phoneA, "", "see you", "pending", 0, `stay:${id}@2027-07-01`);
    expect(await t(ws, "cA", "cancel_stay").run({ stay_id: id, contact: l.phoneA })).toMatch(/^Cancelled/);
    lodging.setStayStatus(ws, id, "cancelled");
    expect(nights(ws)).toHaveLength(0);
    expect(db().prepare("SELECT status FROM outbox WHERE workspace_id = ?").get(ws)).toEqual({ status: "discarded" });
    const tries = await Promise.all(
      [...Array(6)].map((_, n) => t(ws, `p${n}`, "book_stay").run({ unit: u.small.id, guest_name: `G${n}`, phone: `${l.phoneA.slice(0, -1)}${n}`, adults: 1, check_in: "2027-07-02", check_out: "2027-07-03" }))
    );
    expect(tries.filter((x) => x.startsWith("Booked"))).toHaveLength(1);
  });

  it("a guest only sees and changes their own stays", async () => {
    units();
    await t(ws, "cA", "book_stay").run({ unit: l.small, guest_name: "Guest A", phone: l.phoneA, adults: 2, check_in: "2027-07-01", check_out: "2027-07-03" });
    expect(await t(ws, "cX", "find_stay").run({ contact: l.phoneA })).toBe("No upcoming stays for that contact.");
    expect(await t(ws, "cA", "find_stay").run({ contact: "whatever" })).toContain(l.small);
    expect(await t(ws, "cY", "find_stay", l.phoneA).run({ contact: "x" })).toContain(l.small);
  });
});

describe("7D.13-B right to erasure across the new booking tables", () => {
  it("forgetting a customer removes their stays (and frees the nights), class seats, waitlist places and pending messages; others stay", async () => {
    const ws = "he1";
    const phone = "+972521119999";
    booking.saveBookingSettings(ws, { ...booking.getBookingSettings(ws).settings, enabled: true, minNoticeHours: 0 });
    const unit = lodging.saveUnit(ws, { name: "Room", max_adults: 2 });
    const stay = lodging.createStay(ws, { unit: unit.id, guest_name: "Forget Me", phone: "052-111-9999", adults: 2, check_in: "2027-07-01", check_out: "2027-07-03", source: "agent", conversationId: null });
    const other = lodging.createStay(ws, { unit: unit.id, guest_name: "Keep", phone: "+972521110000", adults: 1, check_in: "2027-07-05", check_out: "2027-07-06", source: "agent" });
    const staff = sched.saveStaff(ws, { name: "Coach" });
    sched.saveService(ws, { name: "Spin", minutes: 45, capacity: 2, staff_ids: [staff.id] });
    const seat = booking.createBooking(ws, { service: "Spin", date: "2027-06-08", time: "10:00", customer_name: "Forget Me", phone, source: "agent" });
    booking.createBooking(ws, { service: "Spin", date: "2027-06-08", time: "10:00", customer_name: "Keep", phone: "+972521110000", source: "agent" });
    const { addToWaitlist } = await import("./modules/waitlist");
    addToWaitlist(ws, { customer_name: "Forget Me", phone, service: "Spin", from_date: "2027-06-08", to_date: "2027-06-20" });
    db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, subject, body, status, created_at, ref) VALUES (?,?,?,?,?,?,?,?)").run(ws, "whatsapp", phone, "", "your stay", "pending", 0, `stay:${stay.id}@2027-07-01`);
    const out = await forgetCustomer(ws, { contact: "0521119999" });
    expect(out.bookings).toBeGreaterThanOrEqual(2);
    expect(lodging.getStay(ws, stay.id)).toBeNull();
    expect(lodging.getStay(ws, other.id)).not.toBeNull();
    expect(db().prepare("SELECT count(*) AS n FROM stay_nights WHERE stay_id = ?").get(stay.id)).toEqual({ n: 0 });
    expect(booking.getBooking(ws, seat.id)).toBeNull();
    expect(db().prepare("SELECT count(*) AS n FROM waitlist WHERE workspace_id = ? AND phone = ?").get(ws, phone)).toEqual({ n: 0 });
    expect(db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = ? AND recipient = ?").get(ws, phone)).toEqual({ n: 0 });
    const dump = JSON.stringify(db().prepare("SELECT * FROM stays").all()) + JSON.stringify(db().prepare("SELECT * FROM bookings").all()) + JSON.stringify(db().prepare("SELECT summary, detail FROM activity").all());
    expect(dump).not.toContain("Forget Me");
    // The freed nights and the freed seat can be booked again.
    expect(lodging.createStay(ws, { unit: unit.id, guest_name: "New", phone: "+972521110003", adults: 2, check_in: "2027-07-01", check_out: "2027-07-03", source: "agent" }).status).toBe("confirmed");
    expect(booking.createBooking(ws, { service: "Spin", date: "2027-06-08", time: "10:00", customer_name: "New", phone: "+972521110003", source: "agent" }).seats).toBe(1);
    expect(zonedToUtc("2027-06-08", "10:00", "Asia/Jerusalem")).toBe(seat.starts_at);
  });
});

describe("7D.13-B stays kept as app records (he-bnb template) respect the units' nights", () => {
  it("create_record / update_record on 'stays' for a lodging unit: an overlapping night is refused, a room type that is not a unit is not checked", async () => {
    const ws = "he1";
    const { heBnb } = await import("../shared/templates/he-hospitality");
    const { insertApp } = await import("./modules/apps");
    const { buildTools } = await import("./modules/tools");
    const app = insertApp(ws, heBnb.apps[0], "template") as { id: string };
    lodging.saveUnit(ws, { name: "סוויטה", max_adults: 2 });
    const tools = buildTools(ws, ["knowledge", "read_data", "write_data"], "Agent הזמנות") as unknown as Tool[];
    const create = tools.find((x) => x.name === "create_record")!;
    const update = tools.find((x) => x.name === "update_record")!;
    const rec = (room: string, check_in: string, check_out: string, status = "מאושרת") => create.run({ app: app.id, entity: "stays", data: { guest: "G", room, check_in, check_out, status } });
    const first = JSON.parse(await rec("סוויטה", "2027-07-01", "2027-07-03")) as { created: string };
    await expect(rec("סוויטה", "2027-07-02", "2027-07-04")).rejects.toThrow(/already booked from 2027-07-01 to 2027-07-03/);
    expect(JSON.parse(await rec("סוויטה", "2027-07-03", "2027-07-05")).created).toBeTruthy(); // check-out day is free
    await expect(update.run({ record_id: first.created, data: { check_out: "2027-07-04" } })).rejects.toThrow(/already booked/);
    // A stay booked through the stay tools holds its nights for records too.
    lodging.createStay(ws, { unit: "סוויטה", guest_name: "T", phone: "+972521110005", adults: 1, check_in: "2027-07-10", check_out: "2027-07-12", source: "manual" });
    await expect(rec("סוויטה", "2027-07-11", "2027-07-13")).rejects.toThrow(/already booked on 2027-07-11/);
    // A cancelled record does not hold; a room type that is not one of the units is not checked.
    expect(JSON.parse(await rec("סוויטה", "2027-07-02", "2027-07-03", "בוטלה")).created).toBeTruthy();
    expect(JSON.parse(await rec("חדר זוגי", "2027-07-01", "2027-07-03")).created).toBeTruthy();
    expect(JSON.parse(await rec("חדר זוגי", "2027-07-01", "2027-07-03")).created).toBeTruthy();
  });
});

describe("7D.13-B a stay request the owner confirms", () => {
  it("bookings need the owner: the agent's stay is a request; confirming tells the guest once; cancelling withdraws what waits", async () => {
    const ws = "it1";
    const { saveApprovals } = await import("./approvals");
    saveApprovals(ws, { messages: "approve", bookings: "approve", reminders: "approve" });
    lodging.saveUnit(ws, { name: "Camera Glicine", max_adults: 2 });
    const out = await t(ws, "c1", "book_stay").run({ unit: "Camera Glicine", guest_name: "Rossi", phone: "+393331110001", adults: 2, check_in: "2027-07-01", check_out: "2027-07-03" });
    expect(out).toMatch(/^Request recorded .*the owner confirms it/);
    const id = lodging.findGuestStays(ws, "+393331110001")[0].id;
    // The request already holds its nights.
    expect(await t(ws, "c2", "book_stay").run({ unit: "Camera Glicine", guest_name: "Bianchi", phone: "+393331110002", adults: 1, check_in: "2027-07-02", check_out: "2027-07-03" })).toMatch(/^Not booked/);
    const c1 = await lodging.confirmStay(ws, id);
    const c2 = await lodging.confirmStay(ws, id);
    expect(c1.status).toBe("confirmed");
    expect(c2.guestNotice).toBeUndefined();
    const ob = db().prepare("SELECT body, status, ref FROM outbox WHERE workspace_id = ?").all(ws) as { body: string; status: string; ref: string }[];
    expect(ob).toHaveLength(1);
    expect(ob[0].body).toContain("Camera Glicine, arrivo 2027-07-01, partenza 2027-07-03 (2 notti)");
    expect(ob[0].ref).toBe(`stay:${id}@2027-07-01`);
    lodging.setStayStatus(ws, id, "cancelled");
    expect((db().prepare("SELECT status FROM outbox WHERE workspace_id = ?").get(ws) as { status: string }).status).toBe("discarded");
  });
});
