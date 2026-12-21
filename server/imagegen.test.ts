import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { generateImage, asksTransparency, imageModel, modelGone, _resetImageModelMemory, DEFAULT_IMAGE_MODEL } from "./modules/studio/imagegen.js";

type Call = { model: string; background?: string };
const png = Buffer.from("png").toString("base64");
let calls: Call[];
let answer: (body: Call) => { status: number; json: unknown };

beforeEach(() => {
  calls = [];
  _resetImageModelMemory();
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.stubEnv("OPENAI_IMAGE_MODEL", "gpt-image-2"); // release 2026-12-21: the default moved to gpt-image-2.6-flare; these tests cover gpt-image-2 set explicitly
  vi.stubEnv("OPENAI_IMAGE_TRANSPARENT", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as Call;
    calls.push(body);
    const a = answer(body);
    return { ok: a.status < 300, status: a.status, json: async () => a.json } as Response;
  }));
  answer = () => ({ status: 200, json: { data: [{ b64_json: png }] } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("image model", () => {
  it("uses the default when nothing is set, and the setting when it is", () => {
    vi.stubEnv("OPENAI_IMAGE_MODEL", "");
    expect(imageModel()).toBe(DEFAULT_IMAGE_MODEL);
    expect(DEFAULT_IMAGE_MODEL).toBe("gpt-image-2.6-flare");
    vi.stubEnv("OPENAI_IMAGE_MODEL", " gpt-image-2.5-flare ");
    expect(imageModel()).toBe("gpt-image-2.5-flare");
  });

  it("keeps today's default behaviour: gpt-image-2 objects are not asked for transparency", async () => {
    await generateImage("a cup", "square", "object");
    expect(calls).toEqual([expect.objectContaining({ model: "gpt-image-2" })]);
    expect(calls[0].background).toBeUndefined();
  });

  it("no longer asks a gpt-image-1 model for a transparency it refuses", () => {
    vi.stubEnv("OPENAI_IMAGE_MODEL", "gpt-image-1.5");
    expect(asksTransparency()).toBe(false);
  });

  it("asks a documented model, learns a refusal once, and still returns the picture", async () => {
    vi.stubEnv("OPENAI_IMAGE_MODEL", "gpt-image-2.5-flare");
    answer = (b) => (b.background ? { status: 400, json: { error: { code: "invalid_value", message: "Transparent background is not supported for this model." } } } : { status: 200, json: { data: [{ b64_json: png }] } });
    await generateImage("a cup", "square", "object");
    await generateImage("a pear", "square", "object");
    expect(calls.map((c) => c.background ?? "-")).toEqual(["transparent", "-", "-"]);
  });

  it("the owner's switch wins: OPENAI_IMAGE_TRANSPARENT=1 asks, 0 does not", () => {
    vi.stubEnv("OPENAI_IMAGE_TRANSPARENT", "1");
    expect(asksTransparency("gpt-image-2")).toBe(true);
    vi.stubEnv("OPENAI_IMAGE_TRANSPARENT", "0");
    expect(asksTransparency("gpt-image-2.5-flare")).toBe(false);
  });

  it("falls back to the default when the configured model is shut down, once", async () => {
    vi.stubEnv("OPENAI_IMAGE_MODEL", "gpt-image-1");
    answer = (b) => (b.model === "gpt-image-1" ? { status: 404, json: { error: { code: "model_not_found", message: "The model `gpt-image-1` does not exist." } } } : { status: 200, json: { data: [{ b64_json: png }] } });
    const out = await generateImage("a street", "portrait");
    expect(out.toString()).toBe("png");
    expect(calls.map((c) => c.model)).toEqual(["gpt-image-1", DEFAULT_IMAGE_MODEL]);
  });

  it("does not retry other failures on another model", async () => {
    answer = () => ({ status: 500, json: { error: { message: "server error" } } });
    await expect(generateImage("a street", "portrait")).rejects.toThrow();
    expect(calls).toHaveLength(1);
    expect(modelGone(400, { code: "invalid_value", message: "Transparent background is not supported for this model." })).toBe(false);
  });
});

describe("image model tokens (OpenAI's calculator, 7D.4)", async () => {
  const P = await import("./modules/visual/provider");
  it("reproduces the 6C measurement and prices 2.6 by its own token counts", () => {
    expect(P.outputTokens("gpt-image-2", 1024, 1536, "high")).toBe(5488);
    expect(P.outputTokens("gpt-image-2.6-flare", 1024, 1024, "low")).toBe(824);
    expect(P.outputTokens("gpt-image-2.6-sunburst", 1024, 1280, "medium")).toBe(1248);
    expect(P.outputTokens("gpt-image-2.6-sunburst", 1024, 1280, "high")).toBe(1510);
    const e = P.estimate({ model: "gpt-image-2.6-sunburst", quality: "medium", size: "1024x1280", inputImages: 1, promptChars: 900 });
    expect(e.usd).toBeGreaterThan(0.06);
    expect(e.usd).toBeLessThan(0.08);
  });
  it("custom sizes stay inside the documented limits", () => {
    for (const [w, h] of [[1536, 1625], [400, 300], [4000, 5000]]) {
      const [rw, rh] = P.customSize(w, h).split("x").map(Number);
      expect(rw % 16 + (rh % 16)).toBe(0);
      expect(rw * rh).toBeGreaterThanOrEqual(655360);
      expect(Math.max(rw, rh)).toBeLessThanOrEqual(2560);
    }
  });
  it("release 2026-12-21: the default model is gpt-image-2.6-flare (gpt-image-2 shuts down 10.02.2027)", () => {
    delete process.env.OPENAI_IMAGE_MODEL;
    expect(P.imageModel()).toBe("gpt-image-2.6-flare");
  });
});
