/**
 * T22: the owner's reason when a piece is blocked by the measured check for something other than size, weight or
 * contrast (those are T5's readability line). Before, overlap, a covered product, a broken mixed-direction line, a
 * price under the story's interface or split over two lines reached the owner as one generic line ("there is a
 * technical problem"); now the owner reads what is wrong and which text it concerns, in he or it.
 *
 * Read from the blocking findings the gate stored with the version (techCheck.ts, layers.ts compose), never from a
 * model's words. The texts come from the findings' own quotes; a run's piece of text ("16") is widened to the whole
 * text of its layer when the piece's kept layer document has it (pieceDoc.ts), and a covering layer named by id is
 * given by its text. No model call; nothing here changes what a model sees.
 */

export type ReasonKind = "story_ui" | "split_price" | "overlap" | "logo" | "product" | "direction" | "hebrew";
export type OwnerReason = { kind: ReasonKind; texts: string[] };
type Finding = { check: string; detail: string; severity: string };

const quoted = (d: string) => [...d.matchAll(/"([^"]+)"/g)].map((m) => m[1].trim()).filter(Boolean);

/** The texts of a layer document (groups included), for widening a run's piece of text to its layer's text. */
export function layerTexts(doc: Record<string, unknown> | null | undefined): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (ls: unknown) => {
    if (!Array.isArray(ls)) return;
    for (const l of ls as Record<string, unknown>[]) {
      if (typeof l?.id === "string" && typeof l.text === "string") out.set(l.id, l.text.replace(/\s+/g, " ").trim());
      if (Array.isArray(l?.children)) walk(l.children);
    }
  };
  walk(doc?.layers);
  return out;
}

/** The blocking findings as reasons for the owner (in the order of the kinds below), each text once. */
export function techReasons(tech: Finding[], layers: Map<string, string> = new Map()): OwnerReason[] {
  const widen = (s: string) => {
    const n = s.replace(/\s+/g, " ").trim();
    const hits = [...layers.values()].filter((t) => t.includes(n));
    return hits.length === 1 ? hits[0] : n;
  };
  const by = new Map<ReasonKind, string[]>();
  const add = (k: ReasonKind, xs: string[]) => {
    const list = by.get(k) ?? [];
    for (const x of xs.map(widen)) if (x && !list.includes(x)) list.push(x);
    by.set(k, list);
  };
  for (const f of tech) {
    if (f.severity !== "block") continue;
    if (f.check === "safe_zone") add("story_ui", quoted(f.detail).slice(0, 1));
    else if (f.check === "price_split") add("split_price", quoted(f.detail).slice(0, 1));
    else if (f.check === "overlap") add(/ on the logo$/.test(f.detail) ? "logo" : "overlap", quoted(f.detail).slice(0, 2));
    else if (f.check === "rtl") {
      if (/Hebrew set left-to-right|Hebrew in a fallback font/.test(f.detail)) add("hebrew", quoted(f.detail).slice(0, 1));
      else if (/range is reversed|is not seen whole/.test(f.detail)) add("direction", quoted(f.detail).slice(0, 1));
    } else if (/protected product covered/.test(f.detail)) {
      const ids = /covered by (.+?) and no cover was declared/.exec(f.detail)?.[1].split(/,\s*/) ?? [];
      add("product", ids.map((id) => layers.get(id) ?? "").filter(Boolean));
    }
  }
  const order: ReasonKind[] = ["story_ui", "split_price", "overlap", "logo", "product", "direction", "hebrew"];
  return order.filter((k) => by.has(k)).map((k) => ({ kind: k, texts: by.get(k)! }));
}

const LINES = {
  he: {
    story_ui: (xs: string) => `בסטורי, הכפתורים והכיתובים של האפליקציה מסתירים טקסט חשוב: ${xs}.`,
    split_price: (xs: string) => `מחיר נשבר בין שתי שורות: ${xs}.`,
    overlap: (xs: string) => `טקסטים עולים זה על זה: ${xs}.`,
    logo: (xs: string) => `טקסט מונח על הלוגו: ${xs}.`,
    product: (xs: string) => (xs ? `טקסט מסתיר את המוצר: ${xs}.` : "טקסט מסתיר את המוצר."),
    direction: (xs: string) => `מספרים או מילים בלועזית מוצגים בסדר הפוך על המסך: ${xs}.`,
    hebrew: (xs: string) => `טקסט בעברית לא מוצג נכון (כיוון או גופן): ${xs}.`,
    tail: "אפשר לראות את המודעה, אבל היא נשארת טיוטה.",
  },
  it: {
    story_ui: (xs: string) => `Nelle storie, i pulsanti e le scritte dell’app coprono un testo importante: ${xs}.`,
    split_price: (xs: string) => `Un prezzo è spezzato su due righe: ${xs}.`,
    overlap: (xs: string) => `Alcuni testi si sovrappongono: ${xs}.`,
    logo: (xs: string) => `Un testo copre il logo: ${xs}.`,
    product: (xs: string) => (xs ? `Un testo copre il prodotto: ${xs}.` : "Un testo copre il prodotto."),
    direction: (xs: string) => `Numeri o parole straniere appaiono in ordine sbagliato sullo schermo: ${xs}.`,
    hebrew: (xs: string) => `Un testo in ebraico non è impostato correttamente (direzione o carattere): ${xs}.`,
    tail: "Puoi vedere l’annuncio, ma resta in bozza.",
  },
};

/**
 * The owner's lines for these reasons (at most 3 texts each), quoted by the market's own rule (ownerMessage.ts T.quote:
 * «…» and a non-breaking space before € in Italian). The closing "you can see it, it stays a draft" is said once: not
 * again when the readability line (which already says it) comes first.
 */
export function reasonLines(locale: "he" | "it", reasons: OwnerReason[], quote: (xs: string[]) => string, afterReadability = false): string[] {
  if (!reasons.length) return [];
  const L = LINES[locale];
  const out = reasons.map((r) => L[r.kind](r.texts.length ? quote(r.texts.slice(0, 3)) : ""));
  if (!afterReadability) out.push(L.tail);
  return out;
}
