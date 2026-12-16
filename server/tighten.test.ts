import { describe, expect, it, vi } from "vitest";

const calls: string[] = [];
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { prompt: string }) => (calls.push(o.prompt), { text: "*התוכנית מוכנה.*\nהצעד של היום: לשלוח ל-10 חברים." })),
}));
const { openDb, setDb, db } = await import("./db");
const { tightenForOwner, OWNER_WA_MAX } = await import("./modules/tighten");
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('w','עסק','he',0)").run();

describe("the owner's WhatsApp is never a wall of words", () => {
  it("leaves a short reply alone, and rewrites a long one short", async () => {
    expect(await tightenForOwner("w", "קצר וברור")).toBe("קצר וברור");
    expect(calls).toHaveLength(0);
    const long = "יום 1 – משימה ארוכה מאוד. ".repeat(40);
    expect(long.length).toBeGreaterThan(OWNER_WA_MAX);
    expect(await tightenForOwner("w", long)).toContain("הצעד של היום");
    expect(calls).toHaveLength(1);
  });
});
