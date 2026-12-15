/**
 * 7D.4: the visual engine reached through the agents' real tool wiring (no model): the designer composes
 * layers into a measured draft piece, declared choices are read as choices, the creative lead can only
 * plan pictures, and nothing paid runs without an approved request.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("../../../llm", async (orig) => {
  const real = (await orig()) as object;
  return { ...real, generateStructured: vi.fn(async () => { throw new Error("no model in this test"); }) };
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vtools-"));
process.env.DATA_DIR = tmp;
const { db, openDb, setDb } = await import("../../../db");
const { ENV } = await import("../../../env");
ENV.dataDir = tmp;
const { buildTools } = await import("../../tools");
const { techCheck } = await import("../techCheck");
const sharp = (await import("sharp")).default;
const A = await import("../../visual/assets");

(ENV as { market?: unknown }).market = null;
beforeAll(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES ('box','עקום','he','pro',0,?)").run(JSON.stringify({ services: [{ name: "קופסה 5 ק״ג", price: "49 ₪" }] }));
});

const run = async (tools: { name: string; run: (i: never) => Promise<string> }[], name: string, input: unknown) => tools.find((t) => t.name === name)!.run(input as never);

describe("visual tools through the agents' wiring", () => {
  it("gives the designer the whole engine and the creative lead only planning", () => {
    const designer = buildTools("box", ["knowledge", "studio", "design"], "designer").map((t) => t.name);
    for (const n of ["visual_catalog", "use_photo", "process_image", "cut_out", "compose_layers", "plan_ai_image", "make_ai_image", "edit_ai_image", "animation_handoff"]) expect(designer).toContain(n);
    const creative = buildTools("box", ["knowledge", "studio"], "creative").map((t) => t.name);
    expect(creative).toContain("plan_ai_image");
    expect(creative).not.toContain("compose_layers");
    expect(creative).not.toContain("make_ai_image");
  });

  it("composes a free layout (one word, no button) into a measured draft; a declared choice is not a fault", async () => {
    const tools = buildTools("box", ["knowledge", "studio", "design"], "designer") as never;
    const bg = await A.putAsset("box", await sharp({ create: { width: 1080, height: 1350, channels: 3, background: { r: 60, g: 90, b: 40 } } }).png().toBuffer(), { origin: "upload", parents: [] });
    const out = await run(tools, "compose_layers", {
      format: "portrait",
      subject: "box word",
      request: "פוסט לקופסה",
      rationale: "one word, the price small; the action is in the caption",
      doc: {
        background: "#222",
        intent: { oneWord: true, noCta: true, breaksFrame: ["word"] },
        caption: "להזמנה בהודעה",
        layers: [
          { id: "bg", kind: "image", assetId: bg.id, w: 1080, h: 1350 },
          { id: "word", kind: "text", lang: "he", text: "עקום", family: "Heebo Var", weight: 900, size: 520, x: -120, y: 380, w: 1400, h: 600, fill: "#f4e9d8" },
          { id: "price", kind: "text", lang: "he", text: "קופסה 5 ק״ג ב-₪49, משלוח כלול", family: "Heebo Var", weight: 500, size: 36, x: 80, y: 1200, w: 920, h: 60, fill: "#f4e9d8" },
        ],
      },
    });
    expect(out).toMatch(/Rendered portrait/);
    expect(out).toMatch(/declared on purpose: type breaking the frame/);
    expect(out).not.toMatch(/\[block\] overflow/);
    expect(out).toMatch(/Draft waiting for the owner's approval/);
  }, 60_000);

  it("still blocks a price the business does not have, even in declared decorative type", async () => {
    const tools = buildTools("box", ["knowledge", "studio", "design"], "designer") as never;
    const out = await run(tools, "compose_layers", {
      format: "portrait", subject: "wrong price", request: "פוסט מחיר", rationale: "test of the offer check",
      doc: { intent: { lowContrast: ["p"] }, layers: [{ id: "p", kind: "text", lang: "he", text: "רק ₪39", family: "Heebo", size: 60, x: 80, y: 600, w: 900, h: 100, fill: "#fff" }] },
    });
    expect(out, out).toMatch(/\[block\] offer: not in the business.s prices: 39/);
  }, 60_000);

  it("plans an AI picture with its cost and waits for the owner; making it without approval is refused", async () => {
    const tools = buildTools("box", ["knowledge", "studio", "design"], "designer") as never;
    const plan = await run(tools, "plan_ai_image", { purpose: "the box on a kitchen table", spec: { kind: "food", subject: "a cardboard box overflowing with twisted carrots and odd tomatoes", lighting: "morning window light", textFree: [{ zone: "top", share: 30 }], format: "portrait" } });
    expect(plan).toMatch(/awaiting the owner's approval/);
    const id = plan.match(/Spend request ([a-f0-9]{16})/)![1];
    const made = await run(tools, "make_ai_image", { request_id: id, spec: { kind: "food", subject: "a cardboard box overflowing with twisted carrots and odd tomatoes", format: "portrait" } });
    expect(made).toMatch(/Not made: spend request is awaiting_approval/);
  });

  it("reads intent without switching checks off", () => {
    const run0 = { text: "עקום", box: { x0: -100, x1: 1200, y0: 400, y1: 900 }, family: "Heebo", font: true, clipped: false, color: "rgb(0,0,0)", size: 500, weight: 900, dir: "rtl", contrast: 1.2, el: 0, inLogo: false, blend: false, visualLtr: "", flat: { x0: -100, x1: 1200, y0: 400, y1: 900 }, inArt: false, layer: "w" };
    const ins = { runs: [run0], images: [], logo: null, image: Buffer.alloc(0) };
    const plain = techCheck(ins, { w: 1080, h: 1350 }, "portrait");
    expect(plain.filter((f) => f.severity === "block").map((f) => f.check)).toEqual(expect.arrayContaining(["overflow", "contrast"]));
    const declared = techCheck(ins, { w: 1080, h: 1350 }, "portrait", { intent: { breaksFrame: ["w"], textBehind: ["w"] } });
    expect(declared.filter((f) => f.severity === "block")).toEqual([]);
    expect(declared.length).toBeGreaterThan(0); // still reported, as notes
    const withPrice = techCheck({ ...ins, runs: [{ ...run0, text: "₪49" }] }, { w: 1080, h: 1350 }, "portrait", { intent: { breaksFrame: ["w"] } });
    expect(withPrice.some((f) => f.severity === "block" && f.check === "overflow")).toBe(true);
  });
});
