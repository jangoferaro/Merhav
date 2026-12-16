/**
 * 7D.13 studio prep: (1) every dollar in a run says how it is known, so an estimate is never reported as a
 * measurement; (2) the caps the real acceptance run sets ($1.50 per business, $7.50 for the run) are refused by the
 * product's own ledger before a call goes out; (3) the real runner refuses to start without its explicit switch.
 * No model, no money, no network.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "studio13-"));
process.env.DATA_DIR = tmp;
const { ENV } = await import("./env");
ENV.dataDir = tmp;
const { db } = await import("./db");
const B = await import("./modules/economy/budget");
const C = await import("../scripts/studio-lab/phase7d13/costBasis");

const ws = (id: string) => {
  db().prepare("INSERT OR IGNORE INTO workspaces (id, name, business_description, locale, plan, created_at, profile) VALUES (?,?,?,?,'business',?,?)").run(id, id, "", "he", Date.now(), "{}");
  return id;
};
const take = (w: string, kind: "llm" | "image", what: string, est: number) => {
  const r = B.reserve({ ws: w, kind, what, estUsd: est });
  if (!r.ok) throw new Error(r.message);
  return r.id;
};

describe("7D.13 measured vs estimated cost", () => {
  it("labels each ledger row by how its cost is known", () => {
    const w = ws("cb1");
    B.settle(take(w, "llm", "design_plan", 0.2), 0.0585); // priced from the usage the API reported
    B.settle(take(w, "image", "ai-image", 0.0084), 0.0084); // no usage from the picture service: the estimate
    B.settle(take(w, "image", "ai-image", 0.0084), 0.0331); // usage reported: measured
    B.settle(take(w, "llm", "design_fix", 0.3), 0.3, "failed try: stream broke"); // may have been billed: worst case
    take(w, "llm", "design_critic_judge", 0.12); // still open
    B.release(take(w, "llm", "design_concepts", 0.4), "api error 529"); // never billed
    const c = C.classify(C.ledgerRows(db(), w), false);
    expect(c.lines.map((l) => l.basis)).toEqual(["measured", "price_table_only", "measured", "worst_case_billed", "open_reservation", "released"]);
    expect(c.measuredUsd).toBeCloseTo(0.0916, 6);
    expect(c.estimatedUsd).toBeCloseTo(0.0084 + 0.3 + 0.12, 6);
    expect(c.totalUsd).toBeCloseTo(c.measuredUsd + c.estimatedUsd, 9);
    expect(c.label).toMatch(/^measured \$0\.0916 \+ estimated \$0\.4284 = \$0\.5200$/);
  });

  it("a crash-closed reservation is a worst-case estimate, not a measurement", () => {
    const w = ws("cb2");
    take(w, "llm", "design_produce", 0.25);
    db().prepare("UPDATE budget_ledger SET at = at - 3600000 WHERE workspace_id = ?").run(w);
    expect(B.expireStale()).toBeGreaterThanOrEqual(1);
    const c = C.classify(C.ledgerRows(db(), w), false);
    expect(c.lines[0].basis).toBe("worst_case_crash");
    expect(c.measuredUsd).toBe(0);
    expect(c.label).toContain("estimated $0.2500");
  });

  it("a dry run is simulated whatever its rows say: nothing was paid", () => {
    const w = ws("cb3");
    B.settle(take(w, "llm", "design_plan", 0.2), 0.0585);
    const c = C.classify(C.ledgerRows(db(), w), true);
    expect(c.lines[0].basis).toBe("simulated");
    expect(c.measuredUsd).toBe(0);
    expect(c.label).toMatch(/^simulated: .*nothing was paid/);
  });
});

describe("7D.13 the acceptance run's caps hold before a call goes out", () => {
  it("$1.50 per business: the call that would cross it is refused, the business below it is not", () => {
    const a = ws("cap_a");
    const b = ws("cap_b");
    B.setCap("business_month", a, 1.5, "test");
    B.setCap("business_month", b, 1.5, "test");
    for (let i = 0; i < 5; i++) B.settle(take(a, "llm", "design_produce", 0.28), 0.28); // $1.40
    const over = B.reserve({ ws: a, kind: "image", what: "ai-image", estUsd: 0.2083 });
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.level).toBe("business_month");
    expect(B.reserve({ ws: a, kind: "image", what: "ai-image", estUsd: 0.054 }).ok).toBe(true); // $1.454 fits
    expect(B.reserve({ ws: b, kind: "image", what: "ai-image", estUsd: 0.2083 }).ok).toBe(true);
  });

  it("$7.50 for the run: open reservations count at their worst case, across businesses", () => {
    const run = Array.from({ length: 6 }, (_, i) => ws(`run_${i}`));
    const spentBefore = B.used("system_month", run[0]);
    B.setCap("system_month", "*", spentBefore + 7.5, "test");
    for (const w of run.slice(0, 5)) B.setCap("business_month", w, 1.5, "test");
    for (const w of run.slice(0, 5)) for (let i = 0; i < 5; i++) take(w, "llm", "design_produce", 0.3); // 5 × $1.50 held, none settled
    const sixth = B.reserve({ ws: run[5], kind: "llm", what: "design_plan", estUsd: 0.01 });
    expect(sixth.ok).toBe(false);
    if (!sixth.ok) expect(sixth.level).toBe("system_month");
    B.setCap("system_month", "*", null);
  });
});

describe("7D.13 the real acceptance runner", () => {
  it("refuses to start without its explicit switch, and without keys in the environment", () => {
    const script = path.join(import.meta.dirname, "../scripts/studio-lab/phase7d13/accept5-real.mts");
    const env = { ...process.env, ACCEPT5_REAL: "", ANTHROPIC_API_KEY: "", OPENAI_API_KEY: "" };
    const r1 = spawnSync("npx", ["tsx", script, tmp, path.join(tmp, "out1")], { env, encoding: "utf8" });
    expect(r1.status).toBe(2);
    expect(r1.stderr).toMatch(/refused: this run spends money/);
    const r2 = spawnSync("npx", ["tsx", script, tmp, path.join(tmp, "out2")], { env: { ...env, ACCEPT5_REAL: "yes" }, encoding: "utf8" });
    expect(r2.status).toBe(2);
    expect(r2.stderr).toMatch(/keys are not in this machine's environment/);
    expect(fs.existsSync(path.join(tmp, "out1"))).toBe(false);
  }, 60_000);
});
