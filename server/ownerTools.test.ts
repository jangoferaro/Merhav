import { describe, expect, it } from "vitest";

const { openDb, setDb, db } = await import("./db");
const { ownerTools } = await import("./modules/ownerTools");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו','he','business',0), ('f','חינם','he','free',0)").run();
const tool = (name: string) => ownerTools("w").find((t) => t.name === name)! as unknown as { run: (a: object) => Promise<string>; schema: { safeParse: (a: object) => { success: boolean } } };

describe("owner tools (Noa on WhatsApp)", () => {
  it("business_snapshot gives real numbers: this month against the last, what waits now, what is left of the plan", async () => {
    const s = JSON.parse(await tool("business_snapshot").run({}));
    expect(s.last30Days).toHaveProperty("inquiries");
    expect(s.previous30Days).toHaveProperty("bookings");
    expect(s.now).toHaveProperty("waitingForYou");
    expect(Array.isArray(s.planLeft)).toBe(true);
    expect(s.planRenews).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("a broadcast goes out only with the owner's explicit yes, and a missing add-on comes back as a plain reason", async () => {
    expect(tool("send_customer_broadcast").schema.safeParse({ text: "שלום לכולם", ownerApproved: false }).success).toBe(false);
    const draft = ownerTools("f").find((t) => t.name === "draft_customer_broadcast")! as unknown as { run: (a: object) => Promise<string> };
    const out = await draft.run({ occasion: "חנוכה" });
    expect(out).toMatch(/^Not possible: /);
  });
});
