/**
 * Design profession: focused, measured retrieval for her recall tool (owner directive 2; chat finding d; G6).
 * Apply only; without it recall_design_knowledge is unchanged. No model call, no embedding: the same lexical
 * search, with
 *  - the market's morphology (Hebrew stems, locales/he.ts hebrewStems) so an inflected word still finds its unit;
 *  - the 7D.7 brief words read literally (their connotations were written around one learning sketch), in both
 *    languages: a core rule, so it holds for Tamar and Giada alike;
 *  - the studio handbook (Hebrew, studio/refs/lab) searched by stems for a Hebrew business;
 *  - what was returned kept on the job (advise.ts rememberRecall) for the make and fix cards, and logged with its
 *    size (design_guidance_log, stage recall).
 */
import { heForms, recallHandbook, HANDBOOK_SCOPE } from "./heb";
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

export function recallOpts(ws: string): { forms?: (w: string) => string[]; override: Record<string, string> } | null {
  const L = designLocale(ws);
  if (!L) return null;
  return { ...(L.hebrewStems ? { forms: heForms } : {}), override: LITERAL };
}

/** The extra section (Hebrew handbook) and the record of what was retrieved. */
export function afterRecall(ws: string, jobId: string | null, o: { query: string; school: { title: string; kind: string; text: string }[]; refs: { id: string; principle: string }[]; text: string }): string {
  const L = designLocale(ws);
  if (!L) return "";
  // T9: the handbook reaches only its market (its scope), whatever the morphology switch says.
  const hb = L.hebrewStems && reachesMarket(HANDBOOK_SCOPE, L.locale) ? recallHandbook(o.query, 3) : [];
  const section = hb.length ? `Studio handbook (Hebrew; methods and checks to judge by, not to copy):\n${hb.map((h) => `- ${h.id} ${h.title}: ${h.text}`).join("\n")}` : "";
  const items = [
    ...o.school.map((h) => ({ kind: "school" as const, key: h.title, text: h.text })),
    ...o.refs.map((r) => ({ kind: "handbook" as const, key: `ref:${r.id}`, text: r.principle })),
    ...hb.map((h) => ({ kind: "handbook" as const, key: `lab:${h.id}`, text: `${h.title}: ${h.text}` })),
  ];
  if (items.length) rememberRecall(ws, jobId, items);
  logTamar({ ws, locale: L.locale, path: "chat", stage: "recall", mode: "apply", signals: [], cards: [], sent: [], sources: items.map((i) => i.key).slice(0, 20), units: [], reason: `recall: ${o.school.length} school, ${o.refs.length} refs, ${hb.length} handbook`, pbMax: null, chars: o.text.length + section.length });
  return section;
}
