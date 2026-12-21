/**
 * 7D.5 fix: the budget on every path of an ad job. The hard cap is never passed, what is kept ahead is released
 * when a stage can no longer happen, and a turn that runs out of money closes with an answer, never an error.
 * A scripted model (real-sized usage), no network, no money.
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("./db");
const B = await import("./modules/economy/budget");
const OB = await import("./modules/economy/outputBudget");
const L = await import("./llm");
await import("./modules/design/adJob"); // registers the job's step resolver (phase → task, what is kept ahead)
const { default: Anthropic } = await import("@anthropic-ai/sdk");

const M = "claude-opus-5-5";
let n = 0;
function workspace(cap: number) {
  const ws = `w${++n}`;
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, "x", "he", "pro");
  B.setCap("business_month", ws, cap);
  return ws;
}
function job(ws: string, phase: "planning" | "creative" | "critique" | "fixes") {
  db()
    .prepare("INSERT INTO ad_jobs (id, workspace_id, status, request, brief, phases, created_at, updated_at) VALUES (?,?,'open','r','{}',?,?,?)")
    .run(`aj_${ws}`, ws, JSON.stringify([{ phase, at: 1 }]), 1, 1);
}
const setPhase = (ws: string, phase: string) => db().prepare("UPDATE ad_jobs SET phases = ? WHERE workspace_id = ?").run(JSON.stringify([{ phase, at: 1 }]), ws);
function judged(ws: string, k: number) {
  for (let i = 0; i < k; i++)
    db().prepare("INSERT INTO design_critiques (id, workspace_id, subject, round, media_id, tech, blind, judgement, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(`c${ws}${i}`, ws, "s", i + 1, "m", "[]", "{}", "{}", 2);
}
const spend = (ws: string, usd: number) => {
  const r = B.reserve({ ws, kind: "llm", what: "earlier", estUsd: usd });
  if (!r.ok) throw new Error(r.message);
  B.settle(r.id, usd);
};
const settled = (ws: string) => (db().prepare("SELECT COALESCE(SUM(cost_usd),0) AS s FROM budget_ledger WHERE workspace_id = ? AND state = 'settled'").get(ws) as { s: number }).s;
const open = (ws: string) => (db().prepare("SELECT count(*) AS n FROM budget_ledger WHERE workspace_id = ? AND state = 'reserved'").get(ws) as { n: number }).n;

// A conversation like the stopped one: ~19k tokens, two pictures.
const CHARS = 39400;
const IMG = 2;

beforeAll(() => setDb(openDb(":memory:")));
beforeEach(() => OB.setStepResolver(() => null));

describe("what is kept ahead follows the stage", () => {
  it("technical fix (no critique yet): the critique and the finish are kept", async () => {
    const ws = workspace(1.0);
    job(ws, "fixes");
    const { openJob } = await import("./modules/design/adJob");
    expect(openJob(ws)).not.toBeNull();
    const real = await realResolver();
    OB.setStepResolver(real);
    expect(OB.stepOf(ws)).toEqual({ task: "fix", reserveAhead: ["critique", "final"] });
    expect(L.allowance(ws, M, CHARS, IMG, 32000)).toMatchObject({ ok: true, maxTokens: OB.OUTPUT_CAPS.fix });
  });

  it("7D.8: artistic fix after one judged critique: the re-critique is 'if the money allows', so the fix is not held back for it", async () => {
    const ws = workspace(1.0);
    job(ws, "fixes");
    judged(ws, 1);
    OB.setStepResolver(await realResolver());
    expect(OB.stepOf(ws).reserveAhead).toEqual(["final"]);
  });

  it("after the job's critiques were used, their money is released to the fixes and the finish", async () => {
    const ws = workspace(0.55);
    job(ws, "fixes");
    spend(ws, 0.12);
    OB.setStepResolver(await realResolver());
    const before = L.allowance(ws, M, CHARS, IMG, 32000).maxTokens;
    judged(ws, OB.CRITIQUES_PER_PIECE);
    expect(OB.stepOf(ws).reserveAhead).toEqual(["final"]);
    const after = L.allowance(ws, M, CHARS, IMG, 32000).maxTokens;
    expect(after).toBeGreaterThan(before);
    // The difference is exactly the critique's forecast.
    const a = OB.aheadUsd({ keep: ["critique"], conversationTokens: 0, model: { output: 20, cacheRead: 0.2, cacheWrite: 5 }, critic: { output: 20, cacheRead: 0.2, cacheWrite: 5 } });
    expect(Math.min(after, OB.OUTPUT_CAPS.fix) - before).toBeLessThanOrEqual(Math.ceil(a.critique / 20e-6));
  });

  it("a critique refused by the measured check is not a used critique (nothing is released for it)", async () => {
    const ws = workspace(1.0);
    job(ws, "fixes");
    db().prepare("INSERT INTO design_critiques (id, workspace_id, subject, round, media_id, tech, blind, judgement, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(`t${ws}`, ws, "s", 1, "m", "[]", null, null, 2);
    OB.setStepResolver(await realResolver());
    expect(OB.stepOf(ws).reserveAhead).toEqual(["critique", "final"]);
  });

  it("the re-critique itself keeps nothing ahead and is fitted to what is left", () => {
    const ws = workspace(1.0);
    spend(ws, 0.8);
    OB.setStepResolver(() => ({ task: "fix", reserveAhead: ["critique", "final"] }));
    const fit = L.allowance(ws, M, 23000, 1, 6000, "critique");
    expect(fit).toMatchObject({ ok: true });
    expect(fit.maxTokens).toBeLessThanOrEqual(6000);
  });
});

describe("the hard cap", () => {
  it("paid image tools count in the same cap: an image reservation shrinks the next step, and is refused past the cap", () => {
    const ws = workspace(0.6);
    OB.setStepResolver(() => ({ task: "creative", reserveAhead: ["critique", "final"] }));
    const before = L.allowance(ws, M, CHARS, IMG, 32000).maxTokens;
    const img = B.reserve({ ws, kind: "image", what: "gpt-image edit", estUsd: 0.1 });
    expect(img.ok).toBe(true);
    const after = L.allowance(ws, M, CHARS, IMG, 32000).maxTokens;
    expect(after).toBeLessThan(before);
    expect(B.reserve({ ws, kind: "image", what: "another", estUsd: 0.55 }).ok).toBe(false);
  });

  it("a failed call holds nothing: an API error is released, a broken stream is counted at its worst case", async () => {
    const ws = workspace(1.0);
    const h0 = B.headroom(ws)!.usd;
    await expect(L.budgeted(ws, "x", M, 0.2, async () => { throw new Anthropic.APIError(500, undefined, "boom", new Headers()); }, () => ({}))).rejects.toBeTruthy();
    expect(B.headroom(ws)!.usd).toBeCloseTo(h0, 6);
    await expect(L.budgeted(ws, "x", M, 0.2, async () => { throw new Error("stream broke"); }, () => ({}))).rejects.toBeTruthy();
    expect(B.headroom(ws)!.usd).toBeCloseTo(h0 - 0.2, 6);
    expect(open(ws)).toBe(0);
  });

  it("restart: a reservation left open by a crash keeps counting at its worst case, then is settled at it (never free)", () => {
    const ws = workspace(1.0);
    const r = B.reserve({ ws, kind: "llm", what: "crashed", estUsd: 0.3 });
    expect(r.ok).toBe(true);
    expect(B.headroom(ws)!.usd).toBeCloseTo(0.7, 6);
    db().prepare("UPDATE budget_ledger SET at = 0 WHERE workspace_id = ?").run(ws);
    expect(B.expireStale()).toBeGreaterThanOrEqual(1);
    expect(settled(ws)).toBeCloseTo(0.3, 6);
    expect(B.headroom(ws)!.usd).toBeCloseTo(0.7, 6);
  });

  it("parallel calls cannot both pass a cap only one fits under", async () => {
    const ws = workspace(0.5);
    const runs = [0.3, 0.3, 0.3].map((est) => L.budgeted(ws, "p", M, est, async () => { await new Promise((r) => setTimeout(r, 5)); return { u: { output_tokens: 100 } }; }, (x) => x.u).then(() => "ran", (e) => (L.isBudgetStop(e) ? "refused" : "error")));
    const got = await Promise.all(runs);
    expect(got.filter((g) => g === "ran")).toHaveLength(1);
    expect(got.filter((g) => g === "refused")).toHaveLength(2);
    expect(settled(ws)).toBeLessThanOrEqual(0.5);
  });
});

// ---- the agent loop with a scripted model ----
type Step = { tool?: string; text?: string; out: number; cacheRead?: number; cacheWrite?: number };
function script(steps: Step[]) {
  const seen: { max_tokens: number }[] = [];
  let k = 0;
  (L.llm().beta.messages as unknown as { stream: unknown }).stream = (params: { max_tokens: number }) => {
    seen.push({ max_tokens: params.max_tokens });
    const s = steps[Math.min(k++, steps.length - 1)];
    const content = [...(s.text ? [{ type: "text", text: s.text }] : []), ...(s.tool ? [{ type: "tool_use", id: `tu${k}`, name: s.tool, input: {} }] : [])];
    const message = { id: `m${k}`, type: "message", role: "assistant", model: M, content, stop_reason: s.tool ? "tool_use" : "end_turn", usage: { input_tokens: 2, output_tokens: s.out, cache_read_input_tokens: s.cacheRead ?? 20000, cache_creation_input_tokens: s.cacheWrite ?? 3000 } };
    return { on: () => undefined, finalMessage: async () => message };
  };
  return seen;
}
const tools = [{ name: "work", description: "d", schema: (await import("zod")).z.object({}), inputSchema: { type: "object" as const, properties: {} }, run: async () => "done ".repeat(2000) }];

describe("low balance in a turn", () => {
  it("closes with the model's own closing answer (no tool runs, no error, a valid transcript)", async () => {
    const ws = workspace(0.6);
    OB.setStepResolver(() => ({ task: "creative", reserveAhead: ["critique", "final"] }));
    script([{ tool: "work", out: 2000 }, { tool: "work", out: 2000 }, { tool: "work", out: 2000 }, { text: "סיכום: טיוטה אחת מוכנה, לא עברה ביקורת.", tool: "work", out: 400 }]);
    const r = await L.runToolLoop({ workspaceId: ws, feature: "agent", system: "s".repeat(30000), history: [{ role: "user", content: "x".repeat(9000) }], tools });
    expect(r.text).toContain("טיוטה אחת מוכנה");
    const last = r.appended.at(-1)!;
    expect(last.role).toBe("assistant");
    expect(JSON.stringify(last.content)).not.toContain("tool_use");
    expect(settled(ws)).toBeLessThanOrEqual(0.6);
    expect(open(ws)).toBe(0);
  });

  it("when not even the closing answer can be paid, the turn ends with a written note, not an error", async () => {
    const ws = workspace(0.3);
    OB.setStepResolver(() => ({ task: "creative", reserveAhead: [] }));
    script([{ tool: "work", out: 3000, cacheWrite: 30000 }, { text: "never", out: 100 }]);
    const r = await L.runToolLoop({ workspaceId: ws, feature: "agent", system: "s".repeat(20000), history: [{ role: "user", content: "x".repeat(20000) }], tools });
    expect(r.text).toMatch(/הכסף שהוקצב לעבודה הזאת לא מספיק/);
    expect(settled(ws)).toBeLessThanOrEqual(0.3);
  });

  it("the first step of a turn that cannot be paid is still refused with the budget error (nothing was done)", async () => {
    const ws = workspace(0.05);
    script([{ text: "x", out: 10 }]);
    await expect(L.runToolLoop({ workspaceId: ws, feature: "agent", system: "s".repeat(60000), history: [{ role: "user", content: "x" }], tools })).rejects.toSatisfy(L.isBudgetStop);
  });
});

async function realResolver() {
  // The job module's own resolver (it registers the same function at import).
  const mod = await import("./modules/design/adJob");
  return mod.stepFor;
}
