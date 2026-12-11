/**
 * Brings a phone number typed by a person to international form (E.164) when it is clearly
 * a local number of the business's country, so WhatsApp and dedup work. Anything else is kept
 * exactly as typed: a phone is never rejected for its format.
 *   it: 333 123 4567 → +393331234567 · 06 1234 5678 → +390612345678 (the 0 stays after +39)
 *   he: 050-123-4567 → +972501234567 (the 0 goes)
 */
export function normalizePhone(raw: string, locale: string): string {
  const typed = raw.trim();
  let s = typed.replace(/[\s.\-()/]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (/^\+\d{7,15}$/.test(s)) return s;
  if (locale === "it") {
    if (/^0\d{6,10}$/.test(s) || /^3\d{8,9}$/.test(s)) return "+39" + s;
  } else if (locale === "he") {
    if (/^0\d{8,9}$/.test(s)) return "+972" + s.slice(1);
  }
  return typed;
}

/**
 * An ordinary number at home that the business may call on our line: a mobile or a landline. Never
 * premium-rate, shared-cost, toll-free or short service lines (Israel 1-700/1-800/1-900; Italy 89x,
 * 84x, 1xx, 4x), nor numbers abroad: those are how toll fraud makes money.
 */
export function isOrdinaryNumber(e164: string, locale: string) {
  if (locale === "it") return /^\+39(3\d{8,9}|0\d{5,10})$/.test(e164);
  return /^\+972(5\d{8}|[23489]\d{7}|7[2-9]\d{7})$/.test(e164);
}
