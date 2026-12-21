/** 7D.5 part 9: product preservation with the same transforms replayed, light/colour vs structure, and the chain back to the photograph. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "preserve-test-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const sharp = (await import("sharp")).default;
const A = await import("./modules/visual/assets");
const O = await import("./modules/visual/ops");
const L = await import("./modules/visual/layers");
const C = await import("./modules/visual/cutout");
const P = await import("./modules/visual/preserve");

const WS = "ws_p";
/** A product shot on a plain studio background: a bottle with a label and lettering. */
const studio = () =>
  sharp({ create: { width: 300, height: 400, channels: 3, background: { r: 244, g: 242, b: 238 } } })
    .composite([{ input: Buffer.from(`<svg width="300" height="400"><rect x="100" y="60" width="100" height="280" rx="24" fill="#2a5d8f"/><rect x="115" y="160" width="70" height="80" fill="#f5d142"/><text x="150" y="210" font-size="22" text-anchor="middle" fill="#222">ABC</text></svg>`) }])
    .png()
    .toBuffer();
const plain = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 60, g: 70, b: 80 } } }).png().toBuffer();

let cutId = "", photoId = "", bgId = "";
const setup = async () => {
  if (cutId) return;
  photoId = (await A.putAsset(WS, await studio(), { origin: "upload", parents: [] })).id;
  const cut = await C.keyCutout(WS, photoId);
  if (cut.status !== "ok") throw new Error("cut-out failed");
  cutId = cut.asset.id;
  bgId = (await A.putAsset(WS, await plain(600, 600), { origin: "upload", parents: [] })).id;
};
const doc = (product: Record<string, unknown>, extra: unknown[] = []) => ({
  width: 600, height: 600,
  layers: [{ id: "bg", kind: "image", assetId: bgId, w: 600, h: 600 }, { id: "product", kind: "image", assetId: cutId, fit: "contain", x: 200, y: 100, w: 200, h: 400, protected: true, ...product }, ...extra],
});

describe("product preservation: the same transforms replayed", () => {
  it("a turned and scaled product is checked (not cannot_verify) and found unchanged", async () => {
    await setup();
    const r = await L.compose(WS, doc({ rotate: 12, scale: 0.9 }));
    const p = r.preserved[0];
    expect(p.method).toBe("replayed");
    expect(p.verdict, JSON.stringify(p)).not.toBe("cannot_verify");
    expect(["unchanged", "minor"]).toContain(p.verdict);
    expect(r.problems.join(" ")).not.toMatch(/protected product changed/);
  }, 60_000);

  it("cover crop and a flip inside a turned group are replayed too", async () => {
    await setup();
    const r = await L.compose(WS, { width: 600, height: 600, layers: [{ id: "bg", kind: "image", assetId: bgId, w: 600, h: 600 }, { id: "g", kind: "group", x: 100, y: 50, w: 400, h: 500, rotate: -8, children: [{ id: "product", kind: "image", assetId: cutId, fit: "cover", flip: "x", x: 100, y: 50, w: 200, h: 300, protected: true }] }] });
    const p = r.preserved[0];
    expect(p.method).toBe("replayed");
    expect(["unchanged", "minor"], JSON.stringify(p)).toContain(p.verdict);
  }, 60_000);

  it("text laid over a turned product: the product itself is intact, the undeclared cover is refused", async () => {
    await setup();
    const r = await L.compose(WS, doc({ rotate: 12 }, [{ id: "t", kind: "text", lang: "it", text: "SALDI", family: "Inter", weight: 900, size: 90, x: 150, y: 230, w: 300, h: 120, fill: "#ff2d55" }]));
    const p = r.preserved[0];
    expect(["unchanged", "minor"], JSON.stringify(p)).toContain(p.verdict);
    expect(p.cover?.kind).toBe("undeclared");
    expect(p.cover?.by).toContain("t");
    expect(r.problems.join(" ")).toMatch(/protected product covered without a declared reason/);
  }, 60_000);

  it("a colour wash over the product is light/colour, not structure (its edges stay where they were)", async () => {
    await setup();
    const r = await L.compose(WS, doc({}, [{ id: "wash", kind: "shape", shape: "rect", x: 0, y: 0, w: 600, h: 600, fill: "#ff6a00", opacity: 0.45 }]));
    const p = r.preserved[0];
    expect(p.verdict, JSON.stringify(p)).toBe("changed");
    expect(p.change).toBe("light_colour");
    expect(p.edgeMatch).toBeGreaterThanOrEqual(0.85);
  }, 60_000);
});

describe("product preservation: the chain back to the photograph", () => {
  it("a cut-out alone is the photograph", async () => {
    await setup();
    const s = await P.traceSource(WS, cutId);
    expect(s.chain.map((c) => c.op)).toEqual(["cutout"]);
    expect(s.verdict, JSON.stringify(s)).toBe("as_photographed");
  });
  it("declared light/colour steps are allowed; the drawing is still the photograph's", async () => {
    await setup();
    const out = await O.runRecipe(WS, cutId, [{ op: "brightness", params: { amount: 1.15 } }, { op: "saturation", params: { amount: 1.3 } }, { op: "temperature", params: { amount: 0.3 } }]);
    const s = await P.traceSource(WS, out.at(-1)!.id);
    expect(s.chain.map((c) => `${c.op}:${c.kind}`)).toEqual(["cutout:geometry", "brightness:light_colour", "saturation:light_colour", "temperature:light_colour"]);
    expect(s.verdict, JSON.stringify(s)).toBe("light_colour_allowed");
  });
  it("a strong blur in the chain is structural", async () => {
    await setup();
    const out = await O.runRecipe(WS, cutId, [{ op: "blur", params: { sigma: 6 } }]);
    const s = await P.traceSource(WS, out.at(-1)!.id);
    expect(s.verdict, JSON.stringify(s)).toBe("structural");
  });
  it("a recolour that no step declares is named, and so is a redraw", async () => {
    await setup();
    const cut = A.getAsset(WS, cutId)!;
    // A picture that claims to be only a crop of the cut-out, but was recoloured / drawn on.
    const recoloured = await sharp(cut.data).modulate({ hue: 90 }).png().toBuffer();
    const fake1 = await A.putAsset(WS, recoloured, { origin: "processed", parents: [cutId], op: { name: "crop", params: { x: 0, y: 0, w: cut.meta.width, h: cut.meta.height } } });
    const s1 = await P.traceSource(WS, fake1.id);
    expect(s1.verdict, JSON.stringify(s1)).toBe("light_colour_undeclared");
    const drawn = await sharp(cut.data).composite([{ input: Buffer.from(`<svg width="${cut.meta.width}" height="${cut.meta.height}"><text x="10" y="120" font-size="40" font-weight="900" fill="#e01">SALE</text><rect x="20" y="200" width="60" height="20" fill="#0c0"/></svg>`) }]).png().toBuffer();
    const fake2 = await A.putAsset(WS, drawn, { origin: "processed", parents: [cutId], op: { name: "crop", params: { x: 0, y: 0, w: cut.meta.width, h: cut.meta.height } } });
    const s2 = await P.traceSource(WS, fake2.id);
    expect(s2.verdict, JSON.stringify(s2)).toBe("structural");
  });
  it("an AI step or a picture with no photograph behind it stays cannot_verify", async () => {
    await setup();
    const cut = A.getAsset(WS, cutId)!;
    const ai = await A.putAsset(WS, await sharp(cut.data).modulate({ brightness: 1.05 }).png().toBuffer(), { origin: "edit_ai", parents: [cutId], provider: { name: "mock", model: "m" }, op: { name: "ai_edit", params: {} } });
    expect((await P.traceSource(WS, ai.id)).verdict).toBe("cannot_verify");
    const gen = await A.putAsset(WS, await plain(64, 64), { origin: "generated", parents: [], provider: { name: "mock", model: "m" }, op: { name: "generate", params: {} } });
    const g = await P.traceSource(WS, gen.id);
    expect(g.verdict).toBe("cannot_verify");
    expect(g.note).toMatch(/no photograph/);
  });
  it("the check reaches the critic as one line per product", async () => {
    await setup();
    const r = await L.compose(WS, doc({ rotate: 5 }));
    P.rememberPreservation(WS, "m1", r.preserved);
    const t = P.preservationFor(WS, "m1")!;
    expect(t).toMatch(/^- product: (unchanged|minor)/);
    expect(t).toMatch(/same transforms replayed/);
    expect(t).toMatch(/from the photograph: as photographed \(cutout\)/);
  }, 60_000);
});
