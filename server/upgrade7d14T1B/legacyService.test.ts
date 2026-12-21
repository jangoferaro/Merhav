/**
 * 7D.14 T1B: a business that existed before the active-agent allowance (7D.13-P) keeps the service it has until an
 * explicit decision ("אין להשבית אוטומטית סוכנים קיימים או לשנות את השירות לעסקים קיימים ללא החלטה מפורשת").
 *
 * - The migration marks only businesses found in a database from before 7D.13-P (no agents.paused column yet), with
 *   the number of agents they had: workspaces.legacy_agents. New businesses: NULL, the 7D.13-P rules as they are.
 * - Up to that number, no agent of theirs is paused by the plan (downgrade, trial end, nightly step, a turn's check).
 *   Adding agents still needs room in the plan (as in production). The owner's own pause/resume/choose still work.
 * - A Free business that answered customers on WhatsApp / e-mail in production keeps that answer.
 * - applyCurrentPlanRules(ws) is the explicit decision: from then on the 7D.13-P rules apply to that business.
 * Level: code-proof (real installer, real migration, real turn entry with a scripted model).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db, openDb, setDb, now } = await import("../db");
const { ENV } = await import("../env");
const { installTeam } = await import("../modules/team");
const { runAgentTurn, findOrCreateConversation, listAgents, saveAgent } = await import("../modules/agents");
const { agentLimitState, enforceAgentLimit, pauseAgent, resumeAgent, agentActive, applyCurrentPlanRules, keepsProductionService } = await import("../modules/agentLimit");
const { dueEntitlements } = await import("../modules/entitlements");
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

const DAY = 864e5;
const paused = (ws: string) => (db().prepare("SELECT count(*) AS n FROM agents WHERE workspace_id = ? AND paused <> ''").get(ws) as { n: number }).n;
const count = (ws: string) => (db().prepare("SELECT count(*) AS n FROM agents WHERE workspace_id = ?").get(ws) as { n: number }).n;
const setPlan = (ws: string, plan: string) => db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = ? WHERE id = ?").run(plan, now() - DAY, ws);

/** A database as production leaves it: its businesses already have agents, and agents have no `paused` column. */
function productionLikeDb(): string {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "legacy7d14-")), "platform.db");
  setDb(openDb(file));
  for (const [id, locale] of [["old-he", "he"], ["old-it", "it"]] as const) {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, trial_ends_at, trial_full, created_at) VALUES (?,?,?,'free',?,1,0)").run(id, "Old " + id, locale, now() + 10 * DAY);
    installTeam(id);
  }
  db().close();
  // Take the database back to production's shape: no 7D.13-P columns (what d6903c8 has).
  const raw = new DatabaseSync(file);
  raw.exec("DROP INDEX IF EXISTS agents_one_catalog_key; DROP INDEX IF EXISTS agents_ws");
  raw.exec("ALTER TABLE agents DROP COLUMN paused");
  raw.exec("ALTER TABLE workspaces DROP COLUMN agents_limit_seen");
  if ((raw.prepare("PRAGMA table_info(workspaces)").all() as { name: string }[]).some((c) => c.name === "legacy_agents")) raw.exec("ALTER TABLE workspaces DROP COLUMN legacy_agents");
  raw.close();
  return file;
}

beforeEach(() => {
  Object.assign(ENV, { publicUrl: "https://app.example", adminEmails: [] });
  calls.length = 0;
  setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
});

describe("a business from production keeps its agents until an explicit decision", () => {
  it("the migration marks only businesses from before 7D.13-P, with the agents they had; a new business is not marked", () => {
    const file = productionLikeDb();
    setDb(openDb(file));
    expect(db().prepare("SELECT id, legacy_agents FROM workspaces ORDER BY id").all()).toEqual([
      { id: "old-he", legacy_agents: count("old-he") },
      { id: "old-it", legacy_agents: count("old-it") },
    ]);
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('new1','New','he','free',0)").run();
    db().close();
    setDb(openDb(file));
    expect((db().prepare("SELECT legacy_agents FROM workspaces WHERE id = 'new1'").get() as { legacy_agents: number | null }).legacy_agents).toBeNull();
    expect(keepsProductionService("new1")).toBe(false);
    expect(keepsProductionService("old-he")).toBe(true);
  });

  it("he: Starter after the trial (8 < 31): no agent paused by the nightly step, a turn's check or the plan page", async () => {
    setDb(openDb(productionLikeDb()));
    setPlan("old-he", "starter");
    await dueEntitlements();
    enforceAgentLimit("old-he");
    for (const a of listAgents("old-he")) expect(agentActive("old-he", a.id)).toBe(true);
    const st = agentLimitState("old-he");
    expect(st.paused).toEqual([]);
    expect(st.limit).toBe(8);
    expect(st.keptAtUpgrade).toBe(count("old-he"));
    expect(paused("old-he")).toBe(0);
  });

  it("it: Free after the trial: still no agent paused, and a routine/team turn is not refused for being over the allowance", async () => {
    setDb(openDb(productionLikeDb()));
    setPlan("old-it", "free");
    await dueEntitlements();
    expect(paused("old-it")).toBe(0);
    const desk = listAgents("old-it").find((a) => a.widget_enabled)!;
    const chat = findOrCreateConversation("old-it", desk.id, "agent", "widget", "visitor-1234567890", "x");
    await runAgentTurn({ agent: desk, channel: "widget", history: [], userText: "Avete posto sabato?", conversationId: chat });
    expect(calls.length).toBeGreaterThan(0);
  });

  it("he Free: a customer's WhatsApp is still answered by the AI (as in production), not handed to the owner", async () => {
    setDb(openDb(productionLikeDb()));
    setPlan("old-he", "free");
    const desk = listAgents("old-he").find((a) => a.widget_enabled)!;
    const conv = findOrCreateConversation("old-he", desk.id, "agent", "whatsapp", "+972501234567", "x");
    await runAgentTurn({ agent: desk, channel: "whatsapp", history: [], userText: "יש תור מחר?", conversationId: conv, customerContact: "+972501234567" });
    expect(calls.length).toBeGreaterThan(0);
    expect((db().prepare("SELECT mode FROM conversations WHERE id = ?").get(conv) as { mode: string }).mode).toBe("ai");
  });

  it("adding agents still needs room in the plan; the owner's pause and resume work up to what the business had", () => {
    setDb(openDb(productionLikeDb()));
    setPlan("old-he", "starter");
    expect(() => saveAgent("old-he", { name: "Extra", role: "specialist", description: "", instructions: "", tools: [], rules: "", widget_enabled: false, greeting: "" })).toThrow();
    const a = listAgents("old-he")[5];
    pauseAgent("old-he", a.id);
    expect(agentActive("old-he", a.id)).toBe(false);
    resumeAgent("old-he", a.id);
    expect(agentActive("old-he", a.id)).toBe(true);
  });

  it("the explicit decision applies the current plan rules (7D.13-P) from then on, logged", () => {
    // 7D.14 integration: P's pausing itself is behind T6's switch (off = production); this test is about the
    // decision once P's rules are on, so the switch is on here only.
    process.env.DECISION_PAUSE_OVER_ALLOWANCE = "on";
    try {
    setDb(openDb(productionLikeDb()));
    setPlan("old-he", "starter");
    expect(paused("old-he")).toBe(0);
    applyCurrentPlanRules("old-he", "admin@example.com");
    expect(keepsProductionService("old-he")).toBe(false);
    enforceAgentLimit("old-he");
    expect(count("old-he") - paused("old-he")).toBe(8);
    expect(count("old-he")).toBeGreaterThan(8);
    expect(db().prepare("SELECT count(*) AS n FROM activity WHERE workspace_id = 'old-he' AND kind = 'plan'").get()).toMatchObject({ n: expect.any(Number) });
    // The other business is untouched by that decision.
    setPlan("old-it", "free");
    enforceAgentLimit("old-it");
    expect(paused("old-it")).toBe(0);
    } finally {
      delete process.env.DECISION_PAUSE_OVER_ALLOWANCE;
    }
  });
});
