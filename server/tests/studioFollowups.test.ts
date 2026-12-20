/**
 * The follow-ups spot test (scripts/tamar/cert/spot/followups.ts, lab-followups.mts): the freeze's limits (G1 and K1
 * only, the caps, the restore pinned to the first spot test's records), the checker's follow-ups mode (turn 2 judged,
 * each format its own critique, the owner's message clean), and the lab order. No model, no network, no key.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkCase, INTERNAL_ID, type CaseCheck } from "../../scripts/tamar/cert/spot/check";
import { FU_CASES, FU_ORDER, FU_RUNNER, FU_TOTAL_USD, fuProblems, normalizeFuRunner, SPOT_ARM, type FuFreeze } from "../../scripts/tamar/cert/spot/followups";

const root = path.resolve(import.meta.dirname, "../..");
const freeze = (): FuFreeze => ({
  kind: "studio-followups-freeze",
  note: "",
  cases: Object.fromEntries(FU_ORDER.map((id) => [id, { market: FU_CASES[id].market, restoreTurns: 1, capUsd: FU_CASES[id].capUsd, files: {}, material: { file: "photo.jpg", sha256: "0".repeat(64), bytes: 1 }, restore: { plan: FU_CASES[id].restorePlan, records: `runs/${id}/records.json`, recordsSha256: FU_CASES[id].recordsSha256 } }])),
  order: [...FU_ORDER],
  arm: { name: SPOT_ARM.name, env: { ...SPOT_ARM.env } },
  totalCapUsd: FU_TOTAL_USD,
  bundle: { file: "", sha256: "" },
  manifestSha256: "",
  materialsSha256: "",
  tree: {},
});

describe("the follow-ups freeze holds the approval's limits", () => {
  it("G1 and K1, $1.50 each, $3.00 in all, guidance off, turn 1 restored from pinned records: no problem", () => {
    expect(FU_ORDER).toEqual(["G1", "K1"]);
    expect(FU_TOTAL_USD).toBe(3);
    expect(FU_ORDER.reduce((s, id) => s + FU_CASES[id].capUsd, 0)).toBeLessThanOrEqual(FU_TOTAL_USD);
    expect(fuProblems(freeze())).toEqual([]);
  });
  it("a raised cap, another records file, a third case, a higher total or the guidance on: refused", () => {
    const f1 = freeze();
    f1.cases.G1.capUsd = 2;
    expect(fuProblems(f1).join()).toMatch(/G1: cap/);
    const f2 = freeze();
    f2.cases.K1.restore.recordsSha256 = "f".repeat(64);
    expect(fuProblems(f2).join()).toMatch(/K1: the restore is not pinned/);
    const f3 = freeze();
    f3.cases.G2 = { ...f3.cases.G1 };
    expect(fuProblems(f3).join()).toMatch(/exactly G1 and K1/);
    const f4 = freeze();
    f4.totalCapUsd = 4;
    expect(fuProblems(f4).join()).toMatch(/total cap/);
    const f5 = freeze();
    f5.arm.env = { TAMAR_GUIDANCE: "apply" };
    expect(fuProblems(f5).join()).toMatch(/guidance layer off/);
  });
  it("the runner is hashed with its approved id blanked; the restore plans count nothing", () => {
    const text = fs.readFileSync(path.join(root, FU_RUNNER), "utf8");
    expect(text).toMatch(/const APPROVED_SPOT2 = "[0-9a-f]*";/);
    expect(normalizeFuRunner(text)).toContain('const APPROVED_SPOT2 = "<spot2>"');
    for (const id of FU_ORDER) {
      const plan = JSON.parse(fs.readFileSync(path.join(root, FU_CASES[id].restorePlan), "utf8")) as { zeroUsage?: boolean; turns: Record<string, unknown> };
      expect(plan.zeroUsage).toBe(true);
      expect(Object.keys(plan.turns)).toEqual(["1"]);
    }
  });
  it("the lab order spot2-<n> starts lab-followups.mts with the first spot test's results", () => {
    const s = fs.readFileSync(path.join(root, "scripts/studio-lab/phase55/staging.mts"), "utf8");
    expect(s).toContain("/^spot2-\\d+$/.test(order)");
    expect(s).toContain('"scripts/tamar/cert/spot/lab-followups.mts", certKeyFile, priv, res, path.join(out, "7d3", "spot-1")');
  });
});

describe("the owner's message: no internal id", () => {
  it("piece, job and concept ids, uuids, asset hashes and picture marks are caught; prices, times and phones are not", () => {
    for (const bad of ["piece pr_35d3e4c0-aa", "job aj_9212a772", "dd_1a2b3c4d5e", "3f2a9c4e-1b2d-4c3e-9f8a-0123456789ab", "asset 0123456789abcdef01234567", "⟦see:media:x⟧"]) expect(bad).toMatch(INTERNAL_ID);
    for (const ok of ["₪240 למשתתף", "11:00–13:00", "052-3318890", "40 € a persona", "Corso tortellini domenica"]) expect(ok).not.toMatch(INTERNAL_ID);
  });
});

const SPOT1 = "/home/user/studio-final-archive/spot-1/files/runs";
describe.skipIf(!fs.existsSync(SPOT1))("the checker's follow-ups mode on the first spot test's own runs (turn 2 judged)", () => {
  const req = (c: CaseCheck, id: string, turn?: number) => c.requirements.filter((q) => q.id === id && (turn === undefined || q.turn === turn));
  it("K1: turn 1 is not judged; the story missing in turn 2 fails; each format's own critique not proven; not a restored run", () => {
    const c = checkCase("K1", path.join(SPOT1, "K1"), null, null, { judge: [2] });
    expect(c.requirements.filter((q) => q.turn === 1)).toEqual([]);
    expect(req(c, "format:story", 2)[0].status).toBe("fail");
    expect(req(c, "critique:own", 2)[0].status).toBe("not_proven");
    expect(req(c, "message:quality", 2)).toHaveLength(1);
    expect(req(c, "restored")[0].status).toBe("fail");
    expect(req(c, "time")[0].detail).toMatch(/turn 2: \d+ s/);
  });
});
