/**
 * Alon/Luca round 3 (owner decision 2, CREATIVE_FREEDOM only): a price-only change of an approved post or story keeps
 * the approved words. The copy is NOT written again (no writeCopy call): the words the owner approved are taken from
 * the piece itself (its media meta `copy`, stored when it was made with the switch on), and only the price is changed,
 * character for character, where the piece shows it. Nothing here reads free text for a decision: the price comes as a
 * structured argument of revise_piece (new, and old when the piece shows several), and the old price is found by the
 * same price rule the offer check uses (precedence.ts priceTokens).
 *
 * What is flagged, never rewritten (the tool result tells the maker, who tells the owner):
 *   - the piece shows no price, or several and the maker did not say which: nothing is made;
 *   - the price is in the headline: only the price inside it changes, and the result says so;
 *   - the sentence around the price says something that depends on the amount ("only", "from", a discount, "instead
 *     of"): the words are kept, and the result asks to check that the sentence still says what it should;
 *   - the new price does not fit its line: only that element is set smaller (templates.ts swap), and the result says so.
 */
import { priceTokens } from "../../precedence";

export type PieceCopy = { setup?: string; headline: string; sub: string; cta: string; contact?: string; caption: string; hashtags: string[]; scenes: { headline: string; sub: string }[]; music?: string };
/** The words on the image, in the order they are drawn, then the caption (not on the image). */
export const IMAGE_LAYERS = ["setup", "headline", "sub", "cta"] as const;
export type ImageLayer = (typeof IMAGE_LAYERS)[number];
const FIELDS = [...IMAGE_LAYERS, "caption"] as const;
type Field = (typeof FIELDS)[number];

/** Words whose sentence's meaning depends on the amount (he, it, en): checked by a person, never rewritten here. */
const AMOUNT_WORDS = /(?:^|[^\p{L}])(?:רק|הנחה|במקום|חסכו|חיסכון|זול|החל מ|מבצע|solo|soltanto|sconto|invece|risparmi\w*|meno|a partire|offerta|only|from|instead|save|cheaper|off)(?=[^\p{L}]|$)|%/iu;

export type PriceOnly =
  | { ok: true; copy: PieceCopy; from: string; to: string; fields: Field[]; layers: ImageLayer[]; flags: string[] }
  | { ok: false; why: string };

/** The sentence of `text` that holds the character at `at` (a line, or the part between sentence ends). */
function sentenceAt(text: string, at: number) {
  const starts = ["\n", ". ", "! ", "? "].map((p) => {
    const i = text.lastIndexOf(p, at - 1);
    return i < 0 ? 0 : i + p.length;
  });
  const ends = ["\n", ". ", "! ", "? "].map((p) => text.indexOf(p, at)).filter((i) => i >= 0);
  return text.slice(Math.max(...starts), ends.length ? Math.min(...ends) + 1 : text.length).trim();
}

/**
 * The approved copy with only its price changed. `next`: the new price as the maker wrote it ("9 €", "₪40 למ״ר": its
 * first price is taken); `old`: the price as the piece shows it, needed only when the piece shows more than one.
 */
export function priceOnlyCopy(copy: PieceCopy, next: string, old?: string): PriceOnly {
  const to = priceTokens(next)[0];
  if (!to) return { ok: false, why: `"${next}" has no amount with a currency, so there is no new price to set` };
  const found = FIELDS.flatMap((f) => priceTokens(copy[f] ?? "").map((t) => ({ f, t })));
  if (!found.length) return { ok: false, why: "the approved piece shows no price in its words (headline, lines, button or caption), so there is no price to change in it" };
  const values = [...new Set(found.map((x) => x.t.value))];
  let value: number;
  if (old?.trim()) {
    const o = priceTokens(old)[0];
    if (!o || !values.includes(o.value)) return { ok: false, why: `the approved piece does not show the price "${old}" (it shows ${[...new Set(found.map((x) => x.t.text))].join(", ")})` };
    value = o.value;
  } else if (values.length === 1) value = values[0];
  else return { ok: false, why: `the approved piece shows several prices (${[...new Set(found.map((x) => x.t.text))].join(", ")}): say which one changes (price.old)` };
  if (value === to.value) return { ok: false, why: `the approved piece already shows ${to.text}` };

  const out: PieceCopy = { ...copy, hashtags: [...copy.hashtags], scenes: copy.scenes.map((s) => ({ ...s })) };
  const fields: Field[] = [];
  const flags: string[] = [];
  let from = "";
  let shown = "";
  for (const f of FIELDS) {
    const text = copy[f] ?? "";
    const hits = priceTokens(text).filter((t) => t.value === value);
    if (!hits.length) continue;
    let s = "";
    let at = 0;
    for (const h of hits) {
      // The new amount in the piece's own way of writing a price (its sign, its side, its spacing).
      const now = h.text.includes(h.number) ? h.text.replace(h.number, to.number) : to.text;
      s += text.slice(at, h.index) + now;
      at = h.index + h.text.length;
      from ||= h.text;
      shown ||= now;
      const sentence = sentenceAt(text, h.index);
      if (AMOUNT_WORDS.test(sentence.replace(h.text, ""))) flags.push(`check that "${sentence}" still says what it should with ${now} (the words are kept as approved; only the price changed)`);
    }
    s += text.slice(at);
    (out as Record<Field, string>)[f] = s;
    fields.push(f);
  }
  if (fields.includes("headline")) flags.unshift(`the price is in the headline: only the price inside it changed ("${out.headline}")`);
  // The same price in a video's scenes (a reel's words), for completeness: a post or a story has none on the image.
  out.scenes = out.scenes.map((sc) => ({ headline: swapAll(sc.headline, value, to.number), sub: swapAll(sc.sub, value, to.number) }));
  return { ok: true, copy: out, from, to: shown, fields, layers: IMAGE_LAYERS.filter((l) => fields.includes(l)), flags };
}

function swapAll(text: string, value: number, number: string) {
  let s = "";
  let at = 0;
  for (const h of priceTokens(text).filter((t) => t.value === value)) {
    s += text.slice(at, h.index) + h.text.replace(h.number, number);
    at = h.index + h.text.length;
  }
  return s + text.slice(at);
}
