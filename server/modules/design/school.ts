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
import { localizeText, reachesMarket, type MarketScope } from "../../profession/core";

const t = z.string().trim().min(3);
/**
 * T9: market scope (server/profession/core.ts). A domain or a unit may name the markets it reaches (`markets`), and a
 * unit may mark spans that belong to some markets only (`variants`). Untagged = shared by every market.
 */
const markets = z.array(z.enum(["he", "it"])).min(1).optional();
const variants = z.array(z.object({ span: z.string().min(2), he: z.string().optional(), it: z.string().optional() }).strict()).min(1).optional();
const scoped = { markets, variants };
export const Domain = z.object({
  id: z.string().regex(/^\d{2}$/),
  key: z.string().regex(/^[a-z0-9_]+$/),
  title: z.object({ en: t, he: t, it: t }),
  summary: t,
  principles: z.array(z.object({ name: t, rule: t, why: t, apply: t, ...scoped })).min(4),
  examples: z.array(z.object({ work: t, creator: t, year: z.number().int().nullable().optional(), shows: t, certainty: z.enum(["high", "medium"]), ...scoped })).min(2),
  exercises: z.array(z.object({ task: t, success: t })).min(2),
  failures: z.array(z.object({ failure: t, symptom: t, fix: t, ...scoped })).min(3),
  assessment: z.array(z.object({ criterion: t, pass: t, fail: t, machine: z.boolean(), ...scoped })).min(3),
  tags: z.array(z.string().min(2)).min(4),
  markets,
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
export type Market = "he" | "it";

/** A unit as one market reads it, or null when the unit (or its domain) does not reach that market. */
export function forMarket<T extends MarketScope>(d: { markets?: readonly string[] }, unit: T, market: Market): T | null {
  if (!reachesMarket(d, market) || !reachesMarket(unit, market)) return null;
  if (!unit.variants?.length) return unit;
  const out: Record<string, unknown> = { ...unit };
  for (const [k, v] of Object.entries(unit)) if (typeof v === "string") out[k] = localizeText(v, unit.variants, market);
  return out as T;
}

/** Every retrievable unit of the school with its scope and its text in each market (for the market audit). */
export function schoolPieces() {
  const out: { id: string; scope: MarketScope; text: (m: string) => string; fields: string[] }[] = [];
  for (const d of domains())
    for (const kind of ["principles", "failures", "assessment", "examples"] as const)
      (d[kind] as (MarketScope & Record<string, unknown>)[]).forEach((u, i) => {
        const fields = Object.values(u).filter((x): x is string => typeof x === "string");
        out.push({
          id: `${d.key}/${kind}/${i}`,
          scope: { markets: d.markets && u.markets ? d.markets.filter((m) => u.markets!.includes(m)) : (u.markets ?? d.markets), variants: u.variants },
          text: (m) => fields.map((f) => localizeText(f, u.variants, m)).join(" "),
          fields,
        });
      });
  return out;
}

/** The units that best match a query: principles, failures and checks, each with the domain it came from. */
export function recallSchool(query: string, k = 6, locale: Market = "he", opts?: Parameters<typeof queryTokens>[1]): SchoolHit[] {
  const q = queryTokens(query, opts);
  if (!q.size) return [];
  const hits: SchoolHit[] = [];
  for (const d of domains()) {
    if (!reachesMarket(d, locale)) continue;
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
    // T9: a unit is read in this market's version, and a unit that does not reach this market is never scored.
    const L = <U extends MarketScope>(u: U) => forMarket(d, u, locale);
    for (const p of d.principles.map(L)) if (p) add("principle", `${p.name}: ${p.rule} Why: ${p.why}${p.apply ? ` Apply: ${p.apply}` : ""}`);
    for (const f of d.failures.map(L)) if (f) add("failure", `Failure: ${f.failure}. Shows as: ${f.symptom}. Fix: ${f.fix}`);
    for (const a of d.assessment.map(L)) if (a) add("assessment", `Check: ${a.criterion}. Pass: ${a.pass}. Fail: ${a.fail}`);
    for (const e of d.examples.map(L)) if (e) add("example", `${e.work} (${e.creator}${e.year ? `, ${e.year}` : ""}): ${e.shows}`);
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
