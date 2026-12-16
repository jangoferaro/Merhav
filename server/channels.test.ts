import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { sendOutboxItem, setFetch, twilioSignature } from "./channels";
import { saveAgent } from "./modules/agents";
import { createApp } from "./index";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו','he','pro',0)").run();
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('owner-v','owner-v@x.co','o','h',0,1)").run();
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('w','owner-v','owner')").run();
// A customer who wrote to the business (WhatsApp goes only to the business's own contacts).
db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES ('c-known','w','whatsapp','whatsapp:+972501234567',0,0), ('c-known2','w','whatsapp','whatsapp:+972501111111',0,0)").run();
const addItem = (channel: string, recipient: string) =>
  Number(
    db()
      .prepare("INSERT INTO outbox (workspace_id, channel, recipient, subject, body, created_at) VALUES ('w',?,?,'','שלום!',0)")
      .run(channel, recipient).lastInsertRowid
  );
const row = (id: number) => db().prepare("SELECT status, provider_id, error, sent_at, body FROM outbox WHERE id = ?").get(id) as Record<string, unknown>;

describe("sending from the outbox", () => {
  it("refuses when WhatsApp is not connected, and records why", async () => {
    const id = addItem("whatsapp", "050-123-4567");
    await expect(sendOutboxItem("w", id)).rejects.toMatchObject({ key: "err.whatsappNotConfigured" });
    expect(row(id)).toMatchObject({ status: "failed" });
    expect(String(row(id).error)).toContain("וואטסאפ");
  });

  it("sends through Twilio with the number in international form", async () => {
    Object.assign(ENV, { twilioSid: "AC123", twilioToken: "tok", twilioWhatsappFrom: "+14155238886" });
    const calls: { url: string; init: RequestInit }[] = [];
    setFetch((async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ sid: "SM999" }), { status: 201 });
    }) as typeof fetch);
    const id = addItem("whatsapp", "050-123-4567");
    await sendOutboxItem("w", id, "שלום, נתראה מחר ב-10:00");
    expect(calls[0].url).toBe("https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json");
    const form = new URLSearchParams(String(calls[0].init.body));
    expect(form.get("To")).toBe("whatsapp:+972501234567");
    expect(form.get("From")).toBe("whatsapp:+14155238886");
    expect(form.get("Body")).toBe("שלום, נתראה מחר ב-10:00");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from("AC123:tok").toString("base64")}`);
    expect(row(id)).toMatchObject({ status: "sent", provider_id: "SM999", body: "שלום, נתראה מחר ב-10:00" });
    await expect(sendOutboxItem("w", id)).rejects.toMatchObject({ key: "err.alreadySent", status: 409 });
  });

  it("sends from the business's own number when it has one", async () => {
    const froms: string[] = [];
    setFetch((async (_u: string, init: RequestInit) => {
      froms.push(new URLSearchParams(String(init.body)).get("From")!);
      return new Response(JSON.stringify({ sid: "SM2" }), { status: 201 });
    }) as typeof fetch);
    db().prepare("UPDATE workspaces SET whatsapp_from = '+972531234567' WHERE id = 'w'").run();
    await sendOutboxItem("w", addItem("whatsapp", "050-1111111"));
    db().prepare("UPDATE workspaces SET whatsapp_from = '' WHERE id = 'w'").run();
    await sendOutboxItem("w", addItem("whatsapp", "050-1111111"));
    expect(froms).toEqual(["whatsapp:+972531234567", "whatsapp:+14155238886"]);
  });

  it("marks a Twilio refusal as failed with Twilio's reason", async () => {
    setFetch((async () => new Response(JSON.stringify({ message: "Outside the 24h window", code: 63016 }), { status: 400 })) as typeof fetch);
    const id = addItem("whatsapp", "+972501234567");
    await expect(sendOutboxItem("w", id)).rejects.toMatchObject({ key: "err.sendFailed", status: 502 });
    expect(row(id)).toMatchObject({ status: "failed", error: "Outside the 24h window" });
  });

  it("needs a plan that includes WhatsApp", async () => {
    db().prepare("UPDATE workspaces SET plan = 'free' WHERE id = 'w'").run();
    const id = addItem("whatsapp", "+972501234567");
    await expect(sendOutboxItem("w", id)).rejects.toMatchObject({ key: "err.planFeature" });
    db().prepare("UPDATE workspaces SET plan = 'pro' WHERE id = 'w'").run();
  });

  it("won't send to a number it can't make international", async () => {
    const id = addItem("whatsapp", "1234");
    await expect(sendOutboxItem("w", id)).rejects.toMatchObject({ key: "err.phoneNotInternational" });
  });
});

describe("Twilio webhook signature", () => {
  let server: Server;
  let base: string;
  let token = "";
  beforeAll(async () => {
    Object.assign(ENV, { twilioToken: "secret-token", publicUrl: "" });
    token = saveAgent("w", { name: "נוי", role: "manager", tools: [], description: "", instructions: "", rules: "", widget_enabled: false, greeting: "" }).public_token;
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  const post = (params: Record<string, string>, signature?: string) =>
    fetch(`${base}/hooks/whatsapp/${token}`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", ...(signature ? { "X-Twilio-Signature": signature } : {}) },
      body: new URLSearchParams(params),
    });

  it("rejects unsigned and wrongly signed requests", async () => {
    const params = { From: "whatsapp:+972501234567", Body: "היי" };
    expect((await post(params)).status).toBe(403);
    expect((await post(params, "bm90LXJpZ2h0")).status).toBe(403);
  });

  it("accepts a request signed with the account token", async () => {
    const params = { From: "whatsapp:+972501234567", Body: "", MessageSid: "SM1" }; // empty body: answered without the AI
    const sig = twilioSignature("secret-token", `${base}/hooks/whatsapp/${token}`, params);
    const res = await post(params, sig);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("<Response/>");
  });
});

describe("WhatsApp formatting", () => {
  it("turns stray markdown into WhatsApp's own: *bold*, • lists, plain links", async () => {
    const { whatsappFormat } = await import("./channels");
    expect(whatsappFormat("## התוכנית\n**יום 1:** לשלוח לחברים\n- פוסט\n* סטורי\n[הדף](https://x.co/p)\n\n\n\nסוף")).toBe(
      "*התוכנית*\n*יום 1:* לשלוח לחברים\n• פוסט\n• סטורי\nהדף: https://x.co/p\n\nסוף"
    );
    expect(whatsappFormat("*כבר בולד* ו-_נטוי_")).toBe("*כבר בולד* ו-_נטוי_");
  });
});
