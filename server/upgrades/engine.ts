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
import { countedAgents } from "../productDecisions";
import { wsText } from "../locale";
import type { Locale } from "../../shared/locale";
import { catalogContent, catalogEntry, catalogRoutines, isSensitiveTool, routineContent, routineVersions, type AgentContent, type RoutineContent, type Risk } from "./catalog";
import { pendingMigrations, undoChange, type Change } from "./migrations";
import { identifyAgents, workspaceLocaleOf, type Identified } from "./identify";
import { legacyBase, mergeAgent, pick, type Base, type Current, type Decision, type MergeResult } from "./merge";
import { deniedTools } from "../precedence";
import { PAST_TEXTS } from "./pastTexts";

/** T12: the texts a kind of agent had before versioning, per field (pastTexts.ts). */
const pastFields = (key: string, locale: Locale) => PAST_TEXTS[key]?.[locale] ?? {};
import { frontDeskOf, widgetAgents } from "./frontDesk";

/** targets: catalog key -> version. add: new kinds of agent. routines: routine key ("<agent key>#<n>") -> version. */
/** `code` (T12): changes that arrive with the code itself, the same for every business; listed by the dry run, nothing to apply. */
export type Release = { id: string; targets: Record<string, number>; add?: string[]; routines?: Record<string, number>; code?: { id: string; summary: string; markets: Locale[] }[] };

export type RoutinePlan = {
  routineId: string;
  key: string;
  name: string;
  from: number;
  to: number;
  changes: string[];
  kept: string[];
  conflicts: string[];
  /** The catalog changed how often it runs: proposed to the owner, never changed by the upgrade. */
  scheduleProposed: number | null;
  /** The new version costs more (paid tools, more runs): nothing changes until the owner says yes. */
  waitsApproval: boolean;
  /** The routine is on or off as the owner set it; an upgrade never switches it. */
  enabled: boolean;
};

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
  /** 7D.1: platform migrations this business has not had yet (they run first, in the same transaction). */
  migrations: { id: string; summary: string; changes: number }[];
  routines: RoutinePlan[];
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
  shared_rules: string;
};
const AGENT_COLS = "id, name, description, instructions, rules, greeting, tools, avatar, catalog_key, catalog_version, widget_enabled, parent_id, department, role, shared_rules";
const agentRows = (ws: string) => db().prepare(`SELECT ${AGENT_COLS} FROM agents WHERE workspace_id = ?`).all(ws) as AgentRow[];
const agentRow = (id: string) => db().prepare(`SELECT ${AGENT_COLS} FROM agents WHERE id = ?`).get(id) as AgentRow | undefined;
const asCurrent = (r: AgentRow): Current => ({ name: r.name, description: r.description, instructions: r.instructions, rules: r.rules, greeting: r.greeting, tools: JSON.parse(r.tools), avatar: r.avatar });
/** What rollback compares and restores: everything an upgrade may touch, and the fields it must not. */
const snapshot = (r: AgentRow) => JSON.stringify({ ...asCurrent(r), catalog_key: r.catalog_key, catalog_version: r.catalog_version, widget_enabled: r.widget_enabled, parent_id: r.parent_id, department: r.department, shared_rules: r.shared_rules });

function storedBase(agentId: string): { base: Base; version: number } | null {
  const r = db().prepare("SELECT base, version FROM agent_base WHERE agent_id = ?").get(agentId) as { base: string; version: number } | undefined;
  return r ? { base: JSON.parse(r.base), version: r.version } : null;
}

function agentCount(ws: string) {
  // 7D.13-P / 7D.14-T6: room in the plan, counted as the pause decision says (productDecisions.ts).
  return countedAgents(ws);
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

/**
 * The dry run: what this release would do to this business. It changes nothing: the platform migrations
 * the business has not had yet run inside a savepoint that is rolled back, so the plan sees the business
 * exactly as the real upgrade will.
 */
export function planUpgrade(workspaceId: string, release: Release): UpgradePlan {
  const d = db();
  d.exec("SAVEPOINT plan_upgrade");
  try {
    return computePlan(workspaceId, release, runMigrations(workspaceId, null, "", now(), release.id));
  } finally {
    d.exec("ROLLBACK TO plan_upgrade");
    d.exec("RELEASE plan_upgrade");
  }
}

type MigrationRecord = (c: Change, migrationId: string) => void;
/** Runs the business's pending platform migrations; with `record`, writes them down (a real upgrade). */
function runMigrations(workspaceId: string, record: MigrationRecord | null, runId = "", at = now(), releaseId = "") {
  const locale = workspaceLocaleOf(workspaceId);
  const out: UpgradePlan["migrations"] = [];
  for (const m of pendingMigrations(workspaceId, releaseId)) {
    const changes = m.run(workspaceId, locale, identifyAgents(workspaceId));
    if (record) {
      for (const c of changes) record(c, m.id);
      db().prepare("INSERT OR IGNORE INTO platform_migrations (workspace_id, id, run_id, at) VALUES (?,?,?,?)").run(workspaceId, m.id, runId, at);
    }
    out.push({ id: m.id, summary: m.summary, changes: changes.length });
  }
  return out;
}

type RoutineRow = { id: string; agent_id: string; name: string; prompt: string; every_minutes: number; enabled: number; catalog_key: string; catalog_version: number; base: string };
const ROUTINE_COLS = "id, agent_id, name, prompt, every_minutes, enabled, catalog_key, catalog_version, base";
const routineSnapshot = (r: RoutineRow) => JSON.stringify({ name: r.name, prompt: r.prompt, every_minutes: r.every_minutes, enabled: r.enabled, catalog_version: r.catalog_version, base: r.base });

function planRoutines(workspaceId: string, locale: Locale, release: Release): RoutinePlan[] {
  const out: RoutinePlan[] = [];
  const keys = Object.keys(release.routines ?? {});
  if (!keys.length) return out;
  const rows = db().prepare(`SELECT ${ROUTINE_COLS} FROM routines WHERE workspace_id = ? AND catalog_key != ''`).all(workspaceId) as RoutineRow[];
  for (const r of rows) {
    const to = release.routines![r.catalog_key];
    if (!to || to <= r.catalog_version) continue;
    const incoming = routineContent(r.catalog_key, locale, to);
    if (!incoming) continue;
    const base = (r.base ? JSON.parse(r.base) : routineContent(r.catalog_key, locale, r.catalog_version)) as RoutineContent | null;
    const p: RoutinePlan = { routineId: r.id, key: r.catalog_key, name: r.name, from: r.catalog_version, to, changes: [], kept: [], conflicts: [], scheduleProposed: null, waitsApproval: false, enabled: !!r.enabled };
    for (const f of ["name", "prompt"] as const) {
      if (r[f] === incoming[f]) continue;
      if (base && r[f] === base[f]) p.changes.push(f);
      else if (base && incoming[f] === base[f]) p.kept.push(f);
      else p.conflicts.push(f);
    }
    // How often it runs is the owner's: a new schedule from the catalog is only proposed.
    if (base && incoming.every_minutes !== base.every_minutes && incoming.every_minutes !== r.every_minutes) p.scheduleProposed = incoming.every_minutes;
    p.waitsApproval = routineVersions(r.catalog_key).slice(r.catalog_version - 1, to - 1).some((v) => v.addsCost);
    out.push(p);
  }
  return out;
}

function computePlan(workspaceId: string, release: Release, migrations: UpgradePlan["migrations"]): UpgradePlan {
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
    if (adopt && fromContent) base = legacyBase(current, fromContent, pastFields(i.key, locale));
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
    const m = withDenied(mergeAgent(base, current, pick(incoming), fromContent ? pick(fromContent) : undefined), deniedTools(i.agentId));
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
    const content = catalogContent(key, locale, addVersion(release, key, locale));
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
  const routines = planRoutines(workspaceId, locale, release);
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
    migrations,
    routines,
    needsHuman:
      blocked.length > 0 ||
      routines.some((r) => r.conflicts.length || r.scheduleProposed !== null || r.waitsApproval) ||
      frontDesk.issue ||
      unidentified.some((u) => !u.custom) ||
      agents.some((a) => a.conflicts.length || a.grantsWaiting.length) ||
      adds.some((a) => a.status === "maybe_exists" || a.grantsWaiting.length > 0),
  };
}

/** The version a new kind of agent is added at: the release's target for it when that exists in the market, else 1. */
function addVersion(release: Release, key: string, locale: Locale) {
  const t = release.targets[key];
  return t && t > 1 && catalogContent(key, locale, t) ? t : 1;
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

/** 7D.1-B: a permission the owner took away is never added back by an upgrade, nor proposed again. */
function withDenied(m: MergeResult, denied: readonly string[]): MergeResult {
  if (!denied.length) return m;
  return {
    ...m,
    next: { ...m.next, tools: m.next.tools.filter((t) => !denied.includes(t)) },
    decisions: m.decisions.map((d) => ("tool" in d && denied.includes(d.tool) && d.action === "grant_waits" ? { field: "tools" as const, action: "owner_removed_kept_out" as const, tool: d.tool } : d)),
  };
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
  /** Rows changed by platform migrations, and routines moved to a new version. */
  migrated: number;
  routines: number;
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
      if (done) return { status: "already_applied", runId, upgraded: 0, adopted: 0, added: 0, conflicts: 0, grantsWaiting: 0, migrated: 0, routines: 0, plan: planUpgrade(workspaceId, release) };
      // Platform migrations first, recorded, in this same transaction; then the plan sees the result.
      let migrated = 0;
      const migrations = runMigrations(
        workspaceId,
        (c, id) => {
          db()
            .prepare("INSERT INTO agent_upgrades (run_id, rollout_id, workspace_id, agent_id, catalog_key, action, from_version, to_version, before, after, base_before, decisions, at) VALUES (?,?,?,?,?,?,0,0,?,?,NULL,?,?)")
            .run(runId, opts.rolloutId ?? "", workspaceId, c.id, c.key, `migration:${id}`, JSON.stringify(c.before), JSON.stringify(c.after), JSON.stringify({ table: c.table }), at);
          migrated++;
        },
        runId,
        at,
        release.id
      );
      const plan = computePlan(workspaceId, release, migrations);
      const res: ApplyResult = { status: "applied", runId, upgraded: 0, adopted: 0, added: 0, conflicts: 0, grantsWaiting: 0, migrated, routines: 0, plan };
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
        const row = agentRow(a.agentId)!;
        const before = snapshot(row);
        const baseRow = db().prepare("SELECT base, version, identified_by, updated_at FROM agent_base WHERE agent_id = ?").get(a.agentId) as object | undefined;
        const baseBefore = baseRow ? JSON.stringify(baseRow) : null;
        const locale = plan.locale;
        let next = asCurrent(row);
        let base: Base;
        if (a.to === a.from) {
          // Adoption only: record what it is and what is known of its base.
          base = legacyBase(next, catalogContent(a.key, locale, a.from)!, pastFields(a.key, locale));
        } else {
          const incoming = pick(catalogContent(a.key, locale, a.to)!);
          const known = a.adopt ? legacyBase(next, catalogContent(a.key, locale, a.from)!, pastFields(a.key, locale)) : storedBase(a.agentId)?.base ?? null;
          const fromC = catalogContent(a.key, locale, a.from);
          next = withDenied(mergeAgent(known, next, incoming, fromC ? pick(fromC) : undefined), deniedTools(a.agentId)).next;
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
        const after = snapshot(agentRow(a.agentId)!);
        record(a.agentId, a.key, a.to === a.from ? "adopted" : "upgraded", a.from, a.to, before, after, baseBefore, a.decisions);
        if (a.to === a.from) res.adopted++;
        else res.upgraded++;
        tick();
      }

      for (const add of plan.adds.filter((x) => x.status === "add")) {
        // T12: a kind the release also targets is added at that version, so running the release again has nothing to do.
        const v = addVersion(release, add.key, plan.locale);
        const content = catalogContent(add.key, plan.locale, v)!;
        const id = newId();
        const parentId = parentIdFor(workspaceId, content);
        db()
          .prepare(
            `INSERT INTO agents (id, workspace_id, name, role, parent_id, description, instructions, tools, rules, public_token, widget_enabled, greeting, department, avatar, created_at, catalog_key, catalog_version, shared_rules)
             VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?)`
          )
          .run(id, workspaceId, content.name, parentId ? "specialist" : "manager", parentId, content.description, content.instructions, JSON.stringify(add.toolsGranted), content.rules, `t${newId()}`, content.greeting, content.department, content.avatar, at, add.key, v, catalogEntry(add.key)?.layer === "team" ? "runtime" : "inline");
        db().prepare("INSERT INTO agent_base (agent_id, workspace_id, catalog_key, version, locale, base, identified_by, updated_at) VALUES (?,?,?,?,?,?,'installed',?)").run(id, workspaceId, add.key, v, plan.locale, JSON.stringify(pick(content)), at);
        for (const t of add.grantsWaiting) grant(id, t, v);
        for (const r of catalogRoutines(add.key, plan.locale)) {
          // Paused, and only once per agent and name.
          const has = db().prepare("SELECT 1 FROM routines WHERE workspace_id = ? AND agent_id = ? AND name = ?").get(workspaceId, id, r.name);
          if (!has)
            db()
              .prepare("INSERT INTO routines (id, workspace_id, agent_id, name, prompt, every_minutes, enabled, next_run_at, created_at, catalog_key, catalog_version, base) VALUES (?,?,?,?,?,?,0,?,?,?,1,?)")
              .run(newId(), workspaceId, id, r.name, r.prompt, r.every_minutes, at + r.every_minutes * 60e3, at, r.key, JSON.stringify({ name: r.name, prompt: r.prompt, every_minutes: r.every_minutes }));
        }
        const row = agentRow(id)!;
        record(id, add.key, "added", 0, v, "{}", snapshot(row), null, []);
        res.added++;
        tick();
      }

      // Routines: name and task text merge like an agent's fields; on/off and the schedule are never
      // touched; a version that costs more waits for the owner (agent_grants, tool "routine:<key>").
      for (const rp of plan.routines) {
        const r = db().prepare(`SELECT ${ROUTINE_COLS} FROM routines WHERE id = ?`).get(rp.routineId) as RoutineRow;
        if (rp.waitsApproval) {
          grant(r.agent_id, `routine:${rp.key}`, rp.to);
          record(r.id, rp.key, "routine_waits", rp.from, rp.to, "{}", "{}", null, rp);
          continue;
        }
        const incoming = routineContent(rp.key, plan.locale, rp.to)!;
        const before = routineSnapshot(r);
        const next = { name: rp.changes.includes("name") ? incoming.name : r.name, prompt: rp.changes.includes("prompt") ? incoming.prompt : r.prompt };
        db().prepare("UPDATE routines SET name = ?, prompt = ?, catalog_version = ?, base = ? WHERE id = ?").run(next.name, next.prompt, rp.to, JSON.stringify(incoming), r.id);
        for (const f of rp.conflicts) conflict(r.agent_id, rp.key, `routine.${f}`, rp.to, "both_changed");
        if (rp.scheduleProposed !== null) conflict(r.agent_id, rp.key, "routine.every_minutes", rp.to, `schedule_proposed:${rp.scheduleProposed}`);
        const after = routineSnapshot(db().prepare(`SELECT ${ROUTINE_COLS} FROM routines WHERE id = ?`).get(r.id) as RoutineRow);
        record(r.id, rp.key, "routine", rp.from, rp.to, before, after, null, rp);
        res.routines++;
        tick();
      }

      // Two site-chat agents and no recorded choice: record the one answering today (so nothing changes
      // for customers) and ask a person which one should. Nothing is switched off or deleted.
      if (plan.frontDesk.issue && plan.frontDesk.answering) {
        db().prepare("UPDATE workspaces SET front_desk_agent_id = ? WHERE id = ?").run(plan.frontDesk.answering, workspaceId);
        record("__front_desk__", "", "front_desk_pinned", 0, 0, JSON.stringify({ front_desk_agent_id: null }), JSON.stringify({ front_desk_agent_id: plan.frontDesk.answering }), null, []);
        conflict("", "", "front_desk", 0, "two_front_desks");
      }

      const touched = res.upgraded + res.adopted + res.added + res.migrated + res.routines;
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
export function rollbackUpgrade(workspaceId: string, runId: string, onlyAgent?: string): RollbackResult {
  if (!upgradesAllowed()) throw new Error("Agent upgrades are off in production.");
  return tx(
    db(),
    () => {
      const rows = (db().prepare("SELECT * FROM agent_upgrades WHERE run_id = ? AND workspace_id = ? AND status = 'applied' ORDER BY id DESC").all(runId, workspaceId) as { agent_id: string; action: string }[]).filter(
        (r) => !onlyAgent || (r.agent_id === onlyAgent && (r.action === "upgraded" || r.action === "adopted"))
      ) as unknown as {
        id: number;
        agent_id: string;
        catalog_key: string;
        action: string;
        to_version: number;
        before: string;
        after: string;
        base_before: string | null;
        decisions: string;
      }[];
      const out: RollbackResult = { restored: 0, removed: 0, blocked: [] };
      const blockedMigrations = new Set<string>();
      const mark = (id: number, status: string) => db().prepare("UPDATE agent_upgrades SET status = ? WHERE id = ?").run(status, id);
      for (const r of rows) {
        if (r.action.startsWith("migration:")) {
          const table = (JSON.parse(r.decisions || "{}") as { table?: Change["table"] }).table ?? "agents";
          const done = undoChange({ table, id: r.agent_id, key: r.catalog_key, before: JSON.parse(r.before), after: JSON.parse(r.after) });
          if (done === "changed_after") {
            out.blocked.push({ agentId: r.agent_id, reason: "changed_after_upgrade" });
            blockedMigrations.add(r.action.slice("migration:".length));
            mark(r.id, "rollback_blocked");
          } else {
            if (done === "restored") out.restored++;
            mark(r.id, "rolled_back");
          }
          continue;
        }
        if (r.action === "routine_waits") {
          const owner = db().prepare("SELECT agent_id FROM routines WHERE id = ?").get(r.agent_id) as { agent_id: string } | undefined;
          if (owner) db().prepare("DELETE FROM agent_grants WHERE agent_id = ? AND tool = ? AND to_version = ? AND status = 'waiting'").run(owner.agent_id, `routine:${r.catalog_key}`, r.to_version);
          mark(r.id, "rolled_back");
          continue;
        }
        if (r.action === "routine") {
          const cur = db().prepare(`SELECT ${ROUTINE_COLS} FROM routines WHERE id = ?`).get(r.agent_id) as RoutineRow | undefined;
          if (cur && routineSnapshot(cur) !== r.after) {
            out.blocked.push({ agentId: r.agent_id, reason: "changed_after_upgrade" });
            mark(r.id, "rollback_blocked");
            continue;
          }
          if (cur) {
            // Name, task text and version back; on/off and schedule were never changed, so they stay as they are now.
            const b = JSON.parse(r.before) as { name: string; prompt: string; catalog_version: number; base: string };
            db().prepare("UPDATE routines SET name = ?, prompt = ?, catalog_version = ?, base = ? WHERE id = ?").run(b.name, b.prompt, b.catalog_version, b.base, r.agent_id);
            db().prepare("UPDATE agent_conflicts SET status = 'void' WHERE workspace_id = ? AND catalog_key = ? AND to_version = ? AND field LIKE 'routine.%' AND status = 'open'").run(workspaceId, r.catalog_key, r.to_version);
            out.restored++;
          }
          mark(r.id, "rolled_back");
          continue;
        }
        if (r.action === "front_desk_pinned") {
          const cur = (db().prepare("SELECT front_desk_agent_id AS id FROM workspaces WHERE id = ?").get(workspaceId) as { id: string | null }).id;
          if (cur === JSON.parse(r.after).front_desk_agent_id) db().prepare("UPDATE workspaces SET front_desk_agent_id = NULL WHERE id = ?").run(workspaceId);
          db().prepare("UPDATE agent_conflicts SET status = 'void' WHERE workspace_id = ? AND field = 'front_desk' AND status = 'open'").run(workspaceId);
          mark(r.id, "rolled_back");
          continue;
        }
        const row = agentRow(r.agent_id);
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
          .prepare("UPDATE agents SET name=?, description=?, instructions=?, rules=?, greeting=?, tools=?, avatar=?, catalog_key=?, catalog_version=?, shared_rules=? WHERE id=? AND workspace_id=?")
          .run(b.name, b.description, b.instructions, b.rules, b.greeting, JSON.stringify(b.tools), b.avatar, b.catalog_key, b.catalog_version, b.shared_rules ?? row.shared_rules, r.agent_id, workspaceId);
        if (r.base_before) {
          // T12: back to the exact row, its time included (records from before T12 have no time: then now).
          const bb = JSON.parse(r.base_before) as { base: string; version: number; identified_by: string; updated_at?: number };
          db().prepare("UPDATE agent_base SET base = ?, version = ?, identified_by = ?, updated_at = ? WHERE agent_id = ?").run(bb.base, bb.version, bb.identified_by, bb.updated_at ?? now(), r.agent_id);
        } else db().prepare("DELETE FROM agent_base WHERE agent_id = ?").run(r.agent_id);
        db().prepare("DELETE FROM agent_grants WHERE agent_id = ? AND to_version = ? AND status = 'waiting'").run(r.agent_id, r.to_version);
        db().prepare("UPDATE agent_conflicts SET status = 'void' WHERE agent_id = ? AND to_version = ? AND status = 'open' AND field != 'rollback'").run(r.agent_id, r.to_version);
        out.restored++;
        mark(r.id, "rolled_back");
      }
      // A migration fully undone may run again on a later upgrade; one the owner changed since stays done.
      if (!onlyAgent) for (const m of db().prepare("SELECT id FROM platform_migrations WHERE workspace_id = ? AND run_id = ?").all(workspaceId, runId) as { id: string }[])
        if (!blockedMigrations.has(m.id)) db().prepare("DELETE FROM platform_migrations WHERE workspace_id = ? AND id = ?").run(workspaceId, m.id);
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
    // A permission the owner took away is not given back through an old proposal.
    if (deniedTools(agentId).includes(tool as never)) return false;
    if (tool.startsWith("routine:")) return applyApprovedRoutine(workspaceId, agentId, tool.slice("routine:".length));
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

/**
 * The owner said yes to a routine version that costs more. Name and task text merge as in an upgrade;
 * the schedule and on/off stay the owner's. Recorded under its own run id, so it can be rolled back.
 */
function applyApprovedRoutine(workspaceId: string, agentId: string, key: string) {
  const g = db().prepare("SELECT to_version FROM agent_grants WHERE workspace_id = ? AND agent_id = ? AND tool = ? AND status = 'waiting'").get(workspaceId, agentId, `routine:${key}`) as { to_version: number };
  const r = db().prepare(`SELECT ${ROUTINE_COLS} FROM routines WHERE workspace_id = ? AND agent_id = ? AND catalog_key = ?`).get(workspaceId, agentId, key) as RoutineRow | undefined;
  const locale = workspaceLocaleOf(workspaceId);
  const incoming = routineContent(key, locale, g.to_version);
  if (!r || !incoming) return false;
  const base = (r.base ? JSON.parse(r.base) : null) as RoutineContent | null;
  const before = routineSnapshot(r);
  const take = (f: "name" | "prompt") => (base && r[f] === base[f] ? incoming[f] : r[f]);
  db().prepare("UPDATE routines SET name = ?, prompt = ?, catalog_version = ?, base = ? WHERE id = ?").run(take("name"), take("prompt"), g.to_version, JSON.stringify(incoming), r.id);
  const after = routineSnapshot(db().prepare(`SELECT ${ROUTINE_COLS} FROM routines WHERE id = ?`).get(r.id) as RoutineRow);
  db()
    .prepare("INSERT INTO agent_upgrades (run_id, rollout_id, workspace_id, agent_id, catalog_key, action, from_version, to_version, before, after, base_before, decisions, at) VALUES (?,?,?,?,?,'routine',?,?,?,?,NULL,'{}',?)")
    .run(`approved_${newId()}`, "", workspaceId, r.id, key, r.catalog_version, g.to_version, before, after, now());
  db().prepare("UPDATE agent_grants SET status = 'granted' WHERE agent_id = ? AND tool = ?").run(agentId, `routine:${key}`);
  return true;
}
