import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { briefNumbers, composeBrief, sendBrief, todaysBrief } from "./modules/brief";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('b','Studio','he',0)").run();

describe("morning brief", () => {
  it("counts what happened and what waits, and says it in the business's language", async () => {
    const t = Date.now();
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, created_at, updated_at, mode) VALUES ('c1','b','widget',?,?, 'human')").run(t, t);
    db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, body, status, created_at) VALUES ('b','email','x@y.z','hi','pending',?)").run(t);
    db().prepare("INSERT INTO bookings (id, workspace_id, customer_name, starts_at, ends_at, status, created_at) VALUES ('k','b','דנה',?,?, 'confirmed', ?)").run(t + 3600e3, t + 7200e3, t);
    const n = briefNumbers("b");
    expect(n).toMatchObject({ conversations: 1, waitingForYou: 1, toApprove: 1 });
    expect(n.todayBookings[0]).toContain("דנה");
    const b = await composeBrief("b"); // no team: no AI idea, no AI call
    expect(b.idea).toBeNull();
    expect(b.text).toContain("בוקר טוב");
    expect(b.text).toContain("1 שיחות מחכות לכם");
    await sendBrief("b");
    expect(todaysBrief("b")?.text).toBe(b.text);
  });

  it("a quiet day is one line, not a list of zeros", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('q','Quiet','he',0)").run();
    // Before any customer: nothing to report at all.
    expect(await composeBrief("q")).toMatchObject({ text: expect.not.stringContaining("יום שקט") });
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, created_at, updated_at) VALUES ('old','q','widget',1,1)").run();
    const b = await composeBrief("q");
    expect(b.text).toContain("יום שקט");
    expect(b.text).not.toMatch(/\b0 /);
  });
});
