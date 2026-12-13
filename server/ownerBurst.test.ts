import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const turns = vi.hoisted(() => [] as string[]);
const sent = vi.hoisted(() => [] as string[]);
vi.mock("./modules/agents", async (orig) => ({
  ...((await orig()) as object),
  runAgentTurn: vi.fn(async (o: { userText: string }) => {
    turns.push(o.userText);
    await new Promise((r) => setTimeout(r, 50));
    const text = o.userText.includes("שקט") ? "" : `קיבלתי: ${o.userText}`;
    return { appended: [{ role: "user", content: o.userText }, { role: "assistant", content: [{ type: "text", text }] }], text };
  }),
}));
vi.mock("./channels", async (orig) => ({
  ...((await orig()) as object),
  sendWhatsApp: vi.fn(async (_to: string, text: string) => void sent.push(text)),
  deliverPending: vi.fn(async () => 0),
}));

const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const { twilioSignature } = await import("./channels");
const { ownerCode, setOwnerPhones, workspaceByOwnerPhone } = await import("./modules/ownerline");
const { saveAgent } = await import("./modules/agents");
const { setBurstMs } = await import("./routes/public");
const { createApp } = await import("./index");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('a','סטודיו','he',1)").run();
saveAgent("a", { name: "מאיה", role: "manager", parent_id: null, description: "", instructions: "", tools: [], rules: "", widget_enabled: false, greeting: "", department: "ceo" });
setOwnerPhones("a", ["050-111-2222"]);
workspaceByOwnerPhone("whatsapp:+972501112222", `🔑${ownerCode("a")}`);

describe("the owner writes several messages in a row", () => {
  let server: Server;
  let base = "";
  beforeAll(async () => {
    Object.assign(ENV, { twilioSid: "AC1", twilioToken: "secret", publicUrl: "" });
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());
  const post = (Body: string) => {
    const params = { From: "whatsapp:+972501112222", To: "whatsapp:+972520000000", Body };
    return fetch(`${base}/hooks/whatsapp`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilioSignature("secret", `${base}/hooks/whatsapp`, params) },
      body: new URLSearchParams(params),
    });
  };

  it("one answer that covers all of them, and never silence", async () => {
    setBurstMs(200);
    await post("הנה פרטי המוצר");
    await post("ותעדכני גם את המחירים");
    await new Promise((r) => setTimeout(r, 600));
    expect(turns).toEqual(["(1) הנה פרטי המוצר\n\n(2) ותעדכני גם את המחירים"]);
    expect(sent).toHaveLength(1);
    await post("שקט");
    await new Promise((r) => setTimeout(r, 500));
    expect(sent[1]).toBe("✅ עשיתי.");
    setBurstMs(0);
  });
});
