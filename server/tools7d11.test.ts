/**
 * 7D.11: what the reduced production path lets the designer reach. Two faults found by walking it with a scripted
 * model: a paid method (an AI picture) ended the job with no ad at all, and an owner's monthly picture allowance
 * crashed every AI picture plan (the allowance file was read as an asset). No model, no money.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tools11-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const A = await import("./modules/visual/assets");
const S = await import("./modules/visual/spend");
const P = await import("./modules/design/pipeline");
const sharp = (await import("sharp")).default;

describe("7D.11 tools the designer can reach in the reduced path", () => {
  it("an owner's monthly allowance is not read as a picture (it crashed every AI picture plan)", async () => {
    const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#888" } }).png().toBuffer();
    await A.putAsset("w11", png, { origin: "upload", parents: [] });
    S.setAllowance("w11", 5, "owner");
    expect(() => A.listAssets("w11")).not.toThrow();
    expect(A.listAssets("w11")).toHaveLength(1);
  });
  it("the production step may name an AI picture or an AI edit, with the reasons a paid method needs", () => {
    const base = { decision: "choose", index: 0, name: "n", reason: "r", methods: ["ai_environment", "creative_typography"], method_reason: "m", subject: "s", rationale: "r", doc_json: "{}" };
    const ok = P.ProduceOut.safeParse({ ...base, paid_reason: "a quiet set", why_not_free: "a busy table", alternatives: [{ option: "crop", verdict: "loses the hands" }], prep: [{ id: "p1", tool: "ai_image", from: "$photo", args_json: "{}" }, { id: "p2", tool: "ai_edit", from: "$p1", args_json: "{}" }] });
    expect(ok.success).toBe(true);
    // An answer written before 7D.11 (no paid fields) still reads: the fields default to empty.
    const old = P.ProduceOut.parse({ ...base, prep: [] });
    expect(old.paid_reason).toBe("");
    expect(old.alternatives).toEqual([]);
  });
});
