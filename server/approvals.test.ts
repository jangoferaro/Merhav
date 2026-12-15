import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { setFetch } from "./channels";
import { getApprovals, saveApprovals } from "./approvals";
import { buildTools } from "./modules/tools";
import { createBooking, getBookingSettings, saveBookingSettings, setBookingStatus, availability } from "./modules/booking";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, profile, plan, created_at) VALUES ('w','סטודיו','he',?,'pro',0)").run(
  JSON.stringify({ services: [{ name: "טיפול", price: "200 ₪", duration: "60 דק'" }] })
);
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('owner-v','owner-v@x.co','o','h',0,1)").run();
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('w','owner-v','owner')").run();
// A customer who wrote to the business (WhatsApp goes only to the business's own contacts).
db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES ('c-known','w','whatsapp','whatsapp:+972501234567',0,0)").run();
saveBookingSettings("w", { ...getBookingSettings("w").settings, enabled: true, minNoticeHours: 0 });
const outbox = () => db().prepare("SELECT channel, recipient, status, body FROM outbox ORDER BY id").all() as { channel: string; recipient: string; status: string; body: string }[];

/** A weekday a few days ahead (Israel works Mon–Thu). */
function day() {
  const d = new Date(Date.now() + 4 * 864e5);
  while (![1, 2, 3, 4].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

describe("approval rules", () => {
  it("defaults to the careful settings", () => {
    expect(getApprovals("w")).toEqual({ messages: "approve", bookings: "auto", reminders: "approve" });
  });

  it("messages wait in the outbox, or go out at once when allowed and connected", async () => {
    const send = buildTools("w", ["messaging"], "סוכן").find((t) => t.name === "send_message")!;
    expect(await send.run({ channel: "whatsapp", to: "050-1234567", body: "היי" })).toContain("Queued");
    expect(outbox().at(-1)!.status).toBe("pending");
    // 7D.12: one waiting message per person; a second one is not queued while the first waits.
    expect(await send.run({ channel: "whatsapp", to: "+972501234567", body: "היי עוד פעם" })).toMatch(/^Not queued: message #\d+ to this person already waits/);
    expect(outbox().filter((o) => o.status === "pending")).toHaveLength(1);
    // The owner discards it (the next steps test the rules on a fresh message to the same person).
    db().prepare("UPDATE outbox SET status = 'discarded' WHERE status = 'pending'").run();

    saveApprovals("w", { messages: "auto", bookings: "auto", reminders: "approve" });
    // Allowed, but WhatsApp isn't connected: still waits.
    expect(await send.run({ channel: "whatsapp", to: "050-1234567", body: "היי שוב" })).toContain("Queued");
    db().prepare("UPDATE outbox SET status = 'discarded' WHERE status = 'pending'").run();

    Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+14155238886" });
    setFetch((async () => new Response(JSON.stringify({ sid: "SM1" }), { status: 201 })) as typeof fetch);
    expect(await send.run({ channel: "whatsapp", to: "050-1234567", body: "נשלח מיד" })).toBe("Sent (handed to the provider; delivery is not confirmed yet).");
    expect(outbox().at(-1)).toMatchObject({ status: "sent", body: "נשלח מיד" });
    // 7D.12: a second contact with the same person within a day waits for the owner, even in auto mode.
    expect(await send.run({ channel: "whatsapp", to: "050-1234567", body: "ועוד אחת" })).toMatch(/already got a message from the team in the last day/);
    expect(outbox().at(-1)).toMatchObject({ status: "pending", body: "ועוד אחת" });
  });

  it("bookings can wait for the owner: the slot is held, and confirming tells the customer", async () => {
    saveApprovals("w", { messages: "approve", bookings: "approve", reminders: "approve" });
    const date = day();
    const b = createBooking("w", { service: "טיפול", date, time: "10:00", customer_name: "רונית", phone: "052-1112233", source: "public" });
    expect(b.status).toBe("pending");
    expect(availability("w", { fromDate: date, days: 1, service: "טיפול" }).slots.map((s) => s.time)).not.toContain("10:00");
    // The owner's own bookings are never pending.
    expect(createBooking("w", { service: "טיפול", date, time: "12:00", customer_name: "ידני", source: "manual" }, { ignoreRules: true }).status).toBe("confirmed");

    const before = outbox().length;
    expect((await setBookingStatus("w", b.id, "confirmed")).status).toBe("confirmed");
    const msg = outbox().at(-1)!;
    expect(outbox().length).toBe(before + 1);
    expect(msg).toMatchObject({ channel: "whatsapp", recipient: "+972521112233", status: "pending" });
    expect(msg.body).toContain("אושר");
  });
});
