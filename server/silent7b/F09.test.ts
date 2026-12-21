/**
 * F09 + F10: the cover photo of a carousel, the cover of a blog article, the hero and gallery of the
 * site and the photos of the launch posts could not be made. The failure was swallowed (empty catch,
 * allSettled, console.warn) and the result read as done. Now each one records studio.image as
 * PARTIAL_SUCCESS with the reason, and the agent's text says the photo is missing.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../writing", () => ({
  writeContent: async (o: { feature: string }) =>
    o.feature === "blog"
      ? { title: "Come scegliere", excerpt: "e", body: "## a\nb", imagePrompt: "a pool" }
      : { cover: { title: "Tre consigli", sub: "s" }, points: [{ title: "a", text: "b" }, { title: "c", text: "d" }, { title: "e", text: "f" }], end: { title: "x", text: "y" }, caption: "cap", coverImage: "a pool" },
}));
vi.mock("../modules/studio/imagegen", async (orig) => ({ ...((await orig()) as object), imageGenReady: () => true }));
vi.mock("../modules/studio", async (orig) => ({
  ...((await orig()) as object),
  createImageFromScratch: async () => {
    throw new Error("image gen: HTTP 500 upstream");
  },
  saveUpload: (_ws: string, title: string) => ({ id: `s-${title.length}-${Math.random().toString(36).slice(2, 6)}` }),
}));
vi.mock("../modules/studio/render", async (orig) => ({ ...((await orig()) as object), renderPng: async () => Buffer.from("png") }));
vi.mock("../plans", async (orig) => ({ ...((await orig()) as object), assertAi: () => {}, assertMedia: () => {}, countAiReply: () => {} }));

const { freshDb } = await import("./errands.setup");
const { ownerTools } = await import("../modules/ownerTools");
const { buildTools } = await import("../modules/tools");
const { listActions } = await import("../actionResults");
type Tool = { name: string; run: (x: object) => Promise<string> };

beforeEach(() => freshDb());

describe("F09 the carousel cover photo could not be made", () => {
  it("the agent is told the cover is set in type instead, and it is recorded (it)", async () => {
    const out = await (ownerTools("it1").find((t) => t.name === "make_instagram_carousel") as unknown as Tool).run({ topic: "tre consigli per la piscina" });
    expect(out).toMatch(/cover photo could not be made/);
    expect(listActions("it1").find((r) => r.kind === "studio.image")).toMatchObject({ status: "PARTIAL_SUCCESS" });
  });
});

describe("F10 the blog cover could not be made", () => {
  it("the draft is saved and the missing cover is said (he)", async () => {
    const t = (buildTools("he1", ["blog"], "x", undefined, true) as unknown as Tool[]).find((x) => x.name === "write_blog_post")!;
    const out = await t.run({ topic: "איך לבחור בריכה" });
    expect(out).toMatch(/^Draft article saved/);
    expect(out).toMatch(/without a cover photo/);
    expect(listActions("he1").find((r) => r.kind === "studio.image")).toMatchObject({ status: "PARTIAL_SUCCESS" });
  });
});
