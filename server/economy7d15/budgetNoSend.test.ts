/**
 * 7D.15 (found by 7D.14 T5 in the browser): a model call that never left the server (no key / no credentials) was
 * settled in the budget at its full worst-case estimate, so a configuration outage ate a business's budget as
 * "estimated" spend (~$1.29 in one failed onboarding). Nothing was sent, nothing can be billed: the reservation is
 * released. A broken stream after the request was sent keeps the worst case (it may have been billed).
 */
import { beforeAll, describe, expect, it } from "vitest";
const { openDb, setDb, db } = await import("../db");
const { budgeted } = await import("../llm");
const Anthropic = (await import("@anthropic-ai/sdk")).default;

beforeAll(() => setDb(openDb(":memory:")));

const ledger = (ws: string) => db().prepare("SELECT state, cost_usd AS cost, note FROM budget_ledger WHERE workspace_id = ?").all(ws) as { state: string; cost: number | null; note: string }[];

describe("budget: a call that was never sent costs nothing", () => {
  it("missing credentials: released, $0", async () => {
    const ws = "nosend1";
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, "Demo", "he", "business");
    const err = new Anthropic.AnthropicError('Could not resolve authentication method. Expected either apiKey or authToken to be set.');
    await expect(budgeted(ws, "test", "claude-opus-5-5", 0.32, async () => { throw err; }, () => ({ input_tokens: 0, output_tokens: 0 }))).rejects.toBe(err);
    const rows = ledger(ws);
    expect(rows).toHaveLength(1);
    expect(rows[0].state).toBe("released");
  });

  it("a stream broken after sending: still the worst case (unchanged)", async () => {
    const ws = "nosend2";
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, "Demo", "it", "business");
    const err = new Error("stream ended unexpectedly");
    await expect(budgeted(ws, "test", "claude-opus-5-5", 0.32, async () => { throw err; }, () => ({ input_tokens: 0, output_tokens: 0 }))).rejects.toBe(err);
    const rows = ledger(ws);
    expect(rows[0].state).toBe("settled");
    expect(rows[0].note).toMatch(/failed try/);
  });
});
