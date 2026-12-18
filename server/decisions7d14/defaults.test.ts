/**
 * 7D.14-T6: the owner's product decisions (verbatim): "אין להשבית אוטומטית סוכנים קיימים או לשנות את השירות
 * לעסקים קיימים ללא החלטה מפורשת."
 *
 * 7D.13 brought two service changes for existing businesses that were still waiting for that decision:
 *   (1) free_channel_handoff: on Free, a customer's WhatsApp / e-mail goes to the owner with no AI answer;
 *   (2) pause_over_allowance: agents over the plan's allowance are paused (nightly step, plan page, any turn).
 * Each is now behind a switch that is OFF by default (system: DECISION_<KEY>=on; per business: an override
 * the platform admin sets, audited). OFF = today's production behaviour. ON = the 7D.13 behaviour, unchanged
 * (plans7d13/agentLimit.test.ts runs with the switch on).
 *
 * Dummy businesses only (he1 Asia/Jerusalem, it1 Europe/Rome), scripted model, no network.
 * Level: code-proof (real installers, real turn entry, real scheduler routine and nightly step).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db, openDb, setDb, newId, now } = await import("../db");
const { ENV } = await import("../env");
const { installTeam, ceoOf } = await import("../modules/team");
const { saveAgent, runAgentTurn, findOrCreateConversation, getAgent, listAgents, specialistsOf } = await import("../modules/agents");
const { agentLimitState, enforceAgentLimit, pauseAgent, resumeAgent, chooseActiveAgents } = await import("../modules/agentLimit");
const { runRoutine } = await import("../scheduler");
const { dueEntitlements } = await import("../modules/entitlements");
const { usageCounts } = await import("../plans");
const { decisionOn, setBusinessDecision, DECISIONS } = await import("../productDecisions");

const DAY = 864e5;
function business(id: string, locale: "he" | "it") {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, trial_ends_at, trial_full, created_at) VALUES (?,?,?,'free',?,1,0)").run(id, locale === "he" ? "סטודיו הדגמה" : "Studio Demo", locale, now() + 10 * DAY);
  installTeam(id);
}
const endTrial = (id: string, plan: string) => db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = ? WHERE id = ?").run(plan, now() - DAY, id);
const pausedRows = (id: string) => db().prepare("SELECT id, paused FROM agents WHERE workspace_id = ? AND paused <> ''").all(id) as { id: string; paused: string }[];
const desk = (ws: string) => listAgents(ws).find((a) => a.widget_enabled)!;
const ENVS = ["DECISION_FREE_CHANNEL_HANDOFF", "DECISION_PAUSE_OVER_ALLOWANCE"];

beforeEach(() => {
  for (const k of ENVS) delete process.env[k];
  Object.assign(ENV, { publicUrl: "https://app.example", adminEmails: [] });
  setDb(openDb(":memory:"));
  calls.length = 0;
  setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
  business("he1", "he");
  business("it1", "it");
});
afterEach(() => {
  for (const k of ENVS) delete process.env[k];
});

describe("the registry", () => {
  it("both pending decisions are listed, default off, each with its system switch", () => {
    expect(Object.keys(DECISIONS).sort()).toEqual(["free_channel_handoff", "pause_over_allowance"]);
    for (const d of Object.values(DECISIONS)) expect(d.default).toBe(false);
    expect(DECISIONS.free_channel_handoff.env).toBe("DECISION_FREE_CHANNEL_HANDOFF");
    expect(DECISIONS.pause_over_allowance.env).toBe("DECISION_PAUSE_OVER_ALLOWANCE");
    expect(decisionOn("he1", "pause_over_allowance")).toBe(false);
  });
});

describe.each([
  ["he1", "starter", 8],
  ["it1", "free", 2],
] as const)("default (no decision): %s on %s after a 31-agent trial keeps production behaviour", (ws, plan, limit) => {
  it("no agent is paused: not by the plan page, not by the nightly step, not by a turn", async () => {
    endTrial(ws, plan);
    expect(enforceAgentLimit(ws)).toEqual({ paused: [], resumed: [] });
    await dueEntitlements();
    const s = agentLimitState(ws);
    expect(s).toMatchObject({ limit, active: 31, total: 31, paused: [] });
    expect(pausedRows(ws)).toEqual([]);
    expect(db().prepare("SELECT count(*) AS n FROM activity WHERE workspace_id = ? AND kind = 'plan'").get(ws)).toEqual({ n: 0 });
  });

  it("every agent still works: a team task, delegation, a routine", async () => {
    endTrial(ws, plan);
    const ceo = ceoOf(ws)!;
    const spec = listAgents(ws).find((a) => a.parent_id && !a.widget_enabled && a.id !== ceo.id)!;
    await runAgentTurn({ agent: getAgent(ws, spec.id)!, channel: "web", history: [], userText: ws === "he1" ? "כתבו פוסט" : "Scrivi un post", byOwner: true }).catch((e) => {
      // Free has no team allowance for some kinds; what matters is that it is not refused as "paused".
      expect((e as { key?: string }).key).not.toBe("err.agentPaused");
    });
    expect(listAgents(ws).every((a) => !a.paused)).toBe(true);
    const heads = listAgents(ws).filter((a) => specialistsOf(ws, a.id).length);
    expect(heads.length).toBeGreaterThan(0);
    const rid = newId();
    db().prepare("INSERT INTO routines (id, workspace_id, agent_id, name, prompt, every_minutes, enabled, next_run_at, created_at) VALUES (?,?,?,?,?,?,1,0,0)").run(rid, ws, spec.id, "r", "report", 60);
    calls.length = 0;
    const out = await runRoutine(rid);
    expect(out).not.toMatch(/paused|מושהה|in pausa/i);
  });

  it("the plan still blocks a NEW agent over the allowance, counting every agent as production does", () => {
    endTrial(ws, plan);
    expect(usageCounts(ws).agents).toBe(31);
    expect(() => saveAgent(ws, { name: "x", role: "specialist", tools: [], description: "", instructions: "", rules: "", widget_enabled: false, greeting: "" })).toThrow(expect.objectContaining({ key: "err.planLimit" }));
  });

  it("an agent the owner pauses comes back whenever the owner resumes it; pausing does not free a place", () => {
    endTrial(ws, plan);
    const one = listAgents(ws).find((a) => a.id !== ceoOf(ws)!.id)!;
    pauseAgent(ws, one.id);
    expect(getAgent(ws, one.id)!.paused).toBe("owner");
    // Production counted every agent: a pause must not make room for one more.
    expect(() => saveAgent(ws, { name: "y", role: "specialist", tools: [], description: "", instructions: "", rules: "", widget_enabled: false, greeting: "" })).toThrow(expect.objectContaining({ key: "err.planLimit" }));
    resumeAgent(ws, one.id);
    expect(getAgent(ws, one.id)!.paused).toBe("");
    expect(agentLimitState(ws).active).toBe(31);
  });

  it("the owner's own choice of who works is kept as the owner's (no plan pause that later undoes it)", () => {
    endTrial(ws, plan);
    const keep = listAgents(ws).slice(0, 3).map((a) => a.id);
    chooseActiveAgents(ws, keep);
    expect(pausedRows(ws).every((p) => p.paused === "owner")).toBe(true);
    enforceAgentLimit(ws);
    expect(agentLimitState(ws).active).toBe(3);
  });
});

describe("default (no decision): Free plan customer channels are answered as in production", () => {
  it("he Free: a customer's WhatsApp is answered by the AI (not handed to the owner)", async () => {
    endTrial("he1", "free");
    const conv = findOrCreateConversation("he1", desk("he1").id, "agent", "whatsapp", "+972501234567", "x");
    await runAgentTurn({ agent: desk("he1"), channel: "whatsapp", history: [], userText: "יש תור מחר?", conversationId: conv, customerContact: "+972501234567" });
    expect(calls.length).toBeGreaterThan(0);
    expect((db().prepare("SELECT mode FROM conversations WHERE id = ?").get(conv) as { mode: string }).mode).toBe("ai");
  });
  it("it Free: a customer's e-mail is answered by the AI", async () => {
    endTrial("it1", "free");
    const conv = findOrCreateConversation("it1", desk("it1").id, "agent", "email", "cliente@example.it", "x");
    await runAgentTurn({ agent: desk("it1"), channel: "email", history: [], userText: "Subject: info\n\nAvete posto sabato?", conversationId: conv, customerContact: "cliente@example.it" });
    expect(calls.length).toBeGreaterThan(0);
  });
});

describe("switched on: the 7D.13 behaviour, system-wide or for one business", () => {
  it("system switch on: Free WhatsApp goes to the owner, no AI call", async () => {
    process.env.DECISION_FREE_CHANNEL_HANDOFF = "on";
    endTrial("he1", "free");
    const conv = findOrCreateConversation("he1", desk("he1").id, "agent", "whatsapp", "+972501234567", "x");
    const r = await runAgentTurn({ agent: desk("he1"), channel: "whatsapp", history: [], userText: "יש תור מחר?", conversationId: conv, customerContact: "+972501234567" });
    expect(r.text).toContain("נציג");
    expect(calls.length).toBe(0);
  });

  it("one business switched on by the admin: only it is paused; the other keeps production behaviour; audited", () => {
    endTrial("he1", "starter");
    endTrial("it1", "free");
    setBusinessDecision("he1", "pause_over_allowance", "on", "admin@example.com");
    expect(agentLimitState("he1")).toMatchObject({ active: 8, total: 31 });
    expect(agentLimitState("it1")).toMatchObject({ active: 31, paused: [] });
    const log = db().prepare("SELECT summary, detail FROM activity WHERE workspace_id = 'he1' AND kind = 'decision'").all() as { summary: string; detail: string }[];
    expect(log).toHaveLength(1);
    expect(log[0].detail).toContain("admin@example.com");
  });

  it("system on, one business explicitly off: that business is not paused", () => {
    process.env.DECISION_PAUSE_OVER_ALLOWANCE = "on";
    endTrial("he1", "starter");
    endTrial("it1", "free");
    setBusinessDecision("it1", "pause_over_allowance", "off", "admin@example.com");
    expect(agentLimitState("he1").active).toBe(8);
    expect(agentLimitState("it1").active).toBe(31);
  });

  it("switched back off: agents the plan paused come back; agents the owner paused stay paused", () => {
    process.env.DECISION_PAUSE_OVER_ALLOWANCE = "on";
    endTrial("he1", "starter");
    enforceAgentLimit("he1");
    const mine = listAgents("he1").find((a) => !a.paused && a.id !== ceoOf("he1")!.id)!;
    pauseAgent("he1", mine.id);
    delete process.env.DECISION_PAUSE_OVER_ALLOWANCE;
    const s = agentLimitState("he1");
    expect(s.active).toBe(30);
    expect(s.paused).toEqual([{ id: mine.id, name: mine.name, by: "owner" }]);
  });

  it("only known decisions and states are accepted", () => {
    expect(() => setBusinessDecision("he1", "nope" as never, "on", "a")).toThrow();
    expect(() => setBusinessDecision("he1", "pause_over_allowance", "maybe" as never, "a")).toThrow();
    setBusinessDecision("he1", "pause_over_allowance", "on", "a");
    setBusinessDecision("he1", "pause_over_allowance", null, "a");
    expect(decisionOn("he1", "pause_over_allowance")).toBe(false);
  });
});
