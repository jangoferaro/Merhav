/**
 * Tamar track T2: judgement, in code, from things the product can see (docs/agents-audit/tamar/T3/JUDGMENT.md).
 * No model call. Everything here is a pure function of structured state, so it can be tested on scripted renders.
 *
 *  - PAIRS: a principle, its opposite, and the observable that decides between them (the cards carry them to her).
 *  - styleWordTest: "remove the style words" on the team's saved concepts (choose one idea).
 *  - biggestWeakness: the single most important weakness, material defects first.
 *  - decideAction: fix, restart or stop ("not good enough").
 *  - clampVerdict: her own verdict can never be stronger than the critic's.
 *  - variableClasses: how many kinds of variable one fix touches (one variable per fix).
 */
import type { ArtJudgement } from "../../modules/design/blindCritic";
import type { TechFinding } from "../../modules/design/techCheck";

export type Pair = { id: string; principle: string; opposite: string; decidedBy: string; observable: "code" | "critic" | "her_reading" };
/** The 15 pairs (T3 JUDGMENT §2), each with what decides it. "her_reading" = her written judgement, contradictable by the critic. */
export const PAIRS: readonly Pair[] = Object.freeze([
  { id: "P1", principle: "keep the owner's photo whole", opposite: "cut the product out and rebuild the scene", decidedBy: "photo_weak (inspectPhoto) and the setting is not what is sold; never when the cut-out edge shows at feed size", observable: "code" },
  { id: "P2", principle: "show the product literally", opposite: "show the moment of benefit", decidedBy: "critic ideaOwnedByBusiness=no on the literal version; back to literal when offerSeen misses the product", observable: "critic" },
  { id: "P3", principle: "clue and answer in one frame (a still)", opposite: "late reveal", decidedBy: "only in motion; in a still the blind offerSeen must already name the offer", observable: "critic" },
  { id: "P4", principle: "the category's convention", opposite: "break one convention", decidedBy: "similar_routes (code) or critic restatesBrief=yes; back if offerSeen fails", observable: "code" },
  { id: "P5", principle: "air and few elements", opposite: "density with a strict grid", decidedBy: "many_prices (three or more verified prices); air with many facts makes small text (feedTextPx)", observable: "code" },
  { id: "P6", principle: "the headline adds meaning to the picture", opposite: "a plain headline that states the offer", decidedBy: "the blind offerSeen is wrong or empty, or a MATERIAL commercial defect", observable: "critic" },
  { id: "P7", principle: "brand small, as a signature", opposite: "brand large enough to be recognised", decidedBy: "first_piece (no earlier critiqued piece) or the critic's businessGuess is wrong", observable: "code" },
  { id: "P8", principle: "consistency with the series", opposite: "departure", decidedBy: "series (earlier pieces) and the similarity is in the idea, not only the brand marks", observable: "code" },
  { id: "P9", principle: "photographic realism", opposite: "declared illustration", decidedBy: "no_photo and the idea needs the product or a result", observable: "code" },
  { id: "P10", principle: "a warm emotional register", opposite: "restraint", decidedBy: "price_fact (a price or condition carries the message)", observable: "code" },
  { id: "P11", principle: "legibility first", opposite: "decorative low-contrast type", decidedBy: "only for type that carries no information; techCheck and focalContrast decide", observable: "code" },
  { id: "P12", principle: "asymmetric layout (movement)", opposite: "symmetry (calm, ceremony)", decidedBy: "her chosen emotion is calm or ceremony, or there is one hero object", observable: "her_reading" },
  { id: "P13", principle: "a neutral Hebrew sans for information", opposite: "an expressive display face", decidedBy: "one short emotional line of 1-4 words at large size; never prices or conditions; the face must have Hebrew, digits and currency", observable: "her_reading" },
  { id: "P14", principle: "text inside the image", opposite: "text in the caption", decidedBy: "feedTextPx under the minimum, textCover high, or vertical_format safe zones", observable: "code" },
  { id: "P15", principle: "fix the weakest thing", opposite: "restart, or stop and say not good enough", decidedBy: "decideAction: idea problems restart, exhausted rounds or a lost comparison stop", observable: "code" },
]);

// ---------------------------------------------------------------------------------------------------------------
// Choose one idea: the style-word test.

/** Words that describe a look or a feeling, not an idea (he, en, it). Removed before comparing concepts. */
export const STYLE_WORDS = new Set(
  (
    "modern modernist minimal minimalist minimalism clean bold elegant premium luxury luxurious warm cosy cozy cool fresh vibrant bright soft playful fun stylish chic sleek sophisticated striking beautiful stunning dramatic emotional exciting dynamic natural organic authentic rustic vintage retro classic contemporary simple subtle strong rich deep inviting cheerful calm serene moody cinematic editorial artistic creative unique special amazing powerful colorful colourful pastel neon " +
    "מודרני מודרנית מודרניים נקי נקייה נקיים מינימליסטי מינימליסטית מינימלי אלגנטי אלגנטית יוקרתי יוקרתית יוקרה חם חמה חמים חמימות חמימה רך רכה רכים עדין עדינה מרגש מרגשת מרגשים רגשי רגשית עוצמתי עוצמתית חזק חזקה נועז נועזת בהיר בהירה צבעוני צבעונית שמח שמחה מזמין מזמינה טבעי טבעית אותנטי אותנטית כפרי וינטג רטרו קלאסי קלאסית יפה יפהפה מרשים מרשימה דרמטי דרמטית קולנועי קולנועית אמנותי אמנותית יצירתי יצירתית מיוחד מיוחדת ייחודי ייחודית רענן רעננה פשוט פשוטה שקט שקטה רגוע רגועה " +
    "moderno moderna minimale minimalista pulito pulita elegante lusso lussuoso caldo calda morbido morbida fresco fresca vivace luminoso luminosa naturale autentico autentica classico classica semplice raffinato raffinata emozionante bello bella " +
    // T17: the Italian forms the Hebrew list already has in Hebrew (plural, feminine), and the common style words of an
    // Italian brief; style words only, never content (the bike, the counter, the hands stay).
    "moderni moderne minimali minimaliste minimal puliti pulite eleganti lussuosa lussuosi lussuose caldi calde morbidi morbide freschi fresche freddo fredda freddi fredde vivaci luminosi luminose naturali autentici autentiche classici classiche semplici raffinati raffinate emozionanti belli belle " +
    "accogliente accoglienti rustico rustica rustici rustiche vintage retrò audace audaci intenso intensa intensi intense delicato delicata delicati delicate giocoso giocosa giocosi giocose allegro allegra allegri allegre colorato colorata colorati colorate cinematografico cinematografica artistico artistica creativo creativa unico unica speciale speciali sofisticato sofisticata sofisticati sofisticate chic sobrio sobria tenue tenui pastello soffuso soffusa soffusi soffuse calmo calma sereno serena spettacolare brillante brillanti premium " +
    // T17: the Hebrew masculine plurals the list lacked (parity the other way).
    "אלגנטיים יוקרתיים רעננים עדינים מרשימים צבעוניים טבעיים אותנטיים קלאסיים פשוטים שקטים רגועים בהירים נועזים חזקים עוצמתיים דרמטיים אמנותיים יצירתיים מיוחדים ייחודיים רכות חמות נקיות עדינות"
  ).split(/\s+/)
);
const FUNCTION_WORDS = new Set(
  "the a an and or of in on at to for with by from as is are be it its this that into over under all not no only also than then so one two את של על עם אל גם כל לא או זה זו הוא היא הם הן אם כי מה יותר רק כמו בלי עד אחד אחת ה ו ב ל מ ש il lo la le gli i un una di del della da con su per tra che e o al non ed od dei degli delle dello nel nella nei nelle sul sulla sui sulle alla allo ai agli dal dalla dai come più anche ma se in".split(" ")
);
const PREFIX = /^[הבלושמכ](?=[א-ת]{3,})/;
const words = (s: string) =>
  new Set(
    (s.toLocaleLowerCase().match(/[a-z0-9א-תà-ÿ]+/g) ?? [])
      .map((w) => (STYLE_WORDS.has(w) || FUNCTION_WORDS.has(w) ? "" : STYLE_WORDS.has(w.replace(PREFIX, "")) ? "" : w))
      .filter((w) => w.length > 1)
  );
const jac = (x: Set<string>, y: Set<string>) => {
  if (!x.size && !y.size) return 1;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
};
export type ConceptLike = { name: string; idea: string; emotion?: string; concept?: { insight?: string; promise?: string; seen?: string } };
/** Overlap at or above this, once style words are gone, means two concepts are one idea. */
export const COLLAPSE = 0.5;
/** Fewer content words than this in idea + what is seen, once style words are gone, means a style, not an idea. */
export const MIN_CONTENT = 3;
/**
 * The concepts as Tamar must weigh them: what is left of each idea and of what is seen once the style words are
 * removed. `styleOnly`: nothing concrete is left. `collapsed`: two concepts are the same idea under different
 * adjectives. Code-computed on the saved structured concepts; never on the owner's words.
 */
export function styleWordTest(cs: ConceptLike[]) {
  const core = cs.map((c) => words(`${c.idea} ${c.concept?.seen ?? ""}`));
  const styleOnly = cs.map((c, i) => (core[i].size < MIN_CONTENT ? c.name : "")).filter(Boolean);
  const collapsed: [string, string, number][] = [];
  for (let i = 0; i < cs.length; i++)
    for (let j = i + 1; j < cs.length; j++) {
      const s = jac(core[i], core[j]);
      if (s >= COLLAPSE) collapsed.push([cs[i].name, cs[j].name, Math.round(s * 100) / 100]);
    }
  return { styleOnly, collapsed, fails: styleOnly.length > 0 || collapsed.length > 0, core: core.map((c) => [...c]) };
}

// ---------------------------------------------------------------------------------------------------------------
// The single biggest weakness, and what to do about it.

/** Priority, top first (JUDGMENT §5): material defects override everything. */
export const WEAKNESS_LEVELS = ["material", "tech_block", "offer", "stop", "owned", "craft", "none"] as const;
export type WeaknessLevel = (typeof WEAKNESS_LEVELS)[number];
export const rank = (l: WeaknessLevel) => WEAKNESS_LEVELS.indexOf(l);

export type RoundState = {
  tech: TechFinding[];
  judgement: ArtJudgement | null;
  /** The blind viewer's reading (only its structure is used: an empty offerSeen). */
  blind?: { offerSeen?: string } | null;
  /** Code measurements of the render (measure.ts): blur order kept, smallest information text under the current minimum. */
  measured?: { blurKeepsOrder: boolean | null; smallestInfoPx: number | null; minText: number };
  /** Failed product-preservation (protected layer changed). */
  productChanged?: boolean;
};

/** What code can name as the biggest weakness of a round, from structured state only. */
export function biggestWeakness(s: RoundState): { level: WeaknessLevel; why: string } {
  const j = s.judgement;
  const cmp = j?.comparison;
  const material = (cmp?.versions ?? []).flatMap((v) => v.material ?? []);
  if (s.productChanged) return { level: "material", why: "the product check found the protected product changed" };
  if (s.tech.some((t) => t.check === "offer" && t.severity === "block")) return { level: "material", why: "a price or offer that is not in the business's verified facts" };
  if (material.length) return { level: "material", why: `the critic's comparison names a material defect: ${material.map((m) => m.kind).join(", ")}` };
  if (s.tech.some((t) => t.severity === "block")) return { level: "tech_block", why: `measured blocking finding: ${s.tech.filter((t) => t.severity === "block").map((t) => t.check).join(", ")}` };
  if (s.measured?.smallestInfoPx != null && s.measured.smallestInfoPx < s.measured.minText) return { level: "material", why: `information text at ${s.measured.smallestInfoPx}px, under the format's ${s.measured.minText}px: unreadable in the feed` };
  const c = j?.commercial;
  if (s.blind && !(s.blind.offerSeen ?? "").trim()) return { level: "offer", why: "the blind viewer saw no offer" };
  if (c?.stopsScroll?.answer === "no" || s.measured?.blurKeepsOrder === false) return { level: "stop", why: c?.stopsScroll?.answer === "no" ? "the critic would not stop scrolling" : "the intended order does not survive the blur test" };
  if (c?.restatesBrief?.answer === "yes" || c?.ideaOwnedByBusiness?.answer === "no") return { level: "owned", why: c?.restatesBrief?.answer === "yes" ? "the critic says it restates the brief" : "the critic says a competitor could run it" };
  if (j && j.verdict !== "ready_for_owner") return { level: "craft", why: "the critic sends it back for craft" };
  if (s.tech.length) return { level: "craft", why: "measured warnings only" };
  return { level: "none", why: "nothing measured or judged against it" };
}

export type Action = "fix" | "restart" | "stop";
/** Strength of an action as continued investment: stop spends nothing more. */
const ACTION_RANK: Record<Action, number> = { stop: 0, restart: 1, fix: 2 };

/**
 * Fix, restart or stop (JUDGMENT §6):
 *  - stop when no round is left, when no open kind of fix can address the weakness, or when the last comparison
 *    lost or tied on a material item;
 *  - restart when the weakness is the idea (owned) and a new round is possible; when it is not, stop;
 *  - otherwise fix (one variable).
 */
export function decideAction(o: { level: WeaknessLevel; roundsLeft: number; fixOpen: boolean; newRoundPossible: boolean; lastComparison?: { outcome: string; materialOnFix: boolean } | null }): { action: Action; why: string } {
  const lost = !!o.lastComparison && (o.lastComparison.materialOnFix || ["keep_original", "fix_new_problems", "neither_ready", "idea_fails"].includes(o.lastComparison.outcome));
  if (lost && o.roundsLeft <= 0) return { action: "stop", why: `the last fix did not win (${o.lastComparison!.outcome}) and no round is left` };
  if (o.roundsLeft <= 0) return { action: "stop", why: "no fix round is left" };
  if (o.level === "none") return { action: "stop", why: "nothing to fix" };
  if (o.level === "owned") return o.newRoundPossible ? { action: "restart", why: "the weakness is the idea: a font or a colour will not make an idea" } : { action: "stop", why: "the weakness is the idea and no new production round is possible here: deliver an honest draft" };
  if (!o.fixOpen) return { action: "stop", why: "no open kind of fix can address it" };
  return { action: "fix", why: `fix the ${o.level} weakness, one variable` };
}
/** Her action can be weaker (less investment) than code's, never stronger. */
export function clampAction(hers: Action, code: Action): Action {
  return ACTION_RANK[hers] <= ACTION_RANK[code] ? hers : code;
}

export type SelfVerdict = "ready" | "draft" | "not_good_enough";
const VERDICT_RANK: Record<SelfVerdict, number> = { not_good_enough: 0, draft: 1, ready: 2 };
export const criticAsSelf = (v: string | null | undefined): SelfVerdict => (v === "ready_for_owner" ? "ready" : v === "fix_first" ? "draft" : "not_good_enough");
/** Her verdict can never be stronger than the critic's verdict on the same version; it can be weaker. */
export function clampVerdict(hers: SelfVerdict, critic: string | null | undefined): SelfVerdict {
  const c = criticAsSelf(critic);
  return VERDICT_RANK[hers] <= VERDICT_RANK[c] ? hers : c;
}

// ---------------------------------------------------------------------------------------------------------------
// One variable per fix.

const CLASS_OF: Record<string, string> = {
  x: "position", y: "position", box: "position", anchor: "position", move: "position",
  w: "size", h: "size", size: "size", scale: "size", fit: "size",
  fill: "colour", color: "colour", stroke: "colour", opacity: "colour", background: "colour", blend: "colour",
  family: "type", weight: "type", italic: "type", tracking: "type", leading: "type", axes: "type", case: "type", align: "type", wrap: "type",
  text: "copy", runs: "copy",
  mask: "crop", focal: "crop", rotate: "position", flip: "position",
  effects: "effects",
};
/** The kinds of variable a list of revise_layers changes touches (add / remove count as structure). */
export function variableClasses(changes: unknown): string[] {
  if (!Array.isArray(changes)) return [];
  const out = new Set<string>();
  for (const c of changes as Record<string, unknown>[]) {
    if (!c || typeof c !== "object") continue;
    if ("add" in c || "remove" in c) out.add("structure");
    if ("move" in c) out.add("position");
    const set = (c.set ?? c.doc) as Record<string, unknown> | undefined;
    if (set && typeof set === "object") for (const k of Object.keys(set)) if (k !== "id") out.add(CLASS_OF[k] ?? "other");
  }
  return [...out].sort();
}
