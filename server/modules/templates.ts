import { normalizeSpec } from "../../shared/appSpec";
import { getTemplate, templatesFor, type Template } from "../../shared/templates";
import { db, newId, now, logActivity } from "../db";
import { workspaceLocale, wsText } from "../locale";
import { UserError } from "../errors";
import { insertApp } from "./apps";
import { getAgent, listAgents, saveAgent } from "./agents";
import { ceoOf, joinService } from "./team";
import { addDocument } from "./brain";
import { assertRoom } from "../plans";
import { catalogContent, installVersion, templateKeys } from "../upgrades/catalog";
import { recordInstalled, recordRoutinesInstalled } from "../upgrades/install";
import { frontDeskOf } from "../upgrades/frontDesk";

/** What the picker shows: no full specs, just enough to choose. */
export function listTemplates(workspaceId: string) {
  return templatesFor(workspaceLocale(workspaceId)).map((t) => ({
    key: t.key,
    name: t.name,
    description: t.description,
    icon: t.icon,
    vertical: t.vertical,
    apps: t.apps.map((a) => a.name),
    agents: t.agents.map((a) => a.name),
    docs: t.docs.length,
  }));
}

/** Installs a template into a workspace: apps, agent team, knowledge documents and routines. */
export function installTemplate(workspaceId: string, key: string) {
  const t: Template | null = getTemplate(key);
  const locale = workspaceLocale(workspaceId);
  if (!t || t.locale !== locale) throw new UserError("err.templateNotFound", undefined, 404);

  // 7D.13-P: a role the business already has is not created twice. The same industry role (this template
  // installed before) maps to its agent; the template's receptionist maps to the front desk already answering
  // customers (the team's, or the owner's own). The existing agent is not changed (the owner's edits stay);
  // the template's routines for that role go to it.
  const keys = templateKeys(t);
  const deskNow = frontDeskOf(workspaceId)?.id ?? (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND widget_enabled = 1 ORDER BY created_at LIMIT 1").get(workspaceId) as { id: string } | undefined)?.id ?? null;
  const existingFor = new Map<(typeof t.agents)[number], string>();
  t.agents.forEach((a, i) => {
    const same = db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(workspaceId, keys[i]) as { id: string } | undefined;
    const id = same?.id ?? (a.widget_enabled && deskNow ? deskNow : null);
    if (id) existingFor.set(a, id);
  });

  // All or nothing: check the plan has room before creating anything (only the agents really created count).
  assertRoom(workspaceId, "apps", t.apps.length);
  assertRoom(workspaceId, "agents", t.agents.length - existingFor.size);
  assertRoom(workspaceId, "docs", t.docs.length);
  const ws = db().prepare("SELECT business_description FROM workspaces WHERE id = ?").get(workspaceId) as { business_description: string };
  if (!ws.business_description.trim()) {
    db().prepare("UPDATE workspaces SET business_description = ? WHERE id = ?").run(t.businessDescription, workspaceId);
  }

  const apps = t.apps.map((spec) => insertApp(workspaceId, normalizeSpec(spec, locale), wsText(workspaceId, "activity.templateNote", { name: t.name })).id);

  // 7D.13-D: each agent is installed at its newest catalog version (as installTeam does), so the recorded
  // version and base below match what the agent really holds. The template's own name stays the key that
  // its routines use.
  const newest = (a: (typeof t.agents)[number]) => {
    const i = t.agents.indexOf(a);
    const c = catalogContent(keys[i], locale, installVersion(keys[i]));
    return c ? { ...a, name: c.name, description: c.description, instructions: c.instructions, rules: c.rules, greeting: c.greeting, tools: c.tools as typeof a.tools } : a;
  };
  const managerDraft = t.agents.find((a) => a.role === "manager");
  const manager = managerDraft
    ? existingFor.has(managerDraft)
      ? getAgent(workspaceId, existingFor.get(managerDraft)!)
      : saveAgent(workspaceId, { ...newest(managerDraft), role: "manager", parent_id: null, widget_enabled: managerDraft.widget_enabled ?? false })
    : null;
  const agentIds = new Map<string, string>();
  if (manager && managerDraft) agentIds.set(managerDraft.name, manager.id);
  for (const a of t.agents.filter((x) => x !== managerDraft)) {
    if (existingFor.has(a)) {
      agentIds.set(a.name, existingFor.get(a)!);
      continue;
    }
    const saved = saveAgent(workspaceId, { ...newest(a), role: "specialist", parent_id: manager?.id ?? null, widget_enabled: a.widget_enabled ?? false });
    agentIds.set(a.name, saved.id);
  }

  // With the full team in place, the template's agents join customer service under its head.
  const ceo = ceoOf(workspaceId);
  const serviceHead = ceo ? listAgents(workspaceId).find((x) => x.parent_id === ceo.id && x.department === "service") : null;
  const mappedIds = new Set(existingFor.values());
  if (serviceHead) for (const id of agentIds.values()) if (!mappedIds.has(id)) joinService(workspaceId, getAgent(workspaceId, id)!, serviceHead.id);

  // 7C: each agent records its catalog kind (industry.<template>.<n>), matched by its place in the template.
  t.agents.forEach((a, i) => {
    const id = agentIds.get(a.name);
    if (id && !existingFor.has(a)) recordInstalled(workspaceId, id, keys[i]);
  });
  // X7: with no front desk chosen yet, the industry receptionist is it (it knows the trade).
  const receptionist = t.agents.findIndex((a) => a.widget_enabled);
  const pinned = (db().prepare("SELECT front_desk_agent_id AS id FROM workspaces WHERE id = ?").get(workspaceId) as { id: string | null }).id;
  if (receptionist >= 0 && !pinned) {
    const rid = agentIds.get(t.agents[receptionist].name);
    const current = frontDeskOf(workspaceId);
    if (rid && (!current || current.id === rid)) db().prepare("UPDATE workspaces SET front_desk_agent_id = ? WHERE id = ?").run(rid, workspaceId);
    else if (rid && current) {
      // A front desk already answers customers: it keeps answering (nothing changes for them), and the
      // owner is asked which of the two should. Nothing is switched off; both links keep working.
      db().prepare("UPDATE workspaces SET front_desk_agent_id = ? WHERE id = ?").run(current.id, workspaceId);
      db()
        .prepare("INSERT OR IGNORE INTO agent_conflicts (workspace_id, agent_id, catalog_key, field, to_version, reason, created_at) VALUES (?,?,?,'front_desk',0,'template_receptionist_added',?)")
        .run(workspaceId, rid, keys[receptionist], now());
    }
  }

  const docs = t.docs.map((d) => addDocument(workspaceId, d.title, d.body, "template").id);

  // Routines start paused: they prepare messages, so the owner turns them on after filling in the details.
  const routines: string[] = [];
  for (const r of t.routines ?? []) {
    const agentId = agentIds.get(r.agent);
    if (!agentId) continue;
    const id = newId();
    db()
      .prepare("INSERT INTO routines (id, workspace_id, agent_id, name, prompt, every_minutes, enabled, next_run_at, created_at) VALUES (?,?,?,?,?,?,0,?,?)")
      .run(id, workspaceId, agentId, r.name, r.prompt, r.every_minutes, now() + r.every_minutes * 60e3, now());
    routines.push(id);
  }

  recordRoutinesInstalled(workspaceId);
  logActivity(workspaceId, "template", wsText(workspaceId, "activity.templateInstalled", { name: t.name }), { key });
  return { apps, agents: [...agentIds.values()], docs, routines, placeholders: t.placeholders };
}
