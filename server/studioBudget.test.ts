import { afterEach, describe, expect, it } from "vitest";
import { BudgetError, costOf, inputBound, installBudgetGuard, readUsage } from "./modules/studio/budget";

const PRICES = { anthropic: { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5, perSearch: 0.01 }, openai: { in: 0.75, out: 4.5 } };
const ALLOW = { anthropic: ["/v1/messages"], openai: ["/v1/responses"] };
const realFetch = globalThis.fetch;
let sent: string[] = [];

/** A stand-in for the services: answers with the usage given, never leaves the process. */
function fake(answer: (url: string) => Response | Promise<Response>) {
  sent = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    sent.push(url);
    return answer(url);
  }) as typeof fetch;
}
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const claude = (max_tokens: number, text = "שלום") => ({ method: "POST", body: JSON.stringify({ model: "claude-opus-5-5", max_tokens, messages: [{ role: "user", content: text }] }) });

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("the budget guard", () => {
  it("charges what the service reports, at the given prices", async () => {
    fake(() => json({ usage: { input_tokens: 1000, output_tokens: 500 } }));
    const g = installBudgetGuard({ capUsd: 10, prices: PRICES, allow: ALLOW });
    const r = await fetch("https://api.anthropic.com/v1/messages", claude(1000));
    await r.text();
    await g.settle();
    expect(g.spent()).toBeCloseTo((1000 * 4 + 500 * 20) / 1e6, 9);
    expect(g.ledger[0]).toMatchObject({ kind: "reserve", status: "sent" });
    expect(g.ledger[1]).toMatchObject({ kind: "settle", provider: "anthropic", status: 200, model: "claude-opus-5-5" });
    g.uninstall();
  });

  it("refuses a request whose worst case would pass the cap, before it is sent", async () => {
    fake(() => json({ usage: { input_tokens: 10, output_tokens: 10 } }));
    // 16,000 output tokens at $20 per million = $0.32 worst case: more than a $0.30 cap.
    const g = installBudgetGuard({ capUsd: 0.3, prices: PRICES, allow: ALLOW });
    await expect(fetch("https://api.anthropic.com/v1/messages", claude(16_000))).rejects.toBeInstanceOf(BudgetError);
    expect(sent).toEqual([]);
    expect(g.ledger[0]).toMatchObject({ status: "blocked", chargedUsd: 0 });
    g.uninstall();
  });

  it("checks every attempt, retries included, against what was already spent", async () => {
    fake(() => json({ usage: { input_tokens: 0, output_tokens: 10_000 } }));
    // Each call: worst case ~$0.2, real cost $0.2. A $0.5 cap lets two through and stops the third.
    const g = installBudgetGuard({ capUsd: 0.5, prices: PRICES, allow: ALLOW });
    for (let i = 0; i < 2; i++) await (await fetch("https://api.anthropic.com/v1/messages", claude(10_000))).text();
    await expect(fetch("https://api.anthropic.com/v1/messages", claude(10_000))).rejects.toBeInstanceOf(BudgetError);
    expect(sent.length).toBe(2);
    expect(g.spent()).toBeCloseTo(0.4, 6);
    g.uninstall();
  });

  it("reads usage from a stream of events", () => {
    const sse = [
      'event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":1200,"output_tokens":1,"cache_read_input_tokens":300}}}',
      'event: message_delta\ndata: {"type":"message_delta","usage":{"output_tokens":800}}',
    ].join("\n\n");
    expect(readUsage("anthropic", sse)).toEqual({ input: 1200, output: 800, cacheRead: 300, cacheWrite: 0, searches: 0 });
    expect(readUsage("openai", JSON.stringify({ usage: { input_tokens: 900, output_tokens: 1500 } }))).toMatchObject({ input: 900, output: 1500 });
  });

  it("an answer without readable usage keeps its whole reservation; a refused one costs nothing", async () => {
    fake((u) => (u.includes("responses") ? json({ error: "bad" }, 400) : new Response("not json")));
    const g = installBudgetGuard({ capUsd: 10, prices: PRICES, allow: ALLOW });
    await (await fetch("https://api.anthropic.com/v1/messages", claude(1000))).text();
    await (await fetch("https://api.openai.com/v1/responses", { method: "POST", body: JSON.stringify({ model: "gpt-5.4-mini", max_output_tokens: 2500 }) })).text();
    await g.settle();
    const settled = g.ledger.filter((e) => e.kind === "settle");
    expect(settled[0].chargedUsd).toBe(0); // usage unreadable: the reservation stays charged
    expect(g.ledger[0].chargedUsd).toBeGreaterThan(0);
    expect(settled[1]).toMatchObject({ status: 400 });
    expect(g.spent()).toBeCloseTo(g.ledger[0].chargedUsd, 9); // the refused one cost nothing
    g.uninstall();
  });

  it("refuses every paid endpoint the run does not allow (images, music, speech)", async () => {
    fake(() => json({}));
    const g = installBudgetGuard({ capUsd: 10, prices: PRICES, allow: ALLOW });
    await expect(fetch("https://api.openai.com/v1/images/generations", { method: "POST", body: "{}" })).rejects.toBeInstanceOf(BudgetError);
    await expect(fetch("https://api.elevenlabs.io/v1/music", { method: "POST", body: "{}" })).rejects.toBeInstanceOf(BudgetError);
    expect(sent).toEqual([]);
    // Anything that is not an AI service passes untouched.
    await fetch("https://example.com/font.woff2");
    expect(sent).toEqual(["https://example.com/font.woff2"]);
    g.uninstall();
  });

  it("counts input high: images at a fixed allowance, text by characters", () => {
    const img = "A".repeat(50_000);
    expect(inputBound(JSON.stringify({ image_url: `data:image/jpeg;base64,${img}`, text: "שלום" }))).toBeGreaterThanOrEqual(12_000);
    expect(inputBound("abc")).toBe(3);
    expect(costOf(PRICES.openai, { input: 1e6, output: 1e6 })).toBeCloseTo(5.25, 9);
  });
});

describe("the budget guard across a restart", () => {
  it("a request in flight when the process dies stays charged at its worst case", async () => {
    let entries: { chargedUsd: number }[] = [];
    fake(() => new Promise<Response>(() => {})); // the answer never comes
    const g = installBudgetGuard({ capUsd: 10, prices: PRICES, allow: ALLOW, onEntry: (e) => entries.push(e) });
    void fetch("https://api.anthropic.com/v1/messages", claude(1000));
    await new Promise((r) => setTimeout(r, 10));
    // What a new process reads back from the ledger file:
    const before = entries.reduce((s, e) => s + e.chargedUsd, 0);
    expect(before).toBeGreaterThanOrEqual((1000 * 20) / 1e6);
    g.uninstall();
  });
  it("counts what an earlier process spent", async () => {
    fake(() => json({ usage: { input_tokens: 0, output_tokens: 10 } }));
    const g = installBudgetGuard({ capUsd: 1, spentBefore: 0.9, prices: PRICES, allow: ALLOW });
    await expect(fetch("https://api.anthropic.com/v1/messages", claude(10_000))).rejects.toBeInstanceOf(BudgetError);
    expect(sent).toEqual([]);
    g.uninstall();
  });
});
