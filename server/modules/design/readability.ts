/**
 * T5: the readability gate (owner-approved product behaviour, always on; see docs/agents-audit/tamar/T5/READABILITY.md).
 *
 * Thresholds (owner decision):
 *   - 28 px is the binding minimum for meaningful text on an ad 1080 px wide. Other sizes scale it by the NARROW
 *     side: min = 28 × min(width, height) / 1080 (a 1080x1350 portrait and a 1920x1080 landscape both get 28 px; a
 *     540 px export gets 14 px). The narrow side is used because the feed and the phone scale the picture to fit
 *     the narrow side of the screen, so it is the side that decides how large a letter appears.
 *   - 32 px (same scaling) is the target for running marketing text: under it is a warning, not a block.
 *
 * What is measured (all in the delivered format's pixels, after every transform):
 *   - the effective type size (InspectRun.eff: font size × layer/group/element transforms × zoom; for SVG the
 *     screen matrix; text fitted by the engine is measured after fitting), mapped from the canvas to the
 *     delivered format (export resize: × format width / canvas width);
 *   - the letters' body height (x-height for Latin, the height of "ה" for Hebrew, read from the font drawn):
 *     a face whose letters are small for its size counts at the size its letters really have, against a
 *     reference body of 0.45 em (common text faces measure 0.48-0.60, so they pass at the size floor);
 *   - the weight drawn (a variable wght axis included): hairline or thin type at small sizes;
 *   - contrast against the real pixels under the text (render.ts CONTRAST: the 10th percentile of the ratios);
 *   - line spacing of multi-line text, and the amount of text on the piece (density);
 *   - the size in a phone feed (CSS px at 390 px wide), stated in every finding.
 *
 * Meaningful text that fails blocks "ready". Exceptions only for text explicitly marked decorative
 * (intent.lowContrast, a text layer role "decorative", or text drawn inside artwork, data-role=art). A decorative
 * mark is never honoured for the price, terms, brand or call to action, recognised only from structured facts:
 * the layer's declared text role (price | terms | brand | cta), text inside the logo, text equal to the business's
 * registered name, or a number, price or percentage in the text (the product's existing rule). Nothing is guessed
 * from the wording.
 */
import type { InspectRun } from "../studio/render";
import { FEED_CSS_WIDTH } from "../visual/textSpacing";

export const READ_MIN_1080 = 28;
export const READ_TARGET_1080 = 32;
/** Reference letter body (share of the em) at which the size floor is defined. */
export const REF_BODY = 0.45;
/** At or under this weight, type is hairline/thin. */
export const THIN = 200;
export const LIGHT = 300;
/** Under this line height (share of the size) the lines of a multi-line text crowd each other. */
export const MIN_LEAD = 0.9;
/** More meaningful words than this on one static piece is hard to read in a scroll (unless declared dense). */
export const MAX_WORDS = 45;

/** The minimum and target for a format of this size (scaled by its narrow side). */
export function readThresholds(w: number, h: number) {
  const s = Math.min(w, h) / 1080;
  return { min: READ_MIN_1080 * s, target: READ_TARGET_1080 * s };
}

export const TEXT_ROLES = ["headline", "message", "price", "terms", "brand", "cta", "contact", "decorative"] as const;
export type TextRole = (typeof TEXT_ROLES)[number];
/** Roles a decorative mark can never apply to (owner decision). */
export const ESSENTIAL_ROLES: readonly TextRole[] = ["price", "terms", "brand", "cta"];
const INFO = /\d|₪|€|\$|%/;
const norm = (s: string) => s.replace(/[\s"'״׳.,·:!?־–-]+/g, "").toLocaleLowerCase();

export type ReadRun = Pick<InspectRun, "text" | "size" | "weight" | "contrast" | "inArt" | "inLogo" | "layer"> & Partial<Pick<InspectRun, "eff" | "xh" | "lead" | "lines" | "wght">> & { trole?: string };
export type ReadCtx = { formatW: number; formatH: number; k: number; brandName?: string; lowContrast?: string[]; textBehind?: string[]; dense?: boolean; roles?: Record<string, string> };
export type ReadFinding = { check: "legibility" | "contrast"; detail: string; severity: "block" | "warn"; text: string; role: "essential" | "meaningful" | "decorative"; eff: number };

const q = (s: string) => `"${s.slice(0, 32)}"`;

/** The structured role of a run (declared on its layer), if any. */
export const roleOfRun = (t: ReadRun, roles?: Record<string, string>) => (t.trole || (t.layer && roles?.[t.layer]) || "") as TextRole | "";

/** Why a run is essential (price, terms, brand, call to action), from structured facts only; null if it is not. */
export function essentialWhy(t: ReadRun, c: Pick<ReadCtx, "brandName" | "roles">): string | null {
  const r = roleOfRun(t, c.roles);
  if (r && ESSENTIAL_ROLES.includes(r)) return r === "cta" ? "the call to action" : r === "brand" ? "the brand" : r === "terms" ? "the terms" : "the price";
  if (t.inLogo) return "the brand (logo)";
  if (c.brandName && norm(c.brandName) && norm(t.text) === norm(c.brandName)) return "the brand (the business's name)";
  if (INFO.test(t.text)) return "a number, price or percentage";
  return null;
}

/** The decorative mark a run carries, if any. */
export function decorativeMark(t: ReadRun, c: Pick<ReadCtx, "lowContrast" | "roles">): string | null {
  if (t.inArt) return "drawn inside artwork (data-role=art)";
  if (roleOfRun(t, c.roles) === "decorative") return 'text role "decorative"';
  if (t.layer && c.lowContrast?.includes(t.layer)) return "intent.lowContrast";
  return null;
}

/** The size the viewer gets, in the delivered format's px. */
export const effOf = (t: ReadRun, k: number) => (t.eff ?? t.size) / k;

/**
 * One unit per text layer (its runs: a price is drawn as separate pieces "89" and "₪"); text outside layers is one
 * unit per run. The unit takes the worst of its runs: smallest size, thinnest weight, lowest contrast.
 */
export function unitsOf(runs: ReadRun[]): ReadRun[] {
  const by = new Map<string, ReadRun[]>();
  runs.forEach((r, i) => { const key = r.layer ? `L:${r.layer}` : `R:${i}`; by.set(key, [...(by.get(key) ?? []), r]); });
  return [...by.values()].map((rs) => {
    if (rs.length === 1) return rs[0];
    const small = rs.reduce((a, b) => ((b.eff ?? b.size) < (a.eff ?? a.size) ? b : a));
    const cs = rs.map((r) => r.contrast).filter((x): x is number => x != null);
    const xs = rs.map((r) => r.xh).filter((x): x is number => x != null);
    const leads = rs.map((r) => r.lead).filter((x): x is number => x != null);
    return {
      ...small,
      text: rs.map((r) => r.text).join(" "),
      weight: Math.min(...rs.map((r) => r.weight)),
      wght: Math.min(...rs.map((r) => r.wght ?? r.weight)),
      contrast: cs.length ? Math.min(...cs) : null,
      xh: xs.length ? Math.min(...xs) : small.xh,
      lead: leads.length ? Math.min(...leads) : small.lead,
      lines: Math.max(...rs.map((r) => r.lines ?? 1)),
      inArt: rs.every((r) => r.inArt),
      inLogo: rs.some((r) => r.inLogo),
      trole: rs.find((r) => r.trole)?.trole ?? small.trole,
    };
  });
}

export function readability(all: ReadRun[], c: ReadCtx): ReadFinding[] {
  const out: ReadFinding[] = [];
  const runs = unitsOf(all);
  const { min, target } = readThresholds(c.formatW, c.formatH);
  const feed = (px: number) => ((px * FEED_CSS_WIDTH) / c.formatW).toFixed(1);
  let words = 0;
  for (const t of runs) {
    const why = essentialWhy(t, c);
    const mark = decorativeMark(t, c);
    const e = effOf(t, c.k);
    const role: ReadFinding["role"] = why ? "essential" : mark ? "decorative" : "meaningful";
    const push = (check: ReadFinding["check"], severity: ReadFinding["severity"], detail: string) => out.push({ check, severity, detail, text: t.text, role, eff: e });
    // The mark is refused (a note, so it is seen and removed); the text is then checked in full and blocks only if it fails.
    if (mark && why) push("legibility", "warn", `${q(t.text)} is marked decorative (${mark}) but it is ${why}: the mark is ignored, because price, terms, brand and call to action are always checked in full`);
    if (role === "decorative") {
      if (mark === "intent.lowContrast" && t.contrast != null && t.contrast < 1.5) push("contrast", "warn", `${q(t.text)} contrast ${t.contrast}:1 (declared on purpose: decorative type; the critic judges whether it still reads)`);
      continue;
    }
    words += t.text.split(/\s+/).filter(Boolean).length;
    const sz = Math.round(e * 10) / 10;
    const scaled = (t.eff != null && Math.abs(t.eff - t.size) > 0.5 ? ` (font ${Math.round(t.size / c.k)}px, drawn at ${sz}px after scaling/fitting)` : "") + (Math.abs(c.k - 1) > 0.01 ? ` [${Math.round((t.eff ?? t.size) * 10) / 10}px on this ${Math.round(c.formatW * c.k)}px-wide canvas, measured at the ${c.formatW}px delivery width]` : "");
    const where = `about ${feed(e)} CSS px in a phone feed`;
    if (e < min - 0.25) push("legibility", "block", `${q(t.text)} at ${sz}px${scaled} is under the ${Math.round(min)}px minimum for meaningful text (${where}; target ${Math.round(target)}px)`);
    else {
      const body = t.xh != null && t.xh > 0 ? e * (t.xh / REF_BODY) : null;
      if (body != null && body < min - 0.25) push("legibility", "block", `${q(t.text)} at ${sz}px: its letters are small for their size (body ${Math.round(t.xh! * 100)}% of the em), so it reads like ${Math.round(body)}px, under the ${Math.round(min)}px minimum (${where})`);
      else if (e < target - 0.25) push("legibility", "warn", `${q(t.text)} at ${sz}px is under the ${Math.round(target)}px target for running marketing text (${where})`);
    }
    const w = t.wght ?? t.weight;
    if (w <= THIN && e < 2 * min) push("legibility", "block", `${q(t.text)} is set in a hairline/thin weight (${Math.round(w)}) at ${sz}px: it breaks up in a phone feed (${where}); use ${LIGHT + 100} or heavier, or set it at ${Math.round(2 * min)}px or more`);
    else if (w <= LIGHT && e < target) push("legibility", "warn", `${q(t.text)} is light (${Math.round(w)}) at ${sz}px: weak in a phone feed (${where})`);
    if ((t.lines ?? 1) >= 2 && t.lead != null && t.lead < MIN_LEAD && e < 2 * target) push("legibility", "warn", `${q(t.text)} has its lines ${t.lead}× its size apart: the lines crowd each other at ${sz}px (needs about ${MIN_LEAD}× or more)`);
    if (t.contrast != null) {
      const behind = !!t.layer && !!c.textBehind?.includes(t.layer) && !why;
      const large = e >= 48 || (e >= 36 && (t.wght ?? t.weight) >= 700);
      const need = large ? 3 : 4.5;
      if (behind) {
        if (t.contrast < 1.5) push("contrast", "warn", `${q(t.text)} contrast ${t.contrast}:1 (declared on purpose: partly hidden behind an object; the critic judges whether it still reads)`);
      } else if (t.contrast < need) push("contrast", "block", `${q(t.text)} contrast ${t.contrast}:1 against what is under it (needs ${need}:1; ${where})`);
    }
  }
  if (!c.dense && words > MAX_WORDS) out.push({ check: "legibility", severity: "warn", detail: `${words} words of text on one piece: too many to read in a feed scroll (about ${MAX_WORDS} at most; move detail to the caption, or declare intent.dense)`, text: "", role: "meaningful", eff: 0 });
  return out;
}

/** The quoted texts of blocking readability findings (size, letters, weight, contrast, decorative refused). */
export function readabilityBlocks(tech: { check: string; detail: string; severity: string }[]): string[] {
  const out: string[] = [];
  for (const f of tech) {
    if (f.severity !== "block" || (f.check !== "legibility" && f.check !== "contrast")) continue;
    const m = f.detail.match(/^"([^"]*)"/);
    if (m && m[1].trim() && !out.includes(m[1].trim())) out.push(m[1].trim());
  }
  return out;
}
