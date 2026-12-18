/**
 * 7C: the three-way merge of one agent. It compares three things:
 *   base      the catalog content this agent was installed or last upgraded from (null: not known)
 *   current   what the agent is now in the business (catalog content plus the owner's changes)
 *   incoming  the catalog content of the target version
 * The owner's work always wins:
 *   current == base   the owner did not touch it, so it takes the new version
 *   incoming == base  the catalog did not change it, so the owner's version stays
 *   both changed      CONFLICT: the owner's version stays and a person reviews it
 *   base unknown      the current version stays; a person reviews it only if the catalog changed that field
 * Tools are merged one tool at a time. A tool the owner removed is never added back. A new tool that can
 * act outside (SENSITIVE_TOOLS) is not granted: it waits for the owner's yes. A tool the catalog removed
 * is taken away, which only narrows what the agent can do.
 * The site-chat switch, the manager, the public link and everything in MEMORY are not merged at all.
 */
import { isSensitiveTool, MERGED_FIELDS, type AgentContent, type MergedField } from "./catalog";

export type Current = Pick<AgentContent, MergedField>;
export type Decision =
  | { field: MergedField; action: "unchanged" | "take_new" | "keep_owner" }
  | { field: MergedField; action: "conflict"; reason: "both_changed" | "base_unknown" }
  | { field: "tools"; action: "grant_waits" | "tool_removed" | "owner_removed_kept_out"; tool: string };

export type MergeResult = { next: Current; decisions: Decision[]; changed: boolean };

/** Base fields that are known. A legacy agent may know only some of them (identify.ts). */
export type Base = Partial<Current> | null;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * `from`: the catalog content of the version the agent is at, when known. With an unknown base it still
 * answers one question safely: did the catalog change this field? If not, the business's value stays,
 * whatever it is, and there is nothing to review.
 */
export function mergeAgent(base: Base, current: Current, incoming: Current, from?: Current): MergeResult {
  const next: Current = { ...current, tools: [...current.tools] };
  const decisions: Decision[] = [];
  for (const f of MERGED_FIELDS) {
    if (f === "tools") continue;
    const cur = current[f];
    const inc = incoming[f];
    const b = base ? base[f] : undefined;
    if (same(cur, inc)) decisions.push({ field: f, action: "unchanged" });
    else if (b === undefined && from && same(inc, from[f])) decisions.push({ field: f, action: "keep_owner" });
    else if (b === undefined) decisions.push({ field: f, action: "conflict", reason: "base_unknown" });
    else if (same(cur, b)) {
      (next as Record<string, unknown>)[f] = inc;
      decisions.push({ field: f, action: "take_new" });
    } else if (same(inc, b)) decisions.push({ field: f, action: "keep_owner" });
    else decisions.push({ field: f, action: "conflict", reason: "both_changed" });
  }

  // Tools, one at a time.
  const baseTools = base?.tools;
  const cur = new Set(current.tools);
  if (!baseTools) {
    // Unknown base: nothing is added or removed; any difference is for a person.
    for (const t of incoming.tools) if (!cur.has(t)) decisions.push({ field: "tools", action: "grant_waits", tool: t });
  } else {
    const b = new Set(baseTools);
    for (const t of incoming.tools) {
      if (cur.has(t)) continue;
      if (b.has(t)) decisions.push({ field: "tools", action: "owner_removed_kept_out", tool: t });
      else if (isSensitiveTool(t)) decisions.push({ field: "tools", action: "grant_waits", tool: t });
      else {
        next.tools.push(t);
        decisions.push({ field: "tools", action: "take_new" });
      }
    }
    for (const t of baseTools) {
      if (!incoming.tools.includes(t) && cur.has(t)) {
        next.tools = next.tools.filter((x) => x !== t);
        decisions.push({ field: "tools", action: "tool_removed", tool: t });
      }
    }
  }
  return { next, decisions, changed: !same(next, current) };
}

export const pick = (c: AgentContent | Current): Current => ({
  name: c.name,
  description: c.description,
  instructions: c.instructions,
  rules: c.rules,
  greeting: c.greeting,
  tools: [...c.tools],
  avatar: c.avatar,
});

/**
 * For a legacy agent: the base is known only for the fields that still equal the catalog version it matched, or
 * (T12) that equal word for word a text the platform shipped before it was versioned (pastTexts.ts): either way the
 * owner did not write it.
 */
export function legacyBase(current: Current, matched: AgentContent, past: Partial<Record<MergedField, string[]>> = {}): Base {
  const out: Partial<Current> = {};
  for (const f of MERGED_FIELDS) {
    if (f === "tools") {
      // The matched version's list. A tool the agent lacks then counts as removed by the owner and is
      // never added back: if an older release simply did not have it, that errs on the safe side.
      out.tools = [...matched.tools];
      continue;
    }
    if (same(current[f], matched[f])) (out as Record<string, unknown>)[f] = matched[f];
    else if (typeof current[f] === "string" && past[f]?.includes(current[f] as string)) (out as Record<string, unknown>)[f] = current[f];
  }
  return out;
}
