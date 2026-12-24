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
  // 7D.7: the words of a business brief (trade, material, feeling, goal), so a Hebrew or Italian brief reaches English analyses.
  חימר: "clay ceramics pottery handmade", קרמיקה: "ceramics pottery clay craft", סדנה: "workshop class hands-on", סדנת: "workshop class hands-on",
  ידיים: "hands touch handmade", בידיים: "hands touch handmade", יד: "hand touch", מגע: "touch tactile", זוג: "couple two together", זוגות: "couples two together",
  לשניים: "couple two together", יחד: "together", מתנה: "gift", חום: "warmth warm", קרבה: "closeness intimacy", סקרנות: "curiosity",
  מאפייה: "bakery bread baking food", לחם: "bread bakery", עוגה: "cake bakery", פיצה: "pizza food restaurant", ספר: "barber", מספרה: "barber hair salon",
  יוגה: "yoga wellness calm", פרחים: "flowers florist", וטרינר: "veterinary pets animals", כלב: "dog pet", חתול: "cat pet", שחייה: "swimming water pool",
  ילד: "child kids", יין: "wine", בר: "bar drinks", חשבון: "accounting finance", משרד: "office professional", תכשיטים: "jewellery jewelry craft",
  פניות: "enquiries contact leads", הזמנה: "booking order", הרשמה: "signup registration", מתחילים: "beginners first-time fear", פחד: "fear courage",
  טבעי: "natural organic", בעבודת: "handmade craft", עבודת: "craft handmade", טרי: "fresh", ריח: "smell scent", טעם: "taste flavour",
  ceramica: "ceramics pottery clay craft", argilla: "clay ceramics pottery", laboratorio: "workshop studio hands-on", corso: "course class workshop",
  mani: "hands touch handmade", coppia: "couple two together", regalo: "gift", calore: "warmth warm", panificio: "bakery bread", pane: "bread bakery",
  pizzeria: "pizza restaurant food", barbiere: "barber", fiori: "flowers florist", fiorista: "florist flowers", veterinario: "veterinary pets animals",
  nuoto: "swimming water pool", piscina: "pool swimming water", commercialista: "accountant finance professional", gioielli: "jewellery jewelry craft",
  principianti: "beginners first-time", prenotazione: "booking", fresco: "fresh",
};

const PREFIX = /^[הבלושמכ]/;

/**
 * The query's words plus the English design terms they stand for.
 * opts (the design profession's recall, TAMAR_GUIDANCE=apply only; without opts nothing changes): `forms` adds
 * each word's stems (Hebrew morphology) before the lookup; `override` replaces an entry's expansion (the 7D.7
 * brief words, whose connotations lean on one learning sketch, are read literally).
 */
export function queryTokens(query: string, opts?: { forms?: (w: string) => string[]; override?: Record<string, string> }): Set<string> {
  const out = tokens(query);
  if (opts?.forms) for (const w of [...out]) for (const f of opts.forms(w)) out.add(f);
  const look = (w: string) => (opts?.override && w in opts.override ? opts.override[w] : G[w]);
  for (const w of [...out]) {
    const en = look(w) ?? (PREFIX.test(w) ? look(w.slice(1)) : undefined);
    if (en) for (const t of tokens(en)) out.add(t);
  }
  return out;
}
