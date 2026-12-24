/**
 * 7D.12 (email / retention, 7A email-c, email-e; role row "a recipient withdrew consent after the draft
 * was prepared"): a marketing message the team prepared went out after the person had answered
 * "הסרה"/"STOP", because neither the queue nor the send looked at the opt-out. Now a marketing message
 * is checked against the opt-out when it is queued and again right before it goes out; the outbox row
 * says why it did not go. A service message to the same person (an answer about their booking) is not
 * blocked. The marketing agents' messages are marketing whatever the model says. Dummy businesses,
 * provider mocked (fetch), no real sends.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { ENV } = await import("../env");
const { freshDb } = await import("../silent7b/errands.setup");
const { setFetch, sendOutboxItem } = await import("../channels");
const { buildTools } = await import("../modules/tools");
const { addContacts, handleOptOut } = await import("../modules/broadcast");

type Tool = { name: string; run: (x: object) => Promise<string> };
let calls = 0;
const send = (ws: string, agentKey: string, input: object) =>
  (buildTools(ws, ["messaging"], "סוכן", undefined, false, { agentKey }) as unknown as Tool[]).find((t) => t.name === "send_message")!.run(input);
const row = (id: number) => db().prepare("SELECT status, error FROM outbox WHERE id = ?").get(id) as { status: string; error: string };
const lastId = (ws: string) => (db().prepare("SELECT max(id) AS id FROM outbox WHERE workspace_id = ?").get(ws) as { id: number }).id;

beforeEach(() => {
  freshDb();
  calls = 0;
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333" });
  setFetch((async () => {
    calls++;
    return new Response(JSON.stringify({ sid: "SM1" }), { status: 201 });
  }) as typeof fetch);
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
});

function customer(ws: string, phone: string) {
  // A customer of the business who once agreed to marketing messages.
  db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES (?,?, 'whatsapp', ?, 0, 0)").run(`c-${phone}`, ws, `whatsapp:${phone}`);
  addContacts(ws, { contacts: [{ phone, name: "לקוחה" }], consent: true } as never);
}

describe("7D.12 a withdrawn consent is checked again before a marketing message goes out", () => {
  it("draft prepared, then the customer answers 'הסרה', then the owner approves: nothing goes out, the row says why (he)", async () => {
    customer("he1", "+972501234567");
    const out = await send("he1", "email", { channel: "whatsapp", to: "+972501234567", body: "מבצע חנוכה: 20% הנחה", purpose: "marketing" });
    expect(out).toMatch(/Queued/);
    const id = lastId("he1");
    expect(handleOptOut("he1", "whatsapp:+972501234567", "הסרה")).toBe(true);
    await expect(sendOutboxItem("he1", id)).rejects.toThrow();
    expect(calls).toBe(0);
    expect(row(id).status).toBe("failed");
    expect(row(id).error).toMatch(/opted out|הסיר|consent/i);
  });

  it("other data: already opted out, the retention agent omits the purpose: not even queued (it)", async () => {
    customer("it1", "+393331234567");
    handleOptOut("it1", "whatsapp:+393331234567", "STOP");
    const out = await send("it1", "retention", { channel: "whatsapp", to: "+393331234567", body: "Ti aspettiamo: sconto del 10%" });
    expect(out).toMatch(/not queued/i);
    expect(db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = 'it1' AND status = 'pending'").get()).toEqual({ n: 0 });
    expect(calls).toBe(0);
  });

  it("not over-blocking: a service answer to the same person still goes after approval (he)", async () => {
    customer("he1", "+972501234567");
    handleOptOut("he1", "whatsapp:+972501234567", "הסרה");
    expect(await send("he1", "care", { channel: "whatsapp", to: "+972501234567", body: "בדקנו את החיוב שלך, הכול תקין", purpose: "service" })).toMatch(/Queued/);
    await sendOutboxItem("he1", lastId("he1"));
    expect(calls).toBe(1);
    expect(row(lastId("he1")).status).toBe("sent");
  });
});
