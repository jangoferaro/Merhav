/**
 * 7D.2: technical checks on a rendered design. They measure the page as rendered (inspectPage) and flag;
 * they never judge taste. Each finding names the check, the text it concerns and the number behind it.
 *
 *   overflow     text outside the canvas or cut by its box
 *   overlap      two different text blocks on top of each other; text over the logo
 *   legibility   T5 readability gate: effective size (after transforms) against 28px@1080 (block) and 32px (warn),
 *                letter body height, thin weights, line spacing, density (readability.ts)
 *   contrast     WCAG ratio of the text over what is really under it (4.5 body, 3 for large type): blocks for
 *                meaningful text (T5)
 *   rtl          Hebrew set left-to-right, or drawn in a fallback font
 *   safe_zone    text where the platform's interface covers it (stories/reels top and bottom); T22: blocks when it is
 *                price, terms, brand or call to action (readability.ts essentialWhy), a note for other text
 *   price_split  T22: a price whose number and currency are on two lines on screen ("89 / ₪", "12,90 / €")
 *   resolution   an image shown larger than its pixels (blurry), a canvas below the format size
 *   logo         no logo when the brief needs one, or a logo too small to read
 *   format       canvas size against the format
 *   offer        a price or a discount the business does not have
 */
import type { Inspection, Box } from "../studio/render";
import { offerCheck, priceUnitFindings, dealFindings } from "../../precedence";
import type { Profile } from "../../../shared/profile";
import { bidiFaults } from "../visual/bidi";
import { textSpacing, type TextBlock } from "../visual/textSpacing";
import { readability, essentialWhy } from "./readability";

// T5 (owner decision): minText 28 px for meaningful text at 1080 (was 22 for post and portrait, as a warning) and a
// 32 px target for running marketing text; see readability.ts for the scaling and what is measured.
export const FORMAT_SPECS = {
  post: { w: 1080, h: 1080, margin: 60, safeTop: 0, safeBottom: 0, minText: 28, targetText: 32 },
  portrait: { w: 1080, h: 1350, margin: 60, safeTop: 0, safeBottom: 0, minText: 28, targetText: 32 },
  story: { w: 1080, h: 1920, margin: 64, safeTop: 250, safeBottom: 340, minText: 28, targetText: 32 },
  reel_frame: { w: 1080, h: 1920, margin: 64, safeTop: 220, safeBottom: 420, minText: 28, targetText: 32 },
} as const;
export type DesignFormat = keyof typeof FORMAT_SPECS;

export type TechFinding = { check: "overflow" | "overlap" | "legibility" | "contrast" | "rtl" | "safe_zone" | "resolution" | "logo" | "format" | "offer" | "spacing" | "price_split"; detail: string; severity: "block" | "warn" };

const HEB = /[֐-׿]/;
/** Real overlap: line boxes of tight display type touch without the letters touching, so the shared area
 *  must exceed a third of the smaller box's height band. */
const meets = (a: Box, b: Box) => {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 1 && h > Math.min(a.y1 - a.y0, b.y1 - b.y0) * 0.33;
};
/** A range of times or prices whose ends the eye reads in the wrong order (a bidi fault): 13:00–09:00. */
export function reversedRange(visualLtr: string) {
  const m = visualLtr.match(/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/);
  return Boolean(m && Number(m[1]) * 60 + Number(m[2]) > Number(m[3]) * 60 + Number(m[4]));
}
const q = (s: string) => `"${s.slice(0, 32)}"`;

/**
 * 7D.4: choices the designer declared on purpose (a LayerDoc's intent). They change how a finding is read,
 * never whether it is measured: type that is meant to leave the frame is not "overflow", a word meant to
 * hide behind an object is not a contrast fault, decorative type is not body text. Any of those that
 * carries a price, a date or a number is still checked in full (information must stay readable).
 */
export type DesignIntent = { breaksFrame?: string[]; textBehind?: string[]; lowContrast?: string[]; lockups?: string[][]; dense?: boolean; /** T5: text layer id → declared text role (layers.ts TextLayer.role). */ roles?: Record<string, string> };
const INFO = /\d|₪|€|\$|%/;

export function techCheck(ins: Inspection, size: { w: number; h: number }, format: DesignFormat, opts: { profile?: Profile; needsLogo?: boolean; intent?: DesignIntent; ownerText?: string; brandName?: string; /** T15, apply only: a verified price keeps its unit. */ units?: boolean; /** T22, apply only: a quantity offer ("1+1", "3x2") the business details do not have. */ deals?: boolean } = {}): TechFinding[] {
  const spec = FORMAT_SPECS[format];
  const out: TechFinding[] = [];
  if (size.w !== spec.w || size.h !== spec.h) out.push({ check: "format", detail: `canvas ${size.w}x${size.h}, ${format} is ${spec.w}x${spec.h}`, severity: "block" });
  // Measures are in page pixels; the canvas may be drawn at another size than the format.
  const k = size.w / spec.w;
  const by = (list: string[] | undefined, t: { layer?: string; text: string }) => !!t.layer && !!list?.includes(t.layer) && !INFO.test(t.text);
  const covered: { key: string; why: string; at: "top" | "bottom" }[] = [];
  for (const t of ins.runs) {
    const b = t.box;
    const out0 = out.length;
    if (b.x0 < -1 || b.y0 < -1 || b.x1 > size.w + 1 || b.y1 > size.h + 1) out.push({ check: "overflow", detail: `${q(t.text)} runs outside the canvas`, severity: "block" });
    else if (t.clipped) out.push({ check: "overflow", detail: `${q(t.text)} is cut by its box`, severity: "block" });
    // 7D.5: a line that fell out of its own text box (under the box, onto what is below it).
    else if (t.host && !by(opts.intent?.breaksFrame, t) && (b.y1 > t.host.y1 + t.size * 0.35 || b.y0 < t.host.y0 - t.size * 0.35)) out.push({ check: "overflow", detail: `${q(t.text)} falls out of its text box (${Math.round(Math.max(b.y1 - t.host.y1, t.host.y0 - b.y0))}px)`, severity: "warn" });
    else if (b.x0 < spec.margin * k - 1 || b.x1 > size.w - spec.margin * k + 1) out.push({ check: "overflow", detail: `${q(t.text)} sits in the side margin (${Math.round(b.x0)}-${Math.round(b.x1)})`, severity: "warn" });
    // T5: size, letter body, weight, line spacing and contrast are the readability gate's (readability.ts, below).
    if (by(opts.intent?.breaksFrame, t)) {
      // Declared: this type is cropped by the frame on purpose. Kept as a note, not a fault.
      for (const f of out.splice(out0)) out.push({ ...f, severity: "warn", detail: `${f.detail} (declared on purpose: type breaking the frame)` });
    }
    if (HEB.test(t.text) && t.dir !== "rtl") out.push({ check: "rtl", detail: `${q(t.text)} is Hebrew set left-to-right`, severity: "block" });
    if (HEB.test(t.text) && !t.font) out.push({ check: "rtl", detail: `${q(t.text)} Hebrew in a fallback font`, severity: "block" });
    if (spec.safeTop && (b.y0 < spec.safeTop * k || b.y1 > size.h - spec.safeBottom * k)) {
      // T22 (owner decision 5.5): price, terms, brand and call to action under the platform's interface cannot be read
      // there, so they block "ready" (the piece is still shown as a draft); a note for other text, as before.
      const why = essentialWhy(t, { brandName: opts.brandName, roles: opts.intent?.roles });
      const ink = t.ink ?? b;
      const top = spec.safeTop * k, bottom = size.h - spec.safeBottom * k;
      const inside = Math.max(0, Math.min(ink.y1, top) - ink.y0) + Math.max(0, ink.y1 - Math.max(ink.y0, bottom));
      if (why && inside > 0.25 * Math.max(1, ink.y1 - ink.y0)) covered.push({ key: t.layer || `el${t.el}`, why, at: ink.y0 < top ? "top" : "bottom" });
      else out.push({ check: "safe_zone", detail: `${q(t.text)} where the app's interface covers it`, severity: "warn" });
    }
    if (t.visualLtr && reversedRange(t.visualLtr)) out.push({ check: "rtl", detail: `${q(t.text)} reads as "${t.visualLtr.trim().slice(0, 30)}": the range is reversed on screen`, severity: "block" });
    if (ins.logo && !t.inLogo && meets(b, ins.logo)) out.push({ check: "overlap", detail: `${q(t.text)} on the logo`, severity: "block" });
  }
  // T22: one block per text layer (or element) whose price, terms, brand or call to action is under the interface,
  // naming the whole text of that layer (a price is drawn as separate runs "40" and "₪").
  for (const key of [...new Set(covered.map((c) => c.key))]) {
    const c = covered.find((x) => x.key === key)!;
    const text = ins.runs.filter((r) => (r.layer || `el${r.el}`) === key).map((r) => r.text).join(" ").replace(/\s+/g, " ").trim();
    const zone = c.at === "top" ? `the top ${spec.safeTop}px` : `the bottom ${spec.safeBottom}px`;
    out.push({ check: "safe_zone", detail: `${q(text)} is ${c.why}, under the app's interface (${zone} of a ${spec.w}x${spec.h} ${format}, covered by the platform's buttons and captions): it cannot be read there; move it into the safe area`, severity: "block" });
  }
  // T5: the readability gate. Meaningful text under the minimum, in a hairline at small size or under the contrast it
  // needs blocks "ready"; decorative marks are honoured only for text that is not price, terms, brand or CTA.
  for (const f of readability(ins.runs, { formatW: spec.w, formatH: spec.h, k, brandName: opts.brandName, lowContrast: opts.intent?.lowContrast, textBehind: opts.intent?.textBehind, dense: opts.intent?.dense, roles: opts.intent?.roles })) out.push({ check: f.check, detail: f.detail, severity: f.severity });
  // Different text blocks on top of each other (runs of one element wrap and may touch: not counted).
  // T14: nor are runs of one text layer. The engine isolates every Latin word, number and price in its own element
  // (bidi), and a run that wraps is measured by the box around both its lines, which then "covers" the isolated
  // word on the next line (a false block on a correctly set Hebrew line such as "הזמנות ב-WhatsApp או ב-Instagram").
  // The browser lays out one layer's text itself; crowded lines inside it are the line-spacing check's (readability).
  for (let i = 0; i < ins.runs.length; i++)
    for (let j = i + 1; j < ins.runs.length; j++) {
      const a = ins.runs[i], b = ins.runs[j];
      if (a.layer && a.layer === b.layer) continue;
      if (a.el !== b.el && meets(a.ink ?? a.flat ?? a.box, b.ink ?? b.flat ?? b.box)) out.push({ check: "overlap", detail: `${q(a.text)} and ${q(b.text)} overlap`, severity: "block" });
    }
  // 7D.11: separate text blocks too close to each other (by type size, role and the size the ad is seen at).
  for (const f of textSpacing(blocksOf(ins.runs), { canvasW: size.w, brandName: opts.brandName, lockups: opts.intent?.lockups })) out.push({ check: "spacing", detail: f.detail, severity: f.severity });
  // 7D.5: a Latin word, a price, a time or a percentage inside Hebrew that the eye does not see whole.
  const reversed = ins.runs.filter((t) => t.visualLtr && reversedRange(t.visualLtr)).map((t) => t.text);
  for (const b of ins.bidi ?? []) for (const f of bidiFaults(b.logical, b.lines)) if (!reversed.some((t) => t.includes(f.unit))) out.push({ check: "rtl", detail: `${q(f.unit)} is not seen whole on screen (reads "${f.seen}"): mixed-direction order is broken`, severity: "block" });
  // T22: a price whose number and currency stand on two lines on screen (raw HTML can wrap "89 ₪" as "89" / "₪"; the
  // layer engine keeps numeric units on one line). Read from the measured render, line by line (rows: render.ts).
  for (const bl of ins.bidi ?? []) for (const f of priceSplits(bl.logical, bl.rows ?? bl.lines)) out.push({ check: "price_split", detail: `${q(f.price)} is split over two lines on screen (reads "${f.seen}"): a price and its currency stay on one line`, severity: "block" });
  for (const im of ins.images) if (im.scale > 1.25) out.push({ check: "resolution", detail: `an image${im.role ? ` (${im.role})` : ""} shown at ${im.scale.toFixed(2)}x its pixels: blurry`, severity: im.scale > 2 ? "block" : "warn" });
  if (opts.needsLogo && !ins.logo) out.push({ check: "logo", detail: "no logo on a piece that needs one", severity: "warn" });
  if (ins.logo && ins.logo.x1 - ins.logo.x0 < 56 * k) out.push({ check: "logo", detail: `logo ${Math.round(ins.logo.x1 - ins.logo.x0)}px wide: too small to read`, severity: "warn" });
  if (opts.profile) {
    // A price the owner gave in this conversation (or in the request that opened this job) is theirs: allowed for this
    // work, and said so (a warning, so it is seen). Close-out: the business details are not changed for it.
    // The runs of one text layer are one line of reading (a price and its unit are often separate runs).
    const byLayer = () => {
      const m = new Map<string, string[]>();
      ins.runs.forEach((r, i) => { const k = (r as { layer?: string }).layer ?? `#${i}`; m.set(k, [...(m.get(k) ?? []), r.text]); });
      return [...m.values()].map((t) => t.join(" ")).join("\n");
    };
    // Studio spot G1: prices are read per text layer (its runs together, one layer per line), so a clock label in its
    // own layer ("12", "12:00") is never read with the price of the next layer.
    const o = offerCheck(byLayer(), opts.profile, opts.ownerText ?? "");
    if (o.fromOwner?.length) out.push({ check: "offer", detail: `price ${o.fromOwner.join(", ")} is from the owner's own message in this conversation (a one-off for this job; the business details are not changed): allowed, it does not block`, severity: "warn" });
    if (opts.units) for (const f of priceUnitFindings(byLayer(), opts.profile, opts.ownerText ?? "")) out.push({ check: "offer", detail: f, severity: "block" });
    if (opts.deals) for (const f of dealFindings(byLayer(), opts.profile)) out.push({ check: "offer", detail: f, severity: "block" });
    if (!o.ok) out.push({ check: "offer", detail: `not in the business's prices: ${[...o.unverified, ...o.unverifiedDiscounts.map((d) => `${d}%`)].join(", ")}. If the owner gave this price in the conversation, ask the owner to add it to the business details (or to confirm it): until then the piece stays a draft`, severity: "block" });
  }
  return out;
}

const PRICE_AT = /(?:([₪€$])[\s\u00A0]*(\d{1,6}(?:[.,]\d{1,3})*)|(\d{1,6}(?:[.,]\d{1,3})*)[\s\u00A0]*(₪|€|\$|ש"ח|ש״ח))/g;
/**
 * T22: the prices of a text block (number next to a currency sign, either order) that no line on screen holds whole:
 * the number and its currency are on different lines. `rows` are the block's characters per line, left to right.
 */
export function priceSplits(logical: string, rows: string[]): { price: string; seen: string }[] {
  if (rows.length < 2) return [];
  const flat = rows.map((r) => r.replace(/\s/g, ""));
  const out: { price: string; seen: string }[] = [];
  for (const m of logical.matchAll(PRICE_AT)) {
    const n = m[2] ?? m[3], cur = m[1] ?? m[4];
    const curs = [cur, [...cur].reverse().join("")];
    if (flat.some((r) => r.includes(n) && curs.some((c) => r.includes(c)))) continue;
    const parts = rows.filter((r, i) => flat[i].includes(n) || curs.some((c) => flat[i].includes(c))).map((r) => r.trim());
    if (parts.length < 2) continue;
    const price = m[0].replace(/\s+/g, " ").trim();
    if (!out.some((o) => o.price === price)) out.push({ price, seen: parts.join(" / ").slice(0, 60) });
  }
  return out;
}

/** One block per text layer (or per element when the page has no layers): the union of its runs' ink. */
export function blocksOf(runs: Inspection["runs"]): TextBlock[] {
  const by = new Map<string, TextBlock>();
  for (const r of runs) {
    if (r.inArt || r.inLogo) continue;
    const id = r.layer ?? `el${r.el}`;
    const b = r.ink ?? r.flat ?? r.box;
    const was = by.get(id);
    if (!was) by.set(id, { id, text: r.text, size: r.size, ink: { ...b } });
    else {
      was.text += ` ${r.text}`;
      was.size = Math.max(was.size, r.size);
      was.ink = { x0: Math.min(was.ink.x0, b.x0), x1: Math.max(was.ink.x1, b.x1), y0: Math.min(was.ink.y0, b.y0), y1: Math.max(was.ink.y1, b.y1) };
    }
  }
  return [...by.values()];
}

export const blocking = (fs: TechFinding[]) => fs.filter((f) => f.severity === "block");
