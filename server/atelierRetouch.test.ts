/** What the designer does to a picture after it was taken: nothing new is drawn, a person stays who they are. */
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { NO_WISH } from "../shared/siteLook";
import { type Files, type Picture } from "./modules/atelier/page";
import { retouch } from "./modules/atelier/retouch";
import { workshopTools, type Desk } from "./modules/atelier/tools";
import { work } from "./tests/atelierPage";

const png = (w: number, h: number, body: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)).png().toBuffer();
/** The colour at a place of the picture, from 0 to 1. */
const at = async (b: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(b).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const p = (Math.min(info.height - 1, Math.floor(y * info.height)) * info.width + Math.min(info.width - 1, Math.floor(x * info.width))) * 4;
  return [...data.subarray(p, p + 4)];
};
const near = (a: number[], b: number[], by = 14) => a.every((v, i) => Math.abs(v - b[i]) <= by);
const done = async (b: Buffer, t: Parameters<typeof retouch>[1], o?: Parameters<typeof retouch>[2]) => {
  const r = await retouch(b, t, o);
  if (!r.ok) throw new Error(r.why);
  return r;
};

describe("retouching a picture", () => {
  it("crops, lays on its side, mirrors and straightens without empty corners", async () => {
    // Left red, right blue, a green strip along the top.
    const p = await png(400, 200, '<rect width="200" height="200" fill="#c00000"/><rect x="200" width="200" height="200" fill="#0000c0"/><rect width="400" height="40" fill="#00a000"/>');
    const crop = await done(p, { crop: [0.5, 0.5, 0.5, 0.5] });
    expect([crop.w, crop.h]).toEqual([200, 100]);
    expect(near(await at(crop.webp, 0.1, 0.5), [0, 0, 192, 255])).toBe(true);
    // A quarter turn clockwise: the top goes to the right, the left goes up.
    const side = await done(p, { turn: 90 });
    expect([side.w, side.h]).toEqual([200, 400]);
    expect(near(await at(side.webp, 0.95, 0.5), [0, 160, 0, 255])).toBe(true);
    expect(near(await at(side.webp, 0.3, 0.1), [192, 0, 0, 255])).toBe(true);
    expect(near(await at((await done(p, { mirror: true })).webp, 0.1, 0.8), [0, 0, 192, 255])).toBe(true);
    // A small turn of a photograph: smaller, and nothing empty or black in any corner.
    const straight = await done(await png(600, 400, '<rect width="600" height="400" fill="#d0b080"/>'), { turn: 4 });
    expect(straight.w).toBeLessThan(600);
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) expect(near(await at(straight.webp, x, y), [208, 176, 128, 255])).toBe(true);
  });

  it("pulls a table seen at an angle square, and says when the corners are no surface", async () => {
    const p = await png(400, 300, '<rect width="400" height="300" fill="#202020"/><polygon points="140,60 260,60 360,260 40,260" fill="#c89050"/><polygon points="140,60 200,60 200,160 90,160" fill="#a01010"/>');
    const corners: [[number, number], [number, number], [number, number], [number, number]] = [[140 / 400, 60 / 300], [260 / 400, 60 / 300], [360 / 400, 260 / 300], [40 / 400, 260 / 300]];
    const r = await done(p, { corners });
    for (const [x, y] of [[0.97, 0.03], [0.03, 0.97], [0.97, 0.97]]) expect(near(await at(r.webp, x, y), [200, 144, 80, 255], 24)).toBe(true);
    expect(near(await at(r.webp, 0.04, 0.04), [160, 16, 16, 255], 24)).toBe(true);
    expect(await retouch(p, { corners: [corners[1], corners[0], corners[3], corners[2]] })).toMatchObject({ ok: false, why: expect.stringContaining("not a surface") });
    expect(await retouch(p, { crop: [0, 0, 0.05, 0.05] })).toMatchObject({ ok: false, why: expect.stringContaining("too small") });
  });

  it("opens the light of one part and leaves the rest; white stays white", async () => {
    const p = await png(400, 400, '<rect width="400" height="400" fill="#404040"/><rect x="150" y="20" width="60" height="60" fill="#ffffff"/>'), r = await done(p, { light: 60, only: [0, 0, 1, 0.4] });
    expect((await at(r.webp, 0.1, 0.1))[0]).toBeGreaterThan(90);
    expect((await at(r.webp, 0.45, 0.12))[0]).toBeGreaterThan(250);
    expect(near(await at(r.webp, 0.5, 0.9), [64, 64, 64, 255], 3)).toBe(true);
    const grey = await at((await done(await png(100, 100, '<rect width="100" height="100" fill="#c03010"/>'), { colour: -100 })).webp, 0.5, 0.5);
    expect(Math.max(...grey.slice(0, 3)) - Math.min(...grey.slice(0, 3))).toBeLessThan(4);
  });

  it("covers a flaw in the light of the place it stands on", async () => {
    // A wall that gets darker to the right, with a black stain.
    const p = await png(400, 300, '<defs><linearGradient id="g"><stop offset="0" stop-color="#e0e0e0"/><stop offset="1" stop-color="#606060"/></linearGradient></defs><rect width="400" height="300" fill="url(#g)"/><circle cx="300" cy="150" r="14" fill="#000"/>');
    const r = await done(p, { cover: [{ flaw: [280 / 400, 130 / 300, 40 / 400, 40 / 300], with: [100 / 400, 130 / 300] }] });
    const [now, around] = [await at(r.webp, 0.75, 0.5), await at(r.webp, 0.75, 0.2)];
    expect(near(now, around, 8)).toBe(true);
    expect(await retouch(p, { cover: [{ flaw: [0.7, 0.4, 0.1, 0.1], with: [0.98, 0.4] }] })).toMatchObject({ ok: false, why: expect.stringContaining("over the edge") });
  });

  it("cleans a cut-out, which is then only as large as what is left", async () => {
    const p = await png(400, 400, '<circle cx="120" cy="200" r="90" fill="#2a7"/><rect x="330" y="20" width="40" height="40" fill="#f0f"/>'), r = await done(p, { erase: [[0.78, 0, 0.22, 0.2]] }, { cut: true });
    expect([r.w, r.h].every((v) => v >= 178 && v <= 184)).toBe(true);
    expect((await at(r.webp, 0.02, 0.02))[3]).toBe(0);
    expect(await retouch(p, { erase: [[0, 0, 1, 1]] }, { cut: true })).toMatchObject({ ok: false, why: "nothing would be left of it" });
  });
});

describe("the designer's touch_up", () => {
  const desk = async () => {
    const wall = await sharp(await png(300, 200, '<rect width="300" height="200" fill="#406080"/>')).webp().toBuffer(), all = new Map<string, { p: Picture; data: Buffer }>();
    const put = (p: Partial<Picture> & { name: string }) => all.set(p.name, { p: { w: 300, h: 200, mime: "image/webp", origin: "drawn", about: "a wall", ...p } as Picture, data: wall });
    put({ name: "wall" });
    put({ name: "me-1", origin: "owner", face: true });
    put({ name: "place-1", origin: "owner" });
    put({ name: "portrait", origin: "from-owner", face: true });
    const d = { wish: NO_WISH, facts: (await work("it")).facts, told: null, draw: null, mayUseOwner: true, files: () => ({ title: "", description: "", color: "", body: "", css: "", js: "" }) as Files, write: () => {}, pictures: () => [...all.values()].map((x) => x.p), data: (n: string) => all.get(n)?.data ?? null, keep: (p: Picture, data: Buffer) => void all.set(p.name, { p, data }), drop: (n: string) => void all.delete(n), plan: () => "", setPlan: () => {}, show: () => "(shown)" } as unknown as Desk;
    const t = workshopTools(d).find((x) => x.name === "touch_up")!;
    return { all, use: async (i: object) => t.run(t.schema.parse(i) as never) };
  };

  it("an owner's own photo is never written over, and what comes out of it is still a photo of theirs", async () => {
    const { all, use } = await desk(), before = all.get("place-1")!.data;
    expect(await use({ name: "place-1", light: 30 })).toMatch(/stays as it is/);
    expect(await use({ name: "wall", as: "place-1", light: 30 })).toMatch(/stays as it is/);
    expect(await use({ name: "place-1", as: "corner", crop: [0, 0, 0.5, 1], light: 30 })).toMatch(/"corner" is ready, 150x200/);
    expect(all.get("corner")!.p).toMatchObject({ origin: "trimmed", from: ["place-1"], w: 150, h: 200 });
    expect(all.get("place-1")!.data).toBe(before);
    // A photo taken by the owner carries no mark of AI; a drawn picture keeps it.
    expect((await sharp(all.get("corner")!.data).metadata()).xmp).toBeUndefined();
    expect(await use({ name: "wall", warmth: 40 })).toMatch(/"wall" is ready, 300x200/);
    expect((await sharp(all.get("wall")!.data).metadata()).xmp?.toString()).toContain("trainedAlgorithmicMedia");
  });

  it("the owner's face is framed and lit, never covered, pulled or turned over", async () => {
    const { all, use } = await desk();
    for (const t of [{ mirror: true }, { cover: [{ flaw: [0.4, 0.4, 0.1, 0.1], with: [0.1, 0.1] }] }, { corners: [[0, 0], [1, 0], [0.9, 1], [0.1, 1]] }]) for (const name of ["me-1", "portrait"]) expect(await use({ name, as: "new", ...t })).toMatch(/stays as they are/);
    expect(all.has("new")).toBe(false);
    expect(await use({ name: "me-1", as: "me-close", crop: [0.1, 0, 0.8, 1], light: 100 })).toMatch(/is ready/);
    // The light was held back: #406080 at 100 would be far brighter.
    expect((await at(all.get("me-close")!.data, 0.5, 0.5))[2]).toBeLessThan(170);
    expect(all.get("me-close")!.p).toMatchObject({ face: true, origin: "trimmed" });
  });

  it("says what is wrong with an order", async () => {
    const { use } = await desk();
    expect(await use({ name: "nobody", light: 10 })).toMatch(/no picture called "nobody"/);
    expect(await use({ name: "wall" })).toMatch(/Nothing to do/);
    expect(await use({ name: "wall", erase: [[0, 0, 0.1, 0.1]] })).toMatch(/Only a cut-out/);
    expect(await use({ name: "wall", crop: [0, 0, 1, 1], corners: [[0, 0], [1, 0], [1, 1], [0, 1]] })).toMatch(/not both/);
    expect(await use({ name: "wall", crop: [0, 0, 0.01, 0.01] })).toMatch(/Not done: that piece is too small/);
  });
});
