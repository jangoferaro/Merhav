/**
 * 7D.13 E: cost metering per call (agent, task, route, tokens, cost, basis) and the monthly report. The budget's
 * behaviour must not change: the same caps, reservations, settle amounts and models with and without a metering scope.
 * A fake model, no network, no money.
 */
import { beforeAll, describe, expect, it } from "vitest";
process.env.ANTHROPIC_API_KEY ||= "test-not-a-key";
const { openDb, setDb, db } = await import("./db");
const B = await import("./modules/economy/budget");
const L = await import("./llm");
const { withMeter, currentMeter } = await import("./modules/economy/metering");
const { costReport, ledgerBasis } = await import("./modules/economy/costReport");
const { z } = await import("zod");
const { ENV } = await import("./env");

const USAGE = { input_tokens: 1200, output_tokens: 300, cache_read_input_tokens: 4000, cache_creation_input_tokens: 500 };
const usd = (u = USAGE, p = { i: 4, o: 20, cr: 0.2, cw: 5 }) => (u.input_tokens * p.i + u.output_tokens * p.o + u.cache_read_input_tokens * p.cr + u.cache_creation_input_tokens * p.cw) / 1e6;
const month = new Date().toISOString().slice(0, 7);

let n = 0;
function workspace() {
  const ws = `mw${++n}`;
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES (?,?,?,?,0)").run(ws, "x", "he", "business");
  return ws;
}

beforeAll(() => {
  setDb(openDb(":memory:"));
  const c = L.llm() as unknown as { messages: Record<string, unknown>; beta: { messages: Record<string, unknown> } };
  c.messages.parse = async (p: { model: string }) => ({ id: "f", model: p.model, content: [], stop_reason: "end_turn", usage: USAGE, parsed_output: { a: "ok" } });
  const msg = (p: { model: string }) => ({ id: "f", type: "message", role: "assistant", model: p.model, content: [{ type: "text", text: "שלום" }], stop_reason: "end_turn", usage: USAGE });
  c.beta.messages.stream = (p: { model: string }) => ({ on: () => undefined, finalMessage: async () => msg(p), abort: () => undefined });
});

const ledger = (ws: string) => db().prepare("SELECT task, kind, what, model, est_usd, cost_usd, state, agent_id FROM budget_ledger WHERE workspace_id = ? ORDER BY at, rowid").all(ws) as Record<string, unknown>[];
const usage = (ws: string) => db().prepare("SELECT * FROM usage WHERE workspace_id = ? ORDER BY id").all(ws) as Record<string, unknown>[];

describe("the budget is unchanged by metering", () => {
  it("reserve/settle: the same amounts and the same refusals with and without a scope; only the agent is added", () => {
    const run = (ws: string) => {
      B.setCap("business_month", ws, 1);
      const a = B.reserve({ ws, kind: "llm", what: "x", model: "claude-opus-5-5", estUsd: 0.6 });
      const b = B.reserve({ ws, kind: "llm", what: "x", model: "claude-opus-5-5", estUsd: 0.6 });
      if (a.ok) B.settle(a.id, 0.25);
      const c = B.reserve({ ws, kind: "llm", what: "x", estUsd: 0.6 });
      return { a: a.ok, b: b.ok ? "ok" : (b as { level: string }).level, c: c.ok, used: B.used("business_month", ws), rows: ledger(ws).map(({ agent_id: _, ...r }) => r) };
    };
    const plain = run(workspace());
    const ws2 = workspace();
    const metered = withMeter({ agentId: "ag1", agentKey: "frontdesk", channel: "widget" }, () => run(ws2));
    expect(metered).toEqual(plain);
    expect(plain).toMatchObject({ a: true, b: "business_month", c: true, used: 0.85 });
    expect(ledger(ws2).every((r) => r.agent_id === "ag1")).toBe(true);
  });

  it("a structured call: the same model, reservation, settle amount and tokens inside a metering scope", async () => {
    const Out = z.object({ a: z.string() });
    const call = (ws: string) => L.generateStructured({ workspaceId: ws, feature: "blog", schema: Out, system: "s", prompt: "p" });
    const w1 = workspace();
    const w2 = workspace();
    await call(w1);
    await withMeter({ agentId: "ag2", agentKey: "cmo", channel: "web" }, () => call(w2));
    const strip = (r: Record<string, unknown>) => ({ kind: r.kind, what: r.what, model: r.model, est: r.est_usd, cost: r.cost_usd, state: r.state });
    expect(ledger(w2).map(strip)).toEqual(ledger(w1).map(strip));
    expect(ledger(w1)[0]).toMatchObject({ model: ENV.model, state: "settled" });
    expect(ledger(w1)[0].cost_usd).toBeCloseTo(usd(), 6);
    const [u1] = usage(w1);
    const [u2] = usage(w2);
    for (const k of ["feature", "model", "input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"]) expect(u2[k]).toEqual(u1[k]);
    expect(u1).toMatchObject({ agent_id: "", route: "blog", task_type: "blog", basis: "measured" });
    expect(u2).toMatchObject({ agent_id: "ag2", agent_key: "cmo", channel: "web", route: "blog", basis: "measured" });
    expect(u2.cost_usd as number).toBeCloseTo(usd(), 6);
  });

  it("a model outside the price table is priced as the main model and marked estimated", () => {
    const ws = workspace();
    L.recordUsage(ws, "niqqud", USAGE, "claude-something-new");
    expect(usage(ws)[0]).toMatchObject({ basis: "estimated_price", route: "niqqud" });
    expect(usage(ws)[0].cost_usd as number).toBeCloseTo(usd(), 6);
    L.recordUsage(ws, "niqqud", USAGE, "claude-haiku-5-5");
    expect(usage(ws)[1].cost_usd as number).toBeCloseTo(usd(USAGE, { i: 0.1, o: 0.5, cr: 0.01, cw: 0.125 }), 6);
  });

  it("scopes nest: the inner agent wins, the outer channel stays; outside, nothing", () => {
    expect(currentMeter()).toEqual({});
    withMeter({ agentId: "ceo", channel: "web", taskType: "routine:x" }, () =>
      withMeter({ agentId: "copy", agentKey: "copywriter" }, () => expect(currentMeter()).toEqual({ agentId: "copy", agentKey: "copywriter", channel: "web", taskType: "routine:x" }))
    );
  });
});

describe("an agent turn is metered to its agent, task and route", () => {
  it("customer turn on WhatsApp: agent, catalog key, channel, task id, route agent-customer, cost", async () => {
    const ws = workspace();
    const { installTeam } = await import("./modules/team");
    const { listAgents, runAgentTurn } = await import("./modules/agents");
    installTeam(ws);
    const a = listAgents(ws).find((x) => x.catalog_key === "frontdesk") ?? listAgents(ws)[0];
    await runAgentTurn({ agent: a, channel: "whatsapp", history: [], userText: "יש תור מחר?", customerContact: "+972500000001" });
    const rows = usage(ws).filter((r) => String(r.feature).startsWith("agent:"));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]).toMatchObject({ agent_id: a.id, agent_key: a.catalog_key, channel: "whatsapp", route: "agent-customer", basis: "measured", model: ENV.customerModel });
    expect(String(rows[0].task)).toMatch(/^t_/);
    expect(ledger(ws).filter((r) => String(r.what).startsWith("agent:")).every((r) => r.agent_id === a.id)).toBe(true);
    const rep = costReport({ month, ws });
    const line = rep.byAgent.find((l) => l.agentId === a.id)!;
    expect(line.calls).toBe(rows.length);
    expect(line.usd).toBeCloseTo(rows.length * usd(), 4);
    expect(rep.byTaskType.find((l) => l.key === "agent-customer")?.calls).toBe(rows.length);
  });

  it("a routine is metered under its name", async () => {
    const ws = workspace();
    const { installTeam } = await import("./modules/team");
    const { listAgents, runAgentTurn } = await import("./modules/agents");
    installTeam(ws);
    const a = listAgents(ws)[0];
    await withMeter({ taskType: "routine:reminders" }, () => runAgentTurn({ agent: a, channel: "routine", history: [], userText: "הכן תזכורות" }));
    expect(usage(ws)[0]).toMatchObject({ task_type: "routine:reminders", route: "agent-routine", channel: "routine" });
  });
});

describe("the monthly report: measured vs estimated, nothing counted twice", () => {
  it("a settled call counts once (its usage row); a failed try, an open reservation and a picture without usage are estimated", () => {
    const ws = workspace();
    withMeter({ agentId: "agX" }, () => {
      const ok = B.reserve({ ws, kind: "llm", what: "blog", model: "claude-opus-5-5", estUsd: 0.5 });
      if (ok.ok) B.settle(ok.id, usd());
      L.recordUsage(ws, "blog", USAGE, "claude-opus-5-5");
      const failed = B.reserve({ ws, kind: "llm", what: "blog", estUsd: 0.3 });
      if (failed.ok) B.settle(failed.id, 0.3, "failed try: stream broke");
      B.reserve({ ws, kind: "llm", what: "blog", estUsd: 0.2 }); // still open
      const img = B.reserve({ ws, kind: "image", what: "image gpt-image-2", model: "gpt-image-2", estUsd: 0.05 });
      if (img.ok) B.settle(img.id, 0.05);
      const img2 = B.reserve({ ws, kind: "image", what: "image gpt-image-2", model: "gpt-image-2", estUsd: 0.05 });
      if (img2.ok) B.settle(img2.id, 0.042);
      const gone = B.reserve({ ws, kind: "llm", what: "blog", estUsd: 0.4 });
      if (gone.ok) B.release(gone.id, "api error 529");
    });
    const r = costReport({ month, ws });
    expect(r.measuredUsd).toBeCloseTo(usd() + 0.042, 4);
    expect(r.estimatedUsd).toBeCloseTo(0.3 + 0.2 + 0.05, 4);
    expect(r.totalUsd).toBeCloseTo(usd() + 0.042 + 0.55, 4);
    expect(r.label).toMatch(/^measured \$.* \+ estimated \$/);
    expect(r.byAgent).toHaveLength(1);
    expect(r.byAgent[0]).toMatchObject({ agentId: "agX" });
    expect(r.byBusiness[0].key).toBe(ws);
  });

  it("the admin view adds every business; rows from before 7D.13 are priced from their tokens", () => {
    const ws = workspace();
    db().prepare("INSERT INTO usage (workspace_id, feature, model, input_tokens, output_tokens, created_at) VALUES (?,?,?,?,?,?)").run(ws, "blog", "claude-opus-5-5", 1000, 100, Date.now());
    const all = costReport({ month });
    const line = all.byBusiness.find((l) => l.key === ws)!;
    expect(line.usd).toBeCloseTo((1000 * 4 + 100 * 20) / 1e6, 6);
    expect(line.measuredUsd).toBe(line.usd);
    expect(all.byBusiness.length).toBeGreaterThan(3);
  });

  it("ledger basis rules", () => {
    expect(ledgerBasis({ kind: "llm", state: "settled", note: "", est_usd: 1, cost_usd: 0.2 })).toBe("skip");
    expect(ledgerBasis({ kind: "llm", state: "released", note: "", est_usd: 1, cost_usd: 0 })).toBe("skip");
    expect(ledgerBasis({ kind: "llm", state: "settled", note: "open after a crash: counted at its worst case", est_usd: 1, cost_usd: 1 })).toBe("estimated");
    expect(ledgerBasis({ kind: "image", state: "settled", note: "", est_usd: 0.05, cost_usd: 0.05 })).toBe("estimated");
    expect(ledgerBasis({ kind: "image", state: "settled", note: "", est_usd: 0.05, cost_usd: 0.04 })).toBe("measured");
  });
});

describe("paid services without tokens are metered as estimates", () => {
  it("speech: a usage row with characters, the estimated price, the agent in scope; the report counts it as estimated", async () => {
    const ws = workspace();
    const realFetch = globalThis.fetch;
    const saved = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "test-not-a-key";
    globalThis.fetch = (async () => new Response(new Uint8Array([1, 2, 3]))) as typeof fetch;
    try {
      const { speak } = await import("./modules/tts");
      const audio = await withMeter({ workspaceId: ws, agentId: "agV", channel: "whatsapp" }, () => speak("Buongiorno, a domani alle dieci.", "it", { workspaceId: ws, engine: "openai-tts" }));
      expect(audio.length).toBe(3);
    } finally {
      globalThis.fetch = realFetch;
      if (saved === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = saved;
    }
    const [u] = usage(ws);
    expect(u).toMatchObject({ route: "tts", model: "gpt-4o-mini-tts", basis: "estimated_service", service_unit: "char", agent_id: "agV", input_tokens: 0 });
    expect(u.cost_usd as number).toBeCloseTo((u.service_units as number) * 15e-6, 9);
    const r = costReport({ month, ws });
    expect(r.measuredUsd).toBe(0);
    expect(r.estimatedUsd).toBeCloseTo(u.cost_usd as number, 4);
  });

  it("a picture made inside an agent's turn is the business's, from the scope; with no business at all it is kept as unattributed", async () => {
    const { recordService } = await import("./modules/economy/serviceMeter");
    const ws = workspace();
    withMeter({ workspaceId: ws, agentId: "agD" }, () => recordService({ route: "image-generate", model: "gpt-image-2", units: 1 }));
    expect(usage(ws)[0]).toMatchObject({ agent_id: "agD", cost_usd: 0.05, service_unit: "image" });
    recordService({ route: "stt", model: "gpt-4o-transcribe", units: 2 });
    expect(usage("_unattributed").at(-1)).toMatchObject({ route: "stt", cost_usd: 0.012 });
  });
});
