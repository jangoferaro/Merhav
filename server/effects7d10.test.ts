/**
 * 7D.10: effects meant for a layer's drawing land on the drawing's own pixels, for every kind of layer.
 * The check is on the rendered picture, not on the layer document: each case is drawn once without the effect and
 * once with it, on a flat background; every pixel the layer itself does not touch must come out the same.
 * Before the fix a vector cup with grain painted a translucent rectangle (the 7D.9 Harsit fix).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fx10-test-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const sharp = (await import("sharp")).default;
const A = await import("./modules/visual/assets");
const L = await import("./modules/visual/layers");

const WS = "ws_fx";
const W = 240;
const H = 240;
const BG = "#808080";
type Px = { data: Buffer; w: number; h: number };

async function draw(layers: unknown[]): Promise<Px & { notes: string[] }> {
  const r = await L.compose(WS, { width: W, height: H, background: BG, layers });
  const a = A.getAsset(WS, r.asset.id)!;
  const { data, info } = await sharp(a.data).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height, notes: r.notes };
}
const differs = (a: Px, b: Px, i: number, tol = 6) => Math.abs(a.data[i * 3] - b.data[i * 3]) > tol || Math.abs(a.data[i * 3 + 1] - b.data[i * 3 + 1]) > tol || Math.abs(a.data[i * 3 + 2] - b.data[i * 3 + 2]) > tol;

/** The layer's own pixels: where it changes the empty background, grown by `grow` px for anti-aliased edges. */
function own(empty: Px, plain: Px, grow = 2): Uint8Array {
  const m = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (differs(empty, plain, i, 2)) m[i] = 1;
  const g = new Uint8Array(m);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (m[y * W + x])
        for (let dy = -grow; dy <= grow; dy++)
          for (let dx = -grow; dx <= grow; dx++) {
            const X = x + dx;
            const Y = y + dy;
            if (X >= 0 && Y >= 0 && X < W && Y < H) g[Y * W + X] = 1;
          }
  return g;
}

/** Pixels the effect changed outside / inside the layer's own pixels. */
async function measure(plainLayer: Record<string, unknown>, fx: unknown[]) {
  const empty = await draw([{ kind: "shape", id: "nothing", shape: "rect", x: 0, y: 0, w: 1, h: 1, opacity: 0, fill: "#000" }]);
  const plain = await draw([plainLayer]);
  const withFx = await draw([{ ...plainLayer, effects: fx }]);
  const mine = own(empty, plain);
  let outside = 0;
  let inside = 0;
  let mineCount = 0;
  for (let i = 0; i < W * H; i++) {
    if (mine[i]) mineCount++;
    if (differs(plain, withFx, i)) mine[i] ? inside++ : outside++;
  }
  return { outside, inside, mineCount, notes: withFx.notes };
}

const BOX = { x: 40, y: 40, w: 160, h: 160 };
const KINDS: Record<string, Record<string, unknown>> = {
  vector_outline: { kind: "vector", id: "cup", ...BOX, viewBox: [0, 0, 100, 100], paths: [{ d: "M20 20 L30 85 L70 85 L80 20", stroke: "#202020", strokeWidth: 4 }] },
  vector_filled: { kind: "vector", id: "leaf", ...BOX, viewBox: [0, 0, 100, 100], paths: [{ d: "M50 10 C80 30 80 70 50 90 C20 70 20 30 50 10 Z", fill: "#2a6" }] },
  shape_path: { kind: "shape", id: "arrow", shape: "path", ...BOX, d: "M10 150 C60 20 100 20 150 60", stroke: { color: "#111", width: 5, cap: "round" } },
  shape_line: { kind: "shape", id: "rule", shape: "line", ...BOX, stroke: { color: "#b07030", width: 6, cap: "butt" } },
  rect_outline: { kind: "shape", id: "frame", shape: "rect", ...BOX, radius: 12, stroke: { color: "#111", width: 6, cap: "butt" } },
  ellipse_outline: { kind: "shape", id: "ring", shape: "ellipse", ...BOX, stroke: { color: "#111", width: 6, cap: "butt" } },
  gradient_fade: { kind: "gradient", id: "fade", ...BOX, gradient: { type: "linear", angle: 0, stops: [{ color: "rgba(0,0,0,0.9)", at: 0 }, { color: "rgba(0,0,0,0)", at: 60 }] } },
  text: { kind: "text", id: "word", ...BOX, text: "קפה", lang: "he", family: "Heebo", size: 70, weight: 800, fill: "#101010", fit: "none" },
  rect_filled: { kind: "shape", id: "card", shape: "rect", ...BOX, radius: 20, fill: "#c33" },
};
const FX: Record<string, unknown> = {
  grain: { type: "grain", amount: 0.6, scale: 1, seed: 3 },
  paper: { type: "paper", amount: 0.8, scale: 1, seed: 5 },
  halftone: { type: "print", style: "halftone", amount: 0.8, size: 6 },
  directional_light: { type: "directional_light", angle: 120, color: "#ffffff", intensity: 0.9, blend: "screen" },
  light_bounce: { type: "light_bounce", color: "#ff0000", intensity: 0.9, size: 60 },
  metallic: { type: "metallic", tone: "gold", angle: 160 },
};

describe("7D.10 overlay effects stay on the layer's own pixels (rendered, every kind)", () => {
  for (const [kind, layer] of Object.entries(KINDS))
    for (const [name, fx] of Object.entries(FX))
      it(`${kind} + ${name}`, async () => {
        const m = await measure(layer, [fx]);
        // nothing painted outside what the layer itself draws
        expect(m.outside, `${kind}+${name}: ${m.outside} px painted outside the drawing (its own ${m.mineCount} px)`).toBeLessThanOrEqual(Math.max(8, m.mineCount * 0.01));
        // and the effect is really there (not silently dropped)
        expect(m.inside, `${kind}+${name}: the effect changed nothing`).toBeGreaterThan(0);
      }, 30_000);
});

describe("7D.10 the same under transforms, masks, blend and nesting", () => {
  const cup = KINDS.vector_outline;
  const grain = [FX.grain];
  const cases: Record<string, Record<string, unknown>> = {
    rotate: { ...cup, rotate: 17 },
    scale: { ...cup, scale: 0.7 },
    opacity: { ...cup, opacity: 0.6 },
    mask: { ...cup, mask: { shape: "ellipse" } },
    blend: { ...cup, blend: "multiply", paths: [{ d: "M20 20 L30 85 L70 85 L80 20", stroke: "#e0c090", strokeWidth: 6 }] },
    crop_fit: { ...cup, preserve: "slice" },
  };
  for (const [name, layer] of Object.entries(cases))
    it(`vector + grain, ${name}`, async () => {
      const m = await measure(layer, grain);
      expect(m.outside, `${name}: ${m.outside} px outside`).toBeLessThanOrEqual(Math.max(8, m.mineCount * 0.01));
      expect(m.inside).toBeGreaterThan(0);
    }, 30_000);

  it("group with grain: each child gets it, cut to its own drawing (nested two deep)", async () => {
    const inner = { kind: "group", id: "g2", x: 0, y: 0, w: 240, h: 240, children: [{ ...KINDS.shape_path, id: "arr2" }] };
    const g = { kind: "group", id: "g1", x: 0, y: 0, w: 240, h: 240, children: [{ ...cup }, inner] };
    const m = await measure(g, grain);
    expect(m.outside).toBeLessThanOrEqual(Math.max(8, m.mineCount * 0.01));
    expect(m.inside).toBeGreaterThan(0);
  }, 30_000);
});

describe("7D.10 shadows and reflections follow the drawing, not its box", () => {
  it("cast shadow of a thin outline is a thin shadow, not a dark box", async () => {
    const m = await measure(KINDS.vector_outline, [{ type: "cast_shadow", angle: 30, length: 0.8, opacity: 0.9, blur: 0, color: "#000" }]);
    // a box shadow would darken about 0.8 × 160 × 160 ≈ 20,000 px; the cup's own lines are far fewer
    expect(m.outside + m.inside).toBeGreaterThan(0);
    expect(m.outside + m.inside).toBeLessThan(BOX.w * BOX.h * 0.25);
  }, 30_000);
  it("cast shadow of text is the letters' shadow", async () => {
    const m = await measure(KINDS.text, [{ type: "cast_shadow", angle: 30, length: 0.8, opacity: 0.9, blur: 0, color: "#000" }]);
    expect(m.outside + m.inside).toBeGreaterThan(0);
    expect(m.outside + m.inside).toBeLessThan(BOX.w * BOX.h * 0.3);
  }, 30_000);
  it("reflection now draws for a drawing (before: silently nothing)", async () => {
    const leaf = { ...KINDS.vector_filled, y: 10, h: 120 };
    const m = await measure(leaf, [{ type: "reflection", opacity: 0.8, height: 60, gap: 0, blur: 0 }]);
    expect(m.outside).toBeGreaterThan(200);
  }, 30_000);
  it("an effect that cannot draw on a kind is said, not silent", async () => {
    const t = { ...KINDS.text, path: { d: "M10 120 C60 40 120 40 150 120", startOffset: 0, side: "left" } };
    const r = await measure(t, [FX.grain]);
    expect(r.notes.join(" ")).toMatch(/word: grain not drawn/);
  }, 30_000);
});

describe("7D.10 a fix that moves or resizes a layer really moves it (rendered)", () => {
  it("revise with {box} on a layer the engine holds as x,y,w,h lands at the new box", async () => {
    // what the engine keeps after the first compose: expanded x,y,w,h (the 7D.9 fix wrote box over it)
    const kept = L.LayerDoc.parse({ width: W, height: H, background: "#ffffff", layers: [{ kind: "shape", id: "band", shape: "rect", box: [0, 160, 240, 80], fill: "#000000" }] });
    const { doc } = L.applyChanges(kept as unknown as Record<string, unknown>, [{ set: { id: "band", box: [0, 100, 240, 140] } }]);
    const r = await L.compose(WS, doc);
    const band = r.probe.layers.find((l) => l.id === "band")!;
    expect(band.box.y0).toBe(100);
    expect(band.box.y1).toBe(240);
    const { data, info } = await sharp(A.getAsset(WS, r.asset.id)!.data).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    // the first dark row in the middle column is where the band starts
    let first = -1;
    for (let y = 0; y < info.height; y++) if (data[(y * info.width + 120) * 3] < 60) { first = y; break; }
    expect(first).toBe(100);
  }, 30_000);
  it("x/y written together with a box: the box is the word that counts", () => {
    const p = L.LayerDoc.parse({ width: W, height: H, background: "#fff", layers: [{ kind: "shape", id: "a", shape: "rect", x: 5, y: 5, w: 10, h: 10, box: [50, 60, 70, 80], fill: "#000" }] });
    const a = p.layers[0];
    expect([a.x, a.y, a.w, a.h]).toEqual([50, 60, 70, 80]);
  });
});

describe("7D.10 gradients draw what was meant (rendered)", () => {
  it("a radial glow that fades to nothing leaves no rectangle: its box edges are the background", async () => {
    const r = await draw([{ kind: "gradient", id: "lift", x: 20, y: 60, w: 200, h: 100, gradient: { type: "radial", stops: [{ color: "rgba(255,255,255,0.9)", at: 0 }, { color: "rgba(255,255,255,0)", at: 100 }] } }]);
    const bg = await draw([{ kind: "shape", id: "n", shape: "rect", x: 0, y: 0, w: 1, h: 1, opacity: 0, fill: "#000" }]);
    // just inside the box, at the middle of its top and bottom sides (a circle to the far corner still shows there)
    for (const [x, y] of [[120, 61], [120, 158], [21, 110], [218, 110]]) expect(differs(bg, r, y * W + x, 3), `edge ${x},${y}`).toBe(false);
    expect(differs(bg, r, 110 * W + 120)).toBe(true); // the glow is there
  }, 30_000);
  it("stops written as fractions (0, 0.32, 1) are read as percents, and said", async () => {
    const { repairAndParse } = await import("./modules/visual/docRepair");
    const rep = repairAndParse({ width: W, height: H, background: "#fff", layers: [{ kind: "gradient", id: "band", box: [0, 100, 240, 140], gradient: { type: "linear", angle: 180, stops: [{ color: "rgba(0,0,0,0)", at: 0 }, { color: "#000", at: 0.32 }, { color: "#000", at: 1 }] } }] }, L.LayerDoc);
    expect(rep.ok).toBe(true);
    expect(rep.notes.join(" ")).toMatch(/read as fractions → \[0,32,100\]/);
    const r = await draw((rep as { data: { layers: unknown[] } }).data.layers);
    // 10% into the band it is still fading (a hard edge at 1% would already be black)
    const y = 100 + 14;
    expect(r.data[(y * W + 120) * 3]).toBeGreaterThan(80);
  }, 30_000);
});
