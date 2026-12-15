/**
 * 7D.5 acceptance stop, replayed from the real ledger of business 01 (פריים חוזר, lab run accept7d5-3).
 *
 * The nine calls are replayed with their billed usage (input, cache read, cache write, output) under the run's
 * $1.10 cap, in the job's phases as they were (no job yet, planning, creative). The tenth call was refused with
 * $0.5149 left and the turn died with an error: no answer to the owner, and the runner took it for a fault of the
 * system and stopped before businesses 02 and 03.
 *
 * The system prompt is sized so the old character-based estimate of the tenth call is what the lab logged
 * (18,960 tokens, $0.0948 at the cache-write price).
 *
 * What must hold now:
 *   - the turn ends with a closing answer to the owner, not an error (so the runner goes on);
 *   - the hard cap is unchanged: every call's reservation covers its real worst case, and nothing passes the cap;
 *   - the money kept ahead is priced as it will be billed (less than the $0.4168 held before).
 * A scripted model, no network, no money.
 */
import { beforeAll, describe, expect, it } from "vitest";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("./db");
const OB = await import("./modules/economy/outputBudget");
const B = await import("./modules/economy/budget");
const L = await import("./llm");
const { z } = await import("zod");

const WS = "x7d4ad-01";
/** The real billed usage of the 9 calls: [output, cache read, cache write, input]. */
const REAL: [number, number, number, number][] = [
  [942, 0, 19952, 4],
  [1127, 19952, 2850, 2],
  [1827, 22802, 2205, 2],
  [1905, 25007, 7800, 2],
  [577, 32807, 8106, 2],
  [288, 40913, 711, 2],
  [2371, 41624, 1149, 2],
  [3554, 42773, 4523, 2],
  [804, 47296, 5208, 2],
];
const PHASE = ["chat", "planning", "planning", "planning", "planning", "creative", "creative", "creative", "creative", "creative"] as const;
const CLOSING = "סיכום לבעלים: הטיוטה של 'המדבקה הריקה' לא מוכנה לפרסום.";

let calls = 0;
const reserved: number[] = [];
beforeAll(() => {
  setDb(openDb(":memory:"));
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(WS, "פריים חוזר", "he", "pro");
  B.setCap("business_month", WS, 1.1);
  OB.setStepResolver(() => {
    const p = PHASE[Math.min(calls, PHASE.length - 1)];
    return p === "chat" ? null : { task: p, reserveAhead: ["critique", "final"] };
  });
  (L.llm().beta.messages as unknown as { stream: unknown }).stream = (p: { max_tokens: number }) => {
    const k = calls++;
    const r = REAL[k];
    const row = db().prepare("SELECT est_usd FROM budget_ledger WHERE workspace_id = ? ORDER BY at DESC, rowid DESC LIMIT 1").get(WS) as { est_usd: number } | undefined;
    if (row) reserved.push(row.est_usd);
    const content = r ? [{ type: "tool_use", id: `t${k}`, name: "step", input: {} }] : [{ type: "text", text: CLOSING }];
    const usage = r ? { input_tokens: r[3], output_tokens: r[0], cache_read_input_tokens: r[1], cache_creation_input_tokens: r[2] } : { input_tokens: 2, output_tokens: 700, cache_read_input_tokens: 52506, cache_creation_input_tokens: 900 };
    void p;
    return { on: () => undefined, finalMessage: async () => ({ id: `m${k}`, type: "message", role: "assistant", model: "claude-opus-5-5", content, stop_reason: r ? "tool_use" : "end_turn", usage }) };
  };
});

describe("the turn that stopped business 01, replayed", () => {
  it("ends with a closing answer to the owner instead of an error, under the cap", async () => {
    const tools = [{ name: "step", description: "d", schema: z.object({}), inputSchema: { type: "object" as const, properties: {} }, run: async () => "done" }];
    const r = await L.runToolLoop({ workspaceId: WS, feature: "agent", system: "s".repeat(47000), history: [{ role: "user", content: "brief" }], tools, maxIterations: 20 });
    expect(r.text).toContain(CLOSING);
    // The same nine calls were billed as in the lab: $0.5851.
    const spent = (db().prepare("SELECT SUM(cost_usd) AS s FROM budget_ledger WHERE workspace_id = ? AND state = 'settled'").get(WS) as { s: number }).s;
    expect(spent).toBeGreaterThan(0.5851);
    expect(spent).toBeLessThanOrEqual(1.1);
    expect((db().prepare("SELECT count(*) AS n FROM budget_ledger WHERE workspace_id = ? AND state = 'reserved'").get(WS) as { n: number }).n).toBe(0);
    // The history the owner's next message continues from is valid: no tool call left without its result.
    expect(JSON.stringify(r.appended.at(-1)?.content)).not.toContain("tool_use");
  });

  it("every reservation covered the call's real worst case (input at the cache-write price, the whole allowance)", () => {
    const rows = db().prepare("SELECT est_usd, cost_usd FROM budget_ledger WHERE workspace_id = ? ORDER BY at, rowid").all(WS) as { est_usd: number; cost_usd: number }[];
    REAL.forEach(([, read, write, input], k) => {
      const inputWorst = ((read + write + input) * 5) / 1e6;
      expect(rows[k].est_usd).toBeGreaterThanOrEqual(inputWorst);
      expect(rows[k].cost_usd).toBeLessThanOrEqual(rows[k].est_usd);
    });
  });

  it("keeps ahead what the critique and the finish will really cost, not $0.4168", () => {
    const a = OB.aheadUsd({ keep: ["critique", "final"], conversationTokens: 53400, model: { output: 20, cacheRead: 0.2, cacheWrite: 5 }, critic: { output: 20, cacheRead: 0.2, cacheWrite: 5 } });
    expect(a.total).toBeLessThan(0.4168);
    // ...and still above what they cost in 7D.4 (a critique pair $0.097 at most, a closing answer $0.034 at most).
    expect(a.critique).toBeGreaterThan(0.097);
    expect(a.final).toBeGreaterThan(0.034);
  });
});
