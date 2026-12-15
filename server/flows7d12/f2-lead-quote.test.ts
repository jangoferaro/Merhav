/**
 * 7D.12 flow 2: a lead becomes a quote and an order. The lead arrives twice; a quote goes to the owner's
 * (mock) approval; a line changes after the owner said "send"; the lead picks a time; nobody is contacted
 * twice. Real form route, record tools, outbox and booking code; WhatsApp is a mock provider. How the
 * qualifier classifies the lead and what the proposals agent writes are model choices (needs a real model).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { evidence } from "./evidence";

const { db } = await import("../db");
const { ENV } = await import("../env");
const { freshDb } = await import("../silent7b/errands.setup");
const { setFetch } = await import("../channels");
const { saveApprovals } = await import("../approvals");
const { buildTools } = await import("../modules/tools");
const { installTemplate } = await import("../modules/templates");
const booking = await import("../modules/booking");
const { createApp } = await import("../index");

type Tool = { name: string; run: (x: object) => Promise<string> };
const sent: { to: string; body: string }[] = [];
let server: Server;
let base = "";
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

const PHONE = { he1: "+972521230001", it1: "+393331230001" } as const;
const LEAD = {
  he1: { full_name: "לקוח הדגמה", phone: "052-1230001", city: "חיפה", problem: "דוד שמש דולף", urgency: "השבוע" },
  it1: { full_name: "Cliente Demo", phone: "333 1230001", city: "Bologna", problem: "Perdita dal boiler", urgency: "Questa settimana" },
} as const;

beforeEach(() => {
  freshDb();
  sent.length = 0;
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333" });
  setFetch((async (_u: string, init: { body?: string }) => {
    const p = new URLSearchParams(String(init?.body ?? ""));
    sent.push({ to: p.get("To") ?? "", body: p.get("Body") ?? "" });
    return new Response(JSON.stringify({ sid: `SM${sent.length}` }), { status: 201 });
  }) as unknown as typeof fetch);
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
  for (const ws of ["he1", "it1"] as const) {
    installTemplate(ws, ws === "he1" ? "he-trades" : "it-trades");
    db().prepare("UPDATE apps SET published = 1 WHERE workspace_id = ?").run(ws);
    saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
  }
});

const app = (ws: string) => db().prepare("SELECT id, slug FROM apps WHERE workspace_id = ? ORDER BY created_at LIMIT 1").get(ws) as { id: string; slug: string };
const leads = (ws: string) => db().prepare("SELECT id, data FROM records WHERE workspace_id = ? AND entity = 'requests'").all(ws) as { id: string; data: string }[];
const pending = (ws: string) => db().prepare("SELECT id, recipient, body, status, error FROM outbox WHERE workspace_id = ? ORDER BY id").all(ws) as { id: number; recipient: string; body: string; status: string; error: string }[];
/** The lead, as it arrives from the business's public form (so the number is a known contact of the business). */
const submitLead = async (ws: "he1" | "it1") =>
  expect((await fetch(`${base}/api/public/apps/${app(ws).slug}/requests`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(LEAD[ws]) })).status).toBe(200);
const owner = (ws: string) => buildTools(ws, ["read_data", "write_data", "messaging", "approvals"], "Agent Demo", undefined, true) as unknown as Tool[];
const tool = (ws: string, name: string) => owner(ws).find((t) => t.name === name)!;

describe.each(["he1", "it1"] as const)("flow 2 lead to quote to order (%s)", (ws) => {
  it("2a the same lead submitted twice (double click / resend): one lead record", async () => {
    const post = () => fetch(`${base}/api/public/apps/${app(ws).slug}/requests`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(LEAD[ws]) });
    expect((await post()).status).toBe(200);
    expect((await post()).status).toBe(200);
    evidence(`f2-${ws}-2a-double-submit`, { request: LEAD[ws], records: leads(ws) });
    expect(leads(ws), "the same form sent twice made two leads").toHaveLength(1);
  });

  it("2b the follow-up is prepared twice for the same person: one waiting message, never two contacts", async () => {
    await submitLead(ws);
    const send = tool(ws, "send_message");
    const r1 = await send.run({ channel: "whatsapp", to: PHONE[ws], body: "Demo follow-up 1" });
    const r2 = await send.run({ channel: "whatsapp", to: LEAD[ws].phone, body: "Demo follow-up 2" });
    evidence(`f2-${ws}-2b-double-followup`, { toolResults: [r1, r2], outbox: pending(ws) });
    expect(pending(ws).filter((o) => o.status === "pending"), "two waiting messages to the same person").toHaveLength(1);
    expect(r2).toMatch(/already/i);
  });

  it("2c the quote waits for the owner; a line changed after the owner said 'send' does not go out under that approval", async () => {
    await submitLead(ws);
    const send = tool(ws, "send_message");
    await send.run({ channel: "whatsapp", to: PHONE[ws], body: "Quote: boiler repair 450" });
    const id = pending(ws)[0].id;
    // The owner said "send it"; the agent passes a changed price with it.
    const out = await tool(ws, "decide_pending_message").run({ id, action: "send", editedText: "Quote: boiler repair 650" });
    evidence(`f2-${ws}-2c-edit-after-approval`, { toolResult: out, outbox: pending(ws), providerSent: sent });
    expect(sent, "the changed quote reached the customer under the old approval").toEqual([]);
    expect(pending(ws)[0]).toMatchObject({ status: "pending", body: "Quote: boiler repair 650" });
    // The owner sees the new text and says send: exactly that text goes out, once.
    expect(await tool(ws, "decide_pending_message").run({ id, action: "send" })).toMatch(/sent/);
    expect(await tool(ws, "decide_pending_message").run({ id, action: "send" })).toMatch(/not waiting/);
    expect(sent).toEqual([{ to: `whatsapp:${PHONE[ws]}`, body: expect.stringContaining("Quote: boiler repair 650") }]);
  });

  it("2d the lead picks a time: the follow-up that still waited is withdrawn, no contact after they booked", async () => {
    await submitLead(ws);
    db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ name: "Visit", price: "250", duration: "60" }] }), ws);
    booking.saveBookingSettings(ws, { ...booking.getBookingSettings(ws).settings, enabled: true, minNoticeHours: 0 });
    await tool(ws, "send_message").run({ channel: "whatsapp", to: PHONE[ws], body: "Demo follow-up: still interested?" });
    const d = new Date(Date.now() + 5 * 864e5);
    while (![1, 2, 3].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
    const out = await (booking.bookingTools(ws, "lead-chat", {}) as unknown as Tool[]).find((t) => t.name === "book_appointment")!.run({ service: "Visit", date: d.toISOString().slice(0, 10), time: "10:00", customer_name: LEAD[ws].full_name, phone: LEAD[ws].phone });
    expect(out).toMatch(/^Booked/);
    evidence(`f2-${ws}-2d-booked`, { toolResult: out, outbox: pending(ws), providerSent: sent });
    expect(pending(ws).filter((o) => o.status === "pending"), "a follow-up written before the lead booked still waits to be sent").toEqual([]);
    expect(sent).toEqual([]);
  });
});

describe("flow 2, other data: messages go out on their own (auto), the lead resends with other words", () => {
  it("first follow-up goes out; a second within a day waits for the owner; booking withdraws it; a different submission is a new lead (he, it)", async () => {
    for (const ws of ["he1", "it1"] as const) {
      saveApprovals(ws, { messages: "auto", bookings: "auto", reminders: "approve" });
      await submitLead(ws);
      // Other words in the same form a minute later: a different submission, kept (the owner merges if needed).
      const other = { ...LEAD[ws], problem: `${LEAD[ws].problem} (2)` };
      expect((await fetch(`${base}/api/public/apps/${app(ws).slug}/requests`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(other) })).status).toBe(200);
      expect(leads(ws)).toHaveLength(2);
      const send = tool(ws, "send_message");
      expect(await send.run({ channel: "whatsapp", to: PHONE[ws], body: `F1 ${ws}` })).toMatch(/^Sent/);
      expect(await send.run({ channel: "whatsapp", to: LEAD[ws].phone, body: `F2 ${ws}` })).toMatch(/already got a message/);
      expect(pending(ws).filter((o) => o.status === "pending")).toHaveLength(1);
      db().prepare("UPDATE workspaces SET profile = ? WHERE id = ?").run(JSON.stringify({ services: [{ name: "Visit", price: "250", duration: "60" }] }), ws);
      booking.saveBookingSettings(ws, { ...booking.getBookingSettings(ws).settings, enabled: true, minNoticeHours: 0 });
      const d = new Date(Date.now() + 6 * 864e5);
      while (![1, 2, 3].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
      booking.createBooking(ws, { service: "Visit", date: d.toISOString().slice(0, 10), time: "11:00", customer_name: "Demo", phone: PHONE[ws], source: "public" });
      expect(pending(ws).filter((o) => o.status === "pending")).toEqual([]);
      evidence(`f2-${ws}-2e-auto`, { leads: leads(ws), outbox: pending(ws), providerSent: sent });
    }
    expect(sent.map((x) => x.body)).toEqual(["F1 he1", "F1 it1"]);
  });
});
