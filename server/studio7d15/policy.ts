/**
 * 7D.15 K2: the Prime Brains v1 policy as the studio reads it. A THIN ADAPTER.
 *
 * Track K1 builds the shared registry/selector of professional guidance in parallel. Until the integrator points this
 * file at K1's module, it is a faithful TypeScript port of the package's own reference selector
 * (docs/agents-audit/7d15/source/prime-brains-v1/select.mjs), reading the package's policy.json as received. The
 * studio code (studioGuidance.ts) depends only on `selectGuidance`, `ruleText` and `POLICY_VERSION` below, so the
 * integrator replaces the body of this file and nothing else.
 *
 * A missing or unreadable package is not an error: every selection is empty (the switch-off path survives it).
 * Nothing here authorizes a send, a spend, a change of price, permission, payment, availability or a tool result.
 */
import fs from "node:fs";
import path from "node:path";

export type GuidanceLocale = "he" | "it";
type Policy = { version: string; rules: Record<string, Record<GuidanceLocale, string>>; routes: Record<string, string[]> };

export const PACKAGE_DIR = "docs/agents-audit/7d15/source/prime-brains-v1";

let cached: Policy | null | undefined;
/** The package's policy.json, or null when it is missing (then every selection is empty). */
export function loadPolicy(): Policy | null {
  if (cached !== undefined) return cached;
  try {
    const p = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), PACKAGE_DIR, "policy.json"), "utf8")) as Policy;
    cached = p && typeof p === "object" && p.rules && p.routes ? p : null;
  } catch {
    cached = null;
  }
  return cached;
}
/** Tests only: forget the loaded policy (or install one, null = missing package). */
export function __setPolicyForTest(p: Policy | null | undefined) {
  cached = p;
}

export const POLICY_VERSION = () => loadPolicy()?.version ?? "none";

const own = (o: object, k: unknown) => typeof k === "string" && Object.hasOwn(o, k);

/** The package's preamble (select.mjs), verbatim: facts, explicit requests, terms and permissions come first. */
export const PREAMBLE: Record<GuidanceLocale, string> = Object.freeze({
  he: "הנחיות ניסוח בלבד. עובדות, בקשות מפורשות, תנאי העסק והרשאות קודמים להן. בלי לחץ, הבטחה לא מבוססת או דיווח על ביצוע שלא אומת.",
  it: "Consigli di stile. Prevalgono dati verificati, richieste esplicite, condizioni e autorizzazioni. Evita pressioni, promesse infondate e conferme senza riscontro.",
});

export type SelectInput = {
  mode?: unknown;
  locale?: unknown;
  task?: unknown;
  policyChecked?: unknown;
  blocked?: unknown;
  salesSuppressed?: unknown;
  contactPermitted?: unknown;
  followupDue?: unknown;
  usefulUpdate?: unknown;
  /** 7D.15 K2: how many rules at most (the package's default and ours: 2). */
  maxRules?: number;
};
export type Selection = { version: string; reason: string; ids: string[]; text: string };

/** Port of select.mjs selectGuidance (same guards, same order, same output), plus an optional lower rule count. */
export function selectGuidance(input: SelectInput | null | undefined = {}): Selection {
  const db = loadPolicy();
  const version = db?.version ?? "none";
  const empty = (reason: string): Selection => ({ version, reason, ids: [], text: "" });
  if (!input || typeof input !== "object") return empty("invalid");
  if (!db) return empty("no_package");
  const { mode, locale, task } = input;
  if (mode !== "shadow" && mode !== "apply") return empty("off");
  if (!own(PREAMBLE, locale) || !own(db.routes, task)) return empty("unmapped");
  const loc = locale as GuidanceLocale;
  const t = task as string;
  if (input.policyChecked !== true || input.blocked !== false) return empty("guard");
  if (t.startsWith("outbound.") && (input.contactPermitted !== true || (input.followupDue !== true && t === "outbound.follow") || (input.usefulUpdate !== true && t === "outbound.follow"))) return empty("outbound_guard");
  if ((t.startsWith("sales.") || t.startsWith("outbound.") || t.startsWith("marketing.")) && input.salesSuppressed !== false) return empty("no_sales");
  const n = input.maxRules === 1 ? 1 : 2;
  const ids = db.routes[t].slice(0, n);
  if (mode === "shadow") return { version, reason: "shadow", ids, text: "" };
  const parts = ids.map((id) => db.rules[id][loc]);
  if (t !== "review.blind") parts.unshift(PREAMBLE[loc]);
  return { version, reason: "advice", ids, text: parts.join("\n") };
}

/** One rule's text in a locale ("" when unknown). */
export function ruleText(id: string, locale: GuidanceLocale): string {
  const db = loadPolicy();
  return db && own(db.rules, id) ? db.rules[id][locale] ?? "" : "";
}

/** The rule ids of a route ([] when unknown). */
export function routeRules(task: string): string[] {
  const db = loadPolicy();
  return db && own(db.routes, task) ? [...db.routes[task]] : [];
}
