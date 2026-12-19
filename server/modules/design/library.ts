/**
 * 7D.2: the designer's reference library. One shape over three stores:
 *   - the 6C creative units (refs/creative/units.json, 38 analysed works),
 *   - the 7D.2 research file (design/refs/research-7d2.json),
 *   - references taken in later (design_refs table), through intake().
 * Intake keeps analysis text only (never an image or a copy of the work), requires a source and a link,
 * and turns away a work already in the library (same link, or same creator + work). A reference whose
 * source could not be opened is kept as "pending": it is never shown as analysed.
 * References are global professional knowledge: no business's data is ever stored here.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { db, newId, now } from "../../db";
import { library as creativeUnits } from "../studio/creative/units.js";
import { tokens } from "../studio/refbank.js";
import { queryTokens } from "./glossary";
import { localizeText, reachesMarket, type MarketScope } from "../../profession/core";

export type DesignRef = {
  id: string;
  origin: "units-6c" | "research-7d2" | "intake";
  status: "analysed" | "pending";
  source: { name: string; url: string };
  creator: string;
  work: string;
  year: number | null;
  area: string;
  observed: string;
  challenge: string;
  idea: string;
  principle: string;
  execution: string;
  strength: string;
  industries: string[];
  apply: string;
  limits: string;
  learnWithoutCopying: string;
  evidence: string;
  tags: string[];
  /** T9: the markets an intake reference reaches (absent = every market). Stored references use refs/markets.json. */
  markets?: ("he" | "it")[];
};

const s = z.string().trim();
/** What an intake must carry. Free text fields are the analyst's own words about the work. */
export const RefInput = z.object({
  source: z.object({ name: s.min(2), url: s.url().refine((u) => u.startsWith("https://"), "https only") }),
  creator: s.min(2),
  /** The work's title; the research file names the client instead, and that stands in for it. */
  work: s.min(2).optional(),
  client: s.optional(),
  date: z.union([z.number().int(), s]).optional(),
  area: s.min(2),
  observed: s.min(20),
  challenge: s.min(10),
  idea: s.min(10),
  principle: s.min(10),
  execution: s.min(10),
  strength: s.min(10),
  industries: z.array(s.min(2)).min(1),
  apply_in_our_engine: s.min(10),
  limits: s.min(5),
  learn_without_copying: s.min(10),
  evidence: z.enum(["page-text", "images-described-by-page", "stills-described", "watched", "pending"]),
  license_note: s.optional(),
  tags: z.array(s).optional(),
  /** T9: the markets this reference reaches, when its lesson is local (absent = every market). */
  markets: z.array(z.enum(["he", "it"])).min(1).optional(),
});
export type RefInput = z.infer<typeof RefInput>;

/** The link without scheme, "www.", query, hash or trailing slash: the same page however it was pasted. */
export function urlKey(u: string) {
  try {
    const x = new URL(u);
    return (x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).toLowerCase();
  } catch {
    return "";
  }
}
/** Creator + work, letters and digits only: catches the same work under another link. */
export const fingerprint = (creator: string, work: string) => `${creator}|${work}`.toLocaleLowerCase().replace(/[^\p{L}\p{N}|]+/gu, "");

const yearOf = (d: unknown) => {
  const m = String(d ?? "").match(/(19|20)\d{2}/);
  return m ? Number(m[0]) : null;
};

function fromInput(id: string, origin: DesignRef["origin"], r: RefInput): DesignRef {
  return {
    id,
    origin,
    status: r.evidence === "pending" ? "pending" : "analysed",
    source: r.source,
    creator: r.creator,
    work: r.work ?? r.client ?? r.area,
    year: yearOf(r.date),
    area: r.area,
    observed: r.observed,
    challenge: r.challenge,
    idea: r.idea,
    principle: r.principle,
    execution: r.execution,
    strength: r.strength,
    industries: r.industries,
    apply: r.apply_in_our_engine,
    limits: r.limits,
    learnWithoutCopying: r.learn_without_copying,
    evidence: r.evidence,
    tags: r.tags ?? [],
    ...(r.markets ? { markets: r.markets } : {}),
  };
}

const RESEARCH = join(import.meta.dirname, "refs", "research-7d2.json");

/** The research file: its works (validated one by one; a bad one is reported, not loaded) and its source list. */
export function researchFile(file = RESEARCH) {
  if (!existsSync(file)) return { works: [] as DesignRef[], sources: [] as { name: string; url: string; status: string; note?: string }[], rejected: [] as string[] };
  const raw = JSON.parse(readFileSync(file, "utf8")) as { works?: unknown[]; sources?: { name: string; url: string; status: string; note?: string }[] };
  const works: DesignRef[] = [];
  const rejected: string[] = [];
  for (const w of raw.works ?? []) {
    const r = RefInput.safeParse(w);
    const id = String((w as { id?: string }).id ?? "");
    if (!r.success || !id) rejected.push(`${id || "?"}: ${r.success ? "no id" : r.error.issues.map((x) => x.path.join(".")).join(", ")}`);
    else works.push(fromInput(id, "research-7d2", r.data));
  }
  return { works, sources: raw.sources ?? [], rejected };
}

function fromUnits(): DesignRef[] {
  return creativeUnits().map((u) => ({
    id: u.id,
    origin: "units-6c" as const,
    status: "analysed" as const,
    source: { name: u.source.publisher || u.source.studio, url: u.source.url },
    creator: u.source.studio,
    work: u.source.work,
    year: u.source.year,
    area: u.technique.join(", "),
    observed: u.observed,
    challenge: u.challenge,
    idea: u.idea,
    principle: u.mechanism,
    execution: [u.composition, u.color, u.typography, u.motion].filter((x) => !x.startsWith("not stated")).join(" "),
    strength: u.why_it_works,
    industries: [],
    apply: u.apply_in_our_engine,
    limits: u.when_not_to_use,
    learnWithoutCopying: `Use the mechanism, not the look: ${u.mechanism}`,
    evidence: u.evidence,
    tags: u.tags,
  }));
}

function fromTable(): DesignRef[] {
  return (db().prepare("SELECT data FROM design_refs ORDER BY created_at").all() as { data: string }[]).map((r) => JSON.parse(r.data) as DesignRef);
}

/** Every reference, deduplicated (the first store wins: 6C units, then research, then intake). */
export function allRefs(): DesignRef[] {
  const seenUrl = new Set<string>();
  const seenFp = new Set<string>();
  const out: DesignRef[] = [];
  for (const r of [...fromUnits(), ...researchFile().works, ...fromTable()]) {
    const u = urlKey(r.source.url);
    const f = fingerprint(r.creator, r.work);
    if ((u && seenUrl.has(u)) || seenFp.has(f)) continue;
    if (u) seenUrl.add(u);
    seenFp.add(f);
    out.push(r);
  }
  return out;
}

export type IntakeResult = { status: "added"; id: string } | { status: "duplicate"; of: string } | { status: "invalid"; problems: string[] };

/** Take in one analysed reference. Duplicates and incomplete entries are turned away, with the reason. */
export function intake(input: unknown): IntakeResult {
  const r = RefInput.safeParse(input);
  if (!r.success) return { status: "invalid", problems: r.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`) };
  const u = urlKey(r.data.source.url);
  const f = fingerprint(r.data.creator, r.data.work ?? r.data.client ?? r.data.area);
  const dup = allRefs().find((x) => (u && urlKey(x.source.url) === u) || fingerprint(x.creator, x.work) === f);
  if (dup) return { status: "duplicate", of: dup.id };
  const id = `ref-${newId()}`;
  db().prepare("INSERT INTO design_refs (id, url_key, fingerprint, status, data, created_at) VALUES (?,?,?,?,?,?)").run(id, u, f, r.data.evidence === "pending" ? "pending" : "analysed", JSON.stringify(fromInput(id, "intake", r.data)), now());
  return { status: "added", id };
}

// ------------------------------------------------------------------------------------------------ market scope (T9)
const MARKETS_FILE = join(import.meta.dirname, "refs", "markets.json");
let scopes: Record<string, MarketScope> | null = null;
/** The market scope of the stored references, by id (refs/markets.json; keys starting with "_" are notes). */
export function refScopes(): Record<string, MarketScope> {
  if (scopes) return scopes;
  const raw = existsSync(MARKETS_FILE) ? (JSON.parse(readFileSync(MARKETS_FILE, "utf8")) as Record<string, unknown>) : {};
  scopes = Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith("_"))) as Record<string, MarketScope>;
  return scopes;
}
export const refScope = (r: DesignRef): MarketScope | undefined => (r.markets ? { markets: r.markets } : refScopes()[r.id]);
/** A reference as one market reads it (its market spans resolved), or null when it does not reach that market. */
export function refForMarket(r: DesignRef, market: string): DesignRef | null {
  const sc = refScope(r);
  if (!reachesMarket(sc, market)) return null;
  if (!sc?.variants?.length) return r;
  const out: Record<string, unknown> = { ...r };
  for (const [k, v] of Object.entries(r)) if (typeof v === "string") out[k] = localizeText(v, sc.variants, market);
  return out as DesignRef;
}
/** Every reference with its scope and its text in each market (for the market audit). */
export function refPieces() {
  return allRefs().map((r) => {
    const sc = refScope(r);
    return { id: `ref:${r.id}`, scope: sc ?? {}, text: (m: string) => { const x = refForMarket(r, m); return x ? refText(x) : ""; }, fields: Object.values(r).filter((x): x is string => typeof x === "string") };
  });
}
/** The references one market may be given (all, when no market is named: the library's own tools). */
export const refsFor = (market?: string): DesignRef[] => (market ? allRefs().map((r) => refForMarket(r, market)).filter((r): r is DesignRef => !!r) : allRefs());

/** The references that best match a query. Pending ones are left out unless asked for. */
export function recallRefs(query: string, k = 4, opts: { includePending?: boolean; tokens?: Parameters<typeof queryTokens>[1]; market?: string } = {}) {
  const q = queryTokens(query, opts.tokens);
  if (!q.size) return [];
  return refsFor(opts.market)
    .filter((r) => opts.includePending || r.status === "analysed")
    .map((r) => {
      const head = tokens([r.area, ...r.tags, ...r.industries, r.creator].join(" "));
      const body = tokens([r.observed, r.idea, r.principle, r.challenge, r.apply].join(" "));
      let sc = 0;
      for (const w of q) sc += head.has(w) ? 3 : body.has(w) ? 1 : 0;
      return { r, sc };
    })
    .filter((x) => x.sc > 0)
    .sort((a, b) => b.sc - a.sc)
    .slice(0, k)
    .map((x) => x.r);
}

/** A reference as the agent reads it: what it teaches, how to use it here, and what not to copy. */
export function refText(r: DesignRef) {
  return [
    `${r.creator}, "${r.work}"${r.year ? ` (${r.year})` : ""}. Source: ${r.source.name} ${r.source.url}. Evidence: ${r.evidence}.`,
    `What it looks like: ${r.observed}`,
    `How it is made: ${r.execution}`,
    `Challenge: ${r.challenge}`,
    `Principle: ${r.principle}`,
    `In our engine: ${r.apply}`,
    `Learn without copying: ${r.learnWithoutCopying}`,
    `Limits: ${r.limits}`,
  ].join("\n");
}
