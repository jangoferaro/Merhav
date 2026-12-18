/** 7D.17 N9: pilot reconciliation, cost model, measurement record and next-test pricing (scripts/economy7d17). No network, no money. */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import * as P from "../../scripts/economy7d17/pilot";
import * as C from "../../scripts/economy7d17/costModel";
import * as M from "../../scripts/economy7d17/measure";
import * as T from "../../scripts/economy7d17/nextTest";
import { costOf } from "../llm";
import { PRICES } from "../../shared/plans";

const sealed = P.loadSealed();

describe("7D.16 pilot read back: 100 rows, 50 calls, $1.476", () => {
  it("splits the rows into 36 agent + 14 judge calls and 50 meter echoes of a known kind", () => {
    const r = P.reconcile(sealed);
    expect(r.rows).toBe(100);
    expect(r.uniqueCalls).toBe(50);
    expect(r.agentCalls).toBe(36);
    expect(r.judgeCalls).toBe(14);
    expect(r.echoes.streamCreate).toBe(36);
    expect(r.echoes.streamCreatePhases).toEqual(["agent"]);
    expect(r.echoes.parseCreate).toBe(14);
    expect(r.echoes.parseCreatePhases).toEqual(["judge"]);
    expect(r.echoes.everyEchoHasItsCall).toBe(true);
  });
  it("the real calls equal the budget ledger; the $1.945 excess is exactly the judging counted twice", () => {
    const r = P.reconcile(sealed);
    expect(r.shownUsd).toBeCloseTo(1.9454, 4);
    expect(r.realUsd).toBeCloseTo(r.ledgerUsd, 5);
    expect(r.realUsd).toBeCloseTo(1.476, 3);
    expect(r.excessUsd).toBeCloseTo(r.judgeUsd, 9);
    expect(r.byArm.A.usd).toBeCloseTo(0.466, 3);
    expect(r.byArm.B.usd).toBeCloseTo(0.540, 3);
    expect(r.judgeUsd).toBeCloseTo(0.469, 3);
  });
  it("every stored dollar figure is the product's own price of its tokens", () => {
    for (const c of P.dedupe(sealed.calls).unique) expect(costOf({ ...c, searches: 0 })).toBeCloseTo(c.usd, 6);
    expect(M.priceCheck(M.fromPilot(sealed))).toEqual([]);
  });
  it("no first call of a conversation read the cache, even with the same system text and tools (default config)", () => {
    const f = P.cacheFacts(sealed);
    expect(f.firstCallsWithCacheRead).toBe(0);
    expect(f.crossConversationPairs.length).toBeGreaterThanOrEqual(2);
    for (const p of f.crossConversationPairs) expect(p.secondCacheRead).toBe(0);
    expect(f.loopReadShare).toBeGreaterThan(0.9);
  });
});

describe("cost model on measured anchors", () => {
  it("reproduces the pilot's measured front-desk reply from its own anchors", () => {
    const a = C.anchors();
    expect(C.reproducePilotDeskReply()).toBeCloseTo(a.deskReplyUsdSingleTurn.v, 3);
    expect(C.replyUsd(1, false, { loopPerReply: 0 })).toBeCloseTo(a.deskFirstCallUsd.v, 4);
  });
  it("orders the cache cases as the prices imply: warm < central < cold, and CACHE_SPLIT only lowers cold turns", () => {
    const warm = C.conversationUsd({ warmShare: 1 }).meanPerReply;
    const mid = C.conversationUsd({}).meanPerReply;
    const cold = C.conversationUsd({ warmShare: 0 }).meanPerReply;
    expect(warm).toBeLessThan(mid);
    expect(mid).toBeLessThan(cold);
    expect(C.conversationUsd({ warmShare: 1, splitStableShare: 0.85 }).perReply.slice(1)).toEqual(C.conversationUsd({ warmShare: 1 }).perReply.slice(1));
    expect(C.conversationUsd({ splitStableShare: 0.85 }).meanPerReply).toBeLessThan(mid);
  });
  it("the $219.16 is the two markets' Business subscription before VAT, from shared/plans.ts", () => {
    expect(PRICES.he.business).toBe("₪949");
    expect(PRICES.it.business).toBe("€199");
    const r = C.revenueCheck();
    expect(r.he.usd).toBeCloseTo(949 / 1.18 / 3.6, 6);
    expect(r.it.usd).toBeCloseTo(199 * 1.08, 6);
    expect(r.avg219).toBeCloseTo(219.16, 2);
  });
  it("the busy month is split by tag and adds up; the plan caps E's volumes", () => {
    const b = C.busyBusiness();
    expect(b.capped.customer_turn + 65 * 9).toBeLessThanOrEqual(b.allowance.aiReplies);
    for (const s of b.rebuilt) {
      expect(s.byTag.measured + s.byTag.calculated + s.byTag.estimated).toBeCloseTo(s.modelUsd, 9);
      expect(s.totalUsd).toBeCloseTo(s.modelUsd + s.servicesUsd + s.feeUsd, 9);
    }
    expect(b.rebuilt[0].modelUsd).toBeLessThan(424.46);
  });
});

describe("measurement record", () => {
  it("aggregates delegated calls into the task they serve and reports what is still unmeasured", () => {
    const rs = M.fromPilot(sealed);
    const ag = M.aggregate(rs);
    const cmo = ag.find((a) => a.key.includes("cmo"))!;
    expect(cmo.delegationUsdShare).toBeGreaterThan(0);
    expect(ag.some((a) => a.key.includes("delegate"))).toBe(false);
    expect(P.sum(ag.map((a) => a.usd))).toBeCloseTo(P.reconcile(sealed).agentUsd, 9);
    const cov = Object.fromEntries(M.coverage(rs).map((c) => [c.id, c.present]));
    expect(cov).toMatchObject({ cold_first_reply: true, multi_turn: false, warm_later_reply: false, italian: false, retry: false, booking_done: false });
  });
  it("collections did not finish in the pilot, so its cost per finished task is unknown, not its cost per run", () => {
    const col = M.aggregate(M.fromPilot(sealed)).find((a) => a.key.includes("collections"))!;
    expect(col.tasksDone).toBe(0);
    expect(col.usdPerDoneTask).toBeNull();
  });
  it("reads the product's own usage rows, leaving what the product does not record empty", () => {
    const rs = M.fromUsageRows([{ workspace_id: "w", model: "claude-opus-5-5", input_tokens: 4, output_tokens: 186, cache_read_tokens: 0, cache_write_tokens: 5270, agent_key: "frontdesk", channel: "whatsapp", task: "t1", task_type: "agent:customer", cost_usd: null, basis: "measured", created_at: 1 }], "he");
    expect(rs[0].usd).toBeCloseTo(0.030086, 6);
    expect(rs[0].latencyMs).toBeNull();
    expect(rs[0].taskKind).toBe("customer_reply");
    expect(M.cacheState(rs[0])).toBe("cold");
  });
});

describe("next real test plan", () => {
  it("never reuses a sealed or pilot case id and covers the five payment-provider states", () => {
    const ids = T.SCENARIOS.map((s) => s.id);
    for (const k of Object.keys(P.ROLE_OF_CASE)) expect(ids).not.toContain(k);
    expect(ids.filter((i) => i.startsWith("S4"))).toHaveLength(5);
  });
  it("each option's totals add up, the caps sit above the expectation, and options grow in cost and runs", () => {
    const ps = T.OPTIONS.map((o) => T.price(o));
    for (const p of ps) {
      expect(p.agentUsd + p.judgeUsd).toBeCloseTo(p.expectedUsd, 9);
      expect(p.hardCapUsd).toBeGreaterThan(p.expectedUsd);
      for (const s of p.stages) expect(s.capUsd).toBe(T.capOf(s.expectedUsd));
    }
    expect(ps[0].expectedUsd).toBeLessThan(ps[1].expectedUsd);
    expect(ps[1].expectedUsd).toBeLessThan(ps[2].expectedUsd);
    expect(ps[0].minRunsPerCell).toBe(1);
  });
  it("states what all-pass runs can show (95% one-sided)", () => {
    expect(T.lowerBoundAllPass(1)).toBeCloseTo(0.05, 9);
    expect(T.lowerBoundAllPass(10)).toBeCloseTo(0.741, 3);
    expect(T.runsToShow(0.8)).toBe(14);
  });
  it("numbers.json is the build's current output", () => {
    const f = path.join(P.REPO, "docs/agents-audit/7d17/N9/numbers.json");
    const j = JSON.parse(fs.readFileSync(f, "utf8"));
    expect(j.pilot.reconcile.uniqueCalls).toBe(50);
    expect(j.nextTest.options.map((o: { expectedUsd: number }) => o.expectedUsd)).toEqual(T.OPTIONS.map((o) => Math.round(T.price(o).expectedUsd * 1e6) / 1e6));
  });
});
