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

  it("counts the month from the day the plan was bought, not from the 1st", async () => {
    const { usageCycle } = await import("./plans");
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('p','מספרה','he','pro',?)").run(Date.UTC(2026, 9, 2));
    // Signed up on 2 Oct, nothing bought yet: from the 2nd to the 2nd.
    expect(usageCycle("p", Date.UTC(2026, 11, 9))).toEqual({ start: Date.UTC(2026, 11, 2), end: Date.UTC(2027, 0, 2) });
    // Bought on 23 Nov: the paid month runs to 23 Dec, then 23 Dec to 23 Jan.
    db().prepare("INSERT INTO subscriptions (workspace_id, plan, token, card_month, card_year, last4, amount, status, period_end, created_at) VALUES ('p','pro','',0,0,'',399,'active',?,?)").run(Date.UTC(2026, 11, 23, 10), Date.UTC(2026, 10, 23, 10));
    expect(usageCycle("p", Date.UTC(2026, 11, 9))).toEqual({ start: Date.UTC(2026, 10, 23, 10), end: Date.UTC(2026, 11, 23, 10) });
    expect(usageCycle("p", Date.UTC(2026, 11, 23, 11)).start).toBe(Date.UTC(2026, 11, 23, 10));
    expect(m.renewsAt("p", Date.UTC(2026, 11, 9))).toBe(Date.UTC(2026, 11, 23, 10));
    // Shown as the owner's own calendar day: 22:30 UTC is already the next day in Israel.
    const { fmtDay } = await import("../shared/i18n");
    expect(fmtDay("he", Date.UTC(2026, 11, 22, 22, 30))).toBe(fmtDay("he", Date.UTC(2026, 11, 23, 12)));
    // Bought on the 31st: the month ends on the last day of shorter months.
    db().prepare("UPDATE subscriptions SET period_end = ? WHERE workspace_id = 'p'").run(Date.UTC(2027, 0, 31));
    expect(usageCycle("p", Date.UTC(2027, 1, 10))).toEqual({ start: Date.UTC(2027, 0, 31), end: Date.UTC(2027, 1, 28) });
    expect(usageCycle("p", Date.UTC(2027, 2, 5))).toEqual({ start: Date.UTC(2027, 1, 28), end: Date.UTC(2027, 2, 31) });
  });
});
