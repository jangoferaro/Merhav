/**
 * Design profession: focused, measured retrieval for her recall tool (owner directive 2; chat finding d; G6).
 * Apply only; without it recall_design_knowledge is unchanged. No model call, no embedding: the same lexical
 * search, with
 *  - the market's morphology (Hebrew stems, locales/he.ts hebrewStems) so an inflected word still finds its unit;
 *  - the 7D.7 brief words read literally (their connotations were written around one learning sketch), in both
 *    languages: a core rule, so it holds for Tamar and Giada alike;
 *  - the studio handbook searched by stems in the business's market: Hebrew (studio/refs/lab) for Tamar, Italian
 *    (studio/refs/lab-it, T17) for Giada; the market's morphology for each (heb.ts, ita.ts);
 *  - what was returned kept on the job (advise.ts rememberRecall) for the make and fix cards, and logged with its
 *    size (design_guidance_log, stage recall).
 */
import { heForms, recallHandbook, HANDBOOK_SCOPE } from "./heb";
import { itForms, recallHandbookIt, IT_HANDBOOK_SCOPE } from "./ita";
import { reachesMarket } from "../core";
import { designLocale } from "./mode";
import { logTamar } from "./log";
import { rememberRecall } from "./advise";

/** Literal readings of the 7D.7 brief words (the glossary's connotations stay for everyone else). */
export const LITERAL: Record<string, string> = {
  חימר: "clay", קרמיקה: "ceramics", סדנה: "workshop", סדנת: "workshop", ידיים: "hands", בידיים: "hands", יד: "hand", מגע: "touch",
  זוג: "couple", זוגות: "couples", לשניים: "two", יחד: "together", מתנה: "gift", חום: "warmth", קרבה: "closeness", סקרנות: "curiosity",
  ceramica: "ceramics", argilla: "clay", laboratorio: "workshop", mani: "hands", coppia: "couple", regalo: "gift", calore: "warmth",
};

/**
 * T21 (owner decisions 5, item 4): the needs the shared glossary had no word for, in BOTH languages with the same
 * English terms (parallel), so Tamar and Giada reach the same school units for the same need. Kept here, on the
 * recall path (apply only), not in the shared glossary: the glossary also feeds the concept team's reference search
 * with the switch off, whose requests must stay byte-identical. Proof -> the school's proof / testimonial /
 * credibility / claim units; competitors -> its competitor / distinctiveness / positioning / lookalike units.
 */
const PROOF = "proof testimonial testimonials credibility claim";
const RIVALS = "competitor competitors distinctive distinctiveness positioning lookalike";
export const NEED_TERMS: Record<string, string> = {
  // Hebrew (a leading prefix letter is tried off by the glossary: מהמתחרים -> המתחרים, ההוכחה -> הוכחה)
  הוכחה: PROOF, הוכחות: PROOF, להוכיח: PROOF, מוכח: PROOF, המלצה: PROOF, המלצות: PROOF, אמינות: PROOF, אמין: PROOF,
  מתחרים: RIVALS, המתחרים: RIVALS, מתחרה: RIVALS, תחרות: RIVALS, בידול: RIVALS, להתבדל: RIVALS, להתבלט: RIVALS,
  // Italian (itForms brings plurals to the singular: prove -> prova, concorrenti -> concorrente)
  prova: PROOF, prove: PROOF, dimostrare: PROOF, dimostrazione: PROOF, testimonianza: PROOF, testimonianze: PROOF, credibilità: PROOF, credibile: PROOF,
  concorrenti: RIVALS, concorrente: RIVALS, concorrenza: RIVALS, differenziarsi: RIVALS, distinguersi: RIVALS, distinguere: RIVALS, posizionamento: RIVALS,
};
const TERMS: Record<string, string> = { ...NEED_TERMS, ...LITERAL };

export function recallOpts(ws: string): { forms?: (w: string) => string[]; override: Record<string, string> } | null {
  const L = designLocale(ws);
  if (!L) return null;
  // T17 (G259-G262): Italian morphology for Giada, as the Hebrew stems are for Tamar.
  if (L.locale === "it") return { forms: itForms, override: TERMS };
  return { ...(L.hebrewStems ? { forms: heForms } : {}), override: TERMS };
}

/** T17: the market's own handbook (Hebrew for Tamar, Italian for Giada), each reaching only its market. */
function handbookFor(L: { locale: string; hebrewStems: boolean }, query: string) {
  if (L.locale === "it" && reachesMarket(IT_HANDBOOK_SCOPE, "it")) return { lang: "Italian", hits: recallHandbookIt(query, 3) };
  if (L.hebrewStems && reachesMarket(HANDBOOK_SCOPE, L.locale)) return { lang: "Hebrew", hits: recallHandbook(query, 3) };
  return { lang: "", hits: [] };
}

/** The extra section (Hebrew handbook) and the record of what was retrieved. */
export function afterRecall(ws: string, jobId: string | null, o: { query: string; school: { title: string; kind: string; text: string }[]; refs: { id: string; principle: string }[]; text: string }): string {
  const L = designLocale(ws);
  if (!L) return "";
  // T9: the handbook reaches only its market (its scope), whatever the morphology switch says.
  const { lang, hits: hb } = handbookFor(L, o.query);
  const section = hb.length ? `Studio handbook (${lang}; methods and checks to judge by, not to copy):\n${hb.map((h) => `- ${h.id} ${h.title}: ${h.text}`).join("\n")}` : "";
  const items = [
    ...o.school.map((h) => ({ kind: "school" as const, key: h.title, text: h.text })),
    ...o.refs.map((r) => ({ kind: "handbook" as const, key: `ref:${r.id}`, text: r.principle })),
    ...hb.map((h) => ({ kind: "handbook" as const, key: `lab:${h.id}`, text: `${h.title}: ${h.text}` })),
  ];
  if (items.length) rememberRecall(ws, jobId, items);
  logTamar({ ws, locale: L.locale, path: "chat", stage: "recall", mode: "apply", signals: [], cards: [], sent: [], sources: items.map((i) => i.key).slice(0, 20), units: [], reason: `recall: ${o.school.length} school, ${o.refs.length} refs, ${hb.length} handbook`, pbMax: null, chars: o.text.length + section.length });
  return section;
}
