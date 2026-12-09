import { describe, expect, it, vi } from "vitest";

const notes: string[] = [];
vi.mock("./modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: vi.fn(async (_w: string, text: string) => (notes.push(text), true)) }));

const { openDb, setDb, db, now } = await import("./db");
const m = await import("./modules/meters");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו נועה','he','starter',0)").run();
const replies = (n: number) => {
  const ins = db().prepare("INSERT INTO ai_replies (workspace_id, kind, created_at) VALUES ('w','reply',?)");
  for (let i = 0; i < n; i++) ins.run(now());
};

describe("meters", () => {
  it("shows each allowance with what is left, and leaves out what the plan does not have", () => {
    replies(100);
    const list = m.meters("w");
    expect(list.find((x) => x.key === "aiReplies")).toEqual({ key: "aiReplies", unit: "replies", used: 100, limit: 600, left: 500 });
    expect(list.find((x) => x.key === "phoneMinutes")).toBeUndefined(); // Starter has no phone minutes
    expect(list.find((x) => x.key === "videoMinutes")).toBeUndefined(); // no video add-on
  });

  it("tells the owner once at 80% and once when it runs out", async () => {
    await m.dueMeterAlerts(now(), true);
    expect(notes).toHaveLength(0);
    replies(390); // 490 of 600
    await m.dueMeterAlerts(now(), true);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain("490 מתוך 600");
    await m.dueMeterAlerts(now(), true);
    expect(notes).toHaveLength(1);
    replies(110);
    await m.dueMeterAlerts(now(), true);
    expect(notes).toHaveLength(2);
    expect(notes[1]).toContain("נוצלה");
    expect(m.meters("w").find((x) => x.key === "aiReplies")?.left).toBe(0);
  });

  it("renews on the first of next month", () => {
    expect(new Date(m.renewsAt(Date.UTC(2026, 11, 9))).toISOString().slice(0, 10)).toBe("2027-01-01");
  });
});
