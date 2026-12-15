/**
 * 7D.5 part 5 (proof 8): the studio's real state before an ad, on separate questions (implemented, installed,
 * available, tested, needs), checked in this environment with the same loader the tools use. No model, no money.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio-status-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const { openDb, setDb, db } = await import("./db");
const SAM = await import("./modules/visual/sam");
const { toolStates, studioStatus } = await import("./modules/design/studioStatus");

const key = process.env.OPENAI_API_KEY;
beforeAll(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('st','x','he','pro',0)").run();
  delete process.env.OPENAI_API_KEY;
});
afterAll(() => {
  if (key) process.env.OPENAI_API_KEY = key;
  delete process.env.SAM_MODEL_DIR;
});

describe("studio status", () => {
  it("without the SAM runtime: cut_out works only in part, and says why", async () => {
    SAM.setSamRuntime(async () => null);
    const cut = (await toolStates("st")).find((t) => t.tool === "cut_out")!;
    expect(cut).toMatchObject({ implemented: true, installed: "partly", available: true });
    expect(cut.note).toMatch(/colour key and shapes only: SAM 2.1 tiny is not usable here \(no onnxruntime\)/);
    expect(cut.tested).toMatch(/server\/sam\.test\.ts/);
  });

  it("with the runtime and the pinned files (sizes checked): cut_out works here", async () => {
    SAM.setSamRuntime(async () => ({}) as never, { filesOk: true });
    const d = path.join(tmp, "sam");
    fs.mkdirSync(d, { recursive: true });
    for (const [f, m] of Object.entries(SAM.SAM_MODEL.files)) fs.truncateSync((fs.writeFileSync(path.join(d, f), ""), path.join(d, f)), m.bytes);
    process.env.SAM_MODEL_DIR = d;
    const cut = (await toolStates("st")).find((t) => t.tool === "cut_out")!;
    expect(cut.installed).toBe(true);
    expect(cut.note).toMatch(/SAM 2\.1 tiny installed/);
    // A file of the wrong size is not "installed".
    fs.truncateSync(path.join(d, "vision_encoder_int8.onnx"), 10);
    expect((await toolStates("st")).find((t) => t.tool === "cut_out")!.note).toMatch(/wrong size/);
  });

  it("paid tools say what they need; with no key here they can only be planned; the alternatives are listed", async () => {
    const s = await toolStates("st");
    const make = s.find((t) => t.tool === "make_ai_image")!;
    expect(make).toMatchObject({ installed: false, note: "no image-model key on this server: plan only" });
    expect(make.needs).toMatch(/the owner's approval for each picture/);
    expect(s.find((t) => t.tool === "plan_ai_image")!.needs).toMatch(/free to plan/);
    expect(s.every((t) => t.tested.length > 0)).toBe(true);
    const text = await studioStatus("st");
    expect(text).toMatch(/^Studio right now \(checked in this environment, not assumed\):/);
    expect(text).toMatch(/- make_ai_image: NOT usable here/);
    expect(text).toMatch(/a creative crop; another composition; another way to separate the object.*asking the owner for a better photo; an AI edit with the owner's approval/);
  });

  it("the lab's fetch script pins exactly the files the product checks", () => {
    const src = fs.readFileSync(path.join(__dirname, "../scripts/studio-lab/lab/fetch-sam.mjs"), "utf8");
    expect(src).toContain(`const REVISION = "${SAM.SAM_MODEL.revision}"`);
    for (const [f, m] of Object.entries(SAM.SAM_MODEL.files)) expect(src).toMatch(new RegExp(`"${f.replace(/\./g, "\\.")}": \\{ bytes: ${m.bytes.toLocaleString("en").replace(/,/g, "_")}, sha256: "${m.sha256}" \\}`));
    // The production image downloads no model.
    expect(fs.readFileSync(path.join(__dirname, "../Dockerfile"), "utf8")).not.toMatch(/fetch-sam|onnxruntime|SAM_MODEL_DIR/);
  });
});
