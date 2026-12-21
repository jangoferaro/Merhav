/**
 * 7D.5: mixed-direction text. In a Hebrew line, a Latin word, a number, a price, a time range or a
 * percentage is one left-to-right unit and must reach the eye whole: "MP4," never "4,MP", "420 ₪" never
 * "₪ 420", "10:00-13:00" never "13:00-10:00". The unit is found on the logical text; its trailing
 * punctuation (the comma after MP4) stays in the Hebrew sentence. Prices, times and percentages are also
 * kept on one line (no break inside "18 €").
 */
const W = "[A-Za-z0-9\\u00C0-\\u024F]";
const INNER = "[A-Za-z0-9\\u00C0-\\u024F.,:/+&'’_\\-–]";
// A currency sign written against the number ("₪420", "420₪") is part of the unit. One written with a
// space ("420 ₪") follows the sentence, as Hebrew-locale formatting does (the eye sees "₪ 420", read
// right to left as "420 ₪"); it is still kept on the same line as the number.
const UNIT = `(?:[₪€$])?${W}(?:${INNER}*${W})?%?(?:[₪€$])?`;
/** One LTR unit, or several joined by spaces or a dash ("4K VHS", "10:00 - 13:00"). */
export const LTR_TOKEN = new RegExp(`${UNIT}(?:(?:[ \\u00A0]+|\\s?[-–]\\s?)${UNIT})*`, "gu");
const HEB = /[֐-׿]/;
const NUMERIC = /\d|[₪€$%]/;
/** A price, time, date or percentage alone (left-to-right languages: kept on one line, nothing to reorder). */
const NUM = "(?:[₪€$]\\s?)?\\d(?:[\\d.,:/]*\\d)?%?(?:\\s?[₪€$])?";
const NUM_TOKEN = new RegExp(`(?<![A-Za-z\\u00C0-\\u024F])${NUM}(?:\\s?[-–]\\s?${NUM})*(?![A-Za-z\\u00C0-\\u024F])`, "gu");

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** HTML for one line of text: LTR units isolated in Hebrew, numeric units unbreakable in every language. */
export function isolateLtr(text: string, lang: string): string {
  let out = "";
  let at = 0;
  for (const m of text.matchAll(lang === "he" ? LTR_TOKEN : NUM_TOKEN)) {
    const i = m.index!;
    out += esc(text.slice(at, i));
    const tok = m[0];
    const keep = NUMERIC.test(tok) && tok.length <= 32 ? "white-space:nowrap" : "";
    if (lang === "he") {
      // A spaced currency sign before or after: same line, the sentence's direction.
      const before = keep ? text.slice(Math.max(at, i - 2), i).match(/[₪€$][ \u00A0]$/)?.[0] ?? "" : "";
      const after = keep ? text.slice(i + tok.length, i + tok.length + 2).match(/^[ \u00A0][₪€$]/)?.[0] ?? "" : "";
      out = before ? out.slice(0, out.length - esc(before).length) : out;
      const unit = `<bdi dir="ltr"${keep ? ` style="${keep}"` : ""}>${esc(tok)}</bdi>`;
      out += before || after ? `<span style="white-space:nowrap">${esc(before)}${unit}${esc(after)}</span>` : unit;
      at = i + tok.length + after.length;
      continue;
    }
    out += keep ? `<span style="${keep}">${esc(tok)}</span>` : esc(tok);
    at = i + tok.length;
  }
  return out + esc(text.slice(at));
}

/** The LTR units of a Hebrew text (none for a text without Hebrew: there is nothing to reorder). */
export function ltrUnits(logical: string): string[] {
  if (!HEB.test(logical)) return [];
  return [...logical.matchAll(LTR_TOKEN)].map((m) => m[0]).filter((t) => t.replace(/\s/g, "").length >= 2 || /\d/.test(t));
}

/**
 * A unit the eye does not see whole: compares each unit of the logical text with the characters as they
 * stand on screen, line by line, left to right. Returns the units that are broken or reordered.
 */
export function bidiFaults(logical: string, visualLines: string[]): { unit: string; seen: string }[] {
  const lines = visualLines.map((l) => l.replace(/\s/g, ""));
  const faults: { unit: string; seen: string }[] = [];
  for (const u of ltrUnits(logical)) {
    const k = u.replace(/\s/g, "");
    if (lines.some((l) => l.includes(k))) continue;
    const seen = visualLines.find((l) => [...k].every((c) => l.includes(c))) ?? visualLines.join(" / ");
    faults.push({ unit: u, seen: seen.trim().slice(0, 40) });
  }
  return faults;
}

/** Where the numeric units (prices, times, percentages) are in a text: [start, end) pairs. */
export function unitSpans(text: string, lang: string): [number, number][] {
  const re = lang === "he" ? LTR_TOKEN : NUM_TOKEN;
  return [...text.matchAll(re)].filter((m) => NUMERIC.test(m[0])).map((m) => {
    let a = m.index!, b = m.index! + m[0].length;
    if (/[₪€$][ \u00A0]$/.test(text.slice(Math.max(0, a - 2), a))) a -= 2;
    if (/^[ \u00A0][₪€$]/.test(text.slice(b, b + 2))) b += 2;
    return [a, b] as [number, number];
  });
}
