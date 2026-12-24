import { describe, expect, it, vi } from "vitest";

const seen: string[] = [];
vi.mock("./llm", async (orig) => {
  const real = (await orig()) as object;
  return {
    ...real,
    generateStructured: vi.fn(async (o: { prompt: string; system: string }) => {
      seen.push(o.system + o.prompt);
      // The model knows the audience from the answers and leaves the price it was never told.
      return { values: [{ token: "קהל_יעד", value: "נשים בגילאי 30-60" }, { token: "מחירים", value: "" }, { token: "לא_קיים", value: "x" }] };
    }),
  };
});

const { openDb, setDb, db } = await import("./db");
const { autoFillPlaceholders, listPlaceholders } = await import("./modules/profile");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at, trial_ends_at, business_description) VALUES ('p','x','he',0, 9e15, 'סטודיו ל[קהל_יעד]. מחירים: [מחירים].')").run();

describe("template blanks fill themselves", () => {
  it("fills what the owner told us, leaves what nobody said, and never invents", async () => {
    expect(listPlaceholders("p").map((x) => x.token).sort()).toEqual(["מחירים", "קהל_יעד"]);
    const r = await autoFillPlaceholders("p");
    expect(r.filled).toBe(1);
    const about = (db().prepare("SELECT business_description FROM workspaces WHERE id = 'p'").get() as { business_description: string }).business_description;
    expect(about).toBe("סטודיו לנשים בגילאי 30-60. מחירים: [מחירים].");
    expect(listPlaceholders("p").map((x) => x.token)).toEqual(["מחירים"]);
    expect(seen[0]).toMatch(/Never invent prices/);
  });

  it("asks nothing when there are no blanks", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at, trial_ends_at) VALUES ('q','x','he',0, 9e15)").run();
    const before = seen.length;
    expect((await autoFillPlaceholders("q")).changed).toBe(0);
    expect(seen.length).toBe(before);
  });
});
