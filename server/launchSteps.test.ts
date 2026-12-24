import { describe, expect, it } from "vitest";

const { openDb, setDb, db } = await import("./db");
const l = await import("./modules/launch");

setDb(openDb(":memory:"));
const now = Date.now();
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('new','חדש','he','pro',?), ('old','ותיק','he','pro',0)").run(now - 864e5);
const day = (d: number, message = "", post = "") => ({ day: d, task: `משימה ${d}`, why: "כי", post, message });
const plan = {
  audience: "שכנים",
  offer: { title: "תספורת ראשונה ב-50%", details: "", why: "" },
  week: [day(2, "", "פוסט פתיחה"), day(1), day(3, "היי, פתחתי מספרה"), day(4), day(5), day(6), day(7)],
  messages: { friends: "היי חברים, פתחתי!", status: "פתחנו", partner: "בואו נמליץ" },
  googleProfile: ["a", "b", "c", "d"],
  month: ["x", "y", "z"],
};
db().prepare("INSERT INTO launch_plans (workspace_id, plan, done, created_at) VALUES ('new', ?, '[]', ?)").run(JSON.stringify(plan), now);

describe("the CEO runs the first week", () => {
  it("a new business with no customers needs it; an old one doesn't", () => {
    expect(l.needsFirstCustomers("new")).toBe(true);
    expect(l.needsFirstCustomers("old")).toBe(false);
  });

  it("one step a day, in order, with the ready text (day 1: the message to friends)", async () => {
    expect(await l.launchBriefStep("new")).toMatchObject({ day: 1, text: "היי חברים, פתחתי!" });
    const done = l.launchTools("new").find((t) => t.name === "first_customers_done")! as unknown as { run: (x: object) => Promise<string> };
    expect(await done.run({ day: 1 })).toContain("day 2");
    expect(l.nextLaunchStep("new")).toMatchObject({ day: 2, text: "פוסט פתיחה", isPost: true });
    for (const d of [2, 3, 4, 5, 6]) await done.run({ day: d });
    expect(await done.run({ day: 7 })).toMatch(/complete/);
    expect(await l.launchBriefStep("new")).toBeNull();
  });

  it("no plan the owner asked for: no daily step, and no AI call to make one", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('fresh','טרי','he','pro',?)").run(now);
    expect(await l.launchBriefStep("fresh")).toBeNull();
    expect(l.hasCustomers("fresh")).toBe(false);
  });
});

describe("ready texts have no blanks", () => {
  it("drops [name]-style blanks from older plans", () => {
    expect(l.noBlanks("היי [שם], מה שלומך? רציתי לספר")).toBe("היי, מה שלומך? רציתי לספר");
    expect(l.noBlanks("Ciao [nome]! Come stai?")).toBe("Ciao! Come stai?");
  });
});
