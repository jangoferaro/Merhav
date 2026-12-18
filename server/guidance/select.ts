/**
 * 7D.15 K1: local rule selection. No model call, no customer text: the input is trusted server-side state only.
 *
 * selectPackage() is the TypeScript port of the package's reference selector (docs/agents-audit/7d15/source/
 * prime-brains-v1/select.mjs) over a source's own routes; its 133 tests run against it (package.test.ts) and against
 * the original, and both give the same answer for every input of the matrix.
 *
 * selectGuidance() is the product's selector: a product situation (situations.ts) instead of a package task, the same
 * guards, plus the role check, retired / switched-off rules and at most `max` rules (default 2).
 */
import { registry, type Source } from "./registry";

export type Locale = "he" | "it";
export type Mode = "off" | "shadow" | "apply";
export type Selection = { version: string; reason: string; ids: string[]; text: string };

export type Guards = {
  policyChecked?: unknown;
  blocked?: unknown;
  salesSuppressed?: unknown;
  contactPermitted?: unknown;
  followupDue?: unknown;
  usefulUpdate?: unknown;
};

const own = (o: object, k: unknown): k is string => typeof k === "string" && Object.hasOwn(o, k);

/** The package selector, ported as is (same reasons, same guards, same text). */
export function selectPackage(src: Source, input: unknown = {}): Selection {
  const empty = (reason: string): Selection => ({ version: src.version, reason, ids: [], text: "" });
  if (!input || typeof input !== "object") return empty("invalid");
  const i = input as Guards & { mode?: unknown; locale?: unknown; task?: unknown };
  const { mode, locale, task } = i;
  if (mode !== "shadow" && mode !== "apply") return empty("off");
  if (!own(src.preamble, locale) || !own(src.routes, task)) return empty("unmapped");
  if (i.policyChecked !== true || i.blocked !== false) return empty("guard");
  if (
    task.startsWith("outbound.") &&
    (i.contactPermitted !== true || (i.followupDue !== true && task === "outbound.follow") || (i.usefulUpdate !== true && task === "outbound.follow"))
  )
    return empty("outbound_guard");
  if ((task.startsWith("sales.") || task.startsWith("outbound.") || task.startsWith("marketing.")) && i.salesSuppressed !== false) return empty("no_sales");
  const ids = src.routes[task].slice(0, 2);
  if (mode === "shadow") return { version: src.version, reason: "shadow", ids, text: "" };
  const byId = new Map(src.rules.map((r) => [r.id, r]));
  const parts = ids.map((id) => byId.get(id)!.text[locale as Locale]);
  if (task !== "review.blind") parts.unshift(src.preamble[locale as Locale]);
  return { version: src.version, reason: "advice", ids, text: parts.join("\n") };
}

/** A product situation: which rules, for which roles, and which guard family it belongs to. */
export type Situation = {
  id: string;
  source: string;
  rules: string[];
  /** Guard family: sales / marketing / outbound need sales not suppressed; outbound also needs permission. */
  family: "service" | "ops" | "sales" | "marketing" | "outbound" | "owner" | "decided";
  /** Catalog keys that may get it; "*" = any agent the trusted state put in this situation (customer channel, tool). */
  roles: string[] | "*";
  /** The package task it corresponds to ('' = a product route built from package rules). */
  packageTask: string;
  why: string;
};

export type ProductInput = Guards & {
  mode: Mode;
  locale: unknown;
  situation: Situation | null;
  role: string;
  /** Rules switched off for this business or retired system-wide (control.ts). */
  disabled?: Set<string>;
  /** Rules already given in this turn (a tool-result note adds only what is new). */
  given?: Set<string>;
  withPreamble?: boolean;
  max?: number;
};

export function selectGuidance(input: ProductInput): Selection & { source: string } {
  const s = input.situation;
  const src = s ? registry().sources.find((x) => x.id === s.source) : undefined;
  const version = src ? `${src.id}@${src.version}` : "none";
  const empty = (reason: string) => ({ version, source: src?.id ?? "", reason, ids: [] as string[], text: "" });
  if (input.mode !== "shadow" && input.mode !== "apply") return empty("off");
  if (!s || !src) return empty("unmapped");
  if (input.locale !== "he" && input.locale !== "it") return empty("unmapped");
  if (s.roles !== "*" && !s.roles.includes(input.role)) return empty("role");
  if (input.policyChecked !== true || input.blocked !== false) return empty("guard");
  if (s.family === "outbound" && (input.contactPermitted !== true || (s.packageTask === "outbound.follow" && (input.followupDue !== true || input.usefulUpdate !== true))))
    return empty("outbound_guard");
  if ((s.family === "sales" || s.family === "marketing" || s.family === "outbound") && input.salesSuppressed !== false) return empty("no_sales");
  const ids: string[] = [];
  for (const id of s.rules) {
    const r = src.rules.find((x) => x.id === id);
    if (!r || r.status !== "active" || input.disabled?.has(id) || input.disabled?.has(`${src.id}:${id}`)) continue;
    // A promotional rule never rides on a service, ops or decided situation, whatever a route says.
    if (r.promotional && (s.family === "service" || s.family === "ops" || s.family === "decided")) continue;
    if (input.given?.has(id)) continue;
    ids.push(id);
  }
  const picked = ids.slice(0, Math.max(0, Math.min(input.max ?? 2, 4)));
  if (!picked.length) return empty("nothing_new");
  if (input.mode === "shadow") return { version, source: src.id, reason: "shadow", ids: picked, text: "" };
  const loc = input.locale as Locale;
  const parts = picked.map((id) => src.rules.find((r) => r.id === id)!.text[loc]);
  if (input.withPreamble !== false) parts.unshift(src.preamble[loc]);
  return { version, source: src.id, reason: "advice", ids: picked, text: parts.join("\n") };
}
