/**
 * PoC (data): "forget this customer" (server/modules/forget.ts) leaves the customer's personal data in
 * several places. Every test asserts the SECURE behaviour, so it FAILS today.
 *
 * Customer: Dana, WhatsApp +972501234567 (local 050-1234567). The owner presses "forget" on her
 * WhatsApp conversation (POST /api/inbox/:id/forget).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { db, openDb, setDb, logActivity } from "../../server/db";

setDb(openDb(":memory:"));
const { createUserWithWorkspace } = await import("../../server/auth");
const { seal } = await import("../../server/modules/google");
const { knownContact } = await import("../../server/channels");
const { wsText } = await import("../../server/locale");
const { createApp } = await import("../../server/index");

const PHONE = "+972501234567";
const DASHED = "050-1234567";
let server: Server;
let base = "";
let cookie = "";
let ws = "";
const calls: { url: string; method: string }[] = [];

beforeAll(async () => {
  // No network: every outbound request is recorded and answered locally.
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), method: init?.method ?? "GET" });
    return new Response(null, { status: 204 });
  });
  const a = createUserWithWorkspace("owner@forget.test", "Owner", "sunset-garden-42", "Studio", "he", { verified: true });
  ws = a.workspaceId;
  const d = db();
  d.prepare("UPDATE workspaces SET plan = 'pro' WHERE id = ?").run(ws);
  // Her WhatsApp conversation.
  d.prepare("INSERT INTO conversations (id, workspace_id, kind, channel, external_id, created_at, updated_at) VALUES ('conv-dana', ?, 'agent', 'whatsapp', ?, 1, 1)").run(ws, `whatsapp:${PHONE}`);
  d.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES ('conv-dana','user','hi, Dana here',1)").run();
  // A lead the owner typed into the CRM the way people write numbers at home (channels.ts knownContact
  // explicitly looks for this dashed form).
  d.prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, created_at, updated_at) VALUES ('crm', ?, 'crm-f', 'CRM', '{\"entities\":[]}', 1, 1)").run(ws);
  d.prepare("INSERT INTO records (id, app_id, workspace_id, entity, data, created_at, updated_at) VALUES ('rec-dana','crm',?,'leads',?,1,1)").run(ws, JSON.stringify({ name: "Dana Levi", phone: DASHED }));
  // A booking she made in the chat, created exactly as booking.ts does it (activity with her name,
  // detail = booking id, not the conversation id), already synced to Google Calendar.
  d.prepare(
    "INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, source, conversation_id, created_at, google_event_id) VALUES ('bk-dana', ?, 'cut', 'Dana Levi', ?, ?, ?, 'confirmed', 'agent', 'conv-dana', 1, 'gev-dana')"
  ).run(ws, PHONE, Date.now() + 864e5, Date.now() + 864e5 + 36e5);
  logActivity(ws, "booking", wsText(ws, "activity.bookingCreated", { name: "Dana Levi", when: "2026-12-12 10:00", service: "cut" }), { id: "bk-dana", source: "agent" });
  // A message already sent to her (channels.ts sendOutboxItem): outbox row + activity with her number.
  d.prepare("INSERT INTO outbox (workspace_id, channel, recipient, body, status, created_at, sent_at) VALUES (?, 'whatsapp', ?, 'Dana, your test results are ready', 'sent', 1, 2)").run(ws, PHONE);
  logActivity(ws, "outbox", wsText(ws, "activity.messageSent", { to: PHONE }));
  // A lead call-back call to her (leadCallback.ts writes phone_calls.to_number).
  d.prepare("INSERT INTO phone_calls (call_sid, workspace_id, started_at, last_at, to_number, kind) VALUES ('CA1', ?, 1, 1, ?, 'callback')").run(ws, PHONE);
  // A broadcast that went to her (broadcast.ts).
  d.prepare("INSERT INTO broadcasts (id, workspace_id, body, status, created_at) VALUES ('bc1', ?, 'promo', 'sent', 1)").run(ws);
  d.prepare("INSERT INTO broadcast_sends (broadcast_id, phone, sid, sent_at) VALUES ('bc1', ?, 'SM1', 1)").run(PHONE);
  // A long reply waiting for her next message on the line (channels.ts templateText).
  d.prepare("INSERT INTO wa_pending (contact, line, body, media, created_at) VALUES (?, '+14155238886', '…rest of the private reply to Dana', '', ?)").run(PHONE, Date.now());
  d.prepare("INSERT INTO wa_inbound (contact, line, at) VALUES (?, '+14155238886', ?)").run(PHONE, Date.now());
  // Google connected with calendar scope (tokens sealed, access token still fresh).
  d.prepare(
    "INSERT INTO google_accounts (workspace_id, email, refresh_token, access_token, expires_at, scopes, created_at) VALUES (?, 'o@gmail.com', ?, ?, ?, ?, 1)"
  ).run(ws, seal("rt"), seal("at"), Date.now() + 36e5, "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy");

  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server?.close();
  vi.unstubAllGlobals();
});

// Requests to our own in-process server go through node's http (not the stubbed fetch).
import http from "node:http";
function call(path: string, body?: unknown, c = cookie): Promise<{ status: number; json: unknown; setCookie: string[] }> {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const r = http.request(base + path, { method: data ? "POST" : "GET", headers: { "content-type": "application/json", cookie: c, ...(data ? { "content-length": Buffer.byteLength(data) } : {}) } }, (res) => {
      let t = "";
      res.on("data", (x) => (t += x));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, json: t ? JSON.parse(t) : null, setCookie: (res.headers["set-cookie"] as string[]) ?? [] }));
    });
    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}

describe("forget a customer: nothing about her survives", () => {
  it("the owner forgets the conversation", async () => {
    const login = await call("/api/auth/login", { email: "owner@forget.test", password: "sunset-garden-42" }, "");
    expect(login.status).toBe(200);
    cookie = login.setCookie.map((c) => c.split(";")[0]).join("; ");
    const r = await call("/api/inbox/conv-dana/forget", {});
    expect(r.status).toBe(200);
    expect(db().prepare("SELECT 1 FROM conversations WHERE id = 'conv-dana'").get()).toBeFalsy();
    await new Promise((r) => setTimeout(r, 50));
  });

  it("[F1] a CRM record with her number written 050-1234567 is deleted", () => {
    expect(db().prepare("SELECT data FROM records WHERE id = 'rec-dana'").get()).toBeUndefined();
  });

  it("[F1 chain] after forgetting, the business can no longer WhatsApp her as a 'known contact'", () => {
    expect(knownContact(ws, PHONE)).toBe(false);
  });

  it("[F2] activity log keeps neither her name nor her number", () => {
    const rows = db().prepare("SELECT summary FROM activity WHERE workspace_id = ?").all(ws) as { summary: string }[];
    const leaked = rows.filter((r) => r.summary.includes("Dana") || r.summary.includes(PHONE));
    expect(leaked).toEqual([]);
  });

  it("[F3] sent messages to her (recipient + body) are erased", () => {
    expect(db().prepare("SELECT recipient, body FROM outbox WHERE workspace_id = ?").all(ws)).toEqual([]);
  });

  it("[F4] call log, broadcast sends and WhatsApp pending/inbound rows with her number are erased", () => {
    const left = {
      phone_calls: db().prepare("SELECT to_number FROM phone_calls WHERE to_number = ?").all(PHONE).length,
      broadcast_sends: db().prepare("SELECT phone FROM broadcast_sends WHERE phone = ?").all(PHONE).length,
      wa_pending: db().prepare("SELECT body FROM wa_pending WHERE contact = ?").all(PHONE).length,
      wa_inbound: db().prepare("SELECT 1 FROM wa_inbound WHERE contact = ?").all(PHONE).length,
    };
    expect(left).toEqual({ phone_calls: 0, broadcast_sends: 0, wa_pending: 0, wa_inbound: 0 });
  });

  it("[F5] her booking's event (name + phone in it) is removed from the owner's Google Calendar", () => {
    const del = calls.find((c) => c.method === "DELETE" && c.url.includes("/events/gev-dana"));
    expect(del).toBeTruthy();
  });
});
