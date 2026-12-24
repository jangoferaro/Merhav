import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { isOwner, ownerCode, ownerFromMessage, ownerPhones, setOwnerPhones, teamLead } from "./modules/ownerline";
import { AgentInput, saveAgent } from "./modules/agents";
import { buildTools } from "./modules/tools";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('o','Studio','he',0)").run();

describe("owner's WhatsApp line", () => {
  it("stores the owner's numbers in international form and recognises them", () => {
    expect(setOwnerPhones("o", ["050-123-4567"])).toEqual(["+972501234567"]);
    expect(ownerPhones("o")).toEqual(["+972501234567"]);
    // Typed in the settings is only a claim; the code sent from the phone links it.
    expect(isOwner("o", "whatsapp:+972501234567")).toBe(false);
    expect(ownerFromMessage("whatsapp:+972501234567", `היי 🔑${ownerCode("o")}`)).toBe("o");
    expect(isOwner("o", "whatsapp:+972501234567")).toBe(true);
    expect(isOwner("o", "whatsapp:+972509999999")).toBe(false);
    expect(() => setOwnerPhones("o", ["hello"])).toThrow();
  });

  it("goes to the CEO when the full team exists, otherwise to the main agent", () => {
    const main = saveAgent("o", AgentInput.parse({ name: "קבלה", role: "manager" }));
    expect(teamLead("o")?.id).toBe(main.id);
    const ceo = saveAgent("o", AgentInput.parse({ name: "נועה · מנכ\"לית", role: "manager", department: "ceo" }));
    expect(teamLead("o")?.id).toBe(ceo.id);
  });

  it("lets the owner approve or discard waiting messages in plain words, only those waiting", async () => {
    db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, subject, body, status, created_at) VALUES ('o','email','a@b.c','','שלום','pending',0)").run();
    const id = (db().prepare("SELECT id FROM outbox WHERE workspace_id = 'o'").get() as { id: number }).id;
    // 7D.13: the owner's line is the owner (byOwner); the same tools without the owner's identity approve nothing.
    const anon = buildTools("o", ["approvals"], "agent").find((t) => t.name === "decide_pending_message")!;
    expect(await anon.run({ id, action: "discard" } as never)).toContain("Not done");
    const tools = buildTools("o", ["approvals"], "agent", undefined, true);
    const list = tools.find((t) => t.name === "list_pending_messages")!;
    const decide = tools.find((t) => t.name === "decide_pending_message")!;
    expect(await list.run({} as never)).toContain(`#${id}`);
    expect(await decide.run({ id, action: "discard" } as never)).toContain("discarded");
    expect(await decide.run({ id, action: "send" } as never)).toContain("not waiting");
    expect(await list.run({} as never)).toBe("Nothing is waiting for approval.");
  });
});
