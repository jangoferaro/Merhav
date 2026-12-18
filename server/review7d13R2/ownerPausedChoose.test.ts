/**
 * 7D.13-R2: an agent the owner paused stays paused until the owner resumes it, also when the owner
 * later picks which agents stay active on a smaller plan, and the business then upgrades.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { db, openDb, setDb, now } = await import("../db");
const { ENV } = await import("../env");
const { installTeam, ceoOf } = await import("../modules/team");
const { listAgents } = await import("../modules/agents");
const { agentLimitState, chooseActiveAgents, pauseAgent } = await import("../modules/agentLimit");

const DAY = 864e5;
function business(id: string, locale: "he" | "it") {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, trial_ends_at, trial_full, created_at) VALUES (?,?,?,'free',?,1,0)").run(id, locale === "he" ? "סטודיו הדגמה" : "Studio Demo", locale, now() + 10 * DAY);
  installTeam(id);
}
const setPlan = (id: string, plan: string) => db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = ? WHERE id = ?").run(plan, now() - DAY, id);
const pausedBy = (ws: string, id: string) => (db().prepare("SELECT paused FROM agents WHERE id = ?").get(id) as { paused: string }).paused;

// 7D.14-T6: this file tests the 7D.13 behaviour itself, which is now behind the owner's decision switches
// (productDecisions.ts, off by default; the default is tested in decisions7d14/defaults.test.ts).
beforeEach(() => {
  process.env.DECISION_PAUSE_OVER_ALLOWANCE = "on";
  Object.assign(ENV, { publicUrl: "https://app.example", adminEmails: [] });
  setDb(openDb(":memory:"));
  business("he1", "he");
  business("it1", "it");
});
afterEach(() => {
  delete process.env.DECISION_PAUSE_OVER_ALLOWANCE;
});

describe.each([["he1"], ["it1"]])("owner-paused agent and the owner's choice (%s)", (ws) => {
  it("paused by the owner, left out of the choice, then an upgrade: still paused (by the owner)", () => {
    const ceo = ceoOf(ws)!;
    const mine = listAgents(ws).find((a) => a.id !== ceo.id && !a.widget_enabled)!;
    pauseAgent(ws, mine.id);
    setPlan(ws, "starter");
    const keep = listAgents(ws).filter((a) => a.id !== mine.id).slice(0, 8).map((a) => a.id);
    chooseActiveAgents(ws, keep);
    expect(pausedBy(ws, mine.id)).toBe("owner");
    setPlan(ws, "pro");
    const s = agentLimitState(ws);
    expect(pausedBy(ws, mine.id)).toBe("owner");
    expect(s.paused).toEqual([expect.objectContaining({ id: mine.id, by: "owner" })]);
  });

  it("two owner-paused agents, choice on Free, upgrade to Business: both still paused, the rest back", () => {
    const ceo = ceoOf(ws)!;
    const two = listAgents(ws).filter((a) => a.id !== ceo.id).slice(0, 2);
    for (const a of two) pauseAgent(ws, a.id);
    setPlan(ws, "free");
    chooseActiveAgents(ws, [ceo.id]);
    setPlan(ws, "business");
    const s = agentLimitState(ws);
    expect(s.paused.map((p) => p.id).sort()).toEqual(two.map((a) => a.id).sort());
    expect(s.paused.every((p) => p.by === "owner")).toBe(true);
  });

  it("the owner keeps an agent they had paused: it works again (their explicit choice)", () => {
    const ceo = ceoOf(ws)!;
    const mine = listAgents(ws).find((a) => a.id !== ceo.id)!;
    pauseAgent(ws, mine.id);
    setPlan(ws, "starter");
    chooseActiveAgents(ws, [ceo.id, mine.id]);
    expect(pausedBy(ws, mine.id)).toBe("");
  });
});
