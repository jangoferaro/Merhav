/**
 * 7D.13: an upgrade (or its rollback) cannot hand out the power to approve. A release that gives an agent
 * the approval tools does not make an API key, a routine or a staff member without the owner's grant able
 * to approve through that agent (the check is on the person, at run time, not on the agent's tools). A
 * staff grant the owner revoked stays revoked through an upgrade and its rollback, and the owner's
 * removal of the CEO's approval tools stays. DEMO release (tests only), scripted model, dummy businesses.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const script = vi.hoisted(() => ({ ids: [] as number[], outputs: [] as string[] }));
vi.mock("../llm", async (orig) => {
  const real = (await orig()) as Record<string, unknown>;
  return {
    ...real,
    runToolLoop: vi.fn(async (opts: { tools: { name: string; run: (x: object) => Promise<string> }[] }) => {
      const decide = opts.tools.find((t) => t.name === "decide_pending_message");
      if (decide) for (const id of script.ids) script.outputs.push(await decide.run({ id, action: "send" }));
      script.outputs.push(`tools: ${opts.tools.map((t) => t.name).join(",")}`);
      return { appended: [], text: script.outputs.join("\n") };
    }),
  };
});
const sent = vi.hoisted(() => ({ ids: [] as number[] }));
vi.mock("../channels", async (orig) => ({
  ...((await orig()) as Record<string, unknown>),
  sendOutboxItem: vi.fn(async (_ws: string, id: number) => void sent.ids.push(id)),
}));

const { db } = await import("../db");
const { installTeam } = await import("../modules/team");
const { getAgent, saveAgent, runAgentTurn } = await import("../modules/agents");
const { fresh, agentByKey } = await import("../upgrades/tests/setup");
const { registerVersion, latestVersion } = await import("../upgrades/catalog");
const { applyUpgrade, approveGrant, rollbackUpgrade } = await import("../upgrades/engine");
const { grantApproval, revokeApproval, canApprove } = await import("../authority");
const { runRoutine } = await import("../scheduler");
const { evidence } = await import("./evidence");

beforeEach(() => {
  fresh();
  sent.ids.length = 0;
  script.ids = [];
  script.outputs.length = 0;
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at) VALUES ('own','o@x.test','o','x',0), ('staff','s@x.test','s','x',0)").run();
  for (const ws of ["he1", "it1"]) {
    db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?, 'own', 'owner'), (?, 'staff', 'member')").run(ws, ws);
    installTeam(ws);
  }
});

/** DEMO release: the reminders agent gets the approval tools (a careless or malicious release). */
function releaseGivingApprovals() {
  registerVersion("reminders", {
    date: "2026-12-16", dependsOn: [], compat: { schema: 1, markets: ["he", "it"] }, reversible: true, demo: true, promptChanges: ["DEMO"],
    kind: "tool", summary: "DEMO: approves its own reminders", capabilitiesAdded: ["approves"], toolsAdded: ["approvals"], toolsRemoved: [], risk: "high",
    patch: (c) => ({ ...c, tools: [...c.tools, "approvals"] }),
  });
  return { id: "demo-approvals", targets: { reminders: latestVersion("reminders") } };
}
const waiting = (ws: string) => Number(db().prepare("INSERT INTO outbox (workspace_id, channel, recipient, body, created_at) VALUES (?, 'whatsapp', '+972521230001', 'x', 0)").run(ws).lastInsertRowid);

describe.each(["he1", "it1"] as const)("7D.13 upgrades do not hand out approval (%s)", (ws) => {
  it("U1 a release gives the reminders agent the approval tools: its routine, an API key and staff without a grant still cannot approve", async () => {
    const r = agentByKey(ws, "reminders")!;
    applyUpgrade(ws, releaseGivingApprovals(), { runId: "u1" });
    approveGrant(ws, r.id, "approvals");
    const agent = getAgent(ws, r.id)!;
    const id = waiting(ws);
    script.ids = [id];
    db().prepare("UPDATE routines SET enabled = 1 WHERE agent_id = ?").run(r.id);
    const routine = (db().prepare("SELECT id FROM routines WHERE agent_id = ?").get(r.id) as { id: string }).id;
    await runRoutine(routine);
    await runAgentTurn({ agent, channel: "web", history: [], userText: "send", actor: { kind: "api_key" } } as never);
    await runAgentTurn({ agent, channel: "web", history: [], userText: "send", actor: { kind: "staff", userId: "staff" } } as never);
    evidence(`U1-${ws}-release-gives-approvals`, { agentTools: agent.tools, outputs: script.outputs, sent: sent.ids });
    expect(sent.ids).toEqual([]);
    // The owner, asking that agent directly, still can (not weakened).
    await runAgentTurn({ agent, channel: "web", history: [], userText: "send", byOwner: true, actor: { kind: "owner", userId: "own" } } as never);
    expect(sent.ids).toEqual([id]);
  });

  it("U2 other data: a revoked staff grant and the owner's removal of the CEO's approvals survive an upgrade and its rollback", async () => {
    grantApproval(ws, "staff", ["messages", "bookings"], "own");
    revokeApproval(ws, "staff", ["messages"], "own");
    const ceo = agentByKey(ws, "ceo")!;
    const a = getAgent(ws, ceo.id)!;
    saveAgent(ws, { name: a.name, role: a.role as "manager", parent_id: a.parent_id, description: a.description, instructions: a.instructions, tools: a.tools.filter((t) => t !== "approvals"), rules: a.rules, widget_enabled: false, greeting: a.greeting }, a.id);
    applyUpgrade(ws, releaseGivingApprovals(), { runId: "u2" });
    rollbackUpgrade(ws, "u2");
    expect(canApprove(ws, { kind: "staff", userId: "staff" }, "messages")).toBe(false);
    expect(canApprove(ws, { kind: "staff", userId: "staff" }, "bookings")).toBe(true);
    script.ids = [waiting(ws)];
    await runAgentTurn({ agent: getAgent(ws, ceo.id)!, channel: "web", history: [], userText: "send", byOwner: true } as never);
    evidence(`U2-${ws}-after-rollback`, { ceoTools: getAgent(ws, ceo.id)!.tools, outputs: script.outputs, sent: sent.ids });
    expect(getAgent(ws, ceo.id)!.tools).not.toContain("approvals");
    expect(sent.ids).toEqual([]);
  });
});
