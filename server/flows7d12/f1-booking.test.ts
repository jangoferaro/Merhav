/**
 * 7D.12 flow 1: a prospect books, moves and cancels; a second customer wants the same staff 15 minutes later.
 * Demo business, a 45-minute service, a fixed date in the business's time zone (mock clock), mocked
 * WhatsApp provider and mocked Google Calendar. Real booking code and the real agent tools; the model's
 * own choices (which tool, what it tells the customer) are NOT tested here (needs a real model).
 *
 * Evidence per step (request, record ids, calendar, outbox, mock provider answers) is written to
 * docs/agents-audit/7d12/flows/evidence/ when FLOWS_EVIDENCE=1.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { evidence } from "./evidence";

const { db } = await import("../db");
const { ENV } = await import("../env");
const { freshDb } = await import("../silent7b/errands.setup");
const { setFetch } = await import("../channels");
const { saveApprovals } = await import("../approvals");
const booking = await import("../modules/booking");
const { dueReviewRequests } = await import("../modules/reviews");
const { listActions } = await import("../actionResults");
const { zonedToUtc } = await import("../../shared/booking");

// The business day of the test: Tuesday 12 January 2027, Israel (and Rome for the Italian run).
const DAY = "2027-01-12";
const tz = (ws: string) => (ws === "he1" ? "Asia/Jerusalem" : "Europe/Rome");
const SERVICE = { he1: "לק ג'ל", it1: "Semipermanente" } as const;

const sent: { to: string; body: string }[] = [];
let providerUp = true;
type Tool = { name: string; run: (x: object) => Promise<string> };
const tools = (ws: string, conv: string, verified?: string) => booking.bookingTools(ws, conv, { verifiedContact: verified }) as unknown as Tool[];
const t = (ws: string, conv: string, name: string, verified?: string) => tools(ws, conv, verified).find((x) => x.name === name)!;
const active = (ws: string) => db().prepare("SELECT id, starts_at, status FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') ORDER BY starts_at").all(ws) as { id: string; starts_at: number; status: string }[];
const outbox = (ws: string) => db().prepare("SELECT id, channel, recipient, body, status FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { id: number; recipient: string; body: string; status: string }[];
const at = (ws: string, date: string, time: string) => zonedToUtc(date, time, tz(ws));

function setClock(ms: number) {
  vi.setSystemTime(new Date(ms));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  freshDb();
  sent.length = 0;
  providerUp = true;
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333" });
  // Mock WhatsApp provider (no real message leaves): records what it was asked to send, or refuses.
  setFetch((async (_u: string, init: { body?: URLSearchParams | string }) => {
    const p = new URLSearchParams(String(init?.body ?? ""));
    if (!providerUp) return new Response(JSON.stringify({ code: 63016, message: "mock provider refused" }), { status: 400 });
    sent.push({ to: p.get("To") ?? "", body: p.get("Body") ?? "" });
    return new Response(JSON.stringify({ sid: `SM${sent.length}` }), { status: 201 });
  }) as unknown as typeof fetch);
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
  for (const ws of ["he1", "it1"] as const) {
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ name: SERVICE[ws], price: ws === "he1" ? "120 ₪" : "35 €", duration: "45 min" }] }), ws);
    booking.saveBookingSettings(ws, { ...booking.getBookingSettings(ws).settings, enabled: true, stepMinutes: 15, minNoticeHours: 1, reminders: true, waitlist: true });
  }
  // Sunday 10 January 2027, 09:00 local: two days before the appointment.
  setClock(at("he1", "2027-01-10", "09:00"));
});
afterAll(() => vi.useRealTimers());

describe.each(["he1", "it1"] as const)("flow 1 booking journey (%s)", (ws) => {
  const PHONE_A = ws === "he1" ? "+972521110001" : "+393331110001";
  const PHONE_B = ws === "he1" ? "+972521110002" : "+393331110002";

  it("1a price list and duration: the service is 45 minutes at the listed price; free times are 45-minute slots", async () => {
    const svc = booking.bookableServices(ws);
    expect(svc).toEqual([{ name: SERVICE[ws], price: ws === "he1" ? "120 ₪" : "35 €", minutes: 45 }]);
    const out = await t(ws, "cA", "check_availability").run({ from_date: DAY, days: 1, service: SERVICE[ws] });
    expect(out).toContain("45 min");
    expect(out).toContain(`${DAY} 10:00`);
    evidence(`f1-${ws}-1a-availability`, { request: { from_date: DAY, service: SERVICE[ws] }, services: svc, toolResult: out });
  });

  it("1b confirm 10:00, then the same request again (idempotent): one active booking; 10:15 for the same calendar is refused", async () => {
    const book = t(ws, "cA", "book_appointment");
    const req = { service: SERVICE[ws], date: DAY, time: "10:00", customer_name: "Demo A", phone: PHONE_A };
    const r1 = await book.run(req);
    expect(r1).toMatch(/^Booked: id /);
    // The customer (or a retried tool call) confirms again: no second booking.
    // 7D.17-N4 (deliberate change): the repeat answers "Already booked" with the same id (before: a thrown "taken").
    expect(await book.run(req)).toMatch(new RegExp(`^Already booked \\(nothing new was made\\): id ${r1.match(/id (\S+?),/)![1]},`));
    expect(active(ws)).toHaveLength(1);
    // Another customer, another conversation, wants 10:15 on the same calendar: refused, an alternative exists.
    // 7D.17-N4 (deliberate change): refused with the nearest free times (before: a thrown error text).
    expect(await t(ws, "cB", "book_appointment").run({ ...req, time: "10:15", customer_name: "Demo B", phone: PHONE_B })).toMatch(/^Not booked: .* is not free.*Nearest free times/);
    const alt = await t(ws, "cB", "check_availability").run({ from_date: DAY, days: 1, service: SERVICE[ws] });
    expect(alt).not.toMatch(new RegExp(`${DAY} (09:30|09:45|10:00|10:15|10:30)\\b`));
    expect(alt).toContain(`${DAY} 10:45`);
    expect(active(ws)).toHaveLength(1);
    evidence(`f1-${ws}-1b-confirm`, { request: req, toolResult: r1, active: active(ws), alternativesForB: alt.split("\n").slice(0, 6) });
  });

  it("1c two staff (closed in 7D.13-B): 10:15 with the same staff member is refused with an alternative; the second staff member stays free", async () => {
    // Was it.fails (GAP-F1-STAFF: one calendar per business). 7D.13-B adds staff (server/modules/schedule.ts).
    const { saveStaff } = await import("../modules/schedule");
    const dana = saveStaff(ws, { name: "Dana" });
    const noa = saveStaff(ws, { name: "Noa" });
    const book = t(ws, "cA", "book_appointment");
    expect(JSON.stringify(tools(ws, "cA").find((x) => x.name === "book_appointment"))).toContain("staff");
    expect(await book.run({ service: SERVICE[ws], date: DAY, time: "10:00", customer_name: "Demo A", phone: PHONE_A, staff: "Dana" })).toMatch(/^Booked: .* with Dana/);
    const refused = await t(ws, "cB", "book_appointment").run({ service: SERVICE[ws], date: DAY, time: "10:15", customer_name: "Demo B", phone: PHONE_B, staff: "Dana" });
    expect(refused).toMatch(/^Not booked/);
    expect(refused).toContain(`${DAY} 10:45 (Dana)`);
    expect(refused).toMatch(/10:15 \(Noa\)|10:00 \(Noa\)/);
    const other = await t(ws, "cB", "book_appointment").run({ service: SERVICE[ws], date: DAY, time: "10:15", customer_name: "Demo B", phone: PHONE_B });
    expect(other).toContain("with Noa");
    const rows = db().prepare("SELECT staff_id FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') ORDER BY starts_at").all(ws) as { staff_id: string }[];
    expect(rows.map((r) => r.staff_id)).toEqual([dana.id, noa.id]);
    evidence(`f1-${ws}-1c-staff`, { refused, other, staff: rows });
  });

  it.each(["reschedule_booking", "cancel+book"] as const)("1d reminder prepared, then the customer moves to 12:00 via %s: only 12:00 is active and nothing is left for 10:00", async (via) => {
    saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
    await t(ws, "cA", "book_appointment").run({ service: SERVICE[ws], date: DAY, time: "10:00", customer_name: "Demo A", phone: PHONE_A });
    // The day before: the reminder is prepared (waits for the owner's approval in the outbox).
    setClock(at(ws, "2027-01-11", "10:00"));
    expect(await booking.prepareReminders()).toBe(1);
    expect(outbox(ws).filter((o) => o.status === "pending")).toHaveLength(1);
    const old = active(ws)[0];
    // The move, with the tools the agent has: the reschedule tool (7D.12), or the older way, cancel + book.
    const resched = via === "reschedule_booking" ? tools(ws, "cA").find((x) => x.name === "reschedule_booking") : undefined;
    if (via === "reschedule_booking") expect(resched, "GAP: no tool to move a booking").toBeDefined();
    let moveOut: string;
    if (resched) moveOut = await resched.run({ booking_id: old.id, contact: PHONE_A, date: DAY, time: "12:00" });
    else {
      moveOut = await t(ws, "cA", "book_appointment").run({ service: SERVICE[ws], date: DAY, time: "12:00", customer_name: "Demo A", phone: PHONE_A });
      moveOut += " | " + (await t(ws, "cA", "cancel_booking").run({ booking_id: old.id, contact: PHONE_A }));
    }
    const now = active(ws);
    expect(now).toHaveLength(1);
    expect(now[0].starts_at).toBe(at(ws, DAY, "12:00"));
    // Nothing may still wait to go out about 10:00.
    const stale = outbox(ws).filter((o) => o.status === "pending" && o.body.includes("10:00"));
    evidence(`f1-${ws}-1d-move-${via}`, { rescheduleTool: Boolean(resched), toolResult: moveOut, active: now, outbox: outbox(ws), providerSent: sent });
    expect(stale, "a reminder for the old time is still waiting in the outbox (the owner could approve it)").toEqual([]);
    // A reminder for the new time: at most one.
    await booking.prepareReminders();
    await booking.prepareReminders();
    expect(outbox(ws).filter((o) => o.status === "pending" && o.body.includes("12:00"))).toHaveLength(1);
  });

  it("1e then cancels (twice): no active booking, no pending reminder, no review request", async () => {
    saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
    await t(ws, "cA", "book_appointment").run({ service: SERVICE[ws], date: DAY, time: "12:00", customer_name: "Demo A", phone: PHONE_A });
    setClock(at(ws, "2027-01-11", "12:00"));
    await booking.prepareReminders();
    const id = active(ws)[0].id;
    const c1 = await t(ws, "cA", "cancel_booking").run({ booking_id: id, contact: PHONE_A });
    expect(c1).toContain("Cancelled");
    // The same cancel event again (a retried tool call, or the owner pressing cancel too).
    await expect(t(ws, "cA", "cancel_booking").run({ booking_id: id, contact: PHONE_A })).rejects.toThrow();
    await booking.setBookingStatus(ws, id, "cancelled");
    expect(active(ws)).toEqual([]);
    const acts = db().prepare("SELECT count(*) AS n FROM activity WHERE workspace_id = ? AND kind = 'booking' AND detail LIKE ?").get(ws, `%${id}%`) as { n: number };
    expect(acts.n, "one 'created' and one 'cancelled' line, not a cancel per retry").toBe(2);
    expect(outbox(ws).filter((o) => o.status === "pending"), "the reminder for a cancelled booking still waits for approval").toEqual([]);
    // After the time: no review request for a visit that never happened.
    // The demo businesses are on the business plan, which includes the reviews add-on.
    db().prepare("UPDATE workspaces SET profile = json_set(profile, '$.reviewLink', 'https://g.page/r/demo') WHERE id = ?").run(ws);
    setClock(at(ws, DAY, "16:00"));
    expect(await dueReviewRequests()).toBe(0);
    evidence(`f1-${ws}-1e-cancel`, { toolResult: c1, active: active(ws), outbox: outbox(ws), providerSent: sent });
  });

  it("1f the owner confirms a pending request twice: one confirmation; the provider fails: booking stays confirmed, the failure is recorded and explained", async () => {
    saveApprovals(ws, { messages: "auto", bookings: "approve", reminders: "auto" });
    const r = await t(ws, "cA", "book_appointment").run({ service: SERVICE[ws], date: DAY, time: "10:00", customer_name: "Demo A", phone: PHONE_A });
    expect(r).toMatch(/^Request recorded/);
    const id = active(ws)[0].id;
    providerUp = false;
    const b1 = (await booking.setBookingStatus(ws, id, "confirmed")) as unknown as { status: string; customerNotice?: { state: string; reason?: string } };
    const b2 = (await booking.setBookingStatus(ws, id, "confirmed")) as unknown as { status: string; customerNotice?: { state: string } };
    expect(b1.status).toBe("confirmed");
    expect(b1.customerNotice?.state).toBe("failed");
    expect(b2.customerNotice).toBeUndefined();
    expect(outbox(ws)).toHaveLength(1);
    expect(outbox(ws)[0].status).toBe("failed");
    const notice = listActions(ws).filter((a) => a.kind === "booking.notice");
    expect(notice).toHaveLength(1);
    expect(notice[0]).toMatchObject({ status: "FAILED", needsHuman: true });
    expect(notice[0].recovery).toMatch(/booking stays confirmed/);
    evidence(`f1-${ws}-1f-provider-down`, { bookingAfterFirstConfirm: b1, bookingAfterSecondConfirm: b2, outbox: outbox(ws), actions: notice, providerSent: sent });
  });

  it("1g the calendar sync fails: the booking is kept, the failure is recorded for a retry, the agent does not call it certain", async () => {
    db().prepare("INSERT INTO google_accounts (workspace_id, email, refresh_token, scopes, created_at) VALUES (?, 'o@x.co', ?, 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy', 0)").run(ws, (await import("../modules/google")).seal("dummy"));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("mock calendar down"); }));
    const out = await t(ws, "cA", "book_appointment").run({ service: SERVICE[ws], date: DAY, time: "10:00", customer_name: "Demo A", phone: PHONE_A });
    await new Promise((r) => setTimeout(r, 30));
    vi.unstubAllGlobals();
    // The owner's calendar could not be read: the booking is a request the team confirms (F15), never "Booked".
    expect(out).toMatch(/^Request recorded/);
    expect(active(ws)).toHaveLength(1);
    expect(active(ws)[0].status).toBe("pending");
    evidence(`f1-${ws}-1g-calendar-down`, { toolResult: out, active: active(ws), actions: listActions(ws).map((a) => ({ kind: a.kind, status: a.status, reason: a.reason })) });
  });

  it("1h identity: on WhatsApp (verified number) the customer sees the booking made on the web; an unverified chat cannot reach it by typing the number", async () => {
    await t(ws, "web1", "book_appointment").run({ service: SERVICE[ws], date: DAY, time: "10:00", customer_name: "Demo A", phone: PHONE_A });
    const id = active(ws)[0].id;
    expect(await t(ws, "wa1", "find_booking", PHONE_A).run({ contact: "anything" })).toContain(id);
    expect(await t(ws, "web2", "find_booking").run({ contact: PHONE_A })).not.toContain(id);
    await expect(t(ws, "web2", "cancel_booking").run({ booking_id: id, contact: PHONE_A })).rejects.toThrow();
    expect(active(ws)).toHaveLength(1);
  });
});

describe("flow 1, other data: a 60-minute service, an e-mail customer, the owner re-opens a withdrawn reminder", () => {
  it("the reminder about the old time can't be sent even if the owner puts it back in the outbox (he, it)", async () => {
    const { sendOutboxItem } = await import("../channels");
    for (const ws of ["he1", "it1"] as const) {
      db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ name: "Long", price: "300", duration: "60" }] }), ws);
      saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
      setClock(at(ws, "2027-01-11", "08:00"));
      const b = booking.createBooking(ws, { service: "Long", date: "2027-01-13", time: "15:00", customer_name: "Demo C", email: "demo.c@example.test", source: "public" });
      setClock(at(ws, "2027-01-12", "14:00"));
      await booking.prepareReminders();
      expect(outbox(ws).filter((o) => o.status === "pending")).toHaveLength(1);
      const rem = outbox(ws).find((o) => o.status === "pending")!;
      // The owner moves it from the calendar page (manual, outside the online rules).
      const moved = await booking.moveBooking(ws, b.id, "2027-01-13", "17:00", { ignoreRules: true, by: "manual" });
      expect(moved.ends_at - moved.starts_at).toBe(60 * 60000);
      expect(outbox(ws).find((o) => o.id === rem.id)!.status).toBe("discarded");
      // The owner re-opens the old reminder by hand and presses send: refused, nothing reaches the provider.
      db().prepare("UPDATE outbox SET status = 'pending' WHERE id = ?").run(rem.id);
      await expect(sendOutboxItem(ws, rem.id)).rejects.toThrow(/non è più attuale|כבר לא רלוונטית|messageStale/);
      expect(outbox(ws).find((o) => o.id === rem.id)!.status).toBe("discarded");
      // The new time gets its own reminder, once.
      await booking.prepareReminders();
      await booking.prepareReminders();
      expect(outbox(ws).filter((o) => o.status === "pending")).toHaveLength(1);
      expect(outbox(ws).find((o) => o.status === "pending")!.body).toContain("17:00");
      // Moving onto a taken time is refused and changes nothing.
      const other = booking.createBooking(ws, { service: "Long", date: "2027-01-13", time: "10:00", customer_name: "Demo D", email: "demo.d@example.test", source: "manual" }, { ignoreRules: true });
      await expect(booking.moveBooking(ws, b.id, "2027-01-13", "10:30", { ignoreRules: true })).rejects.toThrow();
      expect(booking.getBooking(ws, b.id)!.starts_at).toBe(at(ws, "2027-01-13", "17:00"));
      expect(booking.getBooking(ws, other.id)!.status).toBe("confirmed");
      evidence(`f1-${ws}-1i-reopened-reminder`, { booking: booking.getBooking(ws, b.id), outbox: outbox(ws), providerSent: sent });
    }
    expect(sent).toEqual([]);
  });
});
