import { describe, it, expect } from "vitest";
import sharp from "sharp";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { draftStore, setPath, pictureMemory, pictureKey } from "./modules/economy/loopSavings";
import { LayerDoc } from "./modules/visual/layers";

const png = async (svg: string, w = 1080, h = 1350, fmt: "png" | "jpeg" = "png") => (await sharp(Buffer.from(svg)).resize(w, h)[fmt]().toBuffer()).toString("base64");
const ad = (price: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350"><rect width="1080" height="1350" fill="#e9e1d4"/><rect x="200" y="200" width="680" height="700" fill="#3b2f2a"/><text x="140" y="1180" font-size="96" font-family="sans-serif" fill="#111">${price}</text></svg>`;
const img = (data: string) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data } });

describe("7D.5-D: a refused input is fixed by its failing fields only", () => {
  it("keeps the draft and applies a fix by path", () => {
    const d = draftStore();
    const input = { brief: "x", directions: [{ name: "a", concept: { promise: "קצר" } }, { name: "b", concept: { promise: "קצר" } }] };
    const id = d.keep("propose_directions", input)!;
    const r = d.resolve("propose_directions", { fix_of: id, set: { "directions.1.concept.promise": "הבטחה ארוכה יותר" } });
    expect("input" in r && (r.input as typeof input).directions[1].concept.promise).toBe("הבטחה ארוכה יותר");
    expect("input" in r && (r.input as typeof input).directions[0].concept.promise).toBe("קצר");
    // The draft itself is not changed by a fix (a second fix starts from the same draft).
    expect(input.directions[1].concept.promise).toBe("קצר");
  });
  it("refuses a fix for another tool, an unknown draft, a missing path or a prototype path", () => {
    const d = draftStore();
    const id = d.keep("compose_layers", { doc: { layers: [{ valign: "center" }] } })!;
    expect("error" in d.resolve("propose_directions", { fix_of: id, set: {} })).toBe(true);
    expect("error" in d.resolve("compose_layers", { fix_of: "nope", set: {} })).toBe(true);
    expect("error" in d.resolve("compose_layers", { fix_of: id, set: { "doc.missing.0.x": 1 } })).toBe(true);
    expect(setPath({}, "__proto__.polluted", 1)).toMatch(/not allowed/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it("an input without fix_of runs as sent", () => {
    expect(draftStore().resolve("x", { a: 1 })).toEqual({ input: { a: 1 } });
  });
});

describe("7D.5-D: synonyms with one meaning are read, not refused", () => {
  it("valign center and a gradient centre given as [x,y]", () => {
    const r = LayerDoc.safeParse({
      width: 1080,
      height: 1350,
      layers: [
        { id: "bg", kind: "gradient", x: 0, y: 0, w: 1080, h: 1350, gradient: { type: "radial", at: [50, 44], stops: [{ color: "#fff", at: 0 }, { color: "#000", at: 100 }] } },
        { id: "t", kind: "text", x: 80, y: 700, w: 920, h: 160, text: "420 ₪", lang: "he", family: "Heebo", size: 96, valign: "center" },
      ],
    });
    expect(r.success).toBe(true);
    const l = r.data!.layers as { kind: string; valign?: string; gradient?: { at: { x: number; y: number } } }[];
    expect(l[0].gradient!.at).toEqual({ x: 50, y: 44 });
    expect(l[1].valign).toBe("middle");
  });
});

describe("7D.5-D: a picture already shown is not sent again", () => {
  it("the owner's photo: sent with the request, then marked by use_photo and assess_photo, goes in once", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "see-dedupe-"));
    const { ENV } = await import("./env");
    ENV.dataDir = tmp;
    const A = await import("./modules/visual/assets");
    const { resolveSeen, seeAsset } = await import("./modules/visual/see");
    const photo = Buffer.from(await png(ad(""), 1080, 1350, "jpeg"), "base64");
    const a = await A.putAsset("ws_d", photo, { origin: "upload", parents: [] });
    const mem = pictureMemory();
    mem.learn([{ role: "user", content: [img(photo.toString("base64")), { type: "text", text: "make an ad" }] }]);
    const used = await resolveSeen("ws_d", `Asset ${a.id}${seeAsset(a.id)}`);
    expect(used.images).toHaveLength(1); // resolveSeen still makes it (downscaled, so other bytes than the request's)
    const r = mem.filter(used.images, used.keys);
    expect(r.repeated).toBe(1);
    expect(r.send).toHaveLength(0);
  });
  it("a render with one changed word is another file and is sent; the same render twice is sent once", () => {
    const mem = pictureMemory();
    const k1 = pictureKey(Buffer.from("render v1")), k2 = pictureKey(Buffer.from("render v2"));
    expect(mem.filter([1], [k1]).send).toHaveLength(1);
    expect(mem.filter([2], [k2]).send).toHaveLength(1);
    expect(mem.filter([3], [k1]).repeated).toBe(1);
  });
  it("why not by look: a 28 px word change moves a small thumbnail less than a JPEG re-encode", async () => {
    const thumb = async (b64: string) => sharp(Buffer.from(b64, "base64")).greyscale().resize(64, 64, { fit: "fill" }).raw().toBuffer();
    const maxDiff = (x: Buffer, y: Buffer) => x.reduce((m, v, i) => Math.max(m, Math.abs(v - y[i])), 0);
    const word = maxDiff(await thumb(await png(ad("שבת שלום").replace('font-size="96"', 'font-size="28"'))), await thumb(await png(ad("שבת שקט").replace('font-size="96"', 'font-size="28"'))));
    const reencode = maxDiff(await thumb(await png(ad("420 ₪"))), await thumb(await png(ad("420 ₪"), 1080, 1350, "jpeg")));
    expect(word).toBeLessThan(reencode);
  });
});
