/**
 * Studio close-out, failure 4: a see-through shade the designer DECLARED over the protected product (intent.covers,
 * with why) was still reported as "protected product changed (light/colour)" although the product itself was
 * untouched. The product's own pixels, undeclared washes and real changes must still block.
 *
 Evidence: he r-2f2af82c [20] (layered asset ab77044796bb3914d46fce10: covers declared, cover owner_review, still
 * "changed · light/colour 12.4%"), it r-2eef12c1 [20]. The evidence tests copy that run's data to a temp dir and are
 * skipped when the archive is not on this machine (no owner photos are committed).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "closeout-preserve-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("../env");
ENV.dataDir = tmp;
const sharp = (await import("sharp")).default;
const A = await import("../modules/visual/assets");
const L = await import("../modules/visual/layers");
const C = await import("../modules/visual/cutout");

const WS = "ws_close4";
const studio = () =>
  sharp({ create: { width: 300, height: 400, channels: 3, background: { r: 244, g: 242, b: 238 } } })
    .composite([{ input: Buffer.from(`<svg width="300" height="400"><rect x="100" y="60" width="100" height="280" rx="24" fill="#2a5d8f"/><rect x="115" y="160" width="70" height="80" fill="#f5d142"/><text x="150" y="210" font-size="22" text-anchor="middle" fill="#222">ABC</text></svg>`) }])
    .png()
    .toBuffer();
let cutId = "", bgId = "";
const setup = async () => {
  if (cutId) return;
  const photo = (await A.putAsset(WS, await studio(), { origin: "upload", parents: [] })).id;
  const cut = await C.keyCutout(WS, photo);
  if (cut.status !== "ok") throw new Error("cut-out failed");
  cutId = cut.asset.id;
  bgId = (await A.putAsset(WS, await sharp({ create: { width: 600, height: 600, channels: 3, background: { r: 60, g: 70, b: 80 } } }).png().toBuffer(), { origin: "upload", parents: [] })).id;
};
/** A shade over the upper part of the product, darkest at the top (as topshade in the evidence). */
const shade = (id = "shade", y = 80, h = 260) => ({ id, kind: "gradient", x: 150, y, w: 300, h, gradient: { type: "linear", angle: 180, stops: [{ color: "rgba(18,24,38,0.8)", at: 0 }, { color: "rgba(18,24,38,0.5)", at: 50 }, { color: "rgba(18,24,38,0)", at: 100 }] } });
const doc = (extra: unknown[], covers: unknown[] = []) => ({
  width: 600, height: 600,
  layers: [{ id: "bg", kind: "image", assetId: bgId, w: 600, h: 600 }, { id: "product", kind: "image", assetId: cutId, fit: "contain", x: 200, y: 100, w: 200, h: 400, protected: true }, ...extra],
  intent: { covers },
});
const why = { product: "product", why: "a dark shade at the top so the headline reads; the label stays clear" };

describe("failure 4: declared see-through shade over an untouched product", () => {
  it("declared shade: the product is not reported changed; the shade is reported as a declared cover the owner sees", async () => {
    await setup();
    const r = await L.compose(WS, doc([shade()], [{ layer: "shade", ...why }]));
    const p = r.preserved[0];
    expect(p.verdict, JSON.stringify({ ...p, worst: 0 })).not.toBe("changed");
    expect(r.problems.join(" ")).not.toMatch(/protected product changed/);
    expect(["declared", "owner_review"]).toContain(p.cover?.kind);
    expect(p.cover?.note).toMatch(/see-through/);
    expect(p.finalChangedPct).toBeGreaterThan(0); // the tint as shown is still measured and kept in the report
  }, 90_000);

  it("the same shade NOT declared still blocks (light/colour)", async () => {
    await setup();
    const r = await L.compose(WS, doc([shade()]));
    expect(r.preserved[0].verdict).toBe("changed");
    expect(r.preserved[0].change).toBe("light_colour");
    expect(r.problems.join(" ")).toMatch(/protected product changed \(light\/colour/);
  }, 90_000);

  it("one shade declared, another tint over the product not declared: still blocks", async () => {
    await setup();
    const tint = { id: "tint", kind: "shape", shape: "rect", x: 200, y: 330, w: 200, h: 170, fill: "#ff6a00", opacity: 0.4 };
    const r = await L.compose(WS, doc([shade(), tint], [{ layer: "shade", ...why }]));
    expect(r.preserved[0].verdict, JSON.stringify({ ...r.preserved[0], worst: 0 })).toBe("changed");
    expect(r.problems.join(" ")).toMatch(/protected product changed/);
  }, 90_000);
});

/** Real pictures from the final test whose covers were declared: he r-2f2af82c [20], it r-2eef12c1 [20]. */
const CASES = [
  { market: "he", run: "r-2f2af82c", step: 20, asset: "ab77044796bb3914d46fce10", cover: "owner_review" },
  { market: "it", run: "r-2eef12c1", step: 20, asset: "29e5432e29cebcdec66ec51a", cover: "declared" },
];
for (const k of CASES) {
  const src = `/home/user/studio-final-archive/evidence/${k.market}/runs/${k.run}/data`;
  describe.skipIf(!fs.existsSync(src))(`failure 4 on the real evidence (${k.market} ${k.run} [${k.step}])`, () => {
    const load = () => {
      const ws = fs.readdirSync(path.join(src, "visual"))[0];
      // Each run's pictures into this test's data dir under their own workspace (copied once; the archive is read-only).
      if (!fs.existsSync(path.join(tmp, "visual", ws, `${k.asset}.json`))) fs.cpSync(src, tmp, { recursive: true });
      return { ws, doc: JSON.parse(fs.readFileSync(path.join(tmp, "visual", ws, `${k.asset}.json`), "utf8")).op.params };
    };
    it("as delivered (covers declared): no light/colour block; the cover is reported", async () => {
      const { ws, doc } = load();
      const r = await L.compose(ws, doc);
      const p = r.preserved[0];
      expect(p.verdict, JSON.stringify({ ...p, worst: 0 })).not.toBe("changed");
      expect(r.problems.join(" ")).not.toMatch(/protected product changed/);
      expect(p.cover?.kind).toBe(k.cover);
    }, 120_000);
    it("the same picture with the covers not declared (as first rendered): still blocked", async () => {
      const { ws, doc } = load();
      doc.intent = { ...doc.intent, covers: [] };
      const r = await L.compose(ws, doc);
      expect(r.preserved[0].verdict).toBe("changed");
      expect(r.problems.join(" ")).toMatch(/protected product changed \(light\/colour/);
    }, 120_000);
  });
}
