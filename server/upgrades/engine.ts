/**
 * 7C: plan (dry run), apply and roll back an agent release for one business.
 *
 * A release names target versions per catalog key, and may add new kinds of agent. Applying it:
 *   - runs in ONE immediate transaction per business: all of it lands, or none of it (an interrupted
 *     upgrade leaves the business exactly as it was, and running it again finishes it);
 *   - is idempotent: the same run id twice does nothing the second time, and an agent already at the
 *     target version is skipped, so no agent, tool or routine is ever created twice;
 *   - adopts agents of businesses made before versioning only on exact or strong evidence (identify.ts);
 *   - merges per field and per tool (merge.ts): the owner's changes, restricted tools, approval settings,
 *     connections, branding, memories and conversations are never overwritten;
 *   - never grants a tool that acts outside, never switches a routine on, and never connects a service;
 *   - writes a full before/after snapshot of every agent it touches, which is what rollback restores.
 * Nothing here runs by itself: no scheduler, no route. In production it refuses to apply unless the
 * operator sets AGENT_UPGRADES=manual (the dry run is always allowed, it only reads).
 */
import { db, logActivity, newId, now, tx } from "../db";
import { ENV } from "../env";
import { workspacePlan } from "../plans";
import { wsText } from "../locale";
import type { Locale } from "../../shared/locale";
import { catalogContent, catalogEntry, catalogRoutines, isSensitiveTool, type AgentContent, type Risk } from "./catalog";
import { identifyAgents, workspaceLocaleOf, type Identified } from "./identify";
import { legacyBase, mergeAgent, pick, type Base, type Current, type Decision } from "./merge";
import { frontDeskOf, widgetAgents } from "./frontDesk";

export type Release = { id: string; targets: Record<string, number>; add?: string[] };

export type AgentPlan = {
  agentId: string;
  key: string;
  name: string;
  from: number;
  to: number;
  /** Adopted now: a business made before versioning gets its key and base recorded. */
  adopt: boolean;
  evidence: Identified["evidence"];
  decisions: Decision[];
  changes: string[];
  kept: string[];
  conflicts: string[];
  grantsWaiting: string[];
  toolsRemoved: string[];
  capabilitiesAdded: string[];
  risk: Risk;
};
export type AddPlan = {
  key: string;
  status: "add" | "exists" | "maybe_exists" | "no_market" | "plan_limit" | "missing_dependency";
  parentKey: string | null;
  toolsGranted: string[];
  grantsWaiting: string[];
  routines: number;
};
export type UpgradePlan = {
  workspaceId: string;
  locale: Locale;
  releaseId: string;
  identified: Identified[];
  unidentified: Identified[];
  agents: AgentPlan[];
  adds: AddPlan[];
  frontDesk: { agents: { id: string; name: string; key: string; conversations: number }[]; answering: string | null; pinned: string | null; issue: boolean };
  blocked: string[];
  needsHuman: boolean;
};

const MAX_RISK: Record<Risk, number> = { low: 0, medium: 1, high: 2 };

type AgentRow = {
  id: string;
  name: string;
  description: string;
  instructions: string;
  rules: string;
  greeting: string;
  tools: string;
  avatar: string;
  catalog_key: string;
  catalog_version: number;
  widget_enabled: number;
  parent_id: string | null;
  department: string;
  role: string;
};
const agentRows = (ws: string) => db().prepare("SELECT id, name, description, instructions, rules, greeting, tools, avatar, catalog_key, catalog_version, widget_enabled, parent_id, department, role FROM agents WHERE workspace_id = ?").all(ws) as AgentRow[];
const asCurrent = (r: AgentRow): Current => ({ name: r.name, description: r.description, instructions: r.instructions, rules: r.rules, greeting: r.greeting, tools: JSON.parse(r.tools), avatar: r.avatar });
/** What rollback compares and restores: everything an upgrade may touch, and the fields it must not. */
const snapshot = (r: AgentRow) => JSON.stringify({ ...asCurrent(r), catalog_key: r.catalog_key, catalog_version: r.catalog_version, widget_enabled: r.widget_enabled, parent_id: r.parent_id, department: r.department });

function storedBase(agentId: string): { base: Base; version: number } | null {
  const r = db().prepare("SELECT base, version FROM agent_base WHERE agent_id = ?").get(agentId) as { base: string; version: number } | undefined;
  return r ? { base: JSON.parse(r.base), version: r.version } : null;
}

function agentCount(ws: string) {
  return (db().prepare("SELECT count(*) AS n FROM agents WHERE workspace_id = ?").get(ws) as { n: number }).n;
}

function riskOf(key: string, from: number, to: number): Risk {
  const e = catalogEntry(key);
  let r: Risk = "low";
  for (const v of e?.versions.slice(from, to) ?? []) if (MAX_RISK[v.risk] > MAX_RISK[r]) r = v.risk;
  return r;
}
function capabilitiesBetween(key: string, from: number, to: number) {
  return (catalogEntry(key)?.versions.slice(from, to) ?? []).flatMap((v) => v.capabilitiesAdded);
}

/** The dry run: what this release would do to this business. It only reads. */
export function planUpgrade(workspaceId: string, release: Release): UpgradePlan {
  const locale = workspaceLocaleOf(workspaceId);
  const ids = identifyAgents(workspaceId);
  const rows = new Map(agentRows(workspaceId).map((r) => [r.id, r]));
  const blocked: string[] = [];
  const agents: AgentPlan[] = [];
  const present = new Map<string, number>();
  for (const i of ids) if (i.key) present.set(i.key, i.version);

  for (const i of ids) {
    if (!i.key || (i.evidence !== "recorded" && i.evidence !== "exact" && i.evidence !== "strong")) continue;
    const row = rows.get(i.agentId)!;
    const current = asCurrent(row);
    const adopt = i.evidence !== "recorded";
    const from = i.version;
    const target = release.targets[i.key];
    const to = target && target > from ? target : from;
    const stored = adopt ? null : storedBase(i.agentId);
    const fromContent = catalogContent(i.key, locale, from);
    let base: Base = stored?.base ?? null;
    if (adopt && fromContent) base = legacyBase(current, fromContent);
    if (to === from) {
      if (adopt) agents.push({ agentId: i.agentId, key: i.key, name: row.name, from, to, adopt, evidence: i.evidence, decisions: [], changes: [], kept: [], conflicts: [], grantsWaiting: [], toolsRemoved: [], capabilitiesAdded: [], risk: "low" });
      continue;
    }
    const incoming = catalogContent(i.key, locale, to);
    if (!incoming) {
      blocked.push(`${i.key}: version ${to} has no content for ${locale}`);
      continue;
    }
    const missing = (catalogEntry(i.key)?.versions.slice(from, to) ?? [])
      .flatMap((v) => v.dependsOn)
      .filter((d) => (present.get(d.key) ?? 0) < d.minVersion && (release.targets[d.key] ?? 0) < d.minVersion && !release.add?.includes(d.key));
    if (missing.length) {
      blocked.push(`${i.key}: needs ${missing.map((d) => `${d.key}≥${d.minVersion}`).join(", ")}`);
      continue;
    }
    const m = mergeAgent(base, current, pick(incoming), fromContent ? pick(fromContent) : undefined);
    agents.push({
      agentId: i.agentId,
      key: i.key,
      name: row.name,
      from,
      to,
      adopt,
      evidence: i.evidence,
      decisions: m.decisions,
      changes: m.decisions.filter((d) => d.action === "take_new").map((d) => d.field),
      kept: m.decisions.filter((d) => d.action === "keep_owner" || d.action === "owner_removed_kept_out").map((d) => ("tool" in d ? `tools:${d.tool}` : d.field)),
      conflicts: m.decisions.filter((d) => d.action === "conflict").map((d) => d.field),
      grantsWaiting: m.decisions.flatMap((d) => (d.action === "grant_waits" ? [d.tool] : [])),
      toolsRemoved: m.decisions.flatMap((d) => (d.action === "tool_removed" ? [d.tool] : [])),
      capabilitiesAdded: capabilitiesBetween(i.key, from, to),
      risk: riskOf(i.key, from, to),
    });
  }

  // New kinds of agent.
  const adds: AddPlan[] = [];
  let room = workspacePlan(workspaceId).limits.agents - agentCount(workspaceId);
  for (const key of release.add ?? []) {
    const content = catalogContent(key, locale, 1);
    const e = catalogEntry(key);
    const base: AddPlan = { key, status: "add", parentKey: null, toolsGranted: [], grantsWaiting: [], routines: 0 };
    if (present.has(key)) adds.push({ ...base, status: "exists" });
    else if (ids.some((i) => i.candidates.includes(key))) adds.push({ ...base, status: "maybe_exists" });
    else if (!content || !e) adds.push({ ...base, status: "no_market" });
    else if ((e.versions[0].dependsOn ?? []).some((d) => (present.get(d.key) ?? 0) < d.minVersion)) adds.push({ ...base, status: "missing_dependency" });
    else if (room < 1) adds.push({ ...base, status: "plan_limit" });
    else {
      room--;
      adds.push({
        ...base,
        parentKey: parentKeyFor(content, present),
        toolsGranted: content.tools.filter((t) => !isSensitiveTool(t)),
        grantsWaiting: content.tools.filter(isSensitiveTool),
        routines: catalogRoutines(key, locale).length,
      });
    }
  }

  const desks = widgetAgents(workspaceId);
  const pinned = (db().prepare("SELECT front_desk_agent_id AS id FROM workspaces WHERE id = ?").get(workspaceId) as { id: string | null }).id;
  const frontDesk = {
    agents: desks.map((d) => ({ id: d.id, name: d.name, key: ids.find((i) => i.agentId === d.id)?.key ?? "", conversations: d.conversations })),
    answering: frontDeskOf(workspaceId)?.id ?? null,
    pinned,
    issue: desks.length > 1 && !pinned,
  };
  const unidentified = ids.filter((i) => !i.key);
  return {
    workspaceId,
    locale,
    releaseId: release.id,
    identified: ids.filter((i) => i.key),
    unidentified,
    agents,
    adds,
    frontDesk,
    blocked,
    needsHuman:
      blocked.length > 0 ||
      frontDesk.issue ||
      unidentified.some((u) => !u.custom) ||
      agents.some((a) => a.conflicts.length || a.grantsWaiting.length) ||
      adds.some((a) => a.status === "maybe_exists" || a.grantsWaiting.length > 0),
  };
}

/** Where a new agent sits: under its catalog manager if the business has it, else under its department head, else the CEO. */
function parentKeyFor(content: AgentContent, present: Map<string, number>): string | null {
  if (content.reportsTo && present.has(content.reportsTo)) return content.reportsTo;
  return null;
}
function parentIdFor(ws: string, content: AgentContent): string | null {
  const byKey = content.reportsTo ? (db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND catalog_key = ?").get(ws, content.reportsTo) as { id: string } | undefined) : undefined;
  if (byKey) return byKey.id;
  const ceo = db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND department = 'ceo' AND parent_id IS NULL").get(ws) as { id: string } | undefined;
  if (!ceo) return null;
  const head = db().prepare("SELECT id FROM agents WHERE workspace_id = ? AND parent_id = ? AND department = ?").get(ws, ceo.id, content.department) as { id: string } | undefined;
  return head?.id ?? ceo.id;
}

export function upgradesAllowed() {
  return !ENV.isProd || process.env.AGENT_UPGRADES === "manual";
}

export type ApplyResult = {
  status: "applied" | "already_applied" | "nothing_to_do";
  runId: string;
  upgraded: number;
  adopted: number;
  added: number;
  conflicts: number;
  grantsWaiting: number;
  plan: UpgradePlan;
};

/** Test hook: throw after N agents were written, as a crash in the middle of an upgrade would. */
export type ApplyOptions = { runId?: string; rolloutId?: string; interruptAfter?: number; at?: number };

export function applyUpgrade(workspaceId: string, release: Release, opts: ApplyOptions = {}): ApplyResult {
  if (!upgradesAllowed()) throw new Error("Agent upgrades are off in production (set AGENT_UPGRADES=manual for an approved, staged run).");
  const runId = opts.runId ?? `run_${newId()}`;
  const at = opts.at ?? now();
  return tx(
    db(),
    () => {
      const done = db().prepare("SELECT 1 FROM agent_upgrades WHERE run_id = ? AND workspace_id = ? LIMIT 1").get(runId, workspaceId);
      const plan = planUpgrade(workspaceId, release);
      const res: ApplyResult = { status: "applied", runId, upgraded: 0, adopted: 0, added: 0, conflicts: 0, grantsWaiting: 0, plan };
      if (done) return { ...res, status: "already_applied" };
      let written = 0;
      const tick = () => {
        written++;
        if (opts.interruptAfter !== undefined && written >= opts.interruptAfter) throw new Error("interrupted (test)");
      };
      const record = (agentId: string, key: string, action: string, from: number, to: number, before: string, after: string, baseBefore: string | null, decisions: unknown) =>
        db()
          .prepare("INSERT INTO agent_upgrades (run_id, rollout_id, workspace_id, agent_id, catalog_key, action, from_version, to_version, before, after, base_before, decisions, at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .run(runId, opts.rolloutId ?? "", workspaceId, agentId, key, action, from, to, before, after, baseBefore, JSON.stringify(decisions), at);
      const conflict = (agentId: string, key: string, field: string, to: number, reason: string) => {
        const r = db().prepare("INSERT OR IGNORE INTO agent_conflicts (workspace_id, agent_id, catalog_key, field, to_version, reason, created_at) VALUES (?,?,?,?,?,?,?)").run(workspaceId, agentId, key, field, to, reason, at);
        res.conflicts += Number(r.changes);
      };
      const grant = (agentId: string, tool: string, to: number) => {
        const r = db().prepare("INSERT OR IGNORE INTO agent_grants (workspace_id, agent_id, tool, to_version, created_at) VALUES (?,?,?,?,?)").run(workspaceId, agentId, tool, to, at);
        res.grantsWaiting += Number(r.changes);
      };

      for (const a of plan.agents) {
        const row = db().prepare("SELECT id, name, description, instructions, rules, greeting, tools, avatar, catalog_key, catalog_version, widget_enabled, parent_id, department, role FROM agents WHERE id = ?").get(a.agentId) as AgentRow;
        const before = snapshot(row);
        const baseRow = db().prepare("SELECT base, version, identified_by FROM agent_base WHERE agent_id = ?").get(a.agentId) as object | undefined;
        const baseBefore = baseRow ? JSON.stringify(baseRow) : null;
        const locale = plan.locale;
        let next = asCurrent(row);
        let base: Base;
        if (a.to === a.from) {
          // Adoption only: record what it is and what is known of its base.
          base = legacyBase(next, catalogContent(a.key, locale, a.from)!);
        } else {
          const incoming = pick(catalogContent(a.key, locale, a.to)!);
          const known = a.adopt ? legacyBase(next, catalogContent(a.key, locale, a.from)!) : storedBase(a.agentId)?.base ?? null;
          const fromC = catalogContent(a.key, locale, a.from);
          next = mergeAgent(known, next, incoming, fromC ? pick(fromC) : undefined).next;
          base = incoming;
        }
        db()
          .prepare("UPDATE agents SET name=?, description=?, instructions=?, rules=?, greeting=?, tools=?, avatar=?, catalog_key=?, catalog_version=? WHERE id=? AND workspace_id=?")
          .run(next.name, next.description, next.instructions, next.rules, next.greeting, JSON.stringify(next.tools), next.avatar, a.key, a.to, a.agentId, workspaceId);
        db()
          .prepare(
            `INSERT INTO agent_base (agent_id, workspace_id, catalog_key, version, locale, base, identified_by, updated_at) VALUES (?,?,?,?,?,?,?,?)
             ON CONFLICT(agent_id) DO UPDATE SET catalog_key=excluded.catalog_key, version=excluded.version, base=excluded.base, identified_by=excluded.identified_by, updated_at=excluded.updated_at`
          )
          .run(a.agentId, workspaceId, a.key, a.to, locale, JSON.stringify(base), a.adopt ? a.evidence : "recorded", at);
        for (const d of a.decisions) if (d.action === "conflict") conflict(a.agentId, a.key, d.field, a.to, d.reason);
        for (const t of a.grantsWaiting) grant(a.agentId, t, a.to);
        const after = snapshot(db().prepare("SELECT id, name, description, instructions, rules, greeting, tools, avatar, catalog_key, catalog_version, widget_enabled, parent_id, department, role FROM agents WHERE id = ?").get(a.agentId) as AgentRow);
        record(a.agentId, a.key, a.to === a.from ? "adopted" : "upgraded", a.from, a.to, before, after, baseBefore, a.decisions);
        if (a.to === a.from) res.adopted++;
        else res.upgraded++;
        tick();
      }

      for (const add of plan.adds.filter((x) => x.status === "add")) {
        const content = catalogContent(add.key, plan.locale, 1)!;
        const id = newId();
        const parentId = parentIdFor(workspaceId, content);
        db()
          .prepare(
            `INSERT INTO agents (id, workspace_id, name, role, parent_id, description, instructions, tools, rules, public_token, widget_enabled, greeting, department, avatar, created_at, catalog_key, catalog_version)
             VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,1)`
          )
          .run(id, workspaceId, content.name, parentId ? "specialist" : "manager", parentId, content.description, content.instructions, JSON.stringify(add.toolsGranted), content.rules, `t${newId()}`, content.greeting, content.department, content.avatar, at, add.key);
        db().prepare("INSERT INTO agent_base (agent_id, workspace_id, catalog_key, version, locale, base, identified_by, updated_at) VALUES (?,?,?,1,?,?,'installed',?)").run(id, workspaceId, add.key, plan.locale, JSON.stringify(pick(content)), at);
        for (const t of add.grantsWaiting) grant(id, t, 1);
        for (const r of catalogRoutines(add.key, plan.locale)) {
          // Paused, and only once per agent and name.
          const has = db().prepare("SELECT 1 FROM routines WHERE workspace_id = ? AND agent_id = ? AND name = ?").get(workspaceId, id, r.name);
          if (!has) db().prepare("INSERT INTO routines (id, workspace_id, agent_id, name, prompt, every_minutes, enabled, next_run_at, created_at) VALUES (?,?,?,?,?,?,0,?,?)").run(newId(), workspaceId, id, r.name, r.prompt, r.every_minutes, at + r.every_minutes * 60e3, at);
        }
        const row = db().prepare("SELECT id, name, description, instructions, rules, greeting, tools, avatar, catalog_key, catalog_version, widget_enabled, parent_id, department, role FROM agents WHERE id = ?").get(id) as AgentRow;
        record(id, add.key, "added", 0, 1, "{}", snapshot(row), null, []);
        res.added++;
        tick();
      }

      // Two site-chat agents and no recorded choice: record the one answering today (so nothing changes
      // for customers) and ask a person which one should. Nothing is switched off or deleted.
      if (plan.frontDesk.issue && plan.frontDesk.answering) {
        db().prepare("UPDATE workspaces SET front_desk_agent_id = ? WHERE id = ?").run(plan.frontDesk.answering, workspaceId);
        record("__front_desk__", "", "front_desk_pinned", 0, 0, JSON.stringify({ front_desk_agent_id: null }), JSON.stringify({ front_desk_agent_id: plan.frontDesk.answering }), null, []);
        conflict("", "", "front_desk", 0, "two_front_desks");
      }

      const touched = res.upgraded + res.adopted + res.added;
      if (!touched && !plan.frontDesk.issue) return { ...res, status: "nothing_to_do" };
      if (res.upgraded || res.added) logActivity(workspaceId, "team", wsText(workspaceId, "activity.agentsUpgraded", { n: res.upgraded + res.added }), { runId, release: release.id });
      if (res.conflicts + res.grantsWaiting) logActivity(workspaceId, "team", wsText(workspaceId, "activity.agentsUpgradeReview", { n: res.conflicts + res.grantsWaiting }), { runId });
      return res;
    },
    "IMMEDIATE"
  );
}

export type RollbackResult = { restored: number; removed: number; blocked: { agentId: string; reason: string }[] };

/**
 * Back to how the business was before this run. An agent the owner changed after the upgrade is not
 * rolled back (that would erase their change): it is reported and left for a person. A new agent is
 * removed only if nobody used it yet (no conversation) and it is unchanged.
 */
export function rollbackUpgrade(workspaceId: string, runId: string): RollbackResult {
  if (!upgradesAllowed()) throw new Error("Agent upgrades are off in production.");
  return tx(
    db(),
    () => {
      const rows = db().prepare("SELECT * FROM agent_upgrades WHERE run_id = ? AND workspace_id = ? AND status = 'applied' ORDER BY id DESC").all(runId, workspaceId) as {
        id: number;
        agent_id: string;
        catalog_key: string;
        action: string;
        to_version: number;
        before: string;
        after: string;
        base_before: string | null;
      }[];
      const out: RollbackResult = { restored: 0, removed: 0, blocked: [] };
      const mark = (id: number, status: string) => db().prepare("UPDATE agent_upgrades SET status = ? WHERE id = ?").run(status, id);
      for (const r of rows) {
        if (r.action === "front_desk_pinned") {
          const cur = (db().prepare("SELECT front_desk_agent_id AS id FROM workspaces WHERE id = ?").get(workspaceId) as { id: string | null }).id;
          if (cur === JSON.parse(r.after).front_desk_agent_id) db().prepare("UPDATE workspaces SET front_desk_agent_id = NULL WHERE id = ?").run(workspaceId);
          db().prepare("UPDATE agent_conflicts SET status = 'void' WHERE workspace_id = ? AND field = 'front_desk' AND status = 'open'").run(workspaceId);
          mark(r.id, "rolled_back");
          continue;
        }
        const row = db().prepare("SELECT id, name, description, instructions, rules, greeting, tools, avatar, catalog_key, catalog_version, widget_enabled, parent_id, department, role FROM agents WHERE id = ? AND workspace_id = ?").get(r.agent_id, workspaceId) as AgentRow | undefined;
        if (!row) {
          mark(r.id, "rolled_back");
          continue;
        }
        if (snapshot(row) !== r.after) {
          out.blocked.push({ agentId: r.agent_id, reason: "changed_after_upgrade" });
          db().prepare("INSERT OR IGNORE INTO agent_conflicts (workspace_id, agent_id, catalog_key, field, to_version, reason, created_at) VALUES (?,?,?,?,?,?,?)").run(workspaceId, r.agent_id, r.catalog_key, "rollback", r.to_version, "changed_after_upgrade", now());
          mark(r.id, "rollback_blocked");
          continue;
        }
        if (r.action === "added") {
          // Memories belong to the business, not to an agent: only conversations show the agent was used.
          const used = db().prepare("SELECT 1 FROM conversations WHERE agent_id = ? LIMIT 1").get(r.agent_id);
          if (used) {
            out.blocked.push({ agentId: r.agent_id, reason: "in_use" });
            mark(r.id, "rollback_blocked");
            continue;
          }
          db().prepare("DELETE FROM routines WHERE agent_id = ? AND workspace_id = ? AND enabled = 0").run(r.agent_id, workspaceId);
          db().prepare("DELETE FROM agent_grants WHERE agent_id = ?").run(r.agent_id);
          db().prepare("DELETE FROM agents WHERE id = ? AND workspace_id = ?").run(r.agent_id, workspaceId);
          out.removed++;
          mark(r.id, "rolled_back");
          continue;
        }
        const b = JSON.parse(r.before);
        db()
          .prepare("UPDATE agents SET name=?, description=?, instructions=?, rules=?, greeting=?, tools=?, avatar=?, catalog_key=?, catalog_version=? WHERE id=? AND workspace_id=?")
          .run(b.name, b.description, b.instructions, b.rules, b.greeting, JSON.stringify(b.tools), b.avatar, b.catalog_key, b.catalog_version, r.agent_id, workspaceId);
        if (r.base_before) {
          const bb = JSON.parse(r.base_before) as { base: string; version: number; identified_by: string };
          db().prepare("UPDATE agent_base SET base = ?, version = ?, identified_by = ?, updated_at = ? WHERE agent_id = ?").run(bb.base, bb.version, bb.identified_by, now(), r.agent_id);
        } else db().prepare("DELETE FROM agent_base WHERE agent_id = ?").run(r.agent_id);
        db().prepare("DELETE FROM agent_grants WHERE agent_id = ? AND to_version = ? AND status = 'waiting'").run(r.agent_id, r.to_version);
        db().prepare("UPDATE agent_conflicts SET status = 'void' WHERE agent_id = ? AND to_version = ? AND status = 'open' AND field != 'rollback'").run(r.agent_id, r.to_version);
        out.restored++;
        mark(r.id, "rolled_back");
      }
      if (out.restored + out.removed) logActivity(workspaceId, "team", wsText(workspaceId, "activity.agentsRolledBack"), { runId });
      return out;
    },
    "IMMEDIATE"
  );
}

/** The owner's yes to a tool an upgrade proposed. Nothing else grants it. */
export function approveGrant(workspaceId: string, agentId: string, tool: string) {
  return tx(db(), () => {
    const g = db().prepare("SELECT 1 FROM agent_grants WHERE workspace_id = ? AND agent_id = ? AND tool = ? AND status = 'waiting'").get(workspaceId, agentId, tool);
    if (!g) return false;
    const a = db().prepare("SELECT tools FROM agents WHERE id = ? AND workspace_id = ?").get(agentId, workspaceId) as { tools: string } | undefined;
    if (!a) return false;
    const tools = JSON.parse(a.tools) as string[];
    if (!tools.includes(tool)) db().prepare("UPDATE agents SET tools = ? WHERE id = ?").run(JSON.stringify([...tools, tool]), agentId);
    db().prepare("UPDATE agent_grants SET status = 'granted' WHERE agent_id = ? AND tool = ?").run(agentId, tool);
    return true;
  });
}
export function declineGrant(workspaceId: string, agentId: string, tool: string) {
  return Number(db().prepare("UPDATE agent_grants SET status = 'declined' WHERE workspace_id = ? AND agent_id = ? AND tool = ? AND status = 'waiting'").run(workspaceId, agentId, tool).changes) > 0;
}
