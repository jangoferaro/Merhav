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
