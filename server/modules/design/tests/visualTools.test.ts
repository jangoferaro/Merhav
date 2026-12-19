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
    for (const n of ["visual_catalog", "use_photo", "process_image", "cut_out", "inspect_photo", "compose_layers", "plan_ai_image", "make_ai_image", "edit_ai_image", "animation_handoff"]) expect(designer).toContain(n);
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

  it("7D.4 economy: a fix is a patch (revise_layers), shorthand draws the same picture", async () => {
    const tools = buildTools("box", ["knowledge", "studio", "design"], "designer") as never;
    const doc = {
      background: "#1d3b2a",
      intent: { noCta: true },
      defaults: { text: { lang: "he", family: "Heebo Var", fill: "#f4e9d8" } },
      layers: [
        { id: "word", kind: "text", text: "עקום", weight: 900, size: 300, fit: "width", box: [80, 300, 920, 420] },
        { id: "price", kind: "text", text: "קופסה 5 ק״ג ב-₪49", weight: 500, size: 40, box: [80, 1180, 920, 70] },
      ],
    };
    const L = await import("../../visual/layers");
    const full = L.LayerDoc.parse({ ...doc, width: 1080, height: 1350 });
    expect(full.layers[0]).toMatchObject({ x: 80, y: 300, w: 920, h: 420, lang: "he", family: "Heebo Var", fill: "#f4e9d8" });
    const first = await run(tools, "compose_layers", { format: "portrait", subject: "patch me", request: "פוסט", rationale: "one word and the price", doc });
    expect(first).toMatch(/Rendered portrait/);
    const bad = await run(tools, "revise_layers", { subject: "patch me", rationale: "x", changes: [{ set: { id: "nope", fill: "#000" } }] });
    expect(bad).toMatch(/Not revised: no layer "nope".*"word","price"/);
    const fixed = await run(tools, "revise_layers", { subject: "patch me", rationale: "warmer word colour, price higher", changes: [{ set: { id: "word", fill: "#ffd27a" } }, { set: { id: "price", box: [80, 1100, 920, 70] } }, { add: { id: "rule", kind: "shape", shape: "rect", box: [80, 1080, 120, 4], fill: "#ffd27a" }, after: "word" }] });
    expect(fixed).toMatch(/Rendered portrait/);
    const { rounds } = await import("../blindCritic");
    expect(rounds("box", "patch me").length).toBe(2); // before and after both kept
    expect(await run(tools, "revise_layers", { subject: "never composed", rationale: "x", changes: [{ remove: "a" }] })).toMatch(/Nothing to revise/);
  }, 60_000);

  it("7D.4 economy: the paid critic is skipped where it cannot help, never turned off", async () => {
    const { critiquePolicy, recordRound } = await import("../blindCritic");
    const block = [{ check: "offer" as const, detail: "not in prices", severity: "block" as const }];
    expect(critiquePolicy("box", "s1", "m1", block)).toMatchObject({ run: false, reason: expect.stringMatching(/measured check still blocks/) });
    expect(critiquePolicy("box", "s1", "m1", [])).toEqual({ run: true });
    const blind = { businessGuess: "", offerSeen: "", audienceGuess: "", messageRead: "", attention: "", actionAsked: "", feeling: "", unclear: [], subject: "", readingOrder: [], textRead: [], composition: "", color: "", typography: "", mood: "", firstImpression: "clean", problemsSeen: [] };
    const j = { dimensions: [], intentGap: "", topFixes: ["bigger price"], verdict: "fix_first" as const };
    recordRound("box", "s1", "m1", [], blind, j);
    expect(critiquePolicy("box", "s1", "m1", [])).toMatchObject({ run: false, cached: { mediaId: "m1" } }); // same picture: the stored critique, no call
    expect(critiquePolicy("box", "s1", "m2", [])).toEqual({ run: true }); // the fixed round is looked at
    recordRound("box", "s1", "m2", [], blind, { ...j, verdict: "ready_for_owner" });
    // Close-out (final acceptance he r-11877e51): a NEWER picture after "ready for the owner" is looked at (an approval is
    // of the picture the critic saw); the per-piece limit in critique_design still bounds the spend.
    expect(critiquePolicy("box", "s1", "m3", [])).toEqual({ run: true });
    expect(critiquePolicy("box", "s1", "m2", [])).toMatchObject({ run: false, cached: { mediaId: "m2" } });
  });

  it("7D.4 economy: a picture already made is reused, and one picture gives every format", async () => {
    const P = await import("../../visual/provider");
    const spec = { kind: "food", subject: "a cardboard box of odd carrots", format: "portrait", quality: "high" };
    expect(P.findGenerated("box", spec)).toBeNull();
    const s = P.ShotSpec.parse(spec);
    const size = P.sizeFor(s.format, P.imageModel());
    const png = await sharp({ create: { width: 1024, height: 1536, channels: 3, background: { r: 200, g: 120, b: 40 } } }).png().toBuffer();
    const raw = await A.putAsset("box", png, { origin: "generated", parents: [], provider: { name: "openai", model: P.imageModel(), prompt: P.buildPrompt(s), costUsd: 0.17 }, op: { name: "generate", params: { spec: s, size: size.request } } });
    expect(P.findGenerated("box", spec)?.raw.id).toBe(raw.id);
    const tools = buildTools("box", ["knowledge", "studio", "design"], "designer") as never;
    expect(await run(tools, "plan_ai_image", { purpose: "again", spec })).toMatch(/Already made .* no cost/);
    const made = await P.generate("box", spec, "0000000000000000"); // no approval needed: nothing is paid
    expect(made).toMatchObject({ reused: true, costUsd: 0 });
    const out = await P.deriveFormats("box", raw.id, ["post", "portrait", "story", "landscape"]);
    expect(out.map((o) => o.format)).toEqual(["post", "portrait", "story", "landscape"]);
    expect(out.find((o) => o.format === "landscape")!.keptPct).toBeLessThan(70);
    for (const o of out) expect(A.lineage("box", o.id).some((x) => x.id === raw.id)).toBe(true);
  }, 60_000);
});

describe("photo check and shape cut-out (free, general)", () => {
  const tools = () => buildTools("box", ["knowledge", "studio", "design"], "designer") as never;
  // A round "plate" on a busy (noise) background: the colour key must refuse, a named ellipse must work.
  const plate = async () => {
    const W = 800, H = 700;
    const bgRaw = Buffer.alloc(W * H * 3);
    for (let i = 0; i < bgRaw.length; i++) bgRaw[i] = (i * 7919) % 251;
    const disc = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><ellipse cx="400" cy="350" rx="300" ry="250" fill="#d9532c"/></svg>`)).png().toBuffer();
    const img = await sharp(bgRaw, { raw: { width: W, height: H, channels: 3 } }).composite([{ input: disc }]).png().toBuffer();
    return A.putAsset("box", img, { origin: "upload", parents: [] });
  };

  it("cuts a named ellipse exactly where the colour key refuses", async () => {
    const a = await plate();
    const key = await run(tools(), "cut_out", { asset_id: a.id });
    expect(key).toMatch(/^Not cut out/);
    expect(key).toContain("shape + box");
    const out = await run(tools(), "cut_out", { asset_id: a.id, shape: "ellipse", box: { x: 12.5, y: 14.29, w: 75, h: 71.43 } });
    expect(out).toMatch(/^Cut-out [a-f0-9]{24} \(60\dx50\dx?/);
    expect(out).toContain("Edges: clean");
    const id = out.match(/Cut-out ([a-f0-9]{24})/)![1];
    const c = A.getAsset("box", id)!;
    const { data, info } = await sharp(c.data).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
    expect(at(Math.floor(info.width / 2), Math.floor(info.height / 2))).toBe(255); // centre kept
    expect(at(2, 2)).toBe(0); // corner outside the ellipse is gone
    expect(await run(tools(), "cut_out", { asset_id: a.id, shape: "ellipse" })).toMatch(/needs its box/);
  });

  it("says a shape running past the frame is cut straight there", async () => {
    const a = await plate();
    const out = await run(tools(), "cut_out", { asset_id: a.id, shape: "ellipse", box: { x: -10, y: 14, w: 80, h: 72 } });
    expect(out).toContain("acceptable");
    expect(out).toContain("bleed off the canvas");
  });

  it("tells a good photo from a blurred, dark or tiny one", async () => {
    const W = 1400, H = 1700;
    const raw = Buffer.alloc(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = ((x >> 3) + (y >> 3)) % 2 ? 190 : 70; raw.set([v, v - 10, v - 20], (y * W + x) * 3); }
    const good = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
    const put = async (b: Buffer) => (await A.putAsset("box", b, { origin: "upload", parents: [] })).id;
    const ok = await run(tools(), "inspect_photo", { asset_id: await put(good) });
    expect(ok).toMatch(/usable/);
    expect(ok).not.toMatch(/not good enough/);
    expect(await run(tools(), "inspect_photo", { asset_id: await put(await sharp(good).blur(12).png().toBuffer()) })).toMatch(/not good enough[\s\S]*sharpness: bad[\s\S]*another photo/);
    expect(await run(tools(), "inspect_photo", { asset_id: await put(await sharp(good).linear(0.2, 0).png().toBuffer()) })).toMatch(/exposure: bad/);
    expect(await run(tools(), "inspect_photo", { asset_id: await put(await sharp(good).resize(400).png().toBuffer()) })).toMatch(/size: bad/);
    expect(await run(tools(), "inspect_photo", { asset_id: "nope" })).toMatch(/^Not found/);
  });
});
