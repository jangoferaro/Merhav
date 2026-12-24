import { db, newId, now, logActivity } from "../db";
import { UserError } from "../errors";
import { assertRoom } from "../plans";
import { workspaceLocale, wsText } from "../locale";
import { listAgents, saveAgent, type Agent } from "./agents";
import { TEAM_HE } from "../../shared/team/he";
import { TEAM_IT } from "../../shared/team/it";
import type { Team } from "../../shared/team/types";
import { catalogContent, installVersion } from "../upgrades/catalog";
import { workspaceLocaleOf } from "../upgrades/identify";
import { recordInstalled, recordRoutinesInstalled } from "../upgrades/install";

/** The full team of each market. A market without one cannot install it. */
const TEAMS: Partial<Record<string, Team>> = { he: TEAM_HE, it: TEAM_IT };

/** Markets may register their team at run time as well. */
export function registerTeam(team: Team) {
  TEAMS[team.locale] = team;
}

export const teamFor = (workspaceId: string) => TEAMS[workspaceLocale(workspaceId)] ?? null;
export const ceoOf = (workspaceId: string) => listAgents(workspaceId).find((a) => a.department === "ceo" && !a.parent_id) ?? null;

/**
 * Sets up the whole company: the CEO, department heads and specialists, wired so that the owner talks
 * to the CEO and work flows down. Agents the business already has (from a template) join customer
 * service, and an existing site-chat agent keeps answering customers instead of a new front desk.
 */
export function installTeam(workspaceId: string, opts: { skipFrontDesk?: boolean } = {}) {
  const team = teamFor(workspaceId);
  if (!team) throw new UserError("err.templateNotFound", undefined, 404);
  if (ceoOf(workspaceId)) throw new UserError("err.teamExists", undefined, 409);
  const existing = listAgents(workspaceId);
  // X7: an industry receptionist (already here, or coming right after in onboarding) is the front desk.
  const hasFrontDesk = opts.skipFrontDesk || existing.some((a) => a.widget_enabled);
  const members = team.members.filter((m) => !(m.frontDesk && hasFrontDesk));
  assertRoom(workspaceId, "agents", members.length);

  const ids = new Map<string, string>();
  // Parents before children: the list is written top-down, and reportsTo always points up.
  for (const m of members) {
    const parentId = m.reportsTo ? ids.get(m.reportsTo) ?? null : null;
    const c = latestContent(workspaceId, m);
    const a = saveAgent(workspaceId, {
      name: c.name,
      role: m.reportsTo ? "specialist" : "manager",
      parent_id: parentId,
      description: c.description,
      instructions: c.instructions,
      rules: c.rules, // shared rules come at run time (upgrades/coreRules.ts)
      tools: c.tools as typeof m.tools,
      widget_enabled: !!m.frontDesk,
      greeting: c.greeting,
      department: m.department,
      avatar: c.avatar,
    });
    ids.set(m.key, a.id);
    recordInstalled(workspaceId, a.id, m.key);
  }

  // The agents the business already had now work in customer service.
  const serviceHead = ids.get("cxo");
  if (serviceHead) for (const a of existing) joinService(workspaceId, a, serviceHead);

  for (const r of team.routines) {
    const agentId = ids.get(r.member);
    if (!agentId) continue;
    db()
      .prepare("INSERT INTO routines (id, workspace_id, agent_id, name, prompt, every_minutes, enabled, next_run_at, created_at) VALUES (?,?,?,?,?,?,0,?,?)")
      .run(newId(), workspaceId, agentId, r.name, r.prompt, r.every_minutes, now() + r.every_minutes * 60e3, now());
  }
  recordRoutinesInstalled(workspaceId);
  logActivity(workspaceId, "team", wsText(workspaceId, "activity.teamInstalled", { n: members.length }), {});
  return { ceo: ids.get("ceo")!, agents: ids.size + existing.length };
}

/** The team's own front desk, added alone (onboarding, when the industry receptionist could not be installed). */
export function addFrontDesk(workspaceId: string) {
  const team = teamFor(workspaceId);
  const m = team?.members.find((x) => x.frontDesk);
  if (!team || !m || db().prepare("SELECT 1 FROM agents WHERE workspace_id = ? AND widget_enabled = 1").get(workspaceId)) return null;
  const parent = m.reportsTo ? (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(workspaceId, m.reportsTo) as { id: string } | undefined) : undefined;
  const c = latestContent(workspaceId, m);
  const a = saveAgent(workspaceId, {
    name: c.name,
    role: "specialist",
    parent_id: parent?.id ?? null,
    description: c.description,
    instructions: c.instructions,
    rules: c.rules,
    tools: c.tools as typeof m.tools,
    widget_enabled: true,
    greeting: c.greeting,
    department: m.department,
    avatar: c.avatar,
  });
  recordInstalled(workspaceId, a.id, m.key);
  return a.id;
}

/** An agent from a template becomes a member of customer service, under its head. */
export function joinService(workspaceId: string, a: Agent, serviceHeadId: string) {
  db().prepare("UPDATE agents SET role = 'specialist', parent_id = ?, department = 'service' WHERE id = ? AND workspace_id = ?").run(serviceHeadId, a.id, workspaceId);
}

/** The org chart: every agent with its department and manager, for the dashboard and the live view. */
export function orgChart(workspaceId: string) {
  const agents = listAgents(workspaceId);
  const ceo = ceoOf(workspaceId);
  return {
    available: !!teamFor(workspaceId),
    installed: !!ceo,
    ceo: ceo?.id ?? null,
    agents: agents.map((a) => ({ id: a.id, name: a.name, role: a.role, parent_id: a.parent_id, department: a.department, avatar: a.avatar, description: a.description, tools: a.tools, widget_enabled: a.widget_enabled })),
  };
}

/** 7D.1: a new install gets the newest catalog version of each member (the market file is version 1). */
function latestContent(workspaceId: string, m: { key: string }) {
  const c = catalogContent(m.key, workspaceLocaleOf(workspaceId), installVersion(m.key));
  if (!c) throw new Error(`no catalog content for ${m.key}`);
  return c;
}
