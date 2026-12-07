import type { Locale } from "./locale";

/**
 * A fixed check, not left to the model: when a caller mentions a danger to life or property,
 * the receptionist first says the emergency numbers (Israel: 100/101/102, Italy: 112).
 */
const WORDS: Record<Locale, RegExp> = {
  he: /(ריח (של )?גז|דליפת גז|שריפה|בוער|עשן|הצפה|מוצף|התחשמל|חשמל חשוף|לא נושם|לא נושמת|לא מגיב|התעלף|התעלפה|התקף לב|כאב בחזה|דימום|מדמם|פיגוע|אמבולנס|מד"א|מגן דוד|משטרה|כיבוי אש|מצב חירום)/,
  it: /(odore di gas|fuga di gas|perdita di gas|incendio|a fuoco|fumo|allagat|allagamento|folgorat|non respira|svenut|infarto|dolore al petto|sangue|emorragia|ambulanza|polizia|carabinieri|vigili del fuoco|emergenza)/i,
} as Record<Locale, RegExp>;

export function soundsLikeEmergency(text: string, locale: Locale) {
  return (WORDS[locale] ?? WORDS.he).test(text);
}
