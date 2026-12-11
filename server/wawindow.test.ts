import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { deliverPending, noteInbound, sendOutboxItem, sendWhatsApp, setFetch, windowOpen } from "./channels";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו רון','he','pro',0)").run();
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('owner-v','owner-v@x.co','o','h',0,1)").run();
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('w','owner-v','owner')").run();
// A customer who wrote to the business (WhatsApp goes only to the business's own contacts).
db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES ('c-known','w','whatsapp','whatsapp:+972501234567',0,0)").run();

describe("WhatsApp 24-hour window", () => {
  it("outside the window, the approved template carries the business's own message, so the customer reads it at once", async () => {
    Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333", twilioTemplateSid: "HX123" });
    const forms: URLSearchParams[] = [];
    setFetch((async (_url: string, init: RequestInit) => {
      forms.push(new URLSearchParams(String(init.body)));
      return new Response(JSON.stringify({ sid: `SM${forms.length}` }), { status: 201 });
    }) as typeof fetch);
    const id = Number(db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, subject, body, created_at) VALUES ('w','whatsapp','0501234567','','תזכורת לאימון מחר ב-19:00',0)").run().lastInsertRowid);
    expect(windowOpen("+972501234567", "+97233333333")).toBe(false);
    await sendOutboxItem("w", id);
    expect(forms[0].get("ContentSid")).toBe("HX123");
    expect(JSON.parse(forms[0].get("ContentVariables")!)).toEqual({ 1: "סטודיו רון", 2: "תזכורת לאימון מחר ב-19:00" });
    expect(forms[0].get("Body")).toBeNull();
    // Nothing waits: the whole message was in the template.
    noteInbound("whatsapp:+972501234567", "whatsapp:+97233333333");
    expect(windowOpen("+972501234567", "+97233333333")).toBe(true);
    expect(await deliverPending("whatsapp:+972501234567", "whatsapp:+97233333333")).toBe(0);
    // Inside the window: a normal message.
    const id2 = Number(db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, subject, body, created_at) VALUES ('w','whatsapp','0501234567','','נתראה!',0)").run().lastInsertRowid);
    await sendOutboxItem("w", id2);
    expect(forms[1].get("Body")).toBe("נתראה!");
    ENV.twilioTemplateSid = "";
  });
});

describe("the CEO's own template", () => {
  it("carries her whole message to the owner outside the window, on one line", async () => {
    Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333", twilioOwnerTemplateSid: "HXNOA" });
    const forms: URLSearchParams[] = [];
    setFetch((async (_url: string, init: RequestInit) => {
      forms.push(new URLSearchParams(String(init.body)));
      return new Response(JSON.stringify({ sid: "SM9" }), { status: 201 });
    }) as typeof fetch);
    await sendWhatsApp("+972509999999", "בוקר טוב טל\nשלוש פניות חדשות", "+97233333333", undefined, "x", true);
    const form = forms[0];
    expect(form.get("ContentSid")).toBe("HXNOA");
    expect(JSON.parse(form.get("ContentVariables")!)).toEqual({ 1: "בוקר טוב טל · שלוש פניות חדשות" });
    ENV.twilioOwnerTemplateSid = "";
  });
});
