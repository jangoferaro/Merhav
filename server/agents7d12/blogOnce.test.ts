/**
 * 7D.12 (seo row: "a local article draft, no publishing approval: publishing stays off and there is no
 * duplicate article"): write_blog_post wrote a new article (a paid model call, and a paid cover picture when
 * one is connected) every time it was called. The weekly content routine, a retry after a timeout or the
 * CMO and the owner asking for the same topic made the same article twice. Now the same topic within a
 * week returns the draft already made, also when two calls arrive together. A different topic still makes a
 * new draft. Drafts are never published by the agent. Model mocked, dummy businesses.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const w = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../writing", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    writeContent: vi.fn(async () => {
      w.calls++;
      await new Promise((r) => setTimeout(r, 20));
      return { title: `מאמר ${w.calls}`, excerpt: "תקציר", body: "## כותרת\nגוף", imagePrompt: "" };
    }),
  };
});

const { db, openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { buildTools } = await import("../modules/tools");

type Tool = { name: string; run: (x: object) => Promise<string> };
const write = (ws: string, topic: string) => (buildTools(ws, ["blog"], "הדס") as unknown as Tool[]).find((t) => t.name === "write_blog_post")!.run({ topic });
const posts = (ws: string) => db().prepare("SELECT id, status FROM posts WHERE workspace_id = ?").all(ws) as { id: string; status: string }[];

beforeEach(() => {
  Object.assign(ENV, { publicUrl: "https://app.example" });
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('he1','מספרת הדגמה','he','business',0), ('it1','Salone Demo','it','business',0)").run();
  w.calls = 0;
});

describe("7D.12 one article per topic", () => {
  it("two calls together and a retry with the same topic make one draft (he)", async () => {
    const [a, b] = await Promise.all([write("he1", "תספורת לילדים בגבעתיים"), write("he1", "תספורת לילדים בגבעתיים")]);
    const c = await write("he1", "  תספורת לילדים  בגבעתיים ");
    expect(w.calls).toBe(1);
    expect(posts("he1")).toEqual([{ id: expect.any(String), status: "draft" }]);
    for (const out of [a, b, c]) expect(out).toContain(posts("he1")[0].id);
    expect([a, b, c].filter((x) => /already/i.test(x)).length).toBe(2);
  });

  it("other data: a different topic is a new draft; another business is not affected (it)", async () => {
    await write("it1", "Taglio bimbi a Bologna");
    await write("it1", "Colore naturale: cosa sapere");
    await write("he1", "Taglio bimbi a Bologna");
    expect(posts("it1").length).toBe(2);
    expect(posts("he1").length).toBe(1);
    expect(w.calls).toBe(3);
  });
});
