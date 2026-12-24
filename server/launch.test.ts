import { describe, expect, it } from "vitest";
import { openDb, setDb, db } from "./db";
import { getLaunch, setLaunchDone, LaunchPlanSchema } from "./modules/launch";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('l','סטודיו','he',0)").run();

describe("first customers plan", () => {
  it("asks for a full week, messages and a Google profile checklist", () => {
    const shape = LaunchPlanSchema.shape;
    expect(Object.keys(shape)).toEqual(["audience", "offer", "week", "messages", "googleProfile", "month"]);
    expect(LaunchPlanSchema.safeParse({ audience: "a", offer: { title: "", details: "", why: "" }, week: [], messages: { friends: "", status: "", partner: "" }, googleProfile: ["1", "2", "3", "4"], month: ["a", "b", "c"] }).success).toBe(false); // 7 days required
  });
  it("keeps the owner's ticks", () => {
    db().prepare("INSERT INTO launch_plans (workspace_id, plan, done, created_at) VALUES ('l', ?, '[]', 0)").run(JSON.stringify({ week: [] }));
    expect(getLaunch("l")?.done).toEqual([]);
    expect(setLaunchDone("l", ["d1", "g0"])?.done).toEqual(["d1", "g0"]);
  });
});
