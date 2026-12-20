/**
 * The toolkit's deterministic checks, run locally in code (no browser, no network, no model, no money). They are
 * ADVICE: they never block a render, a page or a send, and a choice the maker declared with a reason is not a defect.
 * The product's own measured checks (techCheck: overflow, contrast, RTL, prices; the page writer's GENERIC list) are
 * untouched and keep their authority.
 *
 * Rules adapted from (licences in docs/design-toolkit/ATTRIBUTION.md):
 *  - Hallmark v2.0.0 (MIT, (c) 2026 Hallmark contributors), the Floor: 1 (one type system), 8 (no invented metric or
 *    testimonial), 9 (no tracked capitals labels), 10 (no middle-dot meta strings), 11 (no purple-to-blue gradient,
 *    no emoji as an icon), 12-13 (a short hero). Re-implemented here in our own code from the rules' text; sloplint
 *    itself is not shipped. Hallmark's Floor 1 also covers the one 21st `check` rule that matters at run time
 *    (inline font families), so nothing of 21st runs.
 *  - Unslop by Damir Sokolovsky (@heydamir), CC BY 4.0, https://github.com/heydamir/unslop: signs.md (surfaces,
 *    copy, icons) and rtl.md (Hebrew type, punctuation and copy). Adapted (shortened, re-expressed as checks).
 */
import { UNSLOP_CREDIT } from "./core";
import { LOCALES } from "./locale";

export type Finding = { rule: string; source: "hallmark" | "unslop" | "product"; detail: string; fix: string; truth?: boolean };

// ------------------------------------------------------------------------------------------------ colour helpers
function hueOf(c: string): { h: number; s: number } | null {
  let r = 0, g = 0, b = 0;
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (m) {
    const x = m[1].length === 3 ? m[1].split("").map((d) => d + d).join("") : m[1];
    [r, g, b] = [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16));
  } else if ((m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(c.trim()))) {
    [r, g, b] = [m[1], m[2], m[3]].map(Number);
  } else if ((m = /^hsla?\(\s*(-?\d+(?:\.\d+)?)(?:deg)?[\s,]+(\d+(?:\.\d+)?)%/i.exec(c.trim()))) {
    return { h: ((Number(m[1]) % 360) + 360) % 360, s: Number(m[2]) / 100 };
  } else return null;
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  if (d === 0) return { h: 0, s: 0 };
  const l = (max + min) / 2;
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h = (h * 60 + 360) % 360;
  return { h, s };
}
const hueIn = (h: number, lo: number, hi: number) => (lo <= hi ? h >= lo && h <= hi : h >= lo || h <= hi);
const COLOR = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/gi;

/** "purple-to-blue" | "purple-to-pink" | null, for one gradient's stops (Hallmark Floor 11's hue bands). */
export function bannedGradient(body: string): string | null {
  const hues = (body.match(COLOR) ?? []).map(hueOf).filter((x): x is { h: number; s: number } => !!x && x.s > 0.25).map((x) => x.h);
  const purple = hues.some((h) => hueIn(h, 255, 330));
  if (purple && hues.some((h) => hueIn(h, 190, 254))) return "purple-to-blue";
  if (purple && hues.some((h) => hueIn(h, 331, 25))) return "purple-to-pink";
  return null;
}

// ------------------------------------------------------------------------------------------------ text helpers
const HEB = /[\u05D0-\u05EA]/;
const EMOJI = /(?:\p{Extended_Pictographic}|\p{Emoji_Presentation})/gu;
/** The visible text of an HTML body: tags, styles and scripts removed, entities for the dot decoded. */
export function visibleText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&middot;|&#0?183;|&#x0?b7;/gi, "·")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n");
}
const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Every number in a text that a reader could take as a fact (prices, counts, percentages, years). */
const numbersIn = (s: string) => [...s.matchAll(/\d[\d.,']*/g)].map((m) => m[0].replace(/[.,']+$/, "").replace(/[.,']/g, ""));

/**
 * Proof claims: a number next to a proof word, a "N+" count, or rating stars. Checked against the business's facts
 * (Hallmark Floor 8 and the product's truth rule). Only flagged when the number is NOT in the facts.
 */
const PROOF: Record<"he" | "it", RegExp> = {
  he: /(\d[\d,.']*\s*\+?)\s*(?:לקוחות|לקוחה|ביקורות|ביקורת|שנות ניסיון|שנים של|מרוצים|מרוצות|כוכבים|דירוג)|(?:מעל|יותר מ-?)\s*(\d[\d,.']*)\s*(?:לקוחות|ביקורות|שנים)/g,
  it: /(\d[\d,.']*\s*\+?)\s*(?:clienti|recensioni|anni di esperienza|anni di attività|soddisfatti|soddisfatte|stelle|valutazioni)|(?:oltre|più di)\s*(\d[\d,.']*)\s*(?:clienti|recensioni|anni)/gi,
};

export function checkCopy(text: string, market: "he" | "it", facts = "", where = ""): Finding[] {
  const out: Finding[] = [];
  const at = where ? `${where}: ` : "";
  const t = text.normalize("NFC");
  const low = t.toLocaleLowerCase(market);
  const hype = LOCALES[market].hype.filter((w) => low.includes(w.toLocaleLowerCase(market)));
  if (hype.length) out.push({ rule: "copy.hype", source: "unslop", detail: `${at}hype words: ${hype.map((h) => `"${h}"`).join(", ")}`, fix: market === "he" ? "say what it does, with a fact" : "say what it does, with a fact" });
  const bangs = (t.match(/!/g) ?? []).length;
  if (bangs) out.push({ rule: "copy.exclamation", source: "unslop", detail: `${at}${bangs} exclamation mark(s)`, fix: "a plain statement" });
  const em = [...new Set(t.match(EMOJI) ?? [])].filter((e) => !/[\d#*©®™]/.test(e));
  if (em.length) out.push({ rule: "copy.emoji", source: "unslop", detail: `${at}emoji ${em.slice(0, 4).join(" ")}`, fix: "one line icon or nothing" });
  if (/\S+ · \S+ · \S+/.test(t)) out.push({ rule: "hallmark.floor10", source: "hallmark", detail: `${at}a middle-dot-joined meta string`, fix: "a real sentence, or separate items" });
  const proof: string[] = [];
  for (const m of t.matchAll(PROOF[market])) {
    const num = (m[1] ?? m[2] ?? "").replace(/[^\d]/g, "");
    if (num && !numbersIn(facts).includes(num)) proof.push(clip(m[0].trim(), 40));
  }
  if (/★{2,}|⭐{2,}/u.test(t) && !/★|⭐/u.test(facts)) proof.push("rating stars");
  if (proof.length)
    out.push({ rule: "truth.proof", source: "hallmark", truth: true, detail: `${at}a proof claim that is not in the business's facts: ${proof.map((p) => `"${p}"`).join(", ")}`, fix: "remove it, or ask the owner for the real figure (never invent one)" });
  if (market === "he") {
    const slash = t.match(/[\u05D0-\u05EA]{2,}\/(?:י|ה|ת|ים|ות|תי)(?![\u05D0-\u05EA])/g);
    if (slash) out.push({ rule: "he.gender_slash", source: "unslop", detail: `${at}slash gender form ${[...new Set(slash)].slice(0, 3).map((x) => `"${x}"`).join(", ")}`, fix: "a noun or infinitive (הרשמה, להמשך), or the plural" });
    const glued = t.match(/(?:^|[\s(])[בהלמוכש](?: (?=\d)|(?=[A-Za-z]))[\dA-Za-z]+/g);
    if (glued) out.push({ rule: "he.prefix_hyphen", source: "unslop", detail: `${at}a one-letter prefix without a hyphen: ${glued.slice(0, 3).map((x) => `"${x.trim()}"`).join(", ")}`, fix: "attach with a hyphen: ב-2026, ה-API" });
    if (/[’”]/.test(t) && HEB.test(t)) out.push({ rule: "he.smart_quotes", source: "unslop", detail: `${at}curly quote marks in Hebrew text (read as stray quotes)`, fix: "geresh ׳ / gershayim ״ in acronyms, or straight quotes used consistently" });
  } else {
    const kinds = [/«|»/.test(t), /[“”]/.test(t), /"/.test(t)].filter(Boolean).length;
    if (kinds > 1) out.push({ rule: "it.quotes", source: "product", detail: `${at}two kinds of quotation marks`, fix: "choose «» or “” once for the whole text" });
    if (/\bE'(?=\s)/.test(t)) out.push({ rule: "it.accented_capital", source: "product", detail: `${at}"E'" for "È"`, fix: "the accented capital È" });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ a still (HTML/CSS)
export function checkStill(html: string, market: "he" | "it", facts = ""): Finding[] {
  const out: Finding[] = [];
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join("\n") + "\n" + [...html.matchAll(/style\s*=\s*"([^"]*)"/gi)].map((m) => m[1]).join(";\n");
  for (const m of css.matchAll(/(?:linear|radial|conic)-gradient\(((?:[^()]|\([^()]*\))*)\)/gi)) {
    const g = bannedGradient(m[1]);
    if (g) {
      out.push({ rule: "hallmark.floor11.gradient", source: "hallmark", detail: `a ${g} gradient`, fix: "one neutral surface and one accent (unless it is the business's documented brand gradient)" });
      break;
    }
  }
  if (/background-clip\s*:\s*text/i.test(css)) out.push({ rule: "unslop.gradient_text", source: "unslop", detail: "gradient-clipped text", fix: "solid ink; weight or size for emphasis" });
  const glow = [...css.matchAll(/(?:box-shadow|text-shadow|filter\s*:\s*drop-shadow)\s*:?\s*\(?\s*0(?:px)?\s+0(?:px)?\s+(\d+)px[^;]*?(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\))/gi)].filter((m) => Number(m[1]) >= 10 && (hueOf(m[2])?.s ?? 0) > 0.35);
  if (glow.length) out.push({ rule: "unslop.glow", source: "unslop", detail: `a coloured glow (${clip(glow[0][0], 50)})`, fix: "remove; depth from a surface step or a hairline" });
  const tracked = [...css.matchAll(/text-transform\s*:\s*uppercase[^}"]*?letter-spacing\s*:\s*([\d.]+)(em|px)|letter-spacing\s*:\s*([\d.]+)(em|px)[^}"]*?text-transform\s*:\s*uppercase/gi)].filter((m) => {
    const v = Number(m[1] ?? m[3]), u = m[2] ?? m[4];
    return u === "em" ? v >= 0.06 : v >= 2;
  });
  if (tracked.length) out.push({ rule: "hallmark.floor9.tracked_caps", source: "hallmark", detail: "a label in tracked capitals", fix: "the body face a step smaller, sentence case, untracked" });
  const families = new Set<string>();
  for (const m of css.matchAll(/font-family\s*:\s*([^;}"]+)/gi)) for (const f of m[1].split(",")) families.add(f.trim().replace(/^['"]|['"]$/g, ""));
  for (const m of css.matchAll(/font\s*:\s*[^;}"]*?\d+px(?:\/[\d.]+)?\s+([^;}"]+)/gi)) for (const f of m[1].split(",")) families.add(f.trim().replace(/^['"]|['"]$/g, ""));
  const named = [...families].filter((f) => f && !/^(serif|sans-serif|monospace|system-ui|inherit|cursive)$/i.test(f));
  if (named.length > 3) out.push({ rule: "hallmark.floor1.families", source: "hallmark", detail: `${named.length} font families (${named.slice(0, 5).join(", ")})`, fix: "two families at most (three with one outlier role)" });
  const text = visibleText(html);
  const hebrew = HEB.test(text);
  if (market === "he" && hebrew) {
    const tight: string[] = [];
    for (const m of css.matchAll(/line-height\s*:\s*([\d.]+)(?![\d.]*(?:px|em|rem|%))/gi)) if (Number(m[1]) > 0 && Number(m[1]) < 1.12) tight.push(m[1]);
    for (const m of css.matchAll(/font\s*:\s*[^;}"]*?\d+px\/([\d.]+)(?![\d.]*(?:px|em|rem|%))/gi)) if (Number(m[1]) < 1.12) tight.push(m[1]);
    if (tight.length) out.push({ rule: "he.line_height", source: "unslop", detail: `line-height ${[...new Set(tight)].join(", ")} on Hebrew text`, fix: "1.15 to 1.25 for Hebrew headlines (final letters ק ך ן ף ץ drop below the line), 1.5 to 1.6 for body" });
    if (/font-style\s*:\s*italic/i.test(css) || /<(?:i|em)\b[^>]*>[^<]*[\u05D0-\u05EA]/i.test(html)) out.push({ rule: "he.italic", source: "unslop", detail: "italic on Hebrew (faked by slanting)", fix: "weight, size or colour" });
    if (named.length && named.every((f) => /^(heebo|open sans)$/i.test(f))) out.push({ rule: "he.default_face", source: "unslop", detail: `${named.join(", ")} on every element`, fix: "a family picked for the character (unless it is the brand's)" });
    const ls = [...css.matchAll(/letter-spacing\s*:\s*([\d.]+)(em|px)/gi)].filter((m) => (m[2] === "em" ? Number(m[1]) >= 0.04 : Number(m[1]) >= 2));
    if (ls.length) out.push({ rule: "he.tracking", source: "unslop", detail: `letter-spacing ${ls[0][1]}${ls[0][2]} on a Hebrew page`, fix: "0 on Hebrew text" });
  }
  // Emoji in the picture: the icon rule of the Floor (11) and Unslop's icons group, plus the copy rules.
  out.push(...checkCopy(text, market, facts));
  return dedupe(out);
}

// ------------------------------------------------------------------------------------------------ the business page
export type PageWords = { headline: string; sub: string; ctaLabel: string; storyTitle: string; story: string; closingTitle: string; closingText: string; benefits: { title: string; text: string }[]; steps: { title: string; text: string }[] };

export function checkPage(c: PageWords, market: "he" | "it", facts = ""): Finding[] {
  const out: Finding[] = [];
  const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
  if (words(c.headline) > 8) out.push({ rule: "hallmark.floor13.hero", source: "hallmark", detail: `headline: ${words(c.headline)} words`, fix: "seven words or fewer: one idea, set big" });
  if ((c.sub.match(/[.!?](\s|$)/g) ?? []).length > 2) out.push({ rule: "hallmark.floor13.hero", source: "hallmark", detail: "the hero sentence is more than two sentences", fix: "one sentence of about twelve words" });
  if (words(c.ctaLabel) > 3 || /[.!]$/.test(c.ctaLabel.trim())) out.push({ rule: "copy.action", source: "unslop", detail: `button "${c.ctaLabel}"`, fix: "the action in one to three words, no trailing period" });
  const fields: [string, string][] = [["headline", c.headline], ["sub", c.sub], ["ctaLabel", c.ctaLabel], ["storyTitle", c.storyTitle], ["story", c.story], ["closingTitle", c.closingTitle], ["closingText", c.closingText], ...c.benefits.flatMap((b, i) => [[`benefits[${i}]`, `${b.title}\n${b.text}`] as [string, string]]), ...c.steps.map((s, i) => [`steps[${i}]`, `${s.title}\n${s.text}`] as [string, string])];
  for (const [k, v] of fields) if (v.trim()) out.push(...checkCopy(v, market, facts, k));
  return dedupe(out);
}

function dedupe(f: Finding[]): Finding[] {
  const seen = new Set<string>();
  return f.filter((x) => (seen.has(x.rule + x.detail) ? false : (seen.add(x.rule + x.detail), true)));
}

/** Findings as the agent reads them in a tool result: the heading, each finding, and the credit if Unslop is used. */
export function renderFindings(market: "he" | "it", f: readonly Finding[]): string {
  if (!f.length) return "";
  const L = LOCALES[market];
  const truth = f.filter((x) => x.truth);
  const rest = f.filter((x) => !x.truth);
  return [
    L.heads.checks,
    ...truth.map((x) => `- [${x.rule}] ${x.detail} → ${x.fix}. This one is about the truth, not taste.`),
    ...rest.slice(0, 8).map((x) => `- [${x.rule}] ${x.detail} → ${x.fix}`),
    ...(f.some((x) => x.source === "unslop") ? [`(${UNSLOP_CREDIT}.)`] : []),
  ].join("\n");
}
