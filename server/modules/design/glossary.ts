/**
 * 7D.3: the design library and most reference analyses are written in English. A brief in Italian or Hebrew
 * must still reach them, so the query's words are expanded with their English design terms here.
 * Hebrew words are also tried without one leading prefix letter (ה, ב, ל, ו, ש, מ, כ).
 */
import { tokens } from "../studio/refbank.js";

const G: Record<string, string> = {
  // Italian
  tipografia: "typography type", carattere: "typeface type", caratteri: "typeface type", font: "typography typeface",
  gerarchia: "hierarchy", colore: "color colour", colori: "color palette", palette: "palette color", contrasto: "contrast",
  leggibilità: "legibility readability", leggibile: "legibility", griglia: "grid layout", impaginazione: "layout grid composition",
  composizione: "composition", spazio: "space whitespace", bianco: "white whitespace", manifesto: "poster", poster: "poster",
  marchio: "brand identity logo", logo: "logo mark", identità: "identity brand", brand: "brand identity",
  fotografia: "photography photo", foto: "photography photo", illustrazione: "illustration", disegno: "illustration drawing",
  prodotto: "product packaging", confezione: "packaging", packaging: "packaging", etichetta: "label packaging",
  lusso: "luxury premium", elegante: "elegant luxury", minimalista: "minimal minimalism", minimale: "minimal",
  profumo: "perfume fragrance beauty", cosmetica: "beauty cosmetics", moda: "fashion", ristorante: "restaurant food",
  cibo: "food", caffè: "coffee cafe", vino: "wine", bambini: "children kids", famiglia: "family", salute: "health",
  sport: "sport fitness", palestra: "gym fitness", negozio: "shop retail", vendita: "retail sale", offerta: "offer promotion",
  sconto: "discount promotion", prezzo: "price", storia: "story stories", post: "post social", social: "social instagram",
  campagna: "campaign advertising", pubblicità: "advertising campaign", movimento: "motion animation", animazione: "animation motion",
  texture: "texture", materia: "texture materiality", luce: "light", ombra: "shadow light", emozione: "emotion",
  semplice: "simple", artigianale: "craft handmade", artigiano: "craft artisan", tradizione: "heritage tradition",
  // Hebrew
  טיפוגרפיה: "typography type", פונט: "typography typeface", גופן: "typeface typography", היררכיה: "hierarchy",
  צבע: "color colour", צבעים: "color palette", ניגודיות: "contrast", קריאות: "legibility readability", גריד: "grid",
  קומפוזיציה: "composition", עימוד: "layout grid", פוסטר: "poster", כרזה: "poster", לוגו: "logo mark", מותג: "brand identity",
  מיתוג: "branding identity", זהות: "identity", צילום: "photography photo", תמונה: "photo image", איור: "illustration",
  מוצר: "product", אריזה: "packaging", יוקרה: "luxury premium", מינימליסטי: "minimal minimalism", אוכל: "food",
  מסעדה: "restaurant food", קפה: "coffee cafe", ילדים: "children kids", משפחה: "family", בריאות: "health", כושר: "fitness gym",
  חנות: "shop retail", מבצע: "offer promotion", הנחה: "discount promotion", מחיר: "price", סטורי: "story stories",
  פוסט: "post social", אינסטגרם: "instagram social", קמפיין: "campaign advertising", פרסום: "advertising", תנועה: "motion animation",
  אנימציה: "animation motion", טקסטורה: "texture", אור: "light", צל: "shadow", רגש: "emotion", עברית: "hebrew", מסורת: "heritage tradition",
};

const PREFIX = /^[הבלושמכ]/;

/** The query's words plus the English design terms they stand for. */
export function queryTokens(query: string): Set<string> {
  const out = tokens(query);
  for (const w of [...out]) {
    const en = G[w] ?? (PREFIX.test(w) ? G[w.slice(1)] : undefined);
    if (en) for (const t of tokens(en)) out.add(t);
  }
  return out;
}
