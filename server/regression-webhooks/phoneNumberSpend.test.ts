/**
 * WH-1: an unverified 3-day provisional trial (throwaway e-mail, never verified) can make the platform
 * buy Twilio phone numbers without limit: POST /api/phone/activate -> DELETE /api/phone -> again.
 * And two concurrent activations buy two numbers, one of which is never recorded (orphaned, billed monthly).
 * Secure behaviour asserted: at most one purchase for this account.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import crypto from "node:crypto";
import { db, openDb, setDb } from "../../server/db";
import { ENV } from "../../server/env";

setDb(openDb(":memory:"));
const { createApp } = await import("../../server/index");
const { saveAgent } = await import("../../server/modules/agents");
const { setPhoneFetch } = await import("../../server/modules/phoneNumbers");
const { sha256 } = await import("../../server/auth");

let server: Server;
let base = "";
const token = crypto.randomBytes(24).toString("hex");
let purchases = 0;

beforeAll(async () => {
  const t = Date.now();
  // A fresh sign-up: provisional trial (trial_full = 0), e-mail never verified.
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, trial_ends_at, trial_full, created_at) VALUES ('tw','Throwaway','he','free',?,0,?)").run(t + 3 * 864e5, t);
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('tu','x@mailinator.com','X','x',?)").run(t);
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('tw','tu','owner')").run();
  db().prepare("INSERT INTO sessions (token_hash, user_id, workspace_id, expires_at, created_at) VALUES (?,?,?,?,?)").run(sha256(token), "tu", "tw", t + 864e5, t);
  saveAgent("tw", { name: "Desk", role: "manager" as const, tools: [], description: "", instructions: "", rules: "", widget_enabled: true, greeting: "" });
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "tok", publicUrl: "https://platform.test" });
  process.env.TWILIO_BUNDLE_SID = "BU1";
  let n = 0;
  setPhoneFetch((async (url: string, init: RequestInit) => {
    if (url.includes("AvailablePhoneNumbers")) {
      await new Promise((r) => setTimeout(r, 30));
      return new Response(JSON.stringify({ available_phone_numbers: [{ phone_number: "+9723000000" + (n % 10) }] }));
    }
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    purchases++;
    n++;
    return new Response(JSON.stringify({ sid: `PN${n}`, phone_number: `+9723000000${n % 10}` }), { status: 201 });
  }) as typeof fetch);
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => server.close());

const call = (method: string, path: string) => fetch(base + path, { method, headers: { cookie: `sid=${token}`, "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined });

describe("WH-1 phone numbers bought on the platform's account", () => {
  it("a provisional (unverified) trial cannot make the platform buy number after number", async () => {
    for (let i = 0; i < 5; i++) {
      const a = await call("POST", "/api/phone/activate");
      expect(a.status).toBeLessThan(500);
      await call("DELETE", "/api/phone");
    }
    // Secure: one number at most (or none for an unverified trial). Today: 5 purchases.
    expect(purchases).toBeLessThanOrEqual(1);
  });

  it("two concurrent activations do not buy two numbers (one orphaned)", async () => {
    purchases = 0;
    db().prepare("DELETE FROM phone_numbers").run();
    const r = await Promise.all([call("POST", "/api/phone/activate"), call("POST", "/api/phone/activate")]);
    const recorded = (db().prepare("SELECT count(*) AS n FROM phone_numbers").get() as { n: number }).n;
    // Every number bought must be recorded (so it is released later). Today: 2 bought, 1 recorded, one 500.
    expect({ purchases, recorded, statuses: r.map((x) => x.status) }).toMatchObject({ purchases: recorded });
  });
});
