import type { Locale } from "./locale";

/**
 * The owner's personal details Nirit (Camilla in Italy) may give on a call made for them, per market.
 * Only the owner enters them (Settings), they are stored encrypted, and on a call she gives only a
 * detail the other side asks for and the owner allowed for that call. Sensitive ones are masked
 * everywhere they could be shown afterwards (transcripts, summaries).
 */
export const PERSONAL_FIELDS: Record<Locale, readonly string[]> = {
  he: ["fullName", "idNumber", "birthDate", "address", "email", "healthFund", "carNumber", "extra"],
  it: ["fullName", "codiceFiscale", "birthDate", "address", "email", "tesseraSanitaria", "carNumber", "extra"],
} as Record<Locale, readonly string[]>;

export const SENSITIVE_FIELDS = new Set(["idNumber", "codiceFiscale", "tesseraSanitaria", "birthDate", "carNumber"]);

export const personalFields = (locale: string) => PERSONAL_FIELDS[locale as Locale] ?? PERSONAL_FIELDS.he;

/** "123456789" → "••••••789": enough for the owner to recognise it, useless to anyone else. */
export function maskValue(v: string) {
  const t = v.trim();
  if (t.length <= 3) return "•••";
  return "•".repeat(Math.min(8, t.length - 3)) + t.slice(-3);
}
