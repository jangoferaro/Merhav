/**
 * 7D.2: the design school. 32 domains, each with principles, real examples, exercises, common failures
 * and an assessment. Stored as JSON next to this file (school/*.json), validated here, and retrieved by
 * word overlap (no embeddings, no training): the agent reads the units it needs for the brief in hand.
 * Updating the school is editing a file and shipping it; the loader rejects a unit that lacks a part.
 */
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { tokens } from "../studio/refbank.js";
import { queryTokens } from "./glossary";

const t = z.string().trim().min(3);
export const Domain = z.object({
  id: z.string().regex(/^\d{2}$/),
  key: z.string().regex(/^[a-z0-9_]+$/),
  title: z.object({ en: t, he: t, it: t }),
  summary: t,
  principles: z.array(z.object({ name: t, rule: t, why: t, apply: t })).min(4),
  examples: z.array(z.object({ work: t, creator: t, year: z.number().int().nullable().optional(), shows: t, certainty: z.enum(["high", "medium"]) })).min(2),
  exercises: z.array(z.object({ task: t, success: t })).min(2),
  failures: z.array(z.object({ failure: t, symptom: t, fix: t })).min(3),
  assessment: z.array(z.object({ criterion: t, pass: t, fail: t, machine: z.boolean() })).min(3),
  tags: z.array(z.string().min(2)).min(4),
});
export type Domain = z.infer<typeof Domain>;

/** The 32 domains the curriculum must cover, in order. */
export const DOMAIN_KEYS = [
  "graphic_design_foundations", "composition", "visual_hierarchy", "color_theory", "visual_psychology", "gestalt",
  "hebrew_typography", "latin_typography", "grids_layout", "logo_design", "visual_identity_branding", "art_direction",
  "ad_design", "product_photography", "lifestyle_photography", "lighting_shadow", "materiality_textures", "illustration",
  "motion_design", "kinetic_typography", "visual_editing", "compositing", "collage_mixed_media", "design_3d",
  "social_design", "print_design", "accessibility_readability", "design_history", "contemporary_visual_culture",
  "ai_design", "visual_concept_development", "critique",
] as const;

const DIR = join(import.meta.dirname, "school");
let cache: Domain[] | null = null;

/** Every domain in the school files, validated. A broken unit fails loudly (a test loads them all). */
export function domains(): Domain[] {
  if (cache) return cache;
  const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => /^domains-.*\.json$/.test(f)).sort() : [];
  const out: Domain[] = [];
  for (const f of files) {
    const raw = JSON.parse(readFileSync(join(DIR, f), "utf8")) as unknown[];
    raw.forEach((d, i) => {
      const r = Domain.safeParse(d);
      if (!r.success) throw new Error(`design school ${f}[${i}]: ${r.error.issues.map((x) => `${x.path.join(".")} ${x.message}`).join("; ")}`);
      out.push(r.data);
    });
  }
  cache = out.sort((a, b) => a.id.localeCompare(b.id));
  return cache;
}
export const resetSchool = () => void (cache = null);

/** What the curriculum is missing, by key (empty when all 32 are there). */
export function missingDomains() {
  const have = new Set(domains().map((d) => d.key));
  return DOMAIN_KEYS.filter((k) => !have.has(k));
}

export type SchoolHit = { domain: string; title: string; kind: "principle" | "failure" | "assessment" | "example"; text: string; score: number };

/** The units that best match a query: principles, failures and checks, each with the domain it came from. */
export function recallSchool(query: string, k = 6, locale: "he" | "it" = "he", opts?: Parameters<typeof queryTokens>[1]): SchoolHit[] {
  const q = queryTokens(query, opts);
  if (!q.size) return [];
  const hits: SchoolHit[] = [];
  for (const d of domains()) {
    const head = tokens([d.key.replace(/_/g, " "), d.title.en, d.title.he, d.title.it, ...d.tags].join(" "));
    let base = 0;
    for (const w of q) if (head.has(w)) base += 3;
    const title = d.title[locale] ?? d.title.en;
    const add = (kind: SchoolHit["kind"], text: string) => {
      const words = tokens(text);
      let s = base;
      for (const w of q) if (words.has(w)) s++;
      if (s > 0) hits.push({ domain: d.key, title, kind, text, score: s });
    };
    for (const p of d.principles) add("principle", `${p.name}: ${p.rule} Why: ${p.why} Apply: ${p.apply}`);
    for (const f of d.failures) add("failure", `Failure: ${f.failure}. Shows as: ${f.symptom}. Fix: ${f.fix}`);
    for (const a of d.assessment) add("assessment", `Check: ${a.criterion}. Pass: ${a.pass}. Fail: ${a.fail}`);
    for (const e of d.examples) add("example", `${e.work} (${e.creator}${e.year ? `, ${e.year}` : ""}): ${e.shows}`);
  }
  // Best first; at most two units from one domain, so an answer is not one domain repeated.
  hits.sort((a, b) => b.score - a.score);
  const per = new Map<string, number>();
  const out: SchoolHit[] = [];
  for (const h of hits) {
    const n = per.get(h.domain) ?? 0;
    if (n >= 2) continue;
    per.set(h.domain, n + 1);
    out.push(h);
    if (out.length >= k) break;
  }
  return out;
}
