import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

// SAM is tested with a fake ONNX runtime: the real model is checked by the benchmark script, not here.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sam-test-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const sharp = (await import("sharp")).default;
const A = await import("./modules/visual/assets");
const SAM = await import("./modules/visual/sam");
const C = await import("./modules/visual/cutout");

const WS = "ws_sam";
/** A busy photo (noise), so the plain-background path cannot cut it. */
const busy = async (w = 320, h = 240) => {
  const raw = Buffer.alloc(w * h * 3);
  let s = 7;
  for (let i = 0; i < raw.length; i++) raw[i] = (s = (s * 1103515245 + 12345) & 0x7fffffff) % 256;
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
};

class Tensor {
  constructor(public type: string, public data: Float32Array | BigInt64Array, public dims: number[]) {}
}
type Feeds = Record<string, Tensor>;
/** mask(x, y) in 0..1 space of the 256x256 low-res mask: true = object. */
function fakeRuntime(o: { mask: (x: number, y: number) => boolean; score?: number }) {
  const calls = { create: 0, enc: 0, dec: 0, feeds: [] as Feeds[] };
  const M = 256;
  const rt = {
    Tensor,
    InferenceSession: {
      async create(file: string) {
        calls.create++;
        const isEnc = file.includes("vision_encoder");
        return {
          async run(feeds: Feeds) {
            if (isEnc) {
              calls.enc++;
              return { "image_embeddings.0": new Tensor("float32", new Float32Array(1), [1]), "image_embeddings.1": new Tensor("float32", new Float32Array(1), [1]), "image_embeddings.2": new Tensor("float32", new Float32Array(1), [1]) };
            }
            calls.dec++;
            calls.feeds.push(feeds);
            const d = new Float32Array(3 * M * M);
            for (let k = 0; k < 3; k++) for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) d[k * M * M + y * M + x] = o.mask(x / M, y / M) ? 12 : -12;
            return { pred_masks: new Tensor("float32", d, [1, 1, 3, M, M]), iou_scores: new Tensor("float32", Float32Array.from([o.score ?? 0.95, 0.5, 0.4]), [1, 1, 3]) };
          },
          release: async () => {},
        };
      },
    },
  };
  return { rt, calls };
}
const box = { x: 20, y: 20, w: 60, h: 60 };
const inBox = (x: number, y: number) => x > 0.3 && x < 0.7 && y > 0.3 && y < 0.7;

afterEach(() => {
  SAM.releaseSam();
  delete process.env.SAM_DISABLED;
  delete process.env.SAM_IDLE_MS;
});

describe("the model's files", () => {
  const read = (file: string) => fs.readFileSync(path.join(import.meta.dirname, "..", file), "utf8");
  it("the image fetches exactly the files this code accepts, and goes on without them when it cannot", () => {
    const fetches = read("scripts/fetch-sam.mjs").replace(/(\d)_(?=\d)/g, "$1");
    expect(fetches).toContain(`const REVISION = "${SAM.SAM_MODEL.revision}"`);
    for (const [file, { bytes, sha256 }] of Object.entries(SAM.SAM_MODEL.files)) expect(fetches).toContain(`"${file}": { bytes: ${bytes}, sha256: "${sha256}" }`);
    const image = read("Dockerfile"), [, folder] = /node scripts\/fetch-sam\.mjs (\S+)\)/.exec(image)!;
    expect(image).toMatch(new RegExp(`SAM_MODEL_DIR=${folder}(?: \\\\)?\n`));
    expect(image).toMatch(/fetch-sam\.mjs \S+\) \\\n \|\| echo/);
    expect(read(".dockerignore")).toContain("\n!scripts/fetch-sam.mjs\n");
  });
});

describe("SAM cut-out (fake runtime)", () => {
  it("loads only when asked, reuses the photo's embedding for corrections, and can be released", async () => {
    const { rt, calls } = fakeRuntime({ mask: inBox });
    SAM.setSamRuntime(async () => rt as never, { filesOk: true });
    expect(SAM.samLoaded()).toBe(false);
    expect(calls.create).toBe(0);
    const a = await A.putAsset(WS, await busy(), { origin: "upload", parents: [] });
    const r = await SAM.samCutout(WS, a.id, { box });
    expect(r.status).toBe("ok");
    expect(calls.create).toBe(2);
    expect(SAM.samLoaded()).toBe(true);
    if (r.status !== "ok") return;
    expect(r.method).toBe("sam");
    expect(r.quality?.perf.cachedEmbedding).toBe(false);
    const r2 = await SAM.samCutout(WS, a.id, { box, points: [{ x: 50, y: 50, keep: true }, { x: 22, y: 22, keep: false }] });
    expect(calls.enc).toBe(1);
    expect(calls.create).toBe(2);
    if (r2.status === "ok" || r2.status === "rough") expect(r2.quality?.perf.cachedEmbedding).toBe(true);
    const f = calls.feeds.at(-1)!;
    expect(f.input_points.dims).toEqual([1, 1, 2, 2]);
    expect(Array.from(f.input_labels.data as BigInt64Array)).toEqual([1n, 0n]);
    SAM.releaseSam();
    expect(SAM.samLoaded()).toBe(false);
  });

  it("lets go of the model after it has been idle", async () => {
    process.env.SAM_IDLE_MS = "30";
    const { rt } = fakeRuntime({ mask: inBox });
    SAM.setSamRuntime(async () => rt as never, { filesOk: true });
    const a = await A.putAsset(WS, await busy(321), { origin: "upload", parents: [] });
    await SAM.samCutout(WS, a.id, { box });
    expect(SAM.samLoaded()).toBe(true);
    await new Promise((ok) => setTimeout(ok, 80));
    expect(SAM.samLoaded()).toBe(false);
  });

  it("reports a weak cut as rough, with the reason", async () => {
    const { rt } = fakeRuntime({ mask: inBox, score: 0.6 });
    SAM.setSamRuntime(async () => rt as never, { filesOk: true });
    const a = await A.putAsset(WS, await busy(322), { origin: "upload", parents: [] });
    const r = await SAM.samCutout(WS, a.id, { box });
    expect(r.status).toBe("rough");
    if (r.status !== "rough") return;
    expect(r.quality?.reasons.join(" ")).toMatch(/unsure/);
    expect(r.edges.reasons.join(" ")).toMatch(/unsure/);
  });

  it("says so when it took the background instead of the object", async () => {
    const { rt } = fakeRuntime({ mask: (x, y) => !inBox(x, y) });
    SAM.setSamRuntime(async () => rt as never, { filesOk: true });
    const a = await A.putAsset(WS, await busy(323), { origin: "upload", parents: [] });
    const r = await SAM.samCutout(WS, a.id, { box: { x: 0, y: 0, w: 100, h: 100 } });
    expect(r.status).toBe("rough");
    if (r.status !== "rough") return;
    expect(r.quality?.reasons.join(" ")).toMatch(/background, not the object/);
  });

  it("fills small speckles inside the object, keeps a large opening", async () => {
    const speck = (x: number, y: number) => Math.abs(x - 0.5) < 0.006 && Math.abs(y - 0.5) < 0.006;
    const { rt } = fakeRuntime({ mask: (x, y) => inBox(x, y) && !speck(x, y) });
    SAM.setSamRuntime(async () => rt as never, { filesOk: true });
    const a = await A.putAsset(WS, await busy(324), { origin: "upload", parents: [] });
    const r = await SAM.samCutout(WS, a.id, { box });
    if (r.status !== "ok" && r.status !== "rough") throw new Error(r.status);
    expect(r.quality?.holesFilled).toBeGreaterThan(0);
    const m = new Uint8Array(100 * 100);
    for (let y = 0; y < 100; y++) for (let x = 0; x < 100; x++) m[y * 100 + x] = x > 10 && x < 90 && y > 10 && y < 90 && !(x > 30 && x < 70 && y > 30 && y < 70) && !(x === 20 && y === 20) ? 255 : 0;
    expect(SAM.fillHoles(m, 100, 100)).toBe(1);
    expect(m[20 * 100 + 20]).toBe(255);
    expect(m[50 * 100 + 50]).toBe(0);
  });

  it("without the runtime or files it waits for install, and the cut-out falls back to the previous path", async () => {
    SAM.setSamRuntime(async () => null);
    const a = await A.putAsset(WS, await busy(325), { origin: "upload", parents: [] });
    const r = await SAM.samCutout(WS, a.id, { box });
    expect(r.status).toBe("awaiting_install");
    const { rt } = fakeRuntime({ mask: inBox });
    SAM.setSamRuntime(async () => rt as never);
    process.env.SAM_MODEL_DIR = path.join(tmp, "no-model-here");
    expect((await SAM.samCutout(WS, a.id, { box })).status).toBe("awaiting_install");
    delete process.env.SAM_MODEL_DIR;
    const c = await C.cutout(WS, a.id, { box });
    expect(c.status).not.toBe("ok");
  });

  it("SAM_DISABLED=1 switches it off without touching anything else", async () => {
    const { rt, calls } = fakeRuntime({ mask: inBox });
    SAM.setSamRuntime(async () => rt as never, { filesOk: true });
    process.env.SAM_DISABLED = "1";
    const a = await A.putAsset(WS, await busy(326), { origin: "upload", parents: [] });
    const c = await C.cutout(WS, a.id, { box });
    expect(calls.create).toBe(0);
    expect(c.status === "ok" && c.method === "sam").toBe(false);
    delete process.env.SAM_DISABLED;
    const d = await C.cutout(WS, a.id, { box });
    expect(d.status === "ok" && d.method === "sam").toBe(true);
  });

  it("refuses a box that is not in percent", async () => {
    const { rt } = fakeRuntime({ mask: inBox });
    SAM.setSamRuntime(async () => rt as never, { filesOk: true });
    const a = await A.putAsset(WS, await busy(327), { origin: "upload", parents: [] });
    expect((await SAM.samCutout(WS, a.id, { box: { x: 0, y: 0, w: 900, h: 700 } })).status).toBe("failed");
  });
});
