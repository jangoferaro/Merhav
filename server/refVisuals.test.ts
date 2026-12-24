/** 7D.5-D part 4: a reference's picture reaches a model only with a permitting licence; at most two small thumbnails. */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { refsForModel, visualFor, MAX_REF_PICTURES, REF_THUMB_PX } from "./modules/design/refVisuals";
import type { DesignRef } from "./modules/design/library";

const DIR = path.join(process.cwd(), "server/modules/design/refs/visuals");
const made: string[] = [];
const file = async (name: string) => {
  fs.mkdirSync(DIR, { recursive: true });
  const f = path.join(DIR, name);
  fs.writeFileSync(f, await sharp({ create: { width: 1600, height: 1200, channels: 3, background: "#884422" } }).jpeg().toBuffer());
  made.push(f);
  return name;
};
afterAll(() => {
  made.forEach((f) => fs.rmSync(f, { force: true }));
  if (fs.existsSync(DIR) && !fs.readdirSync(DIR).length) fs.rmdirSync(DIR);
});

const ref = (id: string, visual?: { file: string; licence: string; credit: string }) =>
  ({ id, area: "type", principle: "one bold word carries the idea", learnWithoutCopying: "use scale contrast, not their letterforms", limits: "editorial page", visual }) as unknown as DesignRef & { visual?: { file: string; licence: string; credit: string } };

describe("reference pictures", () => {
  it("an editorial reference (all rights reserved, no stored file) goes as text only", async () => {
    expect(visualFor(ref("a"))).toBeNull();
    const r = await refsForModel([ref("a")]);
    expect(r.images).toHaveLength(0);
    expect(r.passed).toEqual([{ id: "a", as: "text", chars: expect.any(Number) }]);
    expect(r.text).toMatch(/Learn without copying/);
  });
  it("a licence that does not permit it, or no credit, keeps it text only even with a file", async () => {
    const f = await file("t-arr.jpg");
    expect(visualFor(ref("b", { file: f, licence: "all_rights_reserved", credit: "x" }))).toBeNull();
    expect(visualFor(ref("c", { file: f, licence: "CC-BY", credit: "" }))).toBeNull();
  });
  it("permitted: a small thumbnail with its credit, at most two per request, and it is written down", async () => {
    const f = await file("t-ok.jpg");
    const refs = ["d", "e", "f"].map((id) => ref(id, { file: f, licence: "CC-BY", credit: "Studio X, CC BY 4.0" }));
    const r = await refsForModel(refs);
    expect(r.images).toHaveLength(MAX_REF_PICTURES);
    const m = await sharp(Buffer.from(r.images[0].source.data, "base64")).metadata();
    expect(Math.max(m.width!, m.height!)).toBeLessThanOrEqual(REF_THUMB_PX);
    expect(r.passed.map((p) => p.as)).toEqual(["text+thumbnail", "text+thumbnail", "text"]);
    expect(r.text).toMatch(/Studio X, CC BY 4\.0, CC-BY; for study, not to copy/);
  });
  it("a file name cannot leave the pictures folder", async () => {
    expect(visualFor(ref("g", { file: "../../../../package.json", licence: "CC0", credit: "x" }))).toBeNull();
  });
});
