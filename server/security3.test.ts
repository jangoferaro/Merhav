import { describe, expect, it } from "vitest";
import { db, openDb, setDb } from "./db";

setDb(openDb(":memory:"));
const { addDocument, searchKnowledge } = await import("./modules/brain");
const { trimHistory } = await import("./modules/agents");
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','עסק','he','pro',1)").run();

describe("round 3", () => {
  it("customers never search the owner's meeting write-ups", () => {
    addDocument("w", "מחירון", "מחיר הצעה בסיסית 300", "text");
    addDocument("w", "סיכום פגישה עם לקוח", "הצעת מחיר ללקוח אחר 9000", "recording");
    expect(searchKnowledge("w", "הצעת מחיר").map((h) => h.title)).toContain("סיכום פגישה עם לקוח");
    expect(searchKnowledge("w", "הצעת מחיר", 6, { customer: true }).map((h) => h.title)).not.toContain("סיכום פגישה עם לקוח");
  });

  it("history sent to the model is bounded, starts at the person's message, and drops old pictures", () => {
    const h = [
      { role: "user", content: "hi" },
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "x", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] },
      { role: "assistant", content: [{ type: "text", text: "done" }] },
      { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } }, { type: "text", text: "look" }] },
      { role: "assistant", content: [{ type: "text", text: "nice" }] },
    ] as never[];
    const t = trimHistory(h, 4);
    expect(t[0]).toMatchObject({ role: "user" });
    expect(JSON.stringify(t)).not.toContain("tool_result");
    expect(JSON.stringify(t)).not.toContain("AAAA");
  });

  it("server errors don't leak internal messages", async () => {
    const { h } = await import("./routes/util");
    let body: unknown;
    const res = { headersSent: false, status: () => ({ json: (b: unknown) => (body = b) }) } as never;
    await h(() => {
      throw new Error("SQLITE_CONSTRAINT: UNIQUE constraint failed: users.email at /app/data");
    })({ headers: {}, query: {} } as never, res, () => {});
    expect(JSON.stringify(body)).not.toContain("SQLITE");
  });
});
