/**
 * 7D.1: the rules every team member shares (shared/team/<locale>.ts sharedRules) now have one versioned
 * source, read at run time (agents.ts buildSystemPrompt), instead of a copy inside each agent's `rules`.
 * A platform change to them then reaches every business without merging anything into 30 agents.
 *
 * agents.shared_rules says where an agent's shared rules are:
 *   'runtime'  the agent's `rules` hold only its own role rules (and the owner's edits); the shared rules
 *              are added at run time from here, in the newest version of the business's market
 *   'inline'   the old way: `rules` still holds a copy (an install from before 7D.1 whose copy could not
 *              be recognised word for word). Nothing is removed; nothing is added at run time.
 */
import type { Locale } from "../../shared/locale";
import { TEAM_HE } from "../../shared/team/he";
import { TEAM_IT } from "../../shared/team/it";

export type SharedRulesVersion = { version: number; date: string; summary: string; text: string; demo?: boolean };

const VERSIONS: Record<string, SharedRulesVersion[]> = {};
function reset() {
  for (const k of Object.keys(VERSIONS)) delete VERSIONS[k];
  VERSIONS.he = [{ version: 1, date: "2026-12-14", summary: "The team's shared rules as shipped before 7D.1", text: TEAM_HE.sharedRules }];
  VERSIONS.it = [{ version: 1, date: "2026-12-14", summary: "Le regole comuni del team, come prima del 7D.1", text: TEAM_IT.sharedRules }];
}
reset();

export const sharedRulesVersions = (locale: Locale) => VERSIONS[locale] ?? [];
export function sharedRulesFor(locale: Locale): SharedRulesVersion | null {
  const v = VERSIONS[locale];
  return v?.length ? v[v.length - 1] : null;
}

/** Tests and demos: a newer version of a market's shared rules. */
export function registerSharedRules(locale: Locale, v: Omit<SharedRulesVersion, "version">) {
  const list = (VERSIONS[locale] ??= []);
  list.push({ ...v, version: list.length + 1 });
  return list.length;
}
export const resetSharedRules = reset;

/**
 * Recognises a copy of the shared rules (any version) at the end of an agent's rules, word for word.
 * Returns the agent's own part, or null when there is no exact copy (then nothing may be removed).
 */
export function splitInlineShared(rules: string, locale: Locale): { own: string; version: number } | null {
  for (const v of [...sharedRulesVersions(locale)].reverse()) {
    if (rules === v.text) return { own: "", version: v.version };
    if (rules.endsWith(`\n${v.text}`)) return { own: rules.slice(0, -(v.text.length + 1)), version: v.version };
  }
  return null;
}
