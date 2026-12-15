import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "see-test-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const sharp = (await import("sharp")).default;
const A = await import("./modules/visual/assets");
const S = await import("./modules/visual/see");
const VL = await import("./modules/design/visualLanguage");

const pic = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 40, b: 40 } } }).png().toBuffer();

describe("the designer sees pictures (7D.4 diagnosis)", () => {
  it("turns marks into image blocks, this business only, at most two, downscaled", async () => {
    const a = await A.putAsset("ws_1", await pic(3000, 2000), { origin: "upload", parents: [] });
    const b = await A.putAsset("ws_1", await pic(400, 400), { origin: "upload", parents: [] });
    const c = await A.putAsset("ws_1", await pic(401, 400), { origin: "upload", parents: [] });
    const r = await S.resolveSeen("ws_1", `Rendered.${S.seeAsset(a.id)}${S.seeAsset(b.id)}${S.seeAsset(c.id)}`);
    expect(r.text).toBe("Rendered.");
    expect(r.images).toHaveLength(2);
    const meta = await sharp(Buffer.from(r.images[0].source.data, "base64")).metadata();
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(S.SEE_PX);
    const other = await S.resolveSeen("ws_2", `x${S.seeAsset(a.id)}`);
    expect(other.images).toHaveLength(0);
    expect(other.text).toBe("x");
  });
  it("text without marks is untouched; SEE_DISABLED drops the pictures, not the text", async () => {
    expect(await S.resolveSeen("ws_1", "plain")).toEqual({ text: "plain", images: [], keys: [] });
    const a = await A.putAsset("ws_1", await pic(402, 400), { origin: "upload", parents: [] });
    process.env.SEE_DISABLED = "1";
    const r = await S.resolveSeen("ws_1", `t${S.seeAsset(a.id)}`);
    delete process.env.SEE_DISABLED;
    expect(r).toEqual({ text: "t", images: [], keys: [] });
  });
});

describe("a designer's own palette is a proposal until the owner agrees", () => {
  it("marks it and reads it as suggestions", () => {
    VL.updateVisualLanguage("ws_p", { colorRules: "warm cream background #F6EEE3" }, `${VL.PROPOSAL} first piece`);
    expect(VL.visualLanguageText("ws_p")).toMatch(/PROPOSAL by the designer/);
    VL.updateVisualLanguage("ws_p", { colorRules: "deep green and brass" }, "the owner said yes");
    expect(VL.visualLanguageText("ws_p")).not.toMatch(/PROPOSAL/);
  });
});
