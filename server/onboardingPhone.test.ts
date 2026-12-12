import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

// The WhatsApp line is set up (no message is sent in this test).
process.env.TWILIO_ACCOUNT_SID = "AC" + "0".repeat(32);
process.env.TWILIO_AUTH_TOKEN = "x";
process.env.TWILIO_WHATSAPP_FROM = "whatsapp:+97243763394";

const { openDb, setDb } = await import("./db");
const { createApp } = await import("./index");
const { ownerFromMessage } = await import("./modules/ownerline");
setDb(openDb(":memory:"));

describe("verifying the owner's WhatsApp during the first questions", () => {
  let server: Server;
  let base = "";
  let cookie = "";
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await call("/api/auth/register", { name: "טל", email: "tal@phone.test", password: "tramonto-verde-42", workspaceName: "עסק", locale: "he" });
  });
  afterAll(() => server.close());

  it("a typed number gets a code to send; one message with it verifies the number for this business", async () => {
    const r = await call("/api/onboarding/phone", { phone: "050-1112233" });
    expect(r.json).toMatchObject({ verify: true, verified: false, line: "97243763394" });
    expect(r.json.code).toMatch(/^\d{6}$/);
    expect((await call("/api/onboarding/phone")).json.verified).toBe(false);
    // Someone else's message without the code changes nothing.
    ownerFromMessage("whatsapp:+972501112233", "היי מאיה");
    expect((await call("/api/onboarding/phone")).json.verified).toBe(false);
    ownerFromMessage("whatsapp:+972501112233", `היי מאיה 🔑${r.json.code}`);
    expect((await call("/api/onboarding/phone")).json.verified).toBe(true);
    // The same number again is already verified: no second message.
    expect((await call("/api/onboarding/phone", { phone: "0501112233" })).json.verified).toBe(true);
  });
});
