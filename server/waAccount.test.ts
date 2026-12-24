import { afterEach, describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { sendOutboxItem, setFetch, twilioSignature, validTwilioRequest, waCreds, whatsappConfigured } from "./channels";

// WhatsApp can go through its own Twilio account (its sender in its own WABA) while voice and phone numbers
// stay on the main one. Unset, everything behaves as before.
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו','he','pro',0)").run();
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('o','o@x.co','o','h',0,1)").run();
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('w','o','owner')").run();
db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES ('c','w','whatsapp','whatsapp:+972501234567',0,0)").run();
const addItem = () => Number(db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, subject, body, created_at) VALUES ('w','whatsapp','050-123-4567','','שלום!',0)").run().lastInsertRowid);

const base = { twilioSid: "ACmain", twilioToken: "main-tok", twilioWhatsappFrom: "+972533437275" };
afterEach(() => Object.assign(ENV, { twilioWaSid: "", twilioWaToken: "" }));

describe("the WhatsApp-only Twilio account", () => {
  it("unset: WhatsApp uses the main account, as before", async () => {
    Object.assign(ENV, base, { twilioWaSid: "", twilioWaToken: "" });
    expect(waCreds()).toEqual({ sid: "ACmain", token: "main-tok" });
    const calls: { url: string; init: RequestInit }[] = [];
    setFetch((async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response(JSON.stringify({ sid: "SM1" }), { status: 201 }))) as typeof fetch);
    await sendOutboxItem("w", addItem(), "שלום");
    expect(calls[0].url).toContain("/Accounts/ACmain/");
    expect(String((calls[0].init.headers as Record<string, string>).Authorization)).toBe(`Basic ${Buffer.from("ACmain:main-tok").toString("base64")}`);
  });

  it("set: sending goes through the WhatsApp account and its token", async () => {
    Object.assign(ENV, base, { twilioWaSid: "ACwa", twilioWaToken: "wa-tok" });
    expect(whatsappConfigured()).toBe(true);
    const calls: { url: string; init: RequestInit }[] = [];
    setFetch((async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response(JSON.stringify({ sid: "SM2" }), { status: 201 }))) as typeof fetch);
    await sendOutboxItem("w", addItem(), "שלום");
    expect(calls[0].url).toContain("/Accounts/ACwa/");
    expect(String((calls[0].init.headers as Record<string, string>).Authorization)).toBe(`Basic ${Buffer.from("ACwa:wa-tok").toString("base64")}`);
  });

  it("only half set: falls back to the main pair (never mixes a sid with another account's token)", () => {
    Object.assign(ENV, base, { twilioWaSid: "ACwa", twilioWaToken: "" });
    expect(waCreds()).toEqual({ sid: "ACmain", token: "main-tok" });
  });

  it("signatures: WhatsApp checks with its token, voice keeps the main token", () => {
    Object.assign(ENV, base, { twilioWaSid: "ACwa", twilioWaToken: "wa-tok" });
    const url = "https://app.example/hooks/whatsapp";
    const p = { From: "whatsapp:+972501234567", Body: "hi" };
    const waSig = twilioSignature("wa-tok", url, p);
    const mainSig = twilioSignature("main-tok", url, p);
    expect(validTwilioRequest(url, p, waSig, waCreds().token)).toBe(true);
    expect(validTwilioRequest(url, p, mainSig, waCreds().token)).toBe(false);
    // Voice (no token argument) still verifies against the main account only.
    expect(validTwilioRequest(url, p, mainSig)).toBe(true);
    expect(validTwilioRequest(url, p, waSig)).toBe(false);
  });
});
