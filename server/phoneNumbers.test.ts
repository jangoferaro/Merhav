import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { saveAgent } from "./modules/agents";
import { activatePhone, deactivatePhone, phoneStatus, setPhoneFetch } from "./modules/phoneNumbers";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('p','מספרת נועה','he','pro',0)").run();
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('f','חינם','he','free',0)").run();
db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('owner-p','owner-p@x.co','o','h',0,1)").run();
db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('p','owner-p','owner')").run();
const desk = saveAgent("p", { name: "נועה", role: "manager" as const, tools: [], description: "", instructions: "", rules: "", widget_enabled: true, greeting: "" });

describe("phone answering in one click", () => {
  it("buys an Israeli number under the platform's registration and points it at the front desk", async () => {
    Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", publicUrl: "https://beesness.ai" });
    process.env.TWILIO_BUNDLE_SID = "BU1";
    const calls: { url: string; method: string; form: URLSearchParams | null }[] = [];
    setPhoneFetch((async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? "GET", form: init.body ? new URLSearchParams(String(init.body)) : null });
      if (url.includes("AvailablePhoneNumbers")) return new Response(JSON.stringify({ available_phone_numbers: [{ phone_number: "+97231234567" }] }));
      if (init.method === "DELETE") return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ sid: "PN1", phone_number: "+97231234567" }), { status: 201 });
    }) as typeof fetch);
    expect(phoneStatus("p")).toMatchObject({ number: "", ready: true, allowed: true });
    const row = await activatePhone("p");
    expect(row.number).toBe("+97231234567");
    expect(calls[0].url).toContain("/AvailablePhoneNumbers/IL/Local.json?VoiceEnabled=true");
    const buy = calls[1].form!;
    expect(buy.get("PhoneNumber")).toBe("+97231234567");
    expect(buy.get("VoiceUrl")).toBe(`https://beesness.ai/hooks/voice/${desk.public_token}`);
    expect(buy.get("BundleSid")).toBe("BU1");
    // Activating again does not buy a second number.
    await activatePhone("p");
    expect(calls).toHaveLength(2);
    await deactivatePhone("p");
    expect(calls[2]).toMatchObject({ method: "DELETE" });
    expect(calls[2].url).toContain("/IncomingPhoneNumbers/PN1.json");
    expect(phoneStatus("p").number).toBe("");
  });
  it("only in plans with phone minutes", async () => {
    expect(phoneStatus("f").allowed).toBe(false);
    await expect(activatePhone("f")).rejects.toMatchObject({ key: "phone.card.notInPlan" });
  });
  it("in the free trial, a number needs the owner's WhatsApp proven as well", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, trial_ends_at, created_at) VALUES ('t','בניסיון','he','free',?,0)").run(Date.now() + 20 * 864e5);
    db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('owner-t','owner-t@x.co','o','h',0,1)").run();
    db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('t','owner-t','owner')").run();
    saveAgent("t", { name: "נועה", role: "manager" as const, tools: [], description: "", instructions: "", rules: "", widget_enabled: true, greeting: "" });
    await expect(activatePhone("t")).rejects.toMatchObject({ key: "err.verifyPhoneFirst" });
    db().prepare("INSERT INTO owner_phone_verified (phone, workspace_id, at) VALUES ('+972501112233','t',0)").run();
    expect((await activatePhone("t")).number).toBe("+97231234567");
  });
});
