/**
 * 7D.13-P: the plan's agent allowance is about ACTIVE agents, kept in one place (modules/agentLimit.ts)
 * for every way an agent can become active and every way the allowance can shrink.
 *   he1  Israeli business: full team installed on the trial (Pro), then it buys Starter (8 active agents).
 *   it1  Italian business: full team on the trial, the trial ends with no plan (Free: 2 active agents).
 * Nothing is deleted; the extra agents are paused (no answers, no tasks, no routines); the owner chooses
 * who works; room again (an upgrade) brings back what the plan paused, not what the owner paused.
 * Level: code-proof (real installers, real turn entry, real scheduler routine; no model is reached).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db, openDb, setDb, newId, now } = await import("../db");
const { ENV } = await import("../env");
const { installTeam, ceoOf } = await import("../modules/team");
const { installTemplate } = await import("../modules/templates");
const { saveAgent, runAgentTurn, specialistsOf, findOrCreateConversation, getAgent, listAgents } = await import("../modules/agents");
const { agentLimitState, chooseActiveAgents, enforceAgentLimit, pauseAgent, resumeAgent, activeAgentCount } = await import("../modules/agentLimit");
const { runRoutine } = await import("../scheduler");
const { dueEntitlements } = await import("../modules/entitlements");
const { usageCounts } = await import("../plans");

const DAY = 864e5;
function business(id: string, locale: "he" | "it") {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, trial_ends_at, trial_full, created_at) VALUES (?,?,?,'free',?,1,0)").run(id, locale === "he" ? "סטודיו הדגמה" : "Studio Demo", locale, now() + 10 * DAY);
  installTeam(id);
}
const endTrial = (id: string, plan: string) => db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = ? WHERE id = ?").run(plan, now() - DAY, id);
const count = (id: string) => (db().prepare("SELECT count(*) AS n FROM agents WHERE workspace_id = ?").get(id) as { n: number }).n;
const paused = (id: string) => db().prepare("SELECT id, paused FROM agents WHERE workspace_id = ? AND paused <> ''").all(id) as { id: string; paused: string }[];
const agentAt = (ws: string, key: string) => db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, key) as { id: string };

// 7D.14-T6: this file tests the 7D.13 behaviour itself, which is now behind the owner's decision switches
// (productDecisions.ts, off by default; the default is tested in decisions7d14/defaults.test.ts).
beforeEach(() => {
  process.env.DECISION_PAUSE_OVER_ALLOWANCE = "on";
  process.env.DECISION_FREE_CHANNEL_HANDOFF = "on";
  Object.assign(ENV, { publicUrl: "https://app.example", adminEmails: [] });
  setDb(openDb(":memory:"));
  calls.length = 0;
  setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
  business("he1", "he");
  business("it1", "it");
});
afterEach(() => {
  delete process.env.DECISION_PAUSE_OVER_ALLOWANCE;
  delete process.env.DECISION_FREE_CHANNEL_HANDOFF;
});

describe("he: the trial's team, then Starter (8 active agents)", () => {
  it("before anything runs, 31 agents were installed on the trial and all are active", () => {
    expect(count("he1")).toBe(31);
    expect(agentLimitState("he1")).toMatchObject({ limit: 40, active: 31, paused: [] });
  });

  it("after the downgrade: 8 active, the rest paused, none deleted, the owner is told which", () => {
    endTrial("he1", "starter");
    const s = agentLimitState("he1");
    expect(count("he1")).toBe(31);
    expect(s).toMatchObject({ limit: 8, active: 8, total: 31 });
    expect(s.paused).toHaveLength(23);
    expect(paused("he1").every((p) => p.paused === "plan")).toBe(true);
    // The CEO and the agent answering customers stay at work.
    const ceo = ceoOf("he1")!;
    const desk = listAgents("he1").find((a) => a.widget_enabled)!;
    expect(ceo.paused).toBe("");
    expect(desk.paused).toBe("");
    const log = db().prepare("SELECT summary FROM activity WHERE workspace_id = 'he1' AND kind = 'plan'").all() as { summary: string }[];
    expect(log.some((l) => l.summary.includes("23") && l.summary.includes("8"))).toBe(true);
    // The plan page counts active agents.
    expect(usageCounts("he1").agents).toBe(8);
  });

  it("the nightly check pauses too (no request needed), and only once", async () => {
    endTrial("he1", "starter");
    await dueEntitlements();
    expect(activeAgentCount("he1")).toBe(8);
    await dueEntitlements();
    expect((db().prepare("SELECT count(*) AS n FROM activity WHERE workspace_id = 'he1' AND kind = 'plan'").get() as { n: number }).n).toBe(1);
  });

  it("a paused agent does no work: no team task, no delegation, no routine; a customer is handed to a person", async () => {
    endTrial("he1", "starter");
    enforceAgentLimit("he1");
    const p = getAgent("he1", paused("he1")[0].id)!;
    await expect(runAgentTurn({ agent: p, channel: "web", history: [], userText: "כתבו פוסט", byOwner: true })).rejects.toMatchObject({ key: "err.agentPaused" });
    // Not offered to the CEO or any head as someone to hand work to.
    for (const a of listAgents("he1")) expect(specialistsOf("he1", a.id).some((s) => s.paused)).toBe(false);
    // Its routine does not run (and does not reach the model).
    const rid = newId();
    db().prepare("INSERT INTO routines (id, workspace_id, agent_id, name, prompt, every_minutes, enabled, next_run_at, created_at) VALUES (?,?,?,?,?,?,1,0,0)").run(rid, "he1", p.id, "בדיקה", "דוח", 60);
    await runRoutine(rid);
    expect(calls.length).toBe(0);
    expect(db().prepare("SELECT 1 FROM conversations WHERE agent_id = ? AND channel = 'routine'").get(p.id)).toBeUndefined();
    // A customer who reaches a paused agent is not left without an answer.
    db().prepare("UPDATE agents SET widget_enabled = 1 WHERE id = ?").run(p.id);
    const conv = findOrCreateConversation("he1", p.id, "agent", "widget", "visitor-1234567890", "x");
    const r = await runAgentTurn({ agent: getAgent("he1", p.id)!, channel: "widget", history: [], userText: "אפשר תור?", conversationId: conv });
    expect(r.text).toContain("נציג");
    expect((db().prepare("SELECT mode FROM conversations WHERE id = ?").get(conv) as { mode: string }).mode).toBe("human");
    expect(calls.length).toBe(0);
  });

  it("no new agent becomes active over the allowance: create, template, team builder room", () => {
    endTrial("he1", "starter");
    enforceAgentLimit("he1");
    expect(() => saveAgent("he1", { name: "חדש", role: "specialist", tools: [], description: "", instructions: "", rules: "", widget_enabled: false, greeting: "" })).toThrow(expect.objectContaining({ key: "err.planLimit" }));
    expect(() => installTemplate("he1", "he-beauty")).toThrow(expect.objectContaining({ key: "err.planLimit" }));
    expect(count("he1")).toBe(31);
  });

  it("the owner chooses who works (at most 8), and can bring one back only when there is room", () => {
    endTrial("he1", "starter");
    const all = listAgents("he1");
    expect(() => chooseActiveAgents("he1", all.slice(0, 9).map((a) => a.id))).toThrow(expect.objectContaining({ key: "err.planLimit" }));
    const keep = all.slice(-8).map((a) => a.id);
    const s = chooseActiveAgents("he1", keep);
    expect(s.active).toBe(8);
    expect(listAgents("he1").filter((a) => !a.paused).map((a) => a.id).sort()).toEqual([...keep].sort());
    // The choice holds: the next check changes nothing.
    expect(enforceAgentLimit("he1")).toEqual({ paused: [], resumed: [] });
    const out = all[0].id;
    expect(() => resumeAgent("he1", out)).toThrow(expect.objectContaining({ key: "err.planLimit" }));
    pauseAgent("he1", keep[0]);
    expect(activeAgentCount("he1")).toBe(7);
    resumeAgent("he1", out);
    expect(activeAgentCount("he1")).toBe(8);
    expect(getAgent("he1", out)!.paused).toBe("");
  });

  it("an upgrade brings back what the plan paused; what the owner paused stays paused", () => {
    endTrial("he1", "starter");
    enforceAgentLimit("he1");
    const mine = listAgents("he1").find((a) => !a.paused && a.id !== ceoOf("he1")!.id)!;
    pauseAgent("he1", mine.id);
    db().prepare("UPDATE workspaces SET plan = 'pro' WHERE id = 'he1'").run();
    const s = agentLimitState("he1");
    expect(s.active).toBe(30);
    expect(s.paused).toEqual([{ id: mine.id, name: mine.name, by: "owner" }]);
  });
});

describe("it: the trial ends with no plan (Free, 2 active agents)", () => {
  it("the CEO and the front desk keep working, the other 29 are paused and kept", async () => {
    endTrial("it1", "free");
    const s = agentLimitState("it1");
    expect(s).toMatchObject({ limit: 2, active: 2, total: 31 });
    const active = listAgents("it1").filter((a) => !a.paused);
    expect(active.map((a) => a.id)).toContain(ceoOf("it1")!.id);
    expect(active.some((a) => a.widget_enabled)).toBe(true);
    // The CEO hands work to nobody who is paused.
    expect(specialistsOf("it1", ceoOf("it1")!.id).every((a) => !a.paused)).toBe(true);
    const copy = getAgent("it1", agentAt("it1", "copywriter").id)!;
    await expect(runAgentTurn({ agent: copy, channel: "web", history: [], userText: "Scrivi un post", byOwner: true })).rejects.toMatchObject({ key: "err.agentPaused" });
    // Another business is not touched.
    expect(agentLimitState("he1").active).toBe(31);
  });

  it("buying Pro later brings every plan-paused agent back", () => {
    endTrial("it1", "free");
    enforceAgentLimit("it1");
    db().prepare("UPDATE workspaces SET plan = 'pro' WHERE id = 'it1'").run();
    expect(agentLimitState("it1")).toMatchObject({ active: 31, paused: [] });
  });
});

describe("customer channels the plan doesn't include (pricing: WhatsApp and e-mail answering from Starter)", () => {
  const desk = (ws: string) => listAgents(ws).find((a) => a.widget_enabled)!;
  it("he Free: a customer's WhatsApp goes to the owner, not to the AI; on Starter the AI answers", async () => {
    endTrial("he1", "free");
    const conv = findOrCreateConversation("he1", desk("he1").id, "agent", "whatsapp", "+972501234567", "x");
    const r = await runAgentTurn({ agent: desk("he1"), channel: "whatsapp", history: [], userText: "יש תור מחר?", conversationId: conv, customerContact: "+972501234567" });
    expect(r.text).toContain("נציג");
    expect(calls.length).toBe(0);
    expect((db().prepare("SELECT mode FROM conversations WHERE id = ?").get(conv) as { mode: string }).mode).toBe("human");
    db().prepare("UPDATE workspaces SET plan = 'starter' WHERE id = 'he1'").run();
    const conv2 = findOrCreateConversation("he1", desk("he1").id, "agent", "whatsapp", "+972501234568", "x");
    await runAgentTurn({ agent: desk("he1"), channel: "whatsapp", history: [], userText: "יש תור מחר?", conversationId: conv2, customerContact: "+972501234568" });
    expect(calls.length).toBeGreaterThan(0);
  });
  it("it Free: a customer's e-mail goes to the owner; the site chat (included in Free) is still answered", async () => {
    endTrial("it1", "free");
    const conv = findOrCreateConversation("it1", desk("it1").id, "agent", "email", "cliente@example.it", "x");
    const r = await runAgentTurn({ agent: desk("it1"), channel: "email", history: [], userText: "Subject: info\n\nAvete posto sabato?", conversationId: conv, customerContact: "cliente@example.it" });
    expect(r.text).toContain("team");
    expect(calls.length).toBe(0);
    const chat = findOrCreateConversation("it1", desk("it1").id, "agent", "widget", "visitor-1234567890", "x");
    await runAgentTurn({ agent: desk("it1"), channel: "widget", history: [], userText: "Avete posto sabato?", conversationId: chat });
    expect(calls.length).toBeGreaterThan(0);
  });
});
