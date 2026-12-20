/**
 * The page writer (site.ts generateSiteContent, the real function) with the writer and the image service mocked:
 * what its "site" request's system prompt carries, switch off and on, he and it. Images stay behind the existing gate
 * (opts.images and a connected image model): the knowledge only shapes the briefs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const systems: { feature: string; system: string }[] = [];
const page = {
  headline: "h", sub: "s", ctaLabel: "c", benefits: [{ icon: "star", title: "a", text: "b" }], storyTitle: "t", story: "s",
  steps: [{ title: "a", text: "b" }], closingTitle: "c", closingText: "d", style: "warm", heroPrompt: "a wide photo", galleryPrompts: ["a", "b", "c"],
};
vi.mock("../../writing", () => ({ writeContent: async (o: { feature: string; system: string }) => (systems.push({ feature: o.feature, system: o.system }), page) }));
vi.mock("../../llm", async (orig) => ({ ...((await orig()) as object), generateStructured: async () => ({ generic: [] }) }));
let imagesReady = true;
vi.mock("../../modules/studio/imagegen", async (orig) => ({ ...((await orig()) as object), imageGenReady: () => imagesReady }));
const made: string[] = [];
vi.mock("../../modules/studio", async (orig) => ({ ...((await orig()) as object), createImageFromScratch: async (_ws: string, d: string) => (made.push(d), { id: `m${made.length}` }) }));
vi.mock("../../plans", async (orig) => ({ ...((await orig()) as object), assertMedia: () => {}, assertAi: () => {} }));

const { freshDb } = await import("../../silent7b/errands.setup");
const { generateSiteContent } = await import("../../modules/site");
const { LOCALES, MARKERS } = await import("./core");
const { marketLeaks } = await import("../core");

beforeEach(() => {
  freshDb();
  systems.length = 0;
  made.length = 0;
  imagesReady = true;
});
afterEach(() => delete process.env.SHOTS_KNOWLEDGE);

describe("page writer", () => {
  it("off: the site request's system prompt is exactly as before (no photography text)", async () => {
    await generateSiteContent("he1", { images: true });
    const off = systems.find((s) => s.feature === "site")!.system;
    expect(off).not.toContain("Photography knowledge");
    process.env.SHOTS_KNOWLEDGE = "garbage";
    systems.length = 0;
    await generateSiteContent("he1", { images: true });
    expect(systems.find((s) => s.feature === "site")!.system).toBe(off);
  });

  for (const ws of ["he1", "it1"] as const)
    it(`on (${ws}): the site slice reaches the writer in the market's words (hero first, mobile check); images still only behind the existing gate`, async () => {
      const market = ws === "he1" ? "he" : "it";
      await generateSiteContent(ws, { images: true });
      const off = systems.find((s) => s.feature === "site")!.system;
      process.env.SHOTS_KNOWLEDGE = "on";
      systems.length = 0;
      await generateSiteContent(ws, { images: true });
      const on = systems.find((s) => s.feature === "site")!.system;
      expect(on.startsWith(off)).toBe(true);
      const added = on.slice(off.length);
      expect(added).toContain(LOCALES[market].fields["shots.hero"].use_when);
      expect(added).toContain(LOCALES[market].fields["shots.hero"].check);
      expect(added).toMatch(/grants no permission and no budget/);
      expect(added).toMatch(/mobile preview/);
      expect(marketLeaks(added, market, MARKERS)).toEqual([]);
      expect((added.match(/^- .* \[[a-z_]+\] \|/gm) ?? []).length).toBeLessThanOrEqual(3);
      // The rewrite and the editor are unchanged.
      for (const s of systems.filter((x) => x.feature !== "site")) expect(s.system).not.toContain("Photography knowledge");
    });

  it("on, no photos and no image permission: nothing is added (zero cards), and no image is made", async () => {
    imagesReady = false;
    process.env.SHOTS_KNOWLEDGE = "on";
    await generateSiteContent("it1", { images: true });
    expect(systems.find((s) => s.feature === "site")!.system).not.toContain("Photography knowledge");
    expect(made).toEqual([]);
  });
});
