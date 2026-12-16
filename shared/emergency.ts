import type { Locale } from "./locale";

/**
 * A fixed check, not left to the model: when a caller mentions a danger to life or property,
 * the receptionist first says the emergency numbers (Israel: 100/101/102, Italy: 112).
 */
const WORDS: Record<Locale, RegExp> = {
  he: /(ריח (של )?גז|דליפת גז|שריפה|בוער|עשן|הצפה|מוצף|התחשמל|חשמל חשוף|לא נושם|לא נושמת|לא מגיב|התעלף|התעלפה|התקף לב|כאב בחזה|דימום|מדמם|פיגוע|אמבולנס|מד"א|מגן דוד|משטרה|כיבוי אש|מצב חירום)/,
  // Italian: phrases, not bare words, so that "mettere a fuoco", "analisi del sangue" or "vietato fumare" don't trigger it.
  it: /(odore di gas|puzza di gas|fuga di gas|perdita di gas|c'è gas|monossido|incendio|prende fuoco|preso fuoco|va a fuoco|in fiamme|c'è (del )?fumo|esce (del )?fumo|pieno di fumo|allagat|allagamento|scossa|folgorat|fili scoperti|non respira|non riesce a respirare|soffoca|svenut|privo di sensi|priva di sensi|non risponde più|infarto|ictus|convulsioni|dolore al petto|perde (molto )?sangue|sanguina|emorragia|ambulanza|pronto soccorso|118|112|polizia|carabinieri|vigili del fuoco|è un'emergenza|emergenza)/i,
} as Record<Locale, RegExp>;

export function soundsLikeEmergency(text: string, locale: Locale) {
  return (WORDS[locale] ?? WORDS.he).test(text);
}
