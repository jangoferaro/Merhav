/**
 * 7D.14-T1A: an existing business, upgraded from the version in production (d6903c8, before 7D.13), keeps
 * its service until the owner decides. Owner's rule (verbatim): "אין להשבית אוטומטית סוכנים קיימים או לשנות
 * את השירות לעסקים קיימים ללא החלטה מפורשת. לעובדים קיימים לא תינתן הרשאת אישור אוטומטית."
 *
 * The production database is simulated with dummy data: the current schema, then the columns 7D.13 and this
 * fix added are dropped (production has none of them), and the database is opened again so the migration
 * runs as it will on the first start after the deploy. he1 (Israel) and it1 (Italy).
 * Level: code-proof (real migration, installers, turn entry, nightly check; scripted model, no network).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@anthropic-ai/sdk", async () => await import("../regression-agents/fakeSdk"));
const { setBrain, calls } = await import("../regression-agents/fakeSdk");
const { db, openDb, setDb, now } = await import("../db");
const { ENV } = await import("../env");
const { installTeam } = await import("../modules/team");
const { runAgentTurn, findOrCreateConversation, listAgents, getAgent } = await import("../modules/agents");
const { agentLimitState, chooseActiveAgents, enforceAgentLimit, activeAgentCount } = await import("../modules/agentLimit");
const { dueEntitlements } = await import("../modules/entitlements");
const { canApprove, APPROVAL_KINDS } = await import("../authority");

const DAY = 864e5;
let dir = "";
let file = "";

function business(id: string, locale: "he" | "it", plan: string) {
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, trial_ends_at, trial_full, created_at) VALUES (?,?,?,'free',?,1,0)").run(id, locale === "he" ? "סטודיו הדגמה" : "Studio Demo", locale, now() + 10 * DAY);
  installTeam(id);
  // The trial ended long ago (in production): Starter for he1, nothing bought for it1.
  db().prepare("UPDATE workspaces SET plan = ?, trial_ends_at = ? WHERE id = ?").run(plan, now() - 30 * DAY, id);
  // Staff who worked in production (no grants existed there).
  for (const [u, role] of [[`${id}-owner`, "owner"], [`${id}-staff`, "member"]]) {
    db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?,?,?,?,0)").run(u, `${u}@example.test`, u, "x");
    db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?,?,?)").run(id, u, role);
  }
}

/** Back to the production schema for what 7D.13 (and this fix) added, then the first start of the new version. */
function asProductionThenUpgrade() {
  const d = db();
  const drop = (t: string, c: string) => {
    const cols = d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[];
    if (cols.some((x) => x.name === c)) d.exec(`ALTER TABLE ${t} DROP COLUMN ${c}`);
  };
  drop("agents", "paused");
  drop("workspaces", "agents_limit_seen");
  drop("workspaces", "agents_plan_hold");
  drop("workspaces", "channels_plan_hold");
  d.exec("DROP TABLE IF EXISTS approval_grants");
  d.exec("DROP TABLE IF EXISTS approval_audit");
  d.close();
  setDb(openDb(file));
}

beforeEach(() => {
  // 7D.14 integration: T6 put P's rules behind switches (off = production). These tests check the hold
  // for existing businesses under P's rules, so they run with both switches on: the hold must still protect.
  process.env.DECISION_PAUSE_OVER_ALLOWANCE = "on";
  process.env.DECISION_FREE_CHANNEL_HANDOFF = "on";
  Object.assign(ENV, { publicUrl: "https://app.example", adminEmails: [] });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "t1a-"));
  file = path.join(dir, "platform.db");
  setDb(openDb(file));
  calls.length = 0;
  setBrain(() => ({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }] }));
  business("he1", "he", "starter");
  business("it1", "it", "free");
  asProductionThenUpgrade();
});
afterEach(() => {
  delete process.env.DECISION_PAUSE_OVER_ALLOWANCE;
  delete process.env.DECISION_FREE_CHANNEL_HANDOFF;
  db().close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("existing businesses after the upgrade: no agent is paused without the owner's decision", () => {
  it("he Starter with 31 agents from the old trial: all 31 still active after a turn and the nightly check", async () => {
    expect(listAgents("he1")).toHaveLength(31);
    const before = listAgents("he1").map((a) => [a.id, a.instructions]);
    await dueEntitlements();
    enforceAgentLimit("he1");
    expect(activeAgentCount("he1")).toBe(31);
    const s = agentLimitState("he1");
    expect(s).toMatchObject({ limit: 8, active: 31, total: 31, paused: [] });
    // The owner sees what the plan would change, as a preview, not as something done.
    expect(s.hold).toBe(true);
    expect(s.wouldPause).toHaveLength(23);
    // A specialist still works.
    const spec = listAgents("he1").find((a) => a.parent_id && !a.widget_enabled)!;
    await runAgentTurn({ agent: getAgent("he1", spec.id)!, channel: "web", history: [], userText: "כתבו פוסט", byOwner: true });
    expect(calls.length).toBeGreaterThan(0);
    expect(listAgents("he1").map((a) => [a.id, a.instructions])).toEqual(before);
  });

  it("it Free with 31 agents: all still active; only the owner's explicit choice applies the allowance", async () => {
    await dueEntitlements();
    expect(activeAgentCount("it1")).toBe(31);
    const keep = listAgents("it1").slice(0, 2).map((a) => a.id);
    chooseActiveAgents("it1", keep);
    expect(activeAgentCount("it1")).toBe(2);
    // After the owner's decision the plan is kept as P built it (no hold any more).
    expect(agentLimitState("it1").hold).toBe(false);
  });

  it("a business created after the upgrade gets the plan's allowance as built in 7D.13-P", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, trial_ends_at, trial_full, created_at) VALUES ('he2','חדש','he','free',?,1,0)").run(now() + 10 * DAY);
    installTeam("he2");
    db().prepare("UPDATE workspaces SET plan = 'starter', trial_ends_at = ? WHERE id = 'he2'").run(now() - DAY);
    enforceAgentLimit("he2");
    expect(activeAgentCount("he2")).toBe(8);
  });
});

describe("existing Free businesses keep answering customers on WhatsApp / e-mail as before", () => {
  const desk = (ws: string) => listAgents(ws).find((a) => a.widget_enabled)!;
  it("it Free (existing): a customer's e-mail is still answered by the AI", async () => {
    const conv = findOrCreateConversation("it1", desk("it1").id, "agent", "email", "cliente@example.it", "x");
    await runAgentTurn({ agent: desk("it1"), channel: "email", history: [], userText: "Subject: info\n\nAvete posto sabato?", conversationId: conv, customerContact: "cliente@example.it" });
    expect(calls.length).toBeGreaterThan(0);
    expect((db().prepare("SELECT mode FROM conversations WHERE id = ?").get(conv) as { mode: string }).mode).toBe("ai");
  });
  it("he Free created after the upgrade: WhatsApp goes to the owner (P's rule for new businesses)", async () => {
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, trial_ends_at, trial_full, created_at) VALUES ('he3','חדש','he','free',?,1,0)").run(now() + 10 * DAY);
    installTeam("he3");
    db().prepare("UPDATE workspaces SET trial_ends_at = ? WHERE id = 'he3'").run(now() - DAY);
    const conv = findOrCreateConversation("he3", desk("he3").id, "agent", "whatsapp", "+972501234567", "x");
    await runAgentTurn({ agent: desk("he3"), channel: "whatsapp", history: [], userText: "יש תור מחר?", conversationId: conv, customerContact: "+972501234567" });
    expect(calls.length).toBe(0);
  });
});

describe("existing staff get no approval right from the upgrade", () => {
  it("he1 / it1: no grant row, staff may approve nothing, the owner everything", () => {
    expect((db().prepare("SELECT count(*) AS n FROM approval_grants").get() as { n: number }).n).toBe(0);
    for (const ws of ["he1", "it1"]) {
      for (const k of APPROVAL_KINDS) {
        expect(canApprove(ws, { kind: "staff", userId: `${ws}-staff` }, k)).toBe(false);
        expect(canApprove(ws, { kind: "owner", userId: `${ws}-owner` }, k)).toBe(true);
      }
    }
  });
});
