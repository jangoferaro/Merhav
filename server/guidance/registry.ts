/**
 * 7D.15 K1: the professional-knowledge registry. Read-only, versioned sources of working principles
 * (server/guidance/sources/*.json). The first source is Prime Brains v1 (37 rules); a second package drops in as one
 * more JSON file with the same shape, no code change (see docs/agents-audit/7d15/K1/RESULTS.md "Adding a source").
 *
 * Layers, kept apart on purpose:
 *  - shared    professional knowledge for every business (a source file);
 *  - industry  knowledge for some industries only (a source file with `industries`; applied only when the
 *              business's industry is known and matches - unknown industry means none);
 *  - brand     the business's own voice: NOT here. It already lives per business (profile tone / toneNotes, the
 *              brand agent's work) and reaches the prompt through the existing path;
 *  - owner     the owner's private preferences: NOT here. They live per business (memories) and never leave it.
 * A source file may not carry the brand or owner layer, nor any workspace origin: one business's preference is never
 * promoted to a system rule by code. A shared rule changes only by a reviewed new source version.
 *
 * Every rule carries its source, relevant roles, when NOT to apply it, how to check whether it helps, its decision
 * (adopt / adapt / not_wired / defer_k2) with the reason, and a status (active / retired). Retiring a rule without a
 * new version is a system row in guidance_settings (control.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const Text = z.object({ he: z.string().min(1).max(400), it: z.string().min(1).max(400) }).strict();
export const RuleSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/),
    rev: z.number().int().min(1),
    status: z.enum(["active", "retired"]),
    layer: z.enum(["shared", "industry"]),
    text: Text,
    kind: z.enum(["service", "sales", "marketing", "outbound", "owner", "creative", "review", "ops"]),
    promotional: z.boolean(),
    binding: z.boolean(),
    roles: z.array(z.string()),
    decision: z.enum(["adopt", "adapt", "not_wired", "defer_k2", "reject"]),
    reason: z.string().min(1),
    notWhen: z.array(z.string()),
    check: z.string().min(1),
    reels: z.array(z.number().int()).default([]),
    industries: z.array(z.string()).optional(),
  })
  .strict();
export const SourceSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]{1,40}$/),
    version: z.string().regex(/^\d+\.\d+\.\d+$/),
    title: z.string(),
    layer: z.enum(["shared", "industry"]),
    industries: z.array(z.string()).optional(),
    received: z.string().optional(),
    source_sha256: z.string().optional(),
    interpretation: z.string().optional(),
    preamble: Text,
    rules: z.array(RuleSchema).min(1),
    routes: z.record(z.string(), z.array(z.string()).min(1).max(4)),
  })
  .strict();
export type Rule = z.infer<typeof RuleSchema>;
export type Source = z.infer<typeof SourceSchema>;
export type Registry = { sources: Source[]; rule: (source: string, id: string) => Rule | undefined; error?: string };

const DIR = path.join(path.dirname(new URL(import.meta.url).pathname), "sources");
let extra: unknown[] = [];
let cache: Registry | null = null;

function hasWorkspaceKey(x: unknown): boolean {
  if (Array.isArray(x)) return x.some(hasWorkspaceKey);
  if (!x || typeof x !== "object") return false;
  return Object.entries(x).some(([k, v]) => /workspace|business_id|owner_id/i.test(k) || hasWorkspaceKey(v));
}

/** Validates one source. Throws with a clear message; a business-level layer or a workspace origin is refused. */
export function parseSource(raw: unknown): Source {
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    if (o.layer === "brand" || o.layer === "owner") throw new Error("brand voice and owner preferences stay per business: not a registry source");
    if (hasWorkspaceKey(raw)) throw new Error("a registry source may not carry a workspace origin (no promotion of one business's preference)");
  }
  const s = SourceSchema.parse(raw);
  const ids = new Set<string>();
  for (const r of s.rules) {
    if (ids.has(r.id)) throw new Error(`duplicate rule id ${r.id} in ${s.id}`);
    ids.add(r.id);
    if (s.layer === "shared" && r.layer !== "shared") throw new Error(`rule ${r.id}: a shared source holds shared rules`);
    if (r.layer === "industry" && !(r.industries?.length || s.industries?.length)) throw new Error(`industry rule ${r.id} names no industry`);
  }
  for (const [task, list] of Object.entries(s.routes)) for (const id of list) if (!ids.has(id)) throw new Error(`route ${task} names unknown rule ${id}`);
  return s;
}

/** All sources, validated. A missing or broken source never breaks a turn: the registry is empty (zero advice) and says why. */
export function registry(): Registry {
  if (cache) return cache;
  const sources: Source[] = [];
  let error: string | undefined;
  try {
    const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).sort() : [];
    for (const raw of [...files.map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) as unknown), ...extra]) {
      const s = parseSource(raw);
      if (sources.some((x) => x.id === s.id)) throw new Error(`two sources named ${s.id}: give the new version its own id or replace the file`);
      sources.push(s);
    }
  } catch (e) {
    error = (e as Error).message;
    sources.length = 0;
    console.error("guidance registry:", error);
  }
  const byKey = new Map<string, Rule>();
  for (const s of sources) for (const r of s.rules) byKey.set(`${s.id}:${r.id}`, r);
  cache = { sources, rule: (source, id) => byKey.get(`${source}:${id}`), error };
  return cache;
}

export const sourceOf = (id: string) => registry().sources.find((s) => s.id === id);

/** Tests and local experiments: add a source in memory (a second package), or reset. */
export function registerSource(raw: unknown) {
  parseSource(raw);
  extra.push(raw);
  cache = null;
}
export function resetRegistry() {
  extra = [];
  cache = null;
}
