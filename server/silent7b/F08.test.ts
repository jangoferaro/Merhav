/**
 * F08: a reel whose music came from the business's earlier tracks (the music model failed or the
 * month's allowance is used) was described as "original background music made for it". Now the
 * reuse is kept in the media and said plainly; no music is said plainly too.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const meta = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
vi.mock("../modules/studio", async (orig) => ({
  ...((await orig()) as object),
  writeCopy: async () => ({ headline: "Promo", sub: "", cta: "", caption: "c", hashtags: [], scenes: [], imagePrompt: "" }),
  createContent: async () => ({ id: "m1", caption: "c", meta: JSON.stringify(meta.value) }),
}));

const { freshDb } = await import("./errands.setup");
const { buildTools } = await import("../modules/tools");
type Tool = { name: string; run: (x: object) => Promise<string> };
const create = (ws: string) => (buildTools(ws, ["studio"], "x", undefined, true) as unknown as Tool[]).find((t) => t.name === "create_social_content")!;

beforeEach(() => freshDb());

describe("F08 what is said about the music of a reel", () => {
  it("a reused earlier track is not called music made for it (he)", async () => {
    meta.value = { format: "reel", music: "t1", musicReused: true };
    const out = await create("he1").run({ topic: "מבצע קיץ", format: "reel" });
    expect(out).not.toMatch(/made for it/);
    expect(out).toMatch(/reused/);
  });
  it("no music is said plainly (it)", async () => {
    meta.value = { format: "reel" };
    const out = await create("it1").run({ topic: "promo estate", format: "reel" });
    expect(out).toMatch(/no background music/);
  });
});
