import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { findAlerts, dueAlerts } from "./modules/alerts";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('a','Studio','he',0)").run();

describe("proactive alerts", () => {
  it("flags a customer left waiting for over two hours, in the business's language", () => {
    const t = Date.now();
    expect(findAlerts("a", 12)).toEqual([]);
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, created_at, updated_at, mode, handoff_at) VALUES ('c1','a','widget',?,?, 'human', ?)").run(t, t, t - 3 * 3600e3);
    db().prepare("INSERT INTO conversations (id, workspace_id, channel, created_at, updated_at, mode, handoff_at) VALUES ('c2','a','widget',?,?, 'human', ?)").run(t, t, t - 600e3);
    const a = findAlerts("a", 12);
    expect(a.map((x) => x.kind)).toEqual(["waiting"]);
    expect(a[0].text).toContain("1 לקוחות מחכים");
  });
  it("sends nothing to a business without an owner line", async () => {
    await dueAlerts();
    expect((db().prepare("SELECT count(*) AS n FROM alerts").get() as { n: number }).n).toBe(0);
  });
});
