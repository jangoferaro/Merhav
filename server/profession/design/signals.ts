/**
 * Design profession core: the verified signals of each stage, computed in code from THIS business's structured
 * records only (every query is keyed by workspace). Never from the business name's meaning, the owner's words or
 * any free text; a market's local signals (locales/*.ts detect) read only the characters of names. No model call.
 */
import { db } from "../../db";
import { parseProfile } from "../../../shared/profile";
import type { AdJob } from "../../modules/design/adJob";
import type { TechFinding } from "../../modules/design/techCheck";
import type { ArtJudgement, BlindSeen } from "../../modules/design/blindCritic";
import { styleWordTest, type ConceptLike } from "./judgment";

import type { DesignLocale } from "./locale";

/** Structured facts of the business (profile and name characters). */
export function businessState(ws: string) {
  const w = db().prepare("SELECT name, profile FROM workspaces WHERE id = ?").get(ws) as { name: string; profile: string } | undefined;
  const p = parseProfile(w?.profile ?? "{}");
  const priced = p.services.filter((s) => s.name && s.price.trim());
  return {
    prices: priced.length,
    name: w?.name ?? "",
    serviceNames: p.services.map((s) => s.name),
  };
}

/** Earlier critiqued pieces of this business (another subject than the current one). */
export function earlierPieces(ws: string, subject = ""): number {
  return (db().prepare("SELECT COUNT(DISTINCT lower(subject)) n FROM design_critiques WHERE workspace_id = ? AND lower(subject) != lower(?)").get(ws, subject) as { n: number }).n;
}

export function hasVisualLanguage(ws: string): boolean {
  try {
    return !!(db().prepare("SELECT 1 FROM brand_visual_language WHERE workspace_id = ? LIMIT 1").get(ws) as unknown);
  } catch {
    return false;
  }
}

/** job.kind adapt and the only difference from the previous job's verified facts is a price (code diff). */
export function priceOnly(ws: string, job: Pick<AdJob, "id" | "kind" | "delivery" | "createdAt">): boolean {
  if (job.kind !== "adapt" || !job.delivery) return false;
  const prev = db().prepare("SELECT delivery FROM ad_jobs WHERE workspace_id = ? AND id != ? AND created_at <= ? AND delivery IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 1").get(ws, job.id, job.createdAt) as { delivery: string | null } | undefined;
  if (!prev?.delivery) return false;
  const before = (JSON.parse(prev.delivery) as { facts?: string[] }).facts ?? [];
  return priceOnlyDiff(before, job.delivery.facts);
}
/** Facts "name — price [source]": same names, same count, at least one price differs, nothing else changed. */
export function priceOnlyDiff(before: string[], after: string[]): boolean {
  if (before.length !== after.length) return false;
  const split = (f: string) => {
    const m = /^(.*?) — (.*?)( \(.*\))? \[(.*)\]$/.exec(f);
    return m ? { key: `${m[1]}|${m[3] ?? ""}|${m[4]}`, price: m[2] } : { key: f, price: "" };
  };
  let changed = 0;
  for (let i = 0; i < before.length; i++) {
    const a = split(before[i]), b = split(after[i]);
    if (a.key !== b.key) return false;
    if (a.price !== b.price) changed++;
  }
  return changed > 0;
}

/**
 * T17: new_work is the job's kind (ad_jobs.kind), no longer added to every request: an adaptation (a price, size or
 * text change) is not new work. The reduced path's plan step runs before its kind is decided: kind unknown = new.
 */
export function briefSignals(o: { hasPhoto: boolean; kind?: "new" | "adapt" }): string[] {
  return [...(o.hasPhoto ? [] : ["no_photo"]), ...(o.kind === "adapt" ? [] : ["new_work"])];
}

/** choose + compose (her produce request). */
export function produceSignals(ws: string, o: { layer: DesignLocale; job: AdJob; hasPhoto: boolean; photoWeak: boolean; concepts: ConceptLike[] | null; subject?: string }): string[] {
  const s: string[] = [];
  const b = businessState(ws);
  if (priceOnly(ws, o.job)) s.push("price_only");
  const failed = o.job.concepts.some((e) => e.source === "team" && e.outcome === "failed");
  if (failed || (o.concepts && styleWordTest(o.concepts).fails)) s.push("similar_routes");
  if (!o.hasPhoto) s.push("no_photo");
  else s.push("owner_photo");
  if (o.hasPhoto && o.photoWeak) s.push("photo_weak");
  if (b.prices >= 3) s.push("many_prices");
  if (b.prices >= 1) s.push("price_fact");
  s.push(...o.layer.detect({ name: b.name, serviceNames: b.serviceNames }));
  if (o.job.delivery && (o.job.delivery.format === "story" || o.job.delivery.format === "reel_frame")) s.push("vertical_format");
  if (earlierPieces(ws, o.subject ?? "") > 0) s.push("series");
  else s.push("first_piece");
  if (hasVisualLanguage(ws)) s.push("brand_language");
  if (o.job.kind !== "adapt") s.push("new_work");
  return s;
}

/** A weak or bad verdict on the photo's measured qualities (inspectPhoto; T17: its cast check is named "colour"). */
export function photoWeakFrom(r: { findings: { check: string; verdict: string }[] } | null): boolean {
  return !!r?.findings.some((f) => ["sharpness", "exposure", "color_cast", "colour_cast", "cast", "colour", "color", "noise"].some((k) => f.check.includes(k)) && f.verdict !== "good");
}

export type ReviseInput = {
  tech: TechFinding[];
  blind: BlindSeen | null;
  judgement: ArtJudgement | null;
  productChanged?: boolean;
  blurKeepsOrder?: boolean | null;
};
/** revise (her fix request), from the last round's structured records and the code measurements. */
export function reviseSignals(r: ReviseInput): string[] {
  const s: string[] = [];
  const j = r.judgement;
  const material = (j?.comparison?.versions ?? []).some((v) => (v.material ?? []).length > 0) || r.tech.some((t) => t.check === "offer" && t.severity === "block") || !!r.productChanged;
  if (material) s.push("material");
  if (r.tech.some((t) => t.severity === "block")) s.push("tech_block");
  if (r.tech.some((t) => ["legibility", "rtl", "spacing", "overflow"].includes(t.check))) s.push("typography");
  if (j?.commercial?.ideaOwnedByBusiness?.answer === "no") s.push("not_owned");
  if (j?.commercial?.restatesBrief?.answer === "yes") s.push("restates");
  if (j?.commercial?.stopsScroll?.answer === "no" || r.blurKeepsOrder === false) s.push("no_stop");
  if (j?.comparison) s.push("compare");
  return s;
}
