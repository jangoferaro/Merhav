import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { run, PLATES, CAP_USD, costFromUsage } from "../scripts/studio-lab/phase6c/stills.mjs";
import { noAiVideo } from "./modules/studio/creative/techniques.js";

const png = Buffer.from("png").toString("base64");
let dir: string;
let sent: { url: string; edit: boolean }[];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "stills-"));
  sent = [];
  vi.stubEnv("OPENAI_API_KEY", "test-key");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { body: unknown }) => {
    sent.push({ url, edit: init.body instanceof FormData });
    // gpt-image-2 high, 1024x1536: about 5,500 output tokens; edits add image input.
    const usage = { input_tokens: 1200, output_tokens: 5500, input_tokens_details: { text_tokens: 200, image_tokens: init.body instanceof FormData ? 1000 : 0 } };
    return { status: 200, json: async () => ({ data: [{ b64_json: png }], usage }) } as Response;
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("phase 6C stills", () => {
  it("is stills only: no video, no frame sequence", () => {
    expect(noAiVideo(PLATES.map((p) => ({ tool: "gpt-image-2", kind: p.from ? "edit" : "still", count: 1 })), 15)).toEqual([]);
  });

  it("makes every plate once, edits from their sources, and stays under the cap", async () => {
    const r = await run(dir);
    expect(sent).toHaveLength(PLATES.length);
    expect(sent.filter((s) => s.edit)).toHaveLength(PLATES.filter((p) => p.from).length);
    expect(r.spent).toBeLessThan(CAP_USD);
    expect(r.spent).toBeCloseTo(PLATES.length * 0.166 + PLATES.filter((p) => p.from).length * 0.008, 1);
    await run(dir);
    expect(sent).toHaveLength(PLATES.length);
  });

  it("never sends a request whose worst case passes the cap, across runs", async () => {
    const d = path.join(dir, "phase6c-stills");
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, "ledger.jsonl"), JSON.stringify({ at: "x", id: "earlier", kind: "settle", usd: 1.8 }) + "\n");
    const r = await run(dir);
    expect(sent).toHaveLength(0);
    expect(r.ledger.filter((e) => e.kind === "blocked").length).toBeGreaterThan(0);
  });

  it("keeps the reservation when usage cannot be read, and charges nothing for a refusal", async () => {
    expect(costFromUsage(undefined)).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => ({ status: 400, json: async () => ({ error: { code: "moderation_blocked", message: "blocked" } }) }) as Response));
    const r = await run(dir, { only: ["p-grip"] });
    expect(r.spent).toBe(0);
  });

  it("sends nothing without a key", async () => {
    vi.stubEnv("OPENAI_API_KEY", "");
    await expect(run(dir)).rejects.toThrow(/nothing was sent/);
    expect(sent).toHaveLength(0);
  });
});
