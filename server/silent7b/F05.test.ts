/**
 * F05: create_social_content. When the photo could not be made, the error was swallowed and the tool
 * said the same as on success (a text-only design delivered as if it were the brief). Now: the text
 * design is kept but marked as an ALTERNATIVE (in the media and in the action record), the agent is
 * told plainly, and when the photo is essential nothing is delivered (BLOCKED), with the reason.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const made = vi.hoisted(() => ({ inputs: [] as Record<string, unknown>[] }));
vi.mock("../modules/studio", async (orig) => ({
  ...((await orig()) as object),
  writeCopy: async () => ({ headline: "מבצע חורף", sub: "", cta: "", caption: "כיתוב", hashtags: [], scenes: [], imagePrompt: "a warm pool" }),
  createImageFromScratch: async () => {
    throw new Error("image gen: HTTP 400 moderation_blocked");
  },
  createContent: async (_ws: string, input: Record<string, unknown>) => (made.inputs.push(input), { id: "m1", caption: "כיתוב", meta: JSON.stringify({ format: input.format }) }),
}));
vi.mock("../modules/studio/imagegen", async (orig) => ({ ...((await orig()) as object), imageGenReady: () => true }));

const { freshDb } = await import("./errands.setup");
const { buildTools } = await import("../modules/tools");
const { listActions } = await import("../actionResults");
type Tool = { name: string; run: (x: object) => Promise<string> };
const create = (ws: string) => (buildTools(ws, ["studio"], "אלון", undefined, true) as unknown as Tool[]).find((t) => t.name === "create_social_content")!;

beforeEach(() => {
  freshDb();
  made.inputs.length = 0;
});

describe("F05 the photo of a post could not be made", () => {
  it("the text design is delivered only as a marked alternative (he)", async () => {
    const out = await create("he1").run({ topic: "מבצע חורף לבריכה", format: "post" });
    expect(out).toMatch(/ALTERNATIVE/);
    expect(out).toMatch(/moderation/);
    expect(made.inputs[0]).toMatchObject({ layout: "bold", notes: { alternative: true } });
    expect(listActions("he1").find((r) => r.kind === "studio.image")).toMatchObject({ status: "PARTIAL_SUCCESS", proof: { media: "m1" } });
  });

  it("the photo is essential: nothing is delivered, the reason is kept (it)", async () => {
    const out = await create("it1").run({ topic: "foto della piscina", format: "post", photo_required: true });
    expect(made.inputs.length).toBe(0);
    expect(out).toMatch(/^Not delivered/);
    expect(listActions("it1").find((r) => r.kind === "studio.image")).toMatchObject({ status: "BLOCKED", needsHuman: true });
  });
});
