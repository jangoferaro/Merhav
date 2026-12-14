/**
 * F14: when the owner confirms a pending booking, or the day-before reminder goes out, and the
 * message to the customer fails, the result was ignored: the booking read as confirmed and nobody
 * knew the customer was never told. Now the result comes back with the booking (the page shows it),
 * the reminder failure reaches the owner, and both are recorded.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { ENV } = await import("../env");
const { freshDb } = await import("./errands.setup");
const { setFetch } = await import("../channels");
const { saveApprovals } = await import("../approvals");
const { setBookingStatus, prepareReminders, saveBookingSettings, getBookingSettings } = await import("../modules/booking");
const { listActions } = await import("../actionResults");

beforeEach(() => {
  freshDb();
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333" });
  // The messaging provider refuses every send (mocked: no real message leaves).
  setFetch((async () => new Response(JSON.stringify({ code: 63016, message: "provider refused" }), { status: 400 })) as typeof fetch);
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
  for (const ws of ["he1", "it1"]) saveApprovals(ws, { messages: "auto", bookings: "auto", reminders: "auto" });
});

const book = (ws: string, status: string, startsIn: number) => {
  const id = `b-${ws}-${status}`;
  const s = Date.now() + startsIn;
  db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, created_at) VALUES (?,?,?,?,?,?,?,?,0)").run(id, ws, "Taglio", "Anna", "+972529999999", s, s + 3600e3, status);
  return id;
};

describe("F14 the customer was never told", () => {
  it("confirming a pending booking: the failed confirmation comes back and is recorded (it)", async () => {
    const id = book("it1", "pending", 3 * 864e5);
    const b = (await setBookingStatus("it1", id, "confirmed")) as unknown as { status: string; customerNotice?: { state: string; reason?: string } };
    expect(b.status).toBe("confirmed");
    expect(b.customerNotice?.state).toBe("failed");
    expect(listActions("it1").find((r) => r.kind === "booking.notice")).toMatchObject({ status: "FAILED", needsHuman: true });
  });

  it("the day-before reminder failed: it is recorded for the owner, and it is not sent twice (he)", async () => {
    book("he1", "confirmed", 24 * 3600e3);
    saveBookingSettings("he1", { ...getBookingSettings("he1").settings, enabled: true, reminders: true });
    await prepareReminders();
    await prepareReminders();
    expect(listActions("he1").filter((r) => r.kind === "booking.reminder")).toMatchObject([{ status: "FAILED", needsHuman: true }]);
    expect(db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = 'he1'").get()).toEqual({ n: 1 });
  });
});
