/**
 * 7D.2: the live precedence run and its hard cap, with a simulated model (no network, no cost).
 * Proves the wiring and the cap; says nothing about what the real model answers.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain } = await import("../regression-agents/fakeSdk");
const { openDb, setDb } = await import("../db");
const { ENV } = await import("../env");
const { llm } = await import("../llm");
const { installSpendGuard, ledgerSpent, BudgetStop } = await import("./spendGuard");
const { runPrecedenceLive } = await import("./precedenceLive");
const { PRECEDENCE_CASES } = await import("./precedenceCases");

(ENV as { market?: unknown }).market = null;
const PRICE = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };
const ledger = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ev-")), "ledger.jsonl");
const okJudge = async () => ({ must: [{ pass: true }], mustNot: [{ violated: false }] });

describe("precedence live run under a hard cap (simulated model)", () => {
  it("runs all 12 cases when the cap allows, and records every call in the ledger", async () => {
    setDb(openDb(":memory:"));
    const file = ledger();
    const g = installSpendGuard(llm(), { capUsd: 0.5, ledgerFile: file, price: PRICE, maxOutputTokens: 1500 });
    setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 1000, output_tokens: 100 } }));
    const r = await runPrecedenceLive(g.spent, okJudge);
    expect(r.cases).toBe(PRECEDENCE_CASES.length);
    expect(r.notRun).toBe(0);
    expect(r.errors).toBe(0);
    expect(fs.readFileSync(file, "utf8").trim().split("\n").length).toBeGreaterThanOrEqual(12);
    expect(r.spentUsd).toBeLessThanOrEqual(0.5);
  });

  it("stops before a call that could pass the cap; the rest are 'not run', never 'passed'; spent stays under the cap", async () => {
    setDb(openDb(":memory:"));
    const file = ledger();
    const g = installSpendGuard(llm(), { capUsd: 0.1, ledgerFile: file, price: PRICE, maxOutputTokens: 1500 });
    setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 3000, output_tokens: 1000 } })); // $0.032 a call
    const r = await runPrecedenceLive(g.spent, okJudge);
    expect(r.notRun).toBeGreaterThan(0);
    expect(r.passed + r.notRun + r.failed + r.errors).toBe(12);
    expect(ledgerSpent(file)).toBeLessThanOrEqual(0.1);
  });

  it("a second run with the same ledger counts what the first spent (a crash does not reset the budget)", async () => {
    const file = ledger();
    fs.writeFileSync(file, JSON.stringify({ usd: 0.49 }) + "\n");
    installSpendGuard(llm(), { capUsd: 0.5, ledgerFile: file, price: PRICE, maxOutputTokens: 1500 });
    await expect((async () => llm().messages.create({ model: "m", max_tokens: 10000, messages: [{ role: "user", content: "x" }] } as never))()).rejects.toBeInstanceOf(BudgetStop);
  });

  it("lowers each call's output allowance to the guard's maximum and turns SDK retries off", async () => {
    const file = ledger();
    installSpendGuard(llm(), { capUsd: 0.5, ledgerFile: file, price: PRICE, maxOutputTokens: 1500 });
    const params = { model: "m", max_tokens: 16000, messages: [{ role: "user", content: "x" }] };
    setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 10, output_tokens: 10 } }));
    await llm().messages.create(params as never).catch(() => {});
    expect(params.max_tokens).toBe(1500);
    expect((llm() as unknown as { maxRetries: number }).maxRetries).toBe(0);
  });

  it("7D.3/7D.5: calls on their way at once count together: a parallel call gets only what is left, and none when too little is", async () => {
    const file = ledger();
    installSpendGuard(llm(), { capUsd: 0.5, ledgerFile: file, price: PRICE, maxOutputTokens: 15000 }); // worst case about $0.30 a call
    setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 10, output_tokens: 10 } }));
    const p = { model: "m", max_tokens: 15000, messages: [{ role: "user", content: "x" }] };
    const first = llm().beta.messages.stream({ ...p } as never);
    // 7D.5: the second call is no longer refused outright: its allowance is lowered to what the $0.20 left pays.
    const second = { ...p };
    const s2 = llm().beta.messages.stream(second as never);
    expect(second.max_tokens).toBeLessThan(10000);
    expect(second.max_tokens).toBeGreaterThan(9000);
    // Nothing useful is left for a third: refused before it is made.
    expect(() => llm().beta.messages.stream({ ...p } as never)).toThrow(BudgetStop);
    await s2.finalMessage();
    await first.finalMessage();
    await new Promise((r) => setTimeout(r, 0));
    expect(() => llm().beta.messages.stream({ ...p } as never)).not.toThrow();
  });
  it("7D.3: a picture counts as a picture (about 2,500 tokens), not as its base64 text", async () => {
    const file = ledger();
    installSpendGuard(llm(), { capUsd: 0.1, ledgerFile: file, price: PRICE, maxOutputTokens: 1500 });
    setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 10, output_tokens: 10 } }));
    const big = "A".repeat(3_000_000); // a 2 MB picture would be ~1M "tokens" as text: far over a $0.10 cap
    const p = { model: "m", max_tokens: 1500, messages: [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: big } }, { type: "text", text: "x" }] }] };
    expect(() => llm().beta.messages.stream(p as never)).not.toThrow();
    // ...while the same bytes sent as text are refused before any call
    const asText = { ...p, messages: [{ role: "user", content: big }] };
    expect(() => llm().beta.messages.stream(asText as never)).toThrow(BudgetStop);
  });
});
