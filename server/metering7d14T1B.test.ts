/**
 * 7D.14 T1B: second review of 7D.13 E metering. Two holes found, each proven here before the fix:
 *
 * 1. A refusal fallback (llm.ts sends `fallbacks: "default"` on Opus 5.5): the API bills the declined attempt AND the
 *    fallback attempt, each at its own model's price, and reports them in usage.iterations; the top-level usage covers
 *    only the attempt that produced the message. The usage row and the budget settle read the top level only, at the
 *    requested model's price: the declined attempt was lost and the fallback priced as Opus 5.5 and labelled measured.
 * 2. A picture drawn from the owner's studio screen (or a word film) is made outside an agent turn: its usage row went to
 *    "_unattributed" instead of the business that asked for it.
 * A fake model and a fake image endpoint, no network, no money.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("./db");
const L = await import("./llm");

const month = new Date().toISOString().slice(0, 7);
let n = 0;
function workspace() {
  const ws = `fb${++n}`;
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, "x", "he", "business");
  return ws;
}
const usage = (ws: string) => db().prepare("SELECT model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, basis FROM usage WHERE workspace_id = ? ORDER BY id").all(ws) as Record<string, unknown>[];
const ledger = (ws: string) => db().prepare("SELECT cost_usd, state FROM budget_ledger WHERE workspace_id = ?").all(ws) as { cost_usd: number; state: string }[];

// The declined attempt on the requested model, then the fallback model that served the message.
const declined = { type: "message", model: "claude-opus-5-5", input_tokens: 2000, output_tokens: 150, cache_read_input_tokens: 0, cache_creation_input_tokens: 1000 };
const served = { type: "fallback_message", model: "claude-opus-4-8", input_tokens: 2100, output_tokens: 400, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const FALLBACK_USAGE = { input_tokens: 2100, output_tokens: 400, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, iterations: [declined, served] };
const opus55 = (u: typeof declined) => (u.input_tokens * 4 + u.output_tokens * 20 + u.cache_read_input_tokens * 0.2 + u.cache_creation_input_tokens * 5) / 1e6;
const opus48 = (u: typeof served) => (u.input_tokens * 5 + u.output_tokens * 25 + u.cache_read_input_tokens * 0.5 + u.cache_creation_input_tokens * 6.25) / 1e6;

beforeAll(() => setDb(openDb(":memory:")));

describe("refusal fallback: both attempts are metered and settled, each at its own model's price", () => {
  it("the usage rows: one per attempt, with its model, tokens and cost", () => {
    const ws = workspace();
    L.recordUsage(ws, "agent:x", FALLBACK_USAGE as never, "claude-opus-5-5");
    const rows = usage(ws);
    expect(rows.map((r) => r.model)).toEqual(["claude-opus-5-5", "claude-opus-4-8"]);
    expect(rows[0]).toMatchObject({ input_tokens: 2000, output_tokens: 150, cache_write_tokens: 1000, basis: "measured" });
    expect(rows[0].cost_usd).toBeCloseTo(opus55(declined), 9);
    expect(rows[1]).toMatchObject({ input_tokens: 2100, output_tokens: 400, basis: "measured" });
    expect(rows[1].cost_usd).toBeCloseTo(opus48(served), 9);
  });

  it("the budget settles the sum of both attempts", async () => {
    const ws = workspace();
    await L.budgeted(ws, "agent:x", "claude-opus-5-5", 1, async () => ({ usage: FALLBACK_USAGE }), (m) => m.usage as never);
    const l = ledger(ws);
    expect(l).toHaveLength(1);
    expect(l[0].cost_usd).toBeCloseTo(opus55(declined) + opus48(served), 9);
  });

  it("no fallback: exactly as before (one row, the top-level usage; server tool-loop iterations are already in the top level)", () => {
    const ws = workspace();
    const u = { input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 4000, cache_creation_input_tokens: 500, iterations: [{ type: "message", input_tokens: 600, output_tokens: 100, cache_read_input_tokens: 2000, cache_creation_input_tokens: 500 }, { type: "message", input_tokens: 600, output_tokens: 200, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 }] };
    L.recordUsage(ws, "agent:x", u as never, "claude-opus-5-5");
    const rows = usage(ws);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ model: "claude-opus-5-5", input_tokens: 1200, output_tokens: 300, cache_read_tokens: 4000, cache_write_tokens: 500 });
  });
});

describe("pictures made outside an agent turn belong to the business that asked", () => {
  it("createImageFromScratch: the usage row is the business's, not _unattributed", async () => {
    const ws = workspace();
    process.env.OPENAI_API_KEY = "test-not-a-key";
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ data: [{ b64_json: png.toString("base64") }] }), { status: 200 }));
    try {
      const { createImageFromScratch } = await import("./modules/studio/index");
      await createImageFromScratch(ws, "a cup of coffee", "square");
    } finally {
      fetchMock.mockRestore();
      delete process.env.OPENAI_API_KEY;
    }
    const rows = db().prepare("SELECT workspace_id, route, basis FROM usage WHERE route = 'image-generate'").all() as { workspace_id: string }[];
    expect(rows).toEqual([{ workspace_id: ws, route: "image-generate", basis: "estimated_service" }]);
    expect(month).toMatch(/^\d{4}-\d{2}$/);
  });
});
