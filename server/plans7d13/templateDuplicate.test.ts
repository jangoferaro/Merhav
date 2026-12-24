/**
 * 7D.13-P (QA): installing the team and then a template from the picker gave two front desks (the team's
 * and the template's receptionist), and installing the same template twice duplicated every role.
 * Now a role the business already has is mapped to its existing agent: nothing new is created for it, the
 * existing agent keeps the owner's edits, the template's routines for that role go to it, and only the
 * agents really created count toward the plan's active agents.
 * Level: code-proof (real installers).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../db";
import { installTeam } from "../modules/team";
import { installTemplate } from "../modules/templates";
import { getAgent, saveAgent } from "../modules/agents";
import { getTemplate } from "../../shared/templates";
import { fresh, agentByKey } from "../upgrades/tests/setup";

const desks = (ws: string) => db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND widget_enabled = 1").all(ws) as { id: string }[];
const count = (ws: string) => (db().prepare("SELECT count(*) n FROM agents WHERE workspace_id = ?").get(ws) as { n: number }).n;

beforeEach(() => fresh());

describe.each([
  ["he1", "he-beauty"],
  ["it1", "it-fitness"],
] as const)("7D.13-P one agent per role when a template joins (%s, %s)", (ws, tpl) => {
  it("team, then the template: still one front desk, owner's edits kept, routines on the existing desk", () => {
    installTeam(ws);
    const fd = getAgent(ws, agentByKey(ws, "frontdesk")!.id)!;
    saveAgent(ws, { ...fd, name: "My desk", instructions: `${fd.instructions}\nOWNER LINE` }, fd.id);
    const before = count(ws);
    const t = getTemplate(tpl)!;
    const res = installTemplate(ws, tpl);
    expect(desks(ws)).toEqual([{ id: fd.id }]);
    expect(count(ws)).toBe(before + t.agents.length - 1);
    const after = getAgent(ws, fd.id)!;
    expect(after.name).toBe("My desk");
    expect(after.instructions).toContain("OWNER LINE");
    expect(res.agents).toContain(fd.id);
    const deskName = t.agents.find((a) => a.widget_enabled)!.name;
    for (const r of (t.routines ?? []).filter((x) => x.agent === deskName))
      expect(db().prepare("SELECT agent_id FROM routines WHERE workspace_id = ? AND name = ?").get(ws, r.name)).toEqual({ agent_id: fd.id });
  });

  it("the same template twice: no second copy of any role", () => {
    installTeam(ws);
    installTemplate(ws, tpl);
    const n = count(ws);
    installTemplate(ws, tpl);
    expect(count(ws)).toBe(n);
    expect(desks(ws)).toHaveLength(1);
  });

  it("plan room counts only the agents really created: a Starter business with room for them installs", () => {
    db().prepare("UPDATE workspaces SET plan = 'starter' WHERE id = ?").run(ws);
    const t = getTemplate(tpl)!;
    // A small business with its own front desk, filled so that only the template's NEW agents fit in 8.
    const own = 8 - (t.agents.length - 1);
    saveAgent(ws, { name: "Desk", role: "manager", tools: [], description: "", instructions: "", rules: "", widget_enabled: true, greeting: "" });
    for (let i = 1; i < own; i++) saveAgent(ws, { name: `a${i}`, role: "specialist", tools: [], description: "", instructions: "", rules: "", widget_enabled: false, greeting: "" });
    expect(own + t.agents.length).toBeGreaterThan(8);
    installTemplate(ws, tpl);
    expect(count(ws)).toBe(8);
    expect(desks(ws)).toHaveLength(1);
  });
});
