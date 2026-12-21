/**
 * F13: an automatic send that fails (unknown contact, daily limit, provider error) used to be reported
 * to the agent as "waiting in the outbox for the owner", without the reason, while the row had status
 * 'failed', which the to-approve count, the morning brief and list_pending_messages all skipped, and
 * decide_pending_message refused. Now the reason reaches the agent, the failed message is listed and
 * counted, the owner can resend or discard it, and the action is recorded as FAILED.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { ENV } = await import("../env");
const { freshDb } = await import("./errands.setup");
const { setFetch } = await import("../channels");
const { saveApprovals } = await import("../approvals");
const { buildTools } = await import("../modules/tools");
const { briefNumbers } = await import("../modules/brief");
const { listActions } = await import("../actionResults");

type Tool = { name: string; run: (x: object) => Promise<string> };
const tool = (ws: string, name: string, keys: string[]) => (buildTools(ws, keys, "סוכן", undefined, true) as unknown as Tool[]).find((t) => t.name === name)!;

beforeEach(() => {
  freshDb();
  Object.assign(ENV, { twilioSid: "AC1", twilioToken: "t", twilioWhatsappFrom: "+97233333333" });
  setFetch((async () => new Response(JSON.stringify({ sid: "SM1" }), { status: 201 })) as typeof fetch);
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES ('he1','u','owner'), ('it1','u','owner')").run();
  for (const ws of ["he1", "it1"]) saveApprovals(ws, { messages: "auto", bookings: "auto", reminders: "approve" });
});

describe("F13 failed automatic send", () => {
  it("the agent gets the reason; the message is listed, counted and can be resent or discarded (he)", async () => {
    // A number that never wrote to the business: the shared line refuses cold messages.
    const out = await tool("he1", "send_message", ["messaging"]).run({ channel: "whatsapp", to: "0529999999", body: "שלום" });
    expect(out).toMatch(/not sent/i);
    expect(out).toContain("היה בקשר עם העסק");
    const list = await tool("he1", "list_pending_messages", ["approvals"]).run({});
    expect(list).toContain("0529999999");
    expect(list).toMatch(/failed/i);
    expect(briefNumbers("he1").toApprove).toBe(1);
    const id = (db().prepare("SELECT id FROM outbox WHERE workspace_id = 'he1'").get() as { id: number }).id;
    expect(await tool("he1", "decide_pending_message", ["approvals"]).run({ id, action: "discard" })).toContain("discarded");
    expect(listActions("he1").find((r) => r.kind === "message.send")).toMatchObject({ status: "FAILED", needsHuman: true });
  });

  it("a real send is recorded as accepted by the provider, not as delivered (it)", async () => {
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES ('c1','it1','whatsapp','whatsapp:+393331234567',0,0)").run();
    expect(await tool("it1", "send_message", ["messaging"]).run({ channel: "whatsapp", to: "+393331234567", body: "Ciao" })).toMatch(/^Sent/);
    expect(listActions("it1").find((r) => r.kind === "message.send")).toMatchObject({ status: "SUCCESS", delivery: "accepted" });
  });
});
