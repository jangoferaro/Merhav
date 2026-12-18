import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "visual-test-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const sharp = (await import("sharp")).default;
const A = await import("./modules/visual/assets");
const O = await import("./modules/visual/ops");
const L = await import("./modules/visual/layers");

const WS = "ws_a";
const photo = async (w = 400, h = 300) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 30, g: 120, b: 160 } } })
    .composite([{ input: Buffer.from(`<svg width="${w}" height="${h}"><circle cx="${w / 2}" cy="${h / 2}" r="${h / 4}" fill="#e8b04a"/></svg>`) }])
    .png()
    .toBuffer();
/** A dummy "product": a shape on transparency (what a cut-out looks like). */
const cutout = async () =>
  sharp({ create: { width: 200, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: Buffer.from(`<svg width="200" height="300"><rect x="50" y="40" width="100" height="240" rx="20" fill="#7a3"/><rect x="70" y="120" width="60" height="60" fill="#fff"/></svg>`) }])
    .png()
    .toBuffer();

describe("visual assets", () => {
  it("never overwrites, same bytes are the same asset, broken files are refused", async () => {
    const buf = await photo();
    const a = await A.putAsset(WS, buf, { origin: "upload", parents: [] });
    const b = await A.putAsset(WS, buf, { origin: "upload", parents: [] });
    expect(b.id).toBe(a.id);
    expect(a.width).toBe(400);
    await expect(A.putAsset(WS, Buffer.from("not a picture"), { origin: "upload", parents: [] })).rejects.toThrow();
  });
  it("keeps businesses apart", async () => {
    const a = await A.putAsset(WS, await photo(401), { origin: "upload", parents: [] });
    expect(A.getAsset("ws_b", a.id)).toBeNull();
    expect(A.getAsset(WS, "../../etc/passwd")).toBeNull();
    expect(() => A.getAsset("../x", a.id)).toThrow();
  });
});

describe("image operations", () => {
  it("runs a recipe step by step, keeps the source, and replays to the same bytes", async () => {
    const src = await A.putAsset(WS, await photo(), { origin: "upload", parents: [] });
    const before = A.getAsset(WS, src.id)!.data;
    const steps = await O.runRecipe(WS, src.id, [
      { op: "aspect", params: { ratio: "4:5" } },
      { op: "exposure", params: { ev: -0.5 } },
      { op: "contrast", params: { amount: 0.3 } },
      { op: "selective_color", params: { hueFrom: 20, hueTo: 60, saturation: 1.5 } },
      { op: "vignette", params: { strength: 0.6 } },
      { op: "grain", params: { amount: 0.2, seed: 9 } },
    ]);
    expect(steps).toHaveLength(6);
    expect(A.getAsset(WS, src.id)!.data.equals(before)).toBe(true);
    const last = steps.at(-1)!;
    expect(last.width / last.height).toBeCloseTo(0.8, 2);
    expect(A.lineage(WS, last.id).map((m) => m.id)[0]).toBe(src.id);
    expect((await O.replay(WS, last.id)).equals(A.getAsset(WS, last.id)!.data)).toBe(true);
  });
  it("refuses bad parameters and shadows without transparency", async () => {
    const src = await A.putAsset(WS, await photo(), { origin: "upload", parents: [] });
    await expect(O.runRecipe(WS, src.id, [{ op: "exposure", params: { ev: 9 } }])).rejects.toThrow();
    await expect(O.runRecipe(WS, src.id, [{ op: "drop_shadow", params: {} }])).rejects.toThrow(/cut-out/);
  });
  it("adds a shadow and a reflection to a cut-out (canvas grows)", async () => {
    const c = await A.putAsset(WS, await cutout(), { origin: "cutout", parents: [] });
    const [sh, rf] = await O.runRecipe(WS, c.id, [{ op: "drop_shadow", params: { dy: 20, blur: 20 } }, { op: "reflection", params: { height: 0.4 } }]);
    expect(sh.width).toBeGreaterThan(200);
    expect(rf.height).toBeGreaterThan(sh.height);
  });
});

describe("layers", () => {
  it("refuses HTML, scripts and foreign colours in any field", () => {
    const base = { width: 200, height: 200, layers: [] as unknown[] };
    const bad = [
      { id: "t", kind: "text", lang: "he", text: "x", family: "Heebo", size: 20, w: 100, h: 50, fill: "red;background:url(http://x)" },
      { id: "s", kind: "shape", shape: "path", d: "M0 0 L10 10\"/><script>", w: 10, h: 10 },
      { id: "t2", kind: "text", lang: "he", text: "x", family: "Heebo", size: 20, w: 100, h: 50, axes: { 'wght" 1;}': 1 } },
    ];
    for (const l of bad) expect(L.LayerDoc.safeParse({ ...base, layers: [l] }).success).toBe(false);
  });
  it("escapes text and isolates prices and times in Hebrew", () => {
    expect(L.isolateNumbers("<i>מחיר ₪49 · 09:00–13:00</i>", "he")).toBe('&lt;<bdi dir="ltr">i</bdi>&gt;מחיר <bdi dir="ltr" style="white-space:nowrap">₪49</bdi> · <bdi dir="ltr" style="white-space:nowrap">09:00–13:00</bdi>&lt;/<bdi dir="ltr">i</bdi>&gt;');
    expect(L.isolateNumbers("€120\nora", "it")).toBe('<span style="white-space:nowrap">€120</span><br>ora');
  });
  it("blocks pixel changes on a protected product", () => {
    const doc = L.LayerDoc.parse({ width: 100, height: 100, layers: [{ id: "p", kind: "image", assetId: "a".repeat(24), w: 10, h: 10, protected: true, blend: "multiply", effects: [{ type: "adjust", saturate: 2 }, { type: "contact_shadow" }] }] });
    const probs = L.protectedProblems(doc.layers);
    expect(probs.join(" ")).toMatch(/adjust/);
    expect(probs.join(" ")).toMatch(/multiply/);
    expect(probs.join(" ")).not.toMatch(/contact_shadow/);
  });
  it("composes layers with blend modes, effects and fitted type, measured after the font loads", async () => {
    const bg = await A.putAsset(WS, await photo(540, 675), { origin: "upload", parents: [] });
    const obj = await A.putAsset(WS, await cutout(), { origin: "cutout", parents: [] });
    const doc = {
      width: 540, height: 675, background: "#111",
      intent: { noCta: true, textBehind: ["word"] },
      layers: [
        { id: "bg", kind: "image", assetId: bg.id, w: 540, h: 675, effects: [{ type: "grain", amount: 0.3 }] },
        { id: "word", kind: "text", lang: "it", text: "ORA", family: "Fraunces Var", weight: 800, axes: { opsz: 144, SOFT: 50 }, size: 100, fit: "width", x: 20, y: 200, w: 500, h: 260, fill: "#fff", blend: "overlay" },
        { id: "obj", kind: "image", assetId: obj.id, fit: "contain", x: 170, y: 250, w: 200, h: 300, protected: true, effects: [{ type: "contact_shadow" }, { type: "reflection" }] },
        { id: "he", kind: "text", lang: "he", text: "קופסה 5 ק״ג ₪49", family: "Heebo Var", weight: 600, size: 28, x: 20, y: 610, w: 500, h: 50, fill: "#fff" },
      ],
    };
    const r = await L.compose(WS, doc);
    expect(r.problems).toEqual([]);
    const word = r.probe.layers.find((l) => l.id === "word")!;
    expect(word.text!.loaded).toBe(true);
    expect(word.text!.family).toBe("Fraunces Var");
    expect(word.text!.size).toBeGreaterThan(150); // fitted to the width with the real font
    expect(r.asset.parents.sort()).toEqual([bg.id, obj.id].sort());
    expect(r.asset.width).toBe(540);
    // The reflection hangs below the object (flipped in place), never over it.
    expect(L.compile(WS, L.LayerDoc.parse(doc)).html).toMatch(/data-fx="reflection" style="position:absolute;left:0;top:300px;[^"]*transform-origin:50% 50%/);
    // Italic faces count as loaded; lettering and mixed sizes count real lines.
    const t2 = await L.compose(WS, { width: 540, height: 400, background: "#fff", layers: [
      { id: "it", kind: "text", lang: "it", text: "aura", family: "Fraunces Var", italic: true, size: 80, x: 10, y: 10, w: 520, h: 120, fill: "#000", glyphs: [{ i: 1, dy: -12, rotate: 8 }] },
      { id: "mix", kind: "text", lang: "it", runs: [{ text: "€120", size: 72 }, { text: "\nper due", size: 18 }], family: "Inter Var", size: 18, x: 10, y: 150, w: 520, h: 200, fill: "#000", leading: 1 },
    ] });
    expect(t2.problems).toEqual([]);
    const tx = (id: string) => t2.probe.layers.find((l) => l.id === id)!.text!;
    expect([tx("it").loaded, tx("it").lines, tx("mix").lines]).toEqual([true, 1, 2]);
    // The same document draws the same picture.
    const again = await L.compose(WS, doc);
    expect(again.asset.id).toBe(r.asset.id);
    const plates = await L.plates(WS, doc);
    expect(plates.map((p) => p.id)).toEqual(["bg", "word", "obj", "he"]);
    const h = L.handoff(WS, doc, r.probe, plates);
    expect(h.layers.find((l) => l.id === "obj")!.protected).toBe(true);
    expect(h.layers.find((l) => l.id === "obj")!.provenance.at(-1)!.origin).toBe("cutout");
  }, 60_000);
  it("refuses a picture from another business and an unknown font", async () => {
    const other = await A.putAsset("ws_b", await photo(300, 300), { origin: "upload", parents: [] });
    await expect(L.compose(WS, { width: 100, height: 100, layers: [{ id: "x", kind: "image", assetId: other.id, w: 100, h: 100 }] })).rejects.toThrow(/not found/);
    await expect(L.compose(WS, { width: 100, height: 100, layers: [{ id: "t", kind: "text", lang: "it", text: "a", family: "Comic Sans", size: 20, w: 100, h: 50 }] })).rejects.toThrow(/unknown font/);
  });
});

const C = await import("./modules/visual/cutout");
describe("cut-out and product preservation", () => {
  const studio = async () =>
    sharp({ create: { width: 300, height: 400, channels: 3, background: { r: 244, g: 242, b: 238 } } })
      .composite([{ input: Buffer.from(`<svg width="300" height="400"><rect x="100" y="60" width="100" height="280" rx="24" fill="#2a5d8f"/><rect x="115" y="160" width="70" height="80" fill="#f5d142"/><text x="150" y="210" font-size="22" text-anchor="middle" fill="#222">ABC</text></svg>`) }])
      .png()
      .toBuffer();
  it("separates a product shot on a plain background and grades the edges", async () => {
    const src = await A.putAsset(WS, await studio(), { origin: "upload", parents: [] });
    const r = await C.keyCutout(WS, src.id);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.edges.grade).toBe("clean");
    expect(r.asset.width).toBeGreaterThan(95);
    expect(r.asset.width).toBeLessThan(110);
    expect(r.asset.protected?.length).toBe(1);
  });
  it("refuses a busy background instead of returning a bad cut-out", async () => {
    const noisy = await sharp(Buffer.from(Array.from({ length: 200 * 200 * 3 }, (_, i) => (i * 7919) % 251)), { raw: { width: 200, height: 200, channels: 3 } }).png().toBuffer();
    const src = await A.putAsset(WS, noisy, { origin: "upload", parents: [] });
    const r = await C.keyCutout(WS, src.id);
    expect(r.status).toBe("failed");
  });
  it("says 'awaiting install' when the model runtime is missing", async () => {
    C.setRuntimeLoader(async () => null);
    const src = await A.putAsset(WS, await photo(), { origin: "upload", parents: [] });
    const r = await C.modelCutout(WS, src.id);
    expect(r.status).toBe("awaiting_install");
  });
  it("runs a model through the runtime interface and grades a soft mask as rough", async () => {
    // A fake runtime that returns a hazy mask (as hair or glass would): it must not be called clean.
    C.setRuntimeLoader(async () => ({
      Tensor: class { constructor(public t: string, public d: Float32Array, public dims: number[]) {} } as never,
      InferenceSession: { create: async () => ({ inputNames: ["x"], run: async () => ({ y: { dims: [1, 1, 1024, 1024], data: Float32Array.from({ length: 1024 * 1024 }, (_, i) => { const x = i % 1024, y = Math.floor(i / 1024); const d = Math.hypot(x - 512, y - 512); return Math.max(0, Math.min(1, (330 - d) / 200)); }) } }) }) },
    }));
    const src = await A.putAsset(WS, await photo(512, 512), { origin: "upload", parents: [] });
    const r = await C.modelCutout(WS, src.id, "birefnet-lite", { skipVerify: true });
    expect(r.status, JSON.stringify(r)).toBe("rough");
    if (r.status === "rough") expect(r.edges.reasons.join(" ")).toMatch(/uncertain edges/);
  });
  it("keeps the product's pixels, and catches text laid over it", async () => {
    const src = await A.putAsset(WS, await studio(), { origin: "upload", parents: [] });
    const cut = await C.keyCutout(WS, src.id);
    if (cut.status !== "ok") throw new Error("cut-out failed");
    const bg = await A.putAsset(WS, await photo(600, 600), { origin: "upload", parents: [] });
    const doc = (extra: unknown[]) => ({
      width: 600, height: 600,
      layers: [
        { id: "bg", kind: "image", assetId: bg.id, w: 600, h: 600, effects: [{ type: "directional_light", intensity: 0.6 }] },
        { id: "product", kind: "image", assetId: cut.asset.id, fit: "contain", x: 200, y: 120, w: 200, h: 400, protected: true, effects: [{ type: "contact_shadow" }, { type: "reflection" }] },
        ...extra,
      ],
    });
    const ok = await L.compose(WS, doc([]));
    expect(ok.preserved[0].verdict, JSON.stringify(ok.preserved)).toBe("unchanged");
    const bad = await L.compose(WS, doc([{ id: "t", kind: "text", lang: "it", text: "SALDI", family: "Inter", weight: 900, size: 90, x: 150, y: 250, w: 300, h: 120, fill: "#ff2d55" }]));
    // 7D.5-D: the product itself is intact; the text over it is an undeclared cover, and it is still refused.
    expect(bad.preserved[0].cover?.kind).toBe("undeclared");
    expect(bad.problems.join(" ")).toMatch(/protected product covered without a declared reason/);
  }, 60_000);
});

const P = await import("./modules/visual/provider");
const $ = await import("./modules/visual/spend");
describe("AI pictures: shot spec, sizes, money, provider", () => {
  const spec = { kind: "food", subject: "a bowl of ugly carrots and twisted tomatoes, honest and abundant", lighting: "low side window light from the left", angle: "high", distance: "close", depthOfField: "shallow", palette: ["terracotta", "deep green"], textFree: [{ zone: "top", share: 30 }], format: "portrait" };
  it("turns a shot spec into a brief with no text and the type zone kept free", () => {
    const p = P.buildPrompt(P.ShotSpec.parse(spec));
    expect(p).toMatch(/Food photograph/);
    expect(p).toMatch(/top 30% of the frame calm/);
    expect(p).toMatch(/No text, no letters/);
    expect(Object.keys(P.KINDS)).toHaveLength(18);
  });
  it("asks each model for a size it accepts", () => {
    expect(P.sizeFor("portrait", "gpt-image-2.5-sunburst-2026-09-08").request).toBe("1088x1360");
    expect(P.sizeFor("portrait", "gpt-image-2").request).toBe("1024x1536");
    expect(P.sizeFor("story", "gpt-image-2.5-flare").request).toBe("1152x2048");
    expect(P.sizeFor("post", "gpt-image-2.5-flare").request).toBe("1088x1088");
  });
  it("never calls the provider without an approved request, and records the real cost", async () => {
    let calls = 0;
    const png = await photo(1024, 1536);
    P.setProvider({ name: "fake", generate: async () => (calls++, { png, usage: { output_tokens: 5488, input_tokens: 300, input_tokens_details: { text_tokens: 300, image_tokens: 0 } } }), edit: async () => { throw new Error("no"); } });
    const ws = "ws_money";
    const req = $.requestSpend(ws, "generate", 0.25, "food picture for the box post");
    expect(req.status).toBe("awaiting_approval");
    await expect(P.generate(ws, spec, req.id)).rejects.toThrow(/awaiting_approval/);
    expect(calls).toBe(0);
    $.decideSpend(ws, req.id, true, "owner");
    const r = await P.generate(ws, spec, req.id);
    expect(calls).toBe(1);
    expect(r.final.width).toBe(1080);
    expect(r.final.height).toBe(1350);
    expect(r.raw.origin).toBe("generated");
    expect(r.raw.provider?.prompt).toMatch(/carrots/);
    const again = await P.generate(ws, spec, req.id); // the same picture: reused, never paid twice
    expect(again.reused).toBe(true);
    expect(again.costUsd).toBe(0);
    expect(calls).toBe(1);
    await expect(P.generate(ws, { ...spec, subject: spec.subject + " again" }, req.id)).rejects.toThrow(/settled/); // single use
    expect($.requests(ws)[0].status).toBe("settled");
    expect($.spentThisMonth(ws)).toBeGreaterThan(0.1);
  });
  it("refuses a call that may cost more than approved", async () => {
    const ws = "ws_money2";
    const req = $.requestSpend(ws, "generate", 0.01, "too little");
    $.decideSpend(ws, req.id, true, "owner");
    await expect(P.generate(ws, spec, req.id)).rejects.toThrow(/above the approved/);
  });
  it("T14: makes only the picture the owner approved (another brief on the same request is refused, with the approved spec)", async () => {
    let calls = 0;
    const png = await photo(1024, 1536);
    P.setProvider({ name: "fake", generate: async () => (calls++, { png, usage: { output_tokens: 1000, input_tokens: 300, input_tokens_details: { text_tokens: 300, image_tokens: 0 } } }), edit: async () => { throw new Error("no"); } });
    const ws = "ws_money_t14";
    const planned = P.ShotSpec.parse(spec);
    const req = $.requestSpend(ws, "generate", 0.25, "food picture for the box post", { spec: planned });
    $.decideSpend(ws, req.id, true, "owner");
    // A cheaper, different picture within the approved amount: refused before any money or call.
    const other = { ...spec, subject: "a beach at sunset, nothing to do with the approved post" };
    const no = await P.generate(ws, other, req.id).catch((e: Error) => e.message);
    expect(no).toMatch(/approved for another picture/);
    expect(no).toContain(JSON.stringify(planned).slice(0, 60));
    expect(calls).toBe(0);
    expect($.requests(ws)[0].status).toBe("approved"); // still usable for the approved picture
    const r = await P.generate(ws, spec, req.id);
    expect(calls).toBe(1);
    expect(r.raw.provider?.prompt).toMatch(/carrots/);
    // A request written before T14 (no spec stored) keeps working as before.
    const old = $.requestSpend(ws, "generate", 0.25, "older request");
    $.decideSpend(ws, old.id, true, "owner");
    await expect(P.generate(ws, other, old.id)).resolves.toBeTruthy();
  });
  it("approves inside the owner's monthly allowance only", () => {
    const ws = "ws_allow";
    $.setAllowance(ws, 0.5, "owner");
    expect($.requestSpend(ws, "generate", 0.3, "a").status).toBe("approved");
    const second = $.requestSpend(ws, "generate", 0.3, "b");
    $.reserve(ws, $.requests(ws)[0].id, 0.3);
    expect($.requestSpend(ws, "generate", 0.3, "c").status).toBe("awaiting_approval");
    expect(second.status).toBe("approved"); // the first was not reserved yet when the second asked
  });
  it("sends OpenAI edits with image[], a same-size mask, and no input_fidelity for gpt-image-2", async () => {
    const seen: { url: string; form: FormData }[] = [];
    const real = globalThis.fetch;
    process.env.OPENAI_API_KEY = "test-key";
    globalThis.fetch = (async (url: string, init: { body: FormData }) => {
      seen.push({ url, form: init.body });
      return new Response(JSON.stringify({ data: [{ b64_json: (await photo(1024, 1536)).toString("base64") }], usage: { output_tokens: 5000, input_tokens: 2000 } }), { status: 200 });
    }) as never;
    try {
      P.setProvider(P.openAI);
      const ws = "ws_edit";
      const shot = await A.putAsset(ws, await sharp({ create: { width: 300, height: 400, channels: 3, background: { r: 244, g: 242, b: 238 } } }).composite([{ input: Buffer.from(`<svg width="300" height="400"><rect x="100" y="60" width="100" height="280" rx="24" fill="#2a5d8f"/></svg>`) }]).png().toBuffer(), { origin: "upload", parents: [] });
      const cut = await C.keyCutout(ws, shot.id);
      if (cut.status !== "ok") throw new Error("cut-out failed");
      $.setAllowance(ws, 5, "owner");
      const req = $.requestSpend(ws, "edit", 0.5, "new set for the bottle");
      const r = await P.edit(ws, { kind: "replace_environment", sourceId: shot.id, productId: cut.asset.id, instruction: "on wet black slate at dusk" }, req.id);
      expect(seen[0].url).toMatch(/\/images\/edits$/);
      expect(seen[0].form.getAll("image[]")).toHaveLength(1);
      expect(seen[0].form.get("mask")).toBeTruthy();
      expect(seen[0].form.get("input_fidelity")).toBeNull();
      expect(r.final.origin).toBe("processed");
      expect(r.preserved?.verdict).toBe("unchanged"); // the real product is back on top
    } finally {
      globalThis.fetch = real;
      delete process.env.OPENAI_API_KEY;
    }
  });
});

describe("motion hand-off (our engine moves the layers; nothing generated)", () => {
  it("poses layers by depth and the motion library, and renders a short film", async () => {
    const M = await import("./modules/visual/motion");
    const bg = await A.putAsset(WS, await photo(270, 480), { origin: "upload", parents: [] });
    const doc = { width: 270, height: 480, layers: [
      { id: "bg", kind: "image", assetId: bg.id, w: 270, h: 480, motion: { depth: 0 } },
      { id: "word", kind: "text", lang: "it", text: "ORA", family: "Inter", weight: 800, size: 60, x: 20, y: 200, w: 230, h: 80, fill: "#fff", motion: { depth: 0.9 } },
    ] };
    const plan = { seconds: 1, fps: 24, camera: { move: "pan_right", amount: 1 }, layers: [{ id: "word", motions: [{ verb: "rise", start: 0, seconds: 1 }] }] };
    const frames = M.poses(doc, plan);
    expect(frames).toHaveLength(24);
    expect(Math.abs(frames[23].word.dx)).toBeGreaterThan(Math.abs(frames[23].bg.dx)); // nearer layers move more
    expect(() => M.poses(doc, { ...plan, layers: [{ id: "word", motions: [{ verb: "teleport", start: 0, seconds: 1 }] }] })).toThrow(/unknown motion/);
    const out = path.join(tmp, "f.mp4");
    const r = await M.animate(WS, doc, plan, out, [0, 0.9]);
    expect(fs.statSync(out).size).toBeGreaterThan(1000);
    expect(r.stills).toHaveLength(2);
  }, 60_000);
});
