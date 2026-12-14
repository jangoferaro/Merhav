/**
 * Creative Reference Intelligence: knowledge units about how real work solves a problem.
 *
 * A unit is never a copy of a work. It records what a source says or shows, the mechanism behind it,
 * and how our own engine could use the mechanism. `evidence` says how we know: a page's text, stills we
 * described, or a film we actually watched. Nothing may claim "watched" unless someone watched it.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { tokens } from "../refbank.js";

export const TECHNIQUE_TAGS = ["kinetic-type", "vector", "ai-photo", "ai-illustration", "2.5d", "collage", "product", "procedural", "footage", "hybrid"] as const;
export type TechniqueTag = (typeof TECHNIQUE_TAGS)[number];
export const EVIDENCE = ["page-text", "stills-described", "watched"] as const;
export const NOT_STATED = "not stated in source";

/** The craft fields a source may or may not speak about. */
export const CRAFT = ["composition", "color", "typography", "lighting", "materiality", "camera", "motion", "editing", "sound", "surprise"] as const;

const text = z.string().trim().min(1);
export const Unit = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{2,80}$/),
  source: z.strictObject({
    studio: text,
    work: text,
    client: z.string(),
    url: z.string().url().refine((u) => u.startsWith("https://"), "https only"),
    publisher: z.string(),
    year: z.number().int().min(1900).max(2100).nullable(),
  }),
  checked_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  evidence: z.enum(EVIDENCE),
  observed: text,
  challenge: text,
  idea: text,
  mechanism: text,
  composition: text,
  color: text,
  typography: text,
  lighting: text,
  materiality: text,
  camera: text,
  motion: text,
  editing: text,
  sound: text,
  surprise: text,
  why_it_works: text,
  apply_in_our_engine: text,
  technique: z.array(z.enum(TECHNIQUE_TAGS)).min(1),
  when_not_to_use: text,
  tags: z.array(z.string().min(1)).default([]),
  quality: z.number().int().min(1).max(5),
  notes: z.string().default(""),
});
export type Unit = z.infer<typeof Unit>;

const stated = (s: string) => !s.toLowerCase().startsWith(NOT_STATED);

/** Words that claim a viewing. A unit built from text or stills must not use them about the work. */
const VIEWING_CLAIM = /\b(i|we) (watched|saw the film|viewed the film)\b|\bin the film we see\b/i;

/**
 * Our own grade, 1..5, from what the unit can prove, not from the quality the writer claimed.
 * Text alone tops out at 4: a page about a film is not the film.
 */
export function grade(u: Unit): { grade: number; reasons: string[] } {
  const reasons: string[] = [];
  const craft = CRAFT.filter((k) => stated(u[k])).length;
  let g = 1;
  if (craft >= 3) g++;
  else reasons.push(`only ${craft} of ${CRAFT.length} craft fields are stated by the source`);
  if (craft >= 6) g++;
  if (u.mechanism.length >= 80 && u.apply_in_our_engine.length >= 120) g++;
  else reasons.push("mechanism or engine plan too thin to act on");
  if (u.evidence !== "page-text") g++;
  else reasons.push("evidence is page text only");
  if (u.evidence === "page-text") g = Math.min(g, 4);
  if (u.evidence !== "watched" && VIEWING_CLAIM.test(u.observed)) {
    reasons.push("claims a viewing the evidence does not support");
    g = 1;
  }
  return { grade: Math.max(1, Math.min(5, g)), reasons };
}

const urlKey = (u: string) => u.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[#?].*$/, "").replace(/\/+$/, "");
const workKey = (u: Unit) => `${u.source.studio}|${u.source.work}`.toLowerCase().replace(/[^a-z0-9א-ת|]+/g, "");
const idea = (u: Unit) => tokens(`${u.idea} ${u.mechanism}`);

export function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size && !b.size) return 1;
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n / (a.size + b.size - n);
}

export type Duplicate = { id: string; dupOf: string; why: "id" | "same work" | "same mechanism" };

/**
 * One unit per work and per mechanism. The same article may hold two mechanisms; the same mechanism
 * filed twice from two articles teaches nothing new. The better graded unit stays.
 */
export function dedupe(units: Unit[], threshold = 0.55): { kept: Unit[]; dropped: Duplicate[] } {
  const ranked = [...units].sort((a, b) => grade(b).grade - grade(a).grade || a.id.localeCompare(b.id));
  const kept: Unit[] = [];
  const dropped: Duplicate[] = [];
  for (const u of ranked) {
    const why = (k: Unit): Duplicate["why"] | null => {
      if (k.id === u.id) return "id";
      const sim = jaccard(idea(k), idea(u));
      if (workKey(k) === workKey(u) && urlKey(k.source.url) === urlKey(u.source.url) && sim >= threshold / 2) return "same work";
      return sim >= threshold ? "same mechanism" : null;
    };
    const k = kept.find((x) => why(x));
    if (k) dropped.push({ id: u.id, dupOf: k.id, why: why(k)! });
    else kept.push(u);
  }
  return { kept, dropped };
}

export type Rejected = { index: number; id?: string; errors: string[] };

/** Validate, grade and merge new units into a library. Nothing is fetched: input is what a person or agent wrote. */
export function ingest(library: Unit[], raw: unknown[]): { library: Unit[]; added: string[]; rejected: Rejected[]; dropped: Duplicate[] } {
  const rejected: Rejected[] = [];
  const valid: Unit[] = [];
  raw.forEach((r, index) => {
    const p = Unit.safeParse(r);
    if (!p.success) {
      rejected.push({ index, id: (r as { id?: string })?.id, errors: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) });
      return;
    }
    const { grade: g, reasons } = grade(p.data);
    if (g === 1 && reasons.some((x) => x.startsWith("claims a viewing"))) {
      rejected.push({ index, id: p.data.id, errors: reasons });
      return;
    }
    valid.push(p.data);
  });
  const before = new Set(library.map((u) => u.id));
  const { kept, dropped } = dedupe([...library, ...valid]);
  return { library: kept, added: kept.filter((u) => !before.has(u.id)).map((u) => u.id), rejected, dropped };
}

export type Query = { text: string; technique?: TechniqueTag[]; exclude?: string[]; n?: number };
export type Hit = { unit: Unit; score: number; why: string };

/**
 * Retrieve units for a brief. Mechanism and engine plan weigh more than tags, the grade breaks ties,
 * and no studio appears twice so the director sees different ways of thinking, not one house style.
 */
export function retrieve(units: Unit[], q: Query): Hit[] {
  const words = tokens(q.text);
  const scored = units
    .filter((u) => !q.exclude?.includes(u.id))
    .map((u) => {
      const strong = tokens([u.challenge, u.idea, u.mechanism, ...u.tags].join(" "));
      const weak = tokens([u.apply_in_our_engine, u.why_it_works, u.surprise].join(" "));
      const hits = [...words].filter((w) => strong.has(w));
      const soft = [...words].filter((w) => !strong.has(w) && weak.has(w)).length;
      const tech = q.technique?.filter((t) => u.technique.includes(t)) ?? [];
      const score = 3 * hits.length + Math.min(4, soft) + 4 * tech.length + grade(u).grade / 2;
      const why = [hits.length ? `matches: ${hits.slice(0, 5).join(", ")}` : "", tech.length ? `technique: ${tech.join(", ")}` : ""].filter(Boolean).join("; ") || "grade only";
      return { unit: u, score, why };
    })
    .filter((h) => h.score > grade(h.unit).grade / 2)
    .sort((a, b) => b.score - a.score || a.unit.id.localeCompare(b.unit.id));
  const out: Hit[] = [];
  const studios = new Set<string>();
  for (const h of scored) {
    const s = h.unit.source.studio.toLowerCase();
    if (studios.has(s)) continue;
    studios.add(s);
    out.push(h);
    if (out.length >= (q.n ?? 5)) break;
  }
  return out;
}

/**
 * The refresh plan: units whose source was last checked long ago. It is a list for a person or a
 * scheduled job to work through later; this module starts no job and fetches nothing.
 */
export function refreshPlan(units: Unit[], today: string, maxAgeDays = 180) {
  const now = Date.parse(today);
  return units
    .map((u) => ({ id: u.id, url: u.source.url, ageDays: Math.floor((now - Date.parse(u.checked_on)) / 86_400_000) }))
    .filter((r) => r.ageDays >= maxAgeDays)
    .sort((a, b) => b.ageDays - a.ageDays);
}

/** For the director's prompt: the parts a model needs, with evidence spelled out so it cannot overclaim. */
export function unitText(u: Unit) {
  const said = u.evidence === "watched" ? "watched" : u.evidence === "stills-described" ? "from stills and the page, not watched" : "from the page text only, not watched";
  return [
    `${u.source.studio}, "${u.source.work}" (${said})`,
    `Problem: ${u.challenge}`,
    `Mechanism: ${u.mechanism}`,
    `In our engine: ${u.apply_in_our_engine}`,
    `Not when: ${u.when_not_to_use}`,
  ].join("\n");
}

const LIBRARY = join(import.meta.dirname, "..", "refs", "creative", "units.json");

/** The library on disk, validated. A broken file fails loudly rather than feeding the director bad units. */
export function library(file = LIBRARY): Unit[] {
  if (!existsSync(file)) return [];
  return z.array(Unit).parse(JSON.parse(readFileSync(file, "utf8")));
}
