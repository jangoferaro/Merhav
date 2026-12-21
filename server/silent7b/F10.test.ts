/**
 * F10 (site and launch posts): the hero and gallery photos of the site, and the photos of the launch
 * posts, could not be made; allSettled / empty catch dropped them and the activity said the site was
 * written. Now the missing photos are recorded (studio.image PARTIAL_SUCCESS) and the owner's activity
 * line says some photos are missing; launch posts are kept as marked text-only alternatives.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const page = {
  headline: "Piscina", sub: "s", ctaLabel: "Prenota", benefits: [{ title: "a", text: "b" }], storyTitle: "t", story: "s",
  steps: [{ title: "a", text: "b" }], closingTitle: "c", closingText: "d", style: "warm", heroPrompt: "a pool", galleryPrompts: ["a", "b", "c"],
};
vi.mock("../writing", () => ({ writeContent: async () => page }));
vi.mock("../llm", async (orig) => ({ ...((await orig()) as object), generateStructured: async () => ({ generic: [] }) }));
vi.mock("../modules/studio/imagegen", async (orig) => ({ ...((await orig()) as object), imageGenReady: () => true }));
vi.mock("../modules/studio", async (orig) => ({
  ...((await orig()) as object),
  createImageFromScratch: async () => {
    throw new Error("image gen: HTTP 500 upstream");
  },
  writeCopy: async () => ({ headline: "Benvenuti", sub: "", cta: "", caption: "c", hashtags: [], scenes: [], imagePrompt: "a pool" }),
  createContent: async (_ws: string, input: Record<string, unknown>) => ({ id: `m-${Math.random().toString(36).slice(2, 6)}`, input }),
}));
vi.mock("../plans", async (orig) => ({ ...((await orig()) as object), assertMedia: () => {}, assertAi: () => {} }));

const { freshDb } = await import("./errands.setup");
const { generateSiteContent } = await import("../modules/site");
const { launchPosts } = await import("../modules/launch");
const { listActions } = await import("../actionResults");
const { db } = await import("../db");

beforeEach(() => freshDb());

describe("F10 site and launch photos that could not be made", () => {
  it("the site: missing photos are recorded and the activity says so (it)", async () => {
    await generateSiteContent("it1", { images: true });
    expect(listActions("it1").find((r) => r.kind === "studio.image")).toMatchObject({ status: "PARTIAL_SUCCESS" });
    const act = db().prepare("SELECT summary FROM activity WHERE workspace_id = 'it1' AND kind = 'site'").get() as { summary: string };
    expect(act.summary).toMatch(/foto/);
  });
  it("launch posts: kept as marked alternatives and recorded (he)", async () => {
    db().prepare("INSERT INTO launch_plans (workspace_id, plan, created_at) VALUES ('he1', ?, 0)").run(JSON.stringify({ week: [{ task: "פתיחה", post: "ברוכים הבאים" }] }));
    const made = (await launchPosts("he1")) as unknown as { input: { notes?: { alternative?: boolean } } }[];
    expect(made[0].input.notes?.alternative).toBe(true);
    expect(listActions("he1").filter((r) => r.kind === "studio.image").length).toBe(1);
  });
});
