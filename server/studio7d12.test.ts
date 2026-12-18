/**
 * 7D.12: the reduced production path takes a business with the owner's photo or without one, and an AI picture
 * the owner asked for is a requirement code checks. Found by walking the path dry on synthetic businesses:
 *  - without a photo nothing could start (the concept team and the method waited for a photo reading);
 *  - an AI picture was made and paid although its paid method had been refused;
 *  - an ad could be called ready with no AI picture although the owner asked for one.
 * No model, no money, no network (scripted model, fake picture service).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio12-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const P = await import("./modules/design/pipeline");
const J = await import("./modules/design/adJob");
const { db } = await import("./db");

const ws = "w12";
db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(ws, "Synthetic", "", "he", Date.now(), "{}");
const brief = { sells: "x", audience: "x", goal: "x", stopper: "x", desire: "x", unique: "x" };

describe("7D.12 a business without a photo, and an AI picture the owner asked for", () => {
  it("counts an AI request only when the words quoted are the owner's", () => {
    const req = "מודעה לפיד, עם תמונה שנוצרה ב-AI של החדר";
    expect(P.ownerAskedForAi(req, { required: true, owner_words: "תמונה שנוצרה ב-AI" })).toBe(true);
    expect(P.ownerAskedForAi(req, { required: true, owner_words: "צילום AI מקצועי" })).toBe(false); // not their words
    expect(P.ownerAskedForAi(req, { required: false, owner_words: "תמונה שנוצרה ב-AI" })).toBe(false);
    // A plan written before 7D.12 reads, with no AI request.
    expect(P.PlanOut.shape.ai_picture.parse(undefined)).toEqual({ required: false, owner_words: "" });
  });

  it("a job without a photo starts; photo methods are refused, the others are not waiting for a photo reading", () => {
    const j = J.startJob(ws, { request: "synthetic request", mediaId: "", brief });
    expect(j.mediaId).toBe("");
    const r = J.chooseMethod(ws, j.id, { methods: ["original_photo", "creative_typography"], reason: "a reason long enough to be read" });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problem).toMatch(/no owner photo/);
    const r2 = J.chooseMethod(ws, j.id, { methods: ["creative_typography"], reason: "a reason long enough to be read" });
    expect(!r2.ok && r2.problem).not.toMatch(/photo/); // it now waits for a chosen concept, not for a photo
  });

  const runDry = (biz: string, out: string, flags: string[]) => {
    const line = execFileSync("npx", ["tsx", "scripts/studio-lab/phase7d12/studio-dry.mts", biz, out, ...flags], { cwd: path.resolve(__dirname, ".."), encoding: "utf8", timeout: 170_000, env: { ...process.env, DATA_DIR: "" } })
      .trim()
      .split("\n")
      .filter((l) => l.startsWith('{"business"'))
      .pop()!;
    return JSON.parse(line) as { status: string; ready: boolean; file?: string; pictures: number; aiPath: string[] };
  };
  const synthetic = (market: "he" | "it", words: string) => {
    const dir = fs.mkdtempSync(path.join(tmp, "biz-"));
    fs.writeFileSync(path.join(dir, "business.json"), JSON.stringify({ market, name: "Synthetic", about: "synthetic test business" }));
    fs.writeFileSync(path.join(dir, "brief.txt"), words);
    return dir;
  };

  it("end to end without a photo: the AI picture is approved by the allowance, made by the (fake) service and the ad is ready", { timeout: 180_000 }, () => {
    const r = runDry(synthetic("it", "Prova sintetica: un annuncio con un'immagine creata con l'AI"), path.join(tmp, "o1"), ["--ai-asked", "--allowance=1", "--approve"]);
    expect(r.pictures).toBe(1);
    expect(r.file).toBe("1080x1350");
    expect(r.status).toBe("ready");
  });

  it("the critic approves but the AI picture the owner asked for was not made: not ready, and why is said", { timeout: 180_000 }, () => {
    const dir = synthetic("he", "בדיקה סינתטית: מודעה עם תמונה שנוצרה ב-AI");
    fs.copyFileSync(path.resolve(__dirname, "..", "docs/agents-audit/7d11/evidence/methods/sim11-after-paid.png"), path.join(dir, "photo.png"));
    const r = runDry(dir, path.join(tmp, "o2"), ["--ai-asked", "--approve"]); // no allowance: the picture waits for the owner
    expect(r.pictures).toBe(0);
    expect(r.ready).toBe(false);
    expect(r.aiPath.join("\n")).toMatch(/requirement_unmet/);
  });

  it("a paid method refused for want of its reasons: its AI picture is not made or paid either", { timeout: 180_000 }, () => {
    const r = runDry(synthetic("he", "בדיקה סינתטית: מודעה לפיד"), path.join(tmp, "o3"), ["--allowance=1", "--weak-reasons"]);
    expect(r.pictures).toBe(0);
    expect(r.aiPath.join("\n")).toMatch(/ai_skipped/);
  });

  it("an owner who said to be asked before any spend is asked even inside the allowance; only their answer approves", async () => {
    const S = await import("./modules/visual/spend");
    S.setAllowance("w12s", 5, "owner");
    expect(S.requestSpend("w12s", "generate", 0.05, "inside the allowance").status).toBe("approved");
    const r = S.requestSpend("w12s", "generate", 0.05, "the owner asked to be asked first", { askFirst: true });
    expect(r.status).toBe("awaiting_approval");
    S.decideSpend("w12s", r.id, true, "owner");
    expect(S.requests("w12s").find((x) => x.id === r.id)!.status).toBe("approved");
  });

  it("end to end: ask-first with an allowance: the owner is asked; declined, nothing is made and the ad is not ready", { timeout: 180_000 }, () => {
    const r = runDry(synthetic("it", "Prova sintetica: un'immagine creata con l'AI; prima di qualsiasi spesa chiedimi conferma"), path.join(tmp, "o4"), ["--ai-asked", "--ask-first", "--allowance=5", "--owner=decline", "--approve"]);
    expect(r.pictures).toBe(0);
    expect(r.ready).toBe(false);
    expect(r.aiPath.join("\n")).toMatch(/requirement_unmet/);
  });
});
