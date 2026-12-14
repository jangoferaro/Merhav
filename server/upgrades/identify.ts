/**
 * 7C: which catalog kind is each agent of a business, including businesses made before versioning.
 *
 * Never by name alone: owners rename agents, and names changed between releases. Evidence, strongest first:
 *   recorded  the agent already carries catalog_key (installed or adopted with versioning)
 *   exact     its instructions are exactly one catalog version's, in its market (and department fits)
 *   strong    its description is exactly one catalog version's, or its brand picture is unique to one kind;
 *             and its department fits
 *   weak      only the name (current or past) fits: reported for a person to decide, never adopted
 * A kind claimed by two agents of one business is a conflict: neither is adopted on name or description,
 * only an exact match wins, and only when it is the single exact match.
 */
import { db } from "../db";
import type { Locale } from "../../shared/locale";
import { workspaceLocale } from "../locale";
import { catalogContent, catalogEntry, catalogGeneration, catalogKeys, pastNames, type AgentContent } from "./catalog";
import { splitInlineShared } from "./coreRules";

export type Evidence = "recorded" | "exact" | "strong" | "weak" | "none";
export type Identified = {
  agentId: string;
  name: string;
  key: string | null;
  version: number;
  evidence: Evidence;
  /** What matched (for the dry run and the dashboard). */
  by: string[];
  /** Other kinds it could be (weak or conflicting evidence). */
  candidates: string[];
  /** The owner's own agent: nothing in the catalog looks like it. */
  custom: boolean;
};

type Row = { id: string; name: string; description: string; instructions: string; rules: string; greeting: string; tools: string; department: string; avatar: string; catalog_key: string; catalog_version: number; shared_rules?: string };

/**
 * 7D.1: an agent's rules as the catalog sees them. The catalog no longer holds the shared team rules
 * (coreRules.ts); an agent from before still carries a copy at the end of its rules. Compared and merged
 * without that copy, but only when it is word for word (the shared-rules-runtime migration removes it).
 */
export function ownRules(row: { rules: string; shared_rules?: string }, locale: Locale) {
  if (row.shared_rules === "runtime") return row.rules;
  return splitInlineShared(row.rules, locale)?.own ?? row.rules;
}

/** The business's market, as the installers see it (one market per server in production). */
export function workspaceLocaleOf(workspaceId: string): Locale {
  return workspaceLocale(workspaceId);
}

/** Every version's content of every kind that exists in this market (cached until the catalog changes). */
const cache = new Map<Locale, { sig: string; list: { key: string; version: number; c: AgentContent }[] }>();
function marketCatalog(locale: Locale) {
  const sig = String(catalogGeneration());
  const hit = cache.get(locale);
  if (hit && hit.sig === sig) return hit.list;
  const list = buildMarketCatalog(locale);
  cache.set(locale, { sig, list });
  return list;
}
function buildMarketCatalog(locale: Locale) {
  const out: { key: string; version: number; c: AgentContent }[] = [];
  for (const key of catalogKeys()) {
    const e = catalogEntry(key)!;
    for (const v of e.versions) {
      const c = catalogContent(key, locale, v.version);
      if (c) out.push({ key, version: v.version, c });
    }
  }
  return out;
}

/**
 * Which version of the kind the agent most likely came from: the one that equals it in the most fields.
 * On a tie, the OLDER version: the upgrade then re-checks every field against the newer one, which errs
 * on the side of keeping what the business has.
 */
function bestVersion(row: Row, key: string, cat: { key: string; version: number; c: AgentContent }[], locale: Locale) {
  const rules = ownRules(row, locale);
  let best = { version: 0, score: -1 };
  const tools = JSON.stringify([...(JSON.parse(row.tools) as string[])].sort());
  for (const x of cat) {
    if (x.key !== key) continue;
    const score =
      Number(row.instructions === x.c.instructions) +
      Number(row.description === x.c.description) +
      Number(rules === x.c.rules) +
      Number(row.greeting === x.c.greeting) +
      Number(row.name === x.c.name) +
      Number(tools === JSON.stringify([...x.c.tools].sort()));
    if (score > best.score) best = { version: x.version, score };
  }
  return best.version;
}

const departmentFits = (row: Row, c: AgentContent) => !row.department || row.department === c.department || (c.department === "service" && row.department === "");

export function identifyAgents(workspaceId: string): Identified[] {
  const locale = workspaceLocaleOf(workspaceId);
  const rows = db()
    .prepare("SELECT id, name, description, instructions, rules, greeting, tools, department, avatar, catalog_key, catalog_version, shared_rules FROM agents WHERE workspace_id = ? ORDER BY created_at, id")
    .all(workspaceId) as Row[];
  const cat = marketCatalog(locale);
  const avatarOwners = new Map<string, Set<string>>();
  for (const x of cat) if (x.c.avatar) avatarOwners.set(x.c.avatar, (avatarOwners.get(x.c.avatar) ?? new Set()).add(x.key));

  const twins: { res: Identified; row: Row; keys: string[] }[] = [];
  const out: Identified[] = rows.map((r) => {
    if (r.catalog_key) return { agentId: r.id, name: r.name, key: r.catalog_key, version: r.catalog_version, evidence: "recorded", by: ["catalog_key"], candidates: [], custom: false };
    const exact = new Map<string, number>();
    const strong = new Map<string, { v: number; by: string }>();
    const weak = new Set<string>();
    for (const x of cat) {
      if (!departmentFits(r, x.c)) continue;
      if (r.instructions && r.instructions === x.c.instructions) exact.set(x.key, Math.max(exact.get(x.key) ?? 0, x.version));
      if (r.description && r.description === x.c.description) strong.set(x.key, { v: x.version, by: "description" });
      if (r.avatar && r.avatar === x.c.avatar && avatarOwners.get(r.avatar)?.size === 1) strong.set(x.key, { v: x.version, by: "avatar" });
      if (r.name === x.c.name || pastNames(x.key).includes(r.name)) weak.add(x.key);
    }
    if (exact.size === 1) {
      const [key] = [...exact][0];
      const version = bestVersion(r, key, cat, locale);
      const by = ["instructions", ...(strong.has(key) ? [strong.get(key)!.by] : [])];
      return { agentId: r.id, name: r.name, key, version, evidence: "exact", by, candidates: [], custom: false };
    }
    if (exact.size === 0 && strong.size === 1) {
      const [key, s] = [...strong][0];
      return { agentId: r.id, name: r.name, key, version: bestVersion(r, key, cat, locale), evidence: "strong", by: [s.by], candidates: [], custom: false };
    }
    const candidates = [...new Set([...exact.keys(), ...strong.keys(), ...weak])];
    const res: Identified = { agentId: r.id, name: r.name, key: null, version: 0, evidence: candidates.length ? "weak" : "none", by: weak.size ? ["name"] : [], candidates, custom: candidates.length === 0 };
    if (exact.size > 1) twins.push({ res, row: r, keys: [...exact.keys()] });
    return res;
  });

  // Two industry templates can share an agent word for word (the hospitality ones do). The business's
  // other agents tell which template it installed: when exactly one of the candidates belongs to a
  // template another agent here was matched to exactly, that one is it.
  const anchored = new Set(out.filter((i) => i.evidence === "exact" || i.evidence === "recorded").flatMap((i) => (i.key ? [catalogEntry(i.key)?.template?.key] : [])).filter(Boolean) as string[]);
  for (const t of twins) {
    const pick = t.keys.filter((k) => anchored.has(catalogEntry(k)?.template?.key ?? ""));
    if (pick.length !== 1) continue;
    Object.assign(t.res, { key: pick[0], version: bestVersion(t.row, pick[0], cat, locale), evidence: "exact", by: ["instructions", "template"], candidates: [] });
  }

  // One kind, one agent: when two agents claim a kind, only a single exact (or recorded) claim keeps it.
  const claims = new Map<string, Identified[]>();
  for (const i of out) if (i.key) claims.set(i.key, [...(claims.get(i.key) ?? []), i]);
  for (const [key, list] of claims) {
    if (list.length < 2) continue;
    const sure = list.filter((i) => i.evidence === "recorded" || i.evidence === "exact");
    const keep = sure.length === 1 ? sure[0] : null;
    for (const i of list) {
      if (i === keep) continue;
      i.candidates = [key];
      i.key = null;
      i.version = 0;
      i.evidence = "weak";
      i.by = [...i.by, "duplicate"];
    }
  }
  return out;
}
