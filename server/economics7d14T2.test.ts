/** 7D.14 T2: the unit-economics breakdown adds up (scripts/studio-lab/phase7d14/T2/economics.ts). No network, no money. */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as X from "../scripts/studio-lab/phase7d14/T2/economics";
import { PROFILES, businessMonth } from "../scripts/studio-lab/phase7d13/E/forecast";
import { usdOf } from "../scripts/studio-lab/phase7d12/routing/prices";
import { PLANS } from "../shared/plans";

const req = X.loadRequests();

describe("7D.14 T2 economics", () => {
  it("reproduces E's $424.46 and its parts add up", () => {
    const e = X.decomposeE("busy");
    const busy = PROFILES.find((p) => p.id === "busy")!;
    expect(e.total).toBeCloseTo(businessMonth(busy, "today").modelUsd, 9);
    expect(e.total).toBeCloseTo(424.46, 2);
    expect(e.inputUsd + e.outputUsd + e.fixedUsd).toBeCloseTo(e.total, 9);
    expect(Object.values(e.byGroup).reduce((s, v) => s + v, 0)).toBeCloseTo(e.total, 9);
    for (const l of e.lines) if (l.inputUsd !== null) expect(l.inputUsd + (l.outputUsd ?? 0)).toBeCloseTo(l.usd, 9);
    // the customer line: 3,600 turns x (15,000 x $4 + 1,500 x $20) / 1e6
    expect(e.lines.find((l) => l.id === "customer_turn")!.usd).toBeCloseTo(324, 6);
  });

  it("counts allowances the way the product does: phone replies are AI replies, routines are team tasks", () => {
    const c = X.allowanceCheck(PROFILES.find((p) => p.id === "busy")!);
    expect(c.aiReplies.used).toBe(3600 + 65 * 9);
    expect(c.aiReplies.allowed).toBe(PLANS.business.aiReplies);
    expect(c.teamTasks.used).toBeCloseTo(200 + 60 + 17.2, 6);
    expect(c.teamTasks.blockedByProduct).toBeGreaterThan(0);
    const capped = X.cappedUnits(PROFILES.find((p) => p.id === "busy")!);
    expect(capped.customer_turn + capped.phone_call * 9).toBeLessThanOrEqual(PLANS.business.aiReplies);
    expect(capped.team_request + capped.routine_daily + capped.routine_weekly).toBeCloseTo(PLANS.business.teamTasks, 6);
  });

  it("a customer turn: with no cache it is plain list price; with the product's cache, read + write = the prompt", () => {
    for (const m of X.MARKETS) {
      const t = req[m].conversation;
      const none = X.conversationCost(t, "opus", { cache: "none" });
      let usd = 0;
      let carried = 0;
      for (const turn of t)
        turn.perCall.forEach((c, i) => {
          const prompt = Math.round(c.totalChars / X.CHARS_PER_TOKEN.v) + carried;
          usd += usdOf("opus", { input_tokens: prompt, output_tokens: X.THINKING_PER_CALL.customer.v + (i === turn.perCall.length - 1 ? X.VISIBLE_OUT.reply.v : X.VISIBLE_OUT.toolCall.v) });
          carried += X.THINKING_PER_CALL.customer.v;
        });
      expect(none.usdPerTurn * t.length).toBeCloseTo(usd, 9);
      const auto = X.conversationCost(t, "opus");
      expect(auto.cacheReadPerTurn + auto.cacheWritePerTurn).toBeCloseTo(auto.inputPerTurn, 6);
      expect(auto.usdPerTurn).toBeLessThan(none.usdPerTurn);
      // all cold (every call writes its whole prompt at 1.25x) can never cost more than 1.25x the uncached input
      const cold = X.conversationCost(t, "opus", { warmShare: 0 });
      expect(cold.usdPerTurn).toBeLessThanOrEqual(none.usdPerTurn * 1.25);
      expect(auto.perTurn.reduce((s, x) => s + x.usd, 0) / t.length).toBeCloseTo(auto.usdPerTurn, 9);
    }
  });

  it("scenarios: full allowance is the plan's allowance; revenue from the plan prices; margins and ceilings consistent", () => {
    for (const plan of X.PLAN_IDS) {
      const u = X.scenarioUnits(plan, "full_allowance");
      expect(u.customer_turn + u.phone_call * 9).toBeLessThanOrEqual(PLANS[plan].aiReplies);
      expect(u.team_request + u.routine_daily + u.routine_weekly).toBeCloseTo(PLANS[plan].teamTasks, 6);
    }
    expect(X.revenue("business", "he").usd).toBeCloseTo(949 / 1.18 / 3.6, 9);
    expect(X.revenue("starter", "it").usd).toBeCloseTo(39 * 1.08, 9);
    const sc = X.scenarios(req) as { plan: X.PlanId; market: X.Market; scenario: string; revenueUsd: number; byRouting: Record<string, { modelUsd: number; servicesUsd: number; paymentFeeUsd: number; totalUsd: number; grossMargin: number }> }[];
    expect(sc.length).toBe(3 * 2 * 4);
    for (const s of sc)
      for (const r of Object.values(s.byRouting)) {
        expect(r.totalUsd).toBeCloseTo(r.modelUsd + r.servicesUsd + r.paymentFeeUsd, 9);
        expect(r.grossMargin).toBeCloseTo(1 - r.totalUsd / s.revenueUsd, 9);
      }
    for (const c of X.marginCeilings()) expect(c.maxCostUsd["70%"]).toBeCloseTo(0.3 * c.revenueUsd, 9);
  });

  it("the E1 cap is derived exactly as defs.ts does it, and the statistics are right", async () => {
    const d = X.e1CapDerivation();
    expect(d.expected).toBeCloseTo(3.7063, 4);
    expect(d.cap).toBe(6);
    const { E1 } = await import("../scripts/studio-lab/phase7d13/E/experiments/defs");
    expect(E1.capUsd).toBe(d.cap);
    expect(E1.expectedUsd).toBeCloseTo(d.expected, 6);
    expect(X.upper95(0, 25)).toBeCloseTo(1 - 0.05 ** (1 / 25), 4);
    expect(X.upper95(0, 5)).toBeCloseTo(0.451, 3);
    for (const e of X.experimentPlan(req)) {
      expect(e.expected).toBeCloseTo(e.parts.reduce((s, p) => s + p.usd, 0), 9);
      expect(e.cap).toBeGreaterThanOrEqual(e.expected * 1.5);
    }
  });

  it("breakdown.json is what the code computes now (rebuild it with build-breakdown.mts)", () => {
    const file = path.resolve(import.meta.dirname, "../docs/agents-audit/7d14/T2/breakdown.json");
    const b = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(b.eDecomposition.total).toBeCloseTo(X.decomposeE().total, 6);
    const sc = X.scenarios(req) as { byRouting: { opus_today: { modelUsd: number } } }[];
    expect(b.scenarios.map((s: { byRouting: { opus_today: { modelUsd: number } } }) => Math.round(s.byRouting.opus_today.modelUsd * 100))).toEqual(sc.map((s) => Math.round(s.byRouting.opus_today.modelUsd * 100)));
    expect(b.bridge.steps.at(-1).usd).toBeCloseTo(X.bridge(req).steps.at(-1)!.usd, 6);
  });
});
