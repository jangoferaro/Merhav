import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { twilioSignature } from "./channels";
import { ownerCode, setOwnerPhones, workspaceByOwnerPhone } from "./modules/ownerline";
import { createApp } from "./index";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('a','סטודיו','he',1)").run();
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('b','מספרה','he',2)").run();

describe("the platform's shared WhatsApp line", () => {
  let server: Server;
  let base = "";
  beforeAll(async () => {
    Object.assign(ENV, { twilioToken: "secret", publicUrl: "" });
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it("finds the business from the owner's number, exactly", () => {
    setOwnerPhones("a", ["050-111-2222"]);
    setOwnerPhones("b", ["050-333-4444", "+9725011122223"]);
    expect(workspaceByOwnerPhone("whatsapp:+972501112222")).toBeNull(); // claimed, not linked yet
    expect(workspaceByOwnerPhone("whatsapp:+972501112222", `שלום 🔑${ownerCode("a")}`)).toBe("a");
    expect(workspaceByOwnerPhone("whatsapp:+972501112222")).toBe("a");
    expect(workspaceByOwnerPhone("whatsapp:+972503334444", `🔑${ownerCode("b")}`)).toBe("b");
    expect(workspaceByOwnerPhone("whatsapp:+972509999999")).toBeNull();
    expect(workspaceByOwnerPhone("whatsapp:%")).toBeNull();
  });

  it("a stranger gets a short note; unsigned requests are refused", async () => {
    const params = { From: "whatsapp:+972509999999", To: "whatsapp:+972520000000", Body: "היי" };
    const signed = await fetch(`${base}/hooks/whatsapp`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilioSignature("secret", `${base}/hooks/whatsapp`, params) },
      body: new URLSearchParams(params),
    });
    expect(await signed.text()).toContain("וואטסאפ עם הצוות");
    const unsigned = await fetch(`${base}/hooks/whatsapp`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params) });
    expect(unsigned.status).toBe(403);
  });
});
