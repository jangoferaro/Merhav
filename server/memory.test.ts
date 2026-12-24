import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { addMemory, customerContext, deleteMemory, listMemories, memoriesPrompt, memoryTools } from "./modules/memory";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('m','Studio','he',0)").run();

describe("memory", () => {
  it("keeps the owner's preferences once, shows them to every agent, and forgets on request", async () => {
    addMemory("m", "לא מפרסמים בשבת");
    addMemory("m", "לא מפרסמים בשבת");
    expect(listMemories("m")).toHaveLength(1);
    expect(memoriesPrompt("m")).toContain("לא מפרסמים בשבת");
    const [remember, forget] = memoryTools("m");
    expect(await remember.run({ text: "תמיד להזכיר חניה חינם" } as never)).toContain("Saved");
    const id = listMemories("m")[0].id;
    expect(await forget.run({ id } as never)).toContain("Removed");
    deleteMemory("m", listMemories("m")[0].id);
    expect(memoriesPrompt("m")).toBe("");
  });

  it("recognises a returning customer by phone in any format, and says nothing about strangers", () => {
    const t = Date.now();
    db().prepare("INSERT INTO bookings (id, workspace_id, service, customer_name, phone, starts_at, ends_at, status, created_at) VALUES ('b1','m','לק ג''ל','שרית','+972520000003',?,?, 'completed', ?)").run(t - 864e5 * 20, t - 864e5 * 20 + 3600e3, t);
    const ctx = customerContext("m", "whatsapp:+972520000003");
    expect(ctx).toContain("שרית");
    expect(ctx).toContain("לק ג'ל");
    expect(customerContext("m", "052-000-0003")).toContain("שרית");
    expect(customerContext("m", "whatsapp:+972529999999")).toBe("");
  });
});
