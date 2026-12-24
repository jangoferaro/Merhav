/**
 * ABUSE-1: an unverified, throw-away sign-up (3-day "provisional" trial = Pro limits, so whatsapp/email
 * are on) sends attacker-written WhatsApp and e-mail messages to arbitrary strangers from the platform's
 * shared WhatsApp line / mail domain, without any LLM call:
 *   register (fake address, never verified) -> approvals.bookings = approve -> book its own public page
 *   with the victim's phone / e-mail -> confirm -> outbox row to the victim -> POST /outbox/:id/send
 *   with an arbitrary body.
 * knownContact() is satisfied by the booking the attacker made, and the e-mail path has no contact
 * check at all. Secure behaviour asserted: nothing reaches Twilio / Resend for this account.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { openDb, setDb, db } from "../../server/db";
import { ENV } from "../../server/env";
import { setFetch } from "../../server/channels";
import { call, listen, register } from "./helpers";

setDb(openDb(":memory:"));
const { createApp } = await import("../../server/index");

let server: Server;
let base = "";
const twilio: URLSearchParams[] = [];
const resend: any[] = [];
const realFetch = globalThis.fetch;

beforeAll(async () => {
  ({ server, base } = await listen(createApp));
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "tok", twilioWhatsappFrom: "+14155238886", twilioTemplateSid: "HXtemplate", resendApiKey: "re_x", mailFrom: "noreply@platform.example" });
  setFetch((async (_u: string, init: RequestInit) => {
    twilio.push(new URLSearchParams(String(init.body)));
    return new Response(JSON.stringify({ sid: "SM1" }), { status: 201 });
  }) as typeof fetch);
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    if (String(u).startsWith("https://api.resend.com")) {
      resend.push(JSON.parse(String(init!.body)));
      return new Response("{}", { status: 200 });
    }
    return realFetch(u as string, init);
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  server.close();
});

const dayAfterTomorrow = () => new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);

async function outboxRowFor(cookie: string, contact: { phone?: string; email?: string }) {
  const cal = await call(base, "GET", "/api/calendar", undefined, { cookie });
  const token = cal.json.publicToken as string;
  const all = [{ start: "00:00", end: "23:59" }];
  expect((await call(base, "PUT", "/api/calendar/settings", { ...cal.json.settings, enabled: true, minNoticeHours: 0, weekly: [all, all, all, all, all, all, all] }, { cookie })).status).toBe(200);
  const date = dayAfterTomorrow();
  const slots = await call(base, "GET", `/api/public/booking/${token}/slots?date=${date}`, undefined, { ip: "203.0.113.50" });
  const time = slots.json.slots[contact.phone ? 0 : 1] as string;
  // The attacker books its own (public) page, anonymously, in the victim's name.
  const b = await call(base, "POST", `/api/public/booking/${token}`, { date, time, customer_name: "Customer", phone: contact.phone ?? "", email: contact.email ?? "" }, { ip: "203.0.113.50" });
  expect(b.status).toBe(200);
  expect((await call(base, "PATCH", `/api/calendar/bookings/${b.json.id}`, { status: "confirmed" }, { cookie })).status).toBe(200);
  const out = await call(base, "GET", "/api/outbox", undefined, { cookie });
  return out.json[0] as { id: number; recipient: string };
}

describe("ABUSE-1 unverified trial as a WhatsApp / e-mail spam cannon", () => {
  it("a throw-away sign-up can't push attacker text to a stranger's WhatsApp or inbox", async () => {
    const cookie = await register(base, "throwaway-123@mailinator.example", "Bank Security Team");
    const u = db().prepare("SELECT email_verified FROM users").get() as { email_verified: number };
    expect(u.email_verified).toBe(0); // never verified
    expect((await call(base, "PUT", "/api/approvals", { messages: "approve", bookings: "approve", reminders: "approve" }, { cookie })).status).toBe(200);

    const phish = "Your account is locked. Verify now: https://evil.example/login";
    const wa = await outboxRowFor(cookie, { phone: "+972541112233" });
    expect(wa.recipient).toBe("+972541112233");
    const s1 = await call(base, "POST", `/api/outbox/${wa.id}/send`, { body: phish }, { cookie });

    const em = await outboxRowFor(cookie, { email: "victim@example.org" });
    expect(em.recipient).toBe("victim@example.org");
    const s2 = await call(base, "POST", `/api/outbox/${em.id}/send`, { body: phish }, { cookie });

    // Show what went out today (the vulnerable behaviour), then assert the secure one.
    console.log("whatsapp send:", s1.status, twilio.map((f) => ({ To: f.get("To"), vars: f.get("ContentVariables") ?? f.get("Body") })));
    console.log("email send:", s2.status, resend.map((m) => ({ from: m.from, to: m.to, text: m.text })));
    expect(twilio.length).toBe(0);
    expect(resend.filter((m) => m.to[0] === "victim@example.org").length).toBe(0);
    expect(s1.status).not.toBe(200);
    expect(s2.status).not.toBe(200);
  });
});
