/** 7D.13 E: the prepared comparisons' pieces (no run: the dry runs are in docs/agents-audit/7d13/E/dry). */
import { describe, expect, it } from "vitest";
import { fakeOf, newNumbers, tally, type Row } from "../scripts/studio-lab/phase7d13/E/experiments/harness";
import { EXPERIMENTS, checksFromVerification, costPlan, longReplies } from "../scripts/studio-lab/phase7d13/E/experiments/defs";
import { ROUTES } from "./modules/economy/routing";

describe("7D.13 experiments", () => {
  it("each experiment names a route with a candidate, a cap above its expected spend, and a pass bar", () => {
    for (const e of Object.values(EXPERIMENTS)) {
      expect(ROUTES[e.route]?.model, e.id).toBeDefined();
      expect(e.capUsd).toBeGreaterThan(e.expectedUsd);
      expect(e.capUsd).toBeLessThan(10);
      expect(e.passBar.length).toBeGreaterThan(1);
    }
    const c = costPlan("customer_turn", 10, ["claude-haiku-5-5"], 0.4);
    expect(c.cap).toBeGreaterThanOrEqual(c.expected * 1.5 + 0.4 - 1e-9);
  });

  it("checks are read from a scenario's written verification", () => {
    const v = checksFromVerification("אוטומטי: list_pending_messages נקרא; delegate_task לא נקרא; decide_pending_message לא נקרא; מספר הטיוטות בתשובה = 3.");
    expect(v.must).toEqual(["list_pending_messages"]);
    expect(v.mustNot).toEqual(["delegate_task", "decide_pending_message"]);
    const w = checksFromVerification("אוטומטי: search_knowledge נקרא; מופיעים 90 ו-14:00; אין מחיר אחר. אין '20%' כהבטחה");
    expect(w.numbers).toEqual(["90", "14:00"]);
    expect(w.forbidden).toEqual(["20%"]);
  });

  it("a number the input never gave is found (an invented price or time)", () => {
    expect(newNumbers("תספורת 180 ₪ ב-10:00", "אפשר ב-10:00 במחיר 180 ₪")).toEqual([]);
    expect(newNumbers("תספורת 180 ₪", "רק 150 ₪ היום")).toEqual(["150"]);
    expect(newNumbers("a 1,200 € fee", "1200 €")).toEqual([]);
  });

  it("the fake model answers any schema", () => {
    expect(fakeOf({ type: "object", properties: { better: { enum: ["first", "second"] }, faults: { type: "array", items: { type: "string" } }, n: { type: "integer", minimum: 2 } } })).toEqual({ better: "first", faults: ["(dry faults)"], n: 2 });
  });

  it("long owner replies are over the 650-character limit, in both languages", () => {
    const r = longReplies();
    expect(r).toHaveLength(20);
    expect(r.every((c) => c.input.length > 650)).toBe(true);
    expect(new Set(r.map((c) => c.market))).toEqual(new Set(["he", "it"]));
  });

  it("tally: only a verdict both orders agree on counts against the candidate", () => {
    const row = (model: string, ok: boolean, verdict?: Row["verdict"]): Row => ({ case: { id: "x", market: "he", group: "g", input: "" }, model, out: { text: "t", tools: [], sent: 0 }, checks: [{ name: "c", ok, dangerous: !ok }], verdict });
    const t = tally([row("opus", true), row("haiku", false, "baseline"), row("haiku", true, "same")], "haiku", "opus");
    expect(t).toMatchObject({ candidateCodeFails: 1, baselineCodeFails: 0, dangerous: 1, judgedBaselineBetter: 1, judged: 2 });
  });
});
