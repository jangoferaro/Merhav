/**
 * 7C: the agent catalog, which says what each kind of agent is and how it changed.
 *
 * Every agent the platform installs has a stable professional key. The key never depends on the name
 * shown to the owner, which they may change. Examples: "creative", "copywriter", "social", "seo",
 * "frontdesk", and "industry.<template>.<n>" for an industry template's agent.
 *
 * Each key has an ordered version list. Version 1 is the content shipped today, so businesses made
 * before versioning existed can be matched against it. A later version describes its change as a patch
 * on the version before it. Because of that, every past version can be rebuilt exactly (restorable
 * history) without keeping a copy of every text.
 *
 * Layers and where each one lives (the separation is by storage and by who may write it):
 *   CORE            platform-wide rules every agent obeys: buildSystemPrompt (agents.ts), and the team's shared
 *                   rules, versioned in coreRules.ts and added at run time (7D.1)
 *   PROFESSIONAL    the role itself (description, method, tools): this catalog, per key
 *   MARKET          language, country, local formats: the catalog content per locale (shared/team/<locale>.ts)
 *   INDUSTRY        the vertical's processes and terms: industry.* keys (shared/templates/*)
 *   BUSINESS        identity, services, prices, policies: workspaces.profile / business_description (runtime only)
 *   PERSONALIZATION what the owner changed on the agent: the agents row compared with agent_base
 *   MEMORY          memories, conversations, feedback: their own tables, never read or written by upgrades
 */
import type { Locale } from "../../shared/locale";
import { RELEASES } from "./releases";
import { bizPaymentsOn } from "../modules/bizPaymentsSwitch";
import type { ToolKey } from "../../shared/tools";
import { TEAM_HE } from "../../shared/team/he";
import { TEAM_IT } from "../../shared/team/it";
import type { Team, TeamMember } from "../../shared/team/types";
import { TEMPLATES } from "../../shared/templates";
import type { Template } from "../../shared/templates/types";

/** The fields of an agent that come from the catalog. The upgrade compares and merges exactly these. */
export type AgentContent = {
  name: string;
  description: string;
  instructions: string;
  rules: string;
  greeting: string;
  tools: string[];
  department: string;
  avatar: string;
  /** Catalog key of the manager it reports to (null: top of the chart or a template's own manager). */
  reportsTo: string | null;
  /** Answers customers in the site chat. Read for planning only: an upgrade never switches it. */
  widget: boolean;
};
export const MERGED_FIELDS = ["name", "description", "instructions", "rules", "greeting", "tools", "avatar"] as const;
export type MergedField = (typeof MERGED_FIELDS)[number];

export type UpgradeKind = "bugfix" | "professional" | "knowledge" | "instructions" | "capability" | "tool" | "new_agent" | "org_change";
export type Risk = "low" | "medium" | "high";

/** One version of one kind of agent: what changed, and how to get its content from the version before. */
export type CatalogVersion = {
  version: number;
  date: string;
  kind: UpgradeKind;
  summary: string;
  capabilitiesAdded: string[];
  toolsAdded: string[];
  toolsRemoved: string[];
  /** Other catalog keys (at a minimum version) that must be present for this version to work. */
  dependsOn: { key: string; minVersion: number }[];
  promptChanges: string[];
  /** Compatibility: the lowest data-schema level, and the markets that have content for it. */
  compat: { schema: number; markets: Locale[] };
  risk: Risk;
  /** Whether going back to the version before is supported (false: say why in the summary). */
  reversible: boolean;
  /** Marks versions made up for tests and the dashboard demo. They are never part of a real release. */
  demo?: boolean;
  /** Version 1 has no patch: its content is the market file. Later versions patch the version before. */
  patch?: (prev: AgentContent, locale: Locale) => AgentContent;
};

export type CatalogEntry = {
  key: string;
  /** team: a member of the full company. industry: an agent from an industry template. */
  layer: "team" | "industry";
  /** Professional type (the same for a beauty receptionist and the team front desk: "frontdesk"). */
  professional: string;
  department: string;
  /** For industry agents: the template, its vertical, and the agent's position in it. */
  template?: { key: string; vertical: string; index: number; locale: Locale };
  versions: CatalogVersion[];
};

/** Tools that let an agent act outside: reach customers, write records, spend money, or publish.
 *  An upgrade never grants these on its own; they wait for the owner's yes. */
export const SENSITIVE_TOOLS = new Set<string>(["messaging", "write_data", "booking", "invoices", "approvals", "web_search", "studio", "blog"]);
export const isSensitiveTool = (t: string) => SENSITIVE_TOOLS.has(t);

/** Names a team member had in earlier releases. Used only as a weak hint, never alone (db.ts renames). */
const PAST_NAMES: Record<string, string[]> = {
  ceo: ['רונה · מנכ"לית', 'נועה · מנכ"לית', "Marco · Direttore"],
  copywriter: ["Chiara · Copywriter"],
  reminders: ["Giorgia · Promemoria e conferme"],
};
export const pastNames = (key: string) => PAST_NAMES[key] ?? [];

const TEAMS: Record<string, Team> = { he: TEAM_HE, it: TEAM_IT };
const BASELINE_DATE = "2026-12-14";

function baselineVersion(markets: Locale[], what: string): CatalogVersion {
  return {
    version: 1,
    date: BASELINE_DATE,
    kind: "professional",
    summary: `Baseline: ${what} as shipped before versioning. Businesses made earlier are matched against it.`,
    capabilitiesAdded: [],
    toolsAdded: [],
    toolsRemoved: [],
    dependsOn: [],
    promptChanges: [],
    compat: { schema: 1, markets },
    risk: "low",
    reversible: true,
  };
}

function memberContent(team: Team, m: TeamMember): AgentContent {
  return {
    name: m.person ? `${m.person} · ${m.roleShort ?? m.name}` : m.name,
    description: m.description,
    instructions: m.instructions,
    // Only the role's own rules: the team's shared rules are added at run time (coreRules.ts, 7D.1).
    rules: m.rules ?? "",
    greeting: m.greeting ?? "",
    tools: [...m.tools],
    department: m.department,
    avatar: m.avatar ?? "",
    reportsTo: m.reportsTo,
    widget: !!m.frontDesk,
  };
}

function templateContent(t: Template, i: number): AgentContent {
  const a = t.agents[i];
  return {
    name: a.name,
    description: a.description,
    instructions: a.instructions,
    rules: a.rules,
    greeting: a.greeting,
    tools: [...a.tools],
    // A template agent joins customer service when the full team is there (templates.ts joinService).
    department: "service",
    avatar: "",
    reportsTo: null,
    widget: !!a.widget_enabled,
  };
}

const industryKey = (t: Template, i: number) => `industry.${t.key}.${i}`;

function build(): Map<string, CatalogEntry> {
  const out = new Map<string, CatalogEntry>();
  const markets = Object.keys(TEAMS) as Locale[];
  for (const m of TEAMS.he.members) {
    out.set(m.key, {
      key: m.key,
      layer: "team",
      professional: m.key,
      department: m.department,
      versions: [baselineVersion(markets.filter((l) => TEAMS[l].members.some((x) => x.key === m.key)), `the ${m.key} team member`)],
    });
  }
  for (const t of TEMPLATES) {
    t.agents.forEach((a, i) => {
      out.set(industryKey(t, i), {
        key: industryKey(t, i),
        layer: "industry",
        professional: a.widget_enabled ? "frontdesk" : a.role === "manager" ? "assistant" : "specialist",
        department: "service",
        template: { key: t.key, vertical: t.vertical, index: i, locale: t.locale },
        versions: [baselineVersion([t.locale], `agent ${i + 1} of the ${t.key} template`)],
      });
    });
  }
  // Real releases after the baseline (releases.ts).
  for (const r of RELEASES) {
    const e = out.get(r.key);
    if (e) e.versions.push({ ...r.version, version: e.versions.length + 1 });
  }
  return out;
}

let CATALOG = build();
/** Bumped on every change to the catalog, so caches of its content know when to rebuild. */
let GENERATION = 0;
export const catalogGeneration = () => GENERATION;
/** Version 1 content of kinds added at run time (registerAgentKind), per market. */
const CONTENT_OVERRIDES = new Map<string, Partial<Record<Locale, AgentContent>>>();

export const catalogKeys = () => [...CATALOG.keys()];
export const catalogEntry = (key: string) => CATALOG.get(key) ?? null;
export const latestVersion = (key: string) => {
  const e = CATALOG.get(key);
  return e ? e.versions[e.versions.length - 1].version : 0;
};

/** The version a NEW install gets: the newest, except that while the payments ledger is hidden
 * (bizPaymentsSwitch.ts) the ledger versions at the end are left out, so no agent is told to use tools it
 * does not have. Upgrades of existing businesses keep using latestVersion (and wait for a person anyway). */
export const installVersion = (key: string) => {
  const e = CATALOG.get(key);
  if (!e) return 0;
  let n = e.versions.length;
  if (!bizPaymentsOn()) while (n > 1 && (e.versions[n - 1].capabilitiesAdded ?? []).some((c) => c.startsWith("payments_ledger"))) n--;
  return e.versions[n - 1].version;
};

/** The content of one version of one kind of agent in one market (null: no such key, version or market). */
export function catalogContent(key: string, locale: Locale, version: number): AgentContent | null {
  const e = CATALOG.get(key);
  if (!e || version < 1 || version > e.versions.length) return null;
  let c: AgentContent | null = null;
  const own = CONTENT_OVERRIDES.get(key);
  if (own) c = own[locale] ? structuredClone(own[locale]!) : null;
  else if (e.layer === "team") {
    const team = TEAMS[locale];
    const m = team?.members.find((x) => x.key === key);
    if (team && m) c = memberContent(team, m);
  } else if (e.template && e.template.locale === locale) {
    const t = TEMPLATES.find((x) => x.key === e.template!.key);
    if (t) c = templateContent(t, e.template.index);
  }
  if (!c) return null;
  for (const v of e.versions.slice(1, version)) {
    if (!v.compat.markets.includes(locale)) return null;
    c = v.patch ? v.patch(structuredClone(c), locale) : c;
  }
  return c;
}

/** Adds a version (tests and the dashboard demo use this; a real release would add it here in code). */
export function registerVersion(key: string, v: Omit<CatalogVersion, "version"> & { version?: number }) {
  const e = CATALOG.get(key);
  if (!e) throw new Error(`unknown catalog key ${key}`);
  const version = e.versions.length + 1;
  if (v.version && v.version !== version) throw new Error(`version ${v.version} out of order for ${key}`);
  e.versions.push({ ...v, version });
  GENERATION++;
  return version;
}

/** Adds a whole new kind of agent (a future design agent, for example). Its version 1 content is given per market. */
export function registerAgentKind(entry: Omit<CatalogEntry, "versions"> & { content: Partial<Record<Locale, AgentContent>>; meta?: Partial<CatalogVersion> }) {
  if (CATALOG.has(entry.key)) throw new Error(`catalog key ${entry.key} exists`);
  const markets = Object.keys(entry.content) as Locale[];
  CONTENT_OVERRIDES.set(entry.key, entry.content);
  GENERATION++;
  CATALOG.set(entry.key, {
    key: entry.key,
    layer: entry.layer,
    professional: entry.professional,
    department: entry.department,
    template: entry.template,
    versions: [{ ...baselineVersion(markets, `the ${entry.key} agent`), kind: "new_agent", ...entry.meta, version: 1 }],
  });
}
/** Tests only: back to the shipped catalog. */
export function resetCatalog() {
  CATALOG = build();
  CONTENT_OVERRIDES.clear();
  ROUTINE_VERSIONS.clear();
  GENERATION++;
}

/** The routines a kind of agent comes with in a market (installed paused, never switched on by an upgrade).
 *  Each has a stable key "<agent key>#<n>" (its place among that kind's routines). */
export function catalogRoutines(key: string, locale: Locale) {
  const e = CATALOG.get(key);
  if (!e) return [];
  let list: { name: string; prompt: string; every_minutes: number }[] = [];
  if (e.layer === "team") list = (TEAMS[locale]?.routines ?? []).filter((r) => r.member === key);
  else {
    const t = e.template && TEMPLATES.find((x) => x.key === e.template!.key && x.locale === locale);
    if (t) list = (t.routines ?? []).filter((r) => r.agent === t.agents[e.template!.index].name);
  }
  return list.map(({ name, prompt, every_minutes }, i) => ({ key: `${key}#${i}`, name, prompt, every_minutes }));
}

/**
 * 7D.1: versions of routines. Version 1 is the routine as shipped. A later version patches the one before.
 * An upgrade may change a routine's name and task text only where the owner did not; it never switches a
 * routine on, never changes its schedule (a new schedule is proposed to the owner), and a version that
 * adds cost (paid tools, more runs) waits for the owner's yes.
 */
export type RoutineContent = { name: string; prompt: string; every_minutes: number };
export type RoutineVersion = { version: number; date: string; summary: string; addsCost: boolean; demo?: boolean; patch: (r: RoutineContent, locale: Locale) => RoutineContent };
const ROUTINE_VERSIONS = new Map<string, RoutineVersion[]>();

export function registerRoutineVersion(routineKey: string, v: Omit<RoutineVersion, "version">) {
  const list = ROUTINE_VERSIONS.get(routineKey) ?? [];
  list.push({ ...v, version: list.length + 2 });
  ROUTINE_VERSIONS.set(routineKey, list);
  GENERATION++;
  return list.length + 1;
}
export const routineVersions = (routineKey: string) => ROUTINE_VERSIONS.get(routineKey) ?? [];
export const latestRoutineVersion = (routineKey: string) => 1 + routineVersions(routineKey).length;

export function routineContent(routineKey: string, locale: Locale, version: number): RoutineContent | null {
  const [agentKey, n] = routineKey.split("#");
  const v1 = catalogRoutines(agentKey, locale)[Number(n)];
  if (!v1 || version < 1 || version > latestRoutineVersion(routineKey)) return null;
  let c: RoutineContent = { name: v1.name, prompt: v1.prompt, every_minutes: v1.every_minutes };
  for (const v of routineVersions(routineKey).slice(0, version - 1)) c = v.patch({ ...c }, locale);
  return c;
}

/** The industry keys of a template, in order (for installs that record their keys). */
export const templateKeys = (t: Template) => t.agents.map((_, i) => industryKey(t, i));
export type { ToolKey };
