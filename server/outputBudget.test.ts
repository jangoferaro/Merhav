/**
 * 7D.5 part 4 (proof 6): the output allowance follows the task and the remaining budget, keeps money for the
 * critique and the final answer, and refuses only when not even a useful floor fits. No model, no money.
 */
import { beforeAll, describe, expect, it } from "vitest";
const { openDb, setDb, db } = await import("./db");
const { fitOutput, OUTPUT_CAPS, OUTPUT_FLOOR, setStepResolver } = await import("./modules/economy/outputBudget");
const B = await import("./modules/economy/budget");
const { allowance } = await import("./llm");

const OUT = 20 / 1e6; // $ per output token (Opus 5.5)
beforeAll(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('low','x','he','pro',0)").run();
});

describe("fitOutput", () => {
  it("takes the task's cap, not a fixed 12,000 or 32,000", () => {
    expect(fitOutput({ task: "final", askedTokens: 32000, remainingUsd: null, inputUsd: 0.05, outUsdPerToken: OUT })).toEqual({ ok: true, maxTokens: OUTPUT_CAPS.final, limitedBy: "task" });
    expect(fitOutput({ task: "creative", askedTokens: 32000, remainingUsd: 5, inputUsd: 0.05, outUsdPerToken: OUT })).toEqual({ ok: true, maxTokens: 12000, limitedBy: "task" });
    expect(fitOutput({ task: "critique", askedTokens: 4000, remainingUsd: 5, inputUsd: 0.01, outUsdPerToken: OUT })).toEqual({ ok: true, maxTokens: 4000, limitedBy: "asked" });
  });

  it("lowers the allowance to what is left after the input and the money kept ahead", () => {
    // $0.20 left, input $0.05, $0.05 kept for the critique and the finish: $0.10 pays 5,000 tokens.
    expect(fitOutput({ task: "creative", askedTokens: 32000, remainingUsd: 0.2, inputUsd: 0.05, outUsdPerToken: OUT, reserveAheadUsd: 0.05 })).toEqual({ ok: true, maxTokens: 5000, limitedBy: "budget" });
  });

  it("refuses with the reason when the step would eat the money of the critique and the finish", () => {
    const r = fitOutput({ task: "fix", askedTokens: 32000, remainingUsd: 0.12, inputUsd: 0.05, outUsdPerToken: OUT, reserveAheadUsd: 0.05 });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.why).toMatch(/kept for the critique and the final answer/);
    // The finish itself is never blocked by money kept for itself.
    expect(fitOutput({ task: "final", askedTokens: 32000, remainingUsd: 0.12, inputUsd: 0.05, outUsdPerToken: OUT })).toEqual({ ok: true, maxTokens: 3000, limitedBy: "task" });
    const none = fitOutput({ task: "final", askedTokens: 32000, remainingUsd: 0.06, inputUsd: 0.05, outUsdPerToken: OUT });
    expect(!none.ok && none.why).toMatch(/cannot pay this final step/);
    expect(OUTPUT_FLOOR).toBe(1500);
  });
});

describe("allowance in the product (business budget, open job's phase)", () => {
  it("a business near its cap still gets a smaller step instead of a refusal, and the finish is protected", () => {
    B.setCap("business_month", "low", 0.45);
    // Before 7D.5 every agent step reserved 32,000 output tokens ($0.64 at Opus prices, plus its input): under a
    // $0.45 cap the very first step was refused. Now an ordinary step gets its task's cap.
    setStepResolver(() => null);
    // RC check E01: the chat cap is 32,000 again (as in production); under this cap the step is lowered to what the
    // money left pays instead of being refused.
    const first = allowance("low", "claude-opus-5-5", 20000, 1, 32000);
    expect(first).toMatchObject({ ok: true, limitedBy: "budget" });
    expect(first.ok && first.maxTokens).toBeGreaterThanOrEqual(OUTPUT_FLOOR);
    expect(first.ok && first.maxTokens).toBeLessThan(OUTPUT_CAPS.chat);
    // In an open job's creative phase, money is kept for the critique and the finish: the step is smaller.
    const chat = allowance("low", "claude-opus-5-5", 20000, 1, 32000).maxTokens;
    setStepResolver(() => ({ task: "creative", reserveAhead: ["critique", "final"] }));
    const fit = allowance("low", "claude-opus-5-5", 20000, 1, 32000);
    expect(fit.limitedBy).toBe("budget");
    const creative = fit.maxTokens;
    expect(creative).toBeLessThan(chat);
    expect(creative).toBeGreaterThanOrEqual(OUTPUT_FLOOR);
    // Spend most of it: the creative step is refused, the final answer still runs.
    const r = B.reserve({ ws: "low", kind: "llm", what: "earlier", estUsd: 0.22 });
    if (r.ok) B.settle(r.id, 0.22);
    expect(() => allowance("low", "claude-opus-5-5", 20000, 1, 32000)).toThrow();
    expect(allowance("low", "claude-opus-5-5", 20000, 1, 32000, "final")).toMatchObject({ ok: true });
    setStepResolver(() => null);
  });
});
