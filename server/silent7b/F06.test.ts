/**
 * F06 + F07: a word film whose picture scenes could not be made (they quietly became plain type),
 * whose brief could not be cracked and whose director review never ran, was delivered with the same
 * "made the video, the idea behind it" as a full one. Now each shortfall is kept with the film
 * (meta.gaps), returned to the tool, written in the action record and said to the owner.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "f06-"));
vi.mock("../writing", () => ({
  writeContent: async () => ({
    idea: "fast and fresh",
    scenes: [
      { word: "Fresh", move: "made", object: "", material: "green grass" },
      { word: "Fast", move: "over", object: "a bicycle", material: "" },
      { word: "Yours", move: "strike", object: "", material: "" },
    ],
    close: { line: "All yours", cta: "Book now" },
    caption: "caption #a",
    music: "upbeat",
  }),
}));
vi.mock("../modules/studio/imagegen", () => ({ imageGenReady: () => true, generateImage: async () => { throw new Error("image gen: HTTP 429 rate limited"); } }));
vi.mock("../modules/studio/brief", () => ({ crackBrief: async () => { throw new Error("brief model: timeout"); }, briefText: () => "" }));
vi.mock("../llm", async (orig) => ({ ...((await orig()) as object), generateStructured: async () => { throw new Error("review model: overloaded"); } }));
vi.mock("../modules/studio/render", async (orig) => ({
  ...((await orig()) as object),
  renderFrames: async () => [],
  renderAnimation: async (_h: string, _w: number, _hh: number, _s: number, out: string) => fs.writeFileSync(out, "x"),
}));
vi.mock("../modules/studio/sfx", () => ({ mixSfx: async (src: string, _e: unknown, out: string) => fs.copyFileSync(src, out) }));
vi.mock("../modules/studio/index", async (orig) => ({ ...((await orig()) as object), mediaDir: () => dir, withMusic: async () => null }));
vi.mock("../plans", async (orig) => ({ ...((await orig()) as object), assertAi: () => {}, assertMedia: () => {}, countAiReply: () => {} }));

const { freshDb } = await import("./errands.setup");
const { makeWordFilm } = await import("../modules/studio/wordFilm");
const { db } = await import("../db");

beforeEach(() => freshDb());

describe("F06/F07 a film made without what the brief promised", () => {
  it("keeps every shortfall with the film (he)", async () => {
    const f = (await makeWordFilm("he1", "מבצע חורף")) as { id: string; gaps?: string[] };
    const gaps = (f.gaps ?? []).join(" | ");
    expect(gaps).toMatch(/2 of 2 picture scenes/);
    expect(gaps).toMatch(/brief/);
    expect(gaps).toMatch(/review/);
    expect(gaps).toMatch(/music/);
    const meta = JSON.parse((db().prepare("SELECT meta FROM media WHERE id = ?").get(f.id) as { meta: string }).meta);
    expect(meta.gaps.length).toBe(f.gaps!.length);
  });
  it("the same in an Italian business (it)", async () => {
    const f = (await makeWordFilm("it1", "promo inverno")) as { gaps?: string[] };
    expect((f.gaps ?? []).length).toBeGreaterThanOrEqual(4);
  });
});
