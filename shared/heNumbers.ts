/**
 * Hebrew numbers as people say them, for speech: voice engines read "18:30" or "30 ₪" badly.
 * Times become "שש וחצי בערב", prices "שלושים שקל", percentages "עשרים אחוז", phone numbers digit
 * by digit, other numbers in the feminine counting form (as when counting aloud).
 */

const F_UNITS = ["אפס", "אחת", "שתיים", "שלוש", "ארבע", "חמש", "שש", "שבע", "שמונה", "תשע"];
const M_UNITS = ["אפס", "אחד", "שניים", "שלושה", "ארבעה", "חמישה", "שישה", "שבעה", "שמונה", "תשעה"];
const F_TEENS = ["עשר", "אחת עשרה", "שתים עשרה", "שלוש עשרה", "ארבע עשרה", "חמש עשרה", "שש עשרה", "שבע עשרה", "שמונה עשרה", "תשע עשרה"];
const M_TEENS = ["עשרה", "אחד עשר", "שנים עשר", "שלושה עשר", "ארבעה עשר", "חמישה עשר", "שישה עשר", "שבעה עשר", "שמונה עשר", "תשעה עשר"];
const TENS = ["", "", "עשרים", "שלושים", "ארבעים", "חמישים", "שישים", "שבעים", "שמונים", "תשעים"];
const HUNDREDS = ["", "מאה", "מאתיים", "שלוש מאות", "ארבע מאות", "חמש מאות", "שש מאות", "שבע מאות", "שמונה מאות", "תשע מאות"];
const THOUSANDS = ["", "אלף", "אלפיים", "שלושת אלפים", "ארבעת אלפים", "חמשת אלפים", "ששת אלפים", "שבעת אלפים", "שמונת אלפים", "תשעת אלפים"];

/** 0–999,999 in words; masculine for things like שקל, feminine for counting and hours. */
export function heNumber(n: number, gender: "f" | "m" = "f"): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999) return String(n);
  const units = gender === "m" ? M_UNITS : F_UNITS;
  const teens = gender === "m" ? M_TEENS : F_TEENS;
  if (n < 10) return units[n];
  if (n < 20) return teens[n - 10];
  const parts: string[] = [];
  let rest = n;
  if (rest >= 1000) {
    const t = Math.floor(rest / 1000);
    parts.push(t < 10 ? THOUSANDS[t] : `${heNumber(t, "m")} אלף`);
    rest %= 1000;
  }
  if (rest >= 100) {
    parts.push(HUNDREDS[Math.floor(rest / 100)]);
    rest %= 100;
  }
  if (rest > 0) {
    if (rest < 10) parts.push(units[rest]);
    else if (rest < 20) parts.push(teens[rest - 10]);
    else {
      const ten = TENS[Math.floor(rest / 10)];
      const u = rest % 10;
      parts.push(u ? `${ten} ו${units[u]}` : ten);
    }
  }
  // "ו" before the last part when there is more than one ("מאה ועשרים").
  if (parts.length > 1 && !parts[parts.length - 1].includes(" ו")) parts[parts.length - 1] = `ו${parts[parts.length - 1]}`;
  return parts.join(" ");
}

function dayPart(h: number) {
  if (h >= 5 && h < 12) return "בבוקר";
  if (h >= 12 && h < 15) return "בצהריים";
  if (h >= 15 && h < 18) return "אחר הצהריים";
  if (h >= 18 && h < 23) return "בערב";
  return "בלילה";
}

/** 18:30 → "שש וחצי בערב"; 9:15 → "תשע ורבע בבוקר"; 16:45 → "רבע לחמש אחר הצהריים". */
export function heTime(h: number, m: number) {
  const hour12 = (x: number) => (x % 12 === 0 ? "שתים עשרה" : x % 12 < 10 ? F_UNITS[x % 12] : F_TEENS[(x % 12) - 10]);
  const part = dayPart(h);
  if (m === 0) return `${hour12(h)} ${part}`;
  if (m === 30) return `${hour12(h)} וחצי ${part}`;
  if (m === 15) return `${hour12(h)} ורבע ${part}`;
  if (m === 45) return `רבע ל${hour12(h + 1)} ${part}`;
  return `${hour12(h)} ו${heNumber(m, "f")} דקות ${part}`;
}

/** Rewrites the digits in Hebrew text into the words a person would say. */
export function speakHebrewNumbers(text: string) {
  return (
    text
      // Phone numbers: digit by digit, in groups.
      .replace(/(?:\+972[-\s]?|0)(?:\d[-\s]?){8,9}\d?/g, (p) =>
        p
          .replace(/\+972/, "פלוס תשע שבע שתיים ")
          .replace(/[-\s]/g, " ")
          .replace(/\d/g, (d) => ` ${F_UNITS[Number(d)]} `)
          .replace(/\s+/g, " ")
          .trim()
      )
      // Times, optionally with ב-/ל-/מ- in front: 18:30, ב-10:00.
      .replace(/(^|[^\d])([בלמ]-?)?([01]?\d|2[0-3]):([0-5]\d)(?!\d)/g, (_, pre, prep, h, m) => `${pre}${prep ? prep.replace("-", "") : ""}${heTime(Number(h), Number(m))}`)
      // Prices in shekels: 30 ₪, ₪30, 30 ש"ח, 30 שקל/שקלים.
      .replace(/₪\s?(\d{1,3}(?:,\d{3})+|\d+)/g, (_, n) => `${heNumber(Number(n.replace(/,/g, "")), "m")} שקל`)
      .replace(/(\d{1,3}(?:,\d{3})+|\d+)\s?(?:₪|ש"ח|ש״ח|שקלים|שקל)/g, (_, n) => `${heNumber(Number(n.replace(/,/g, "")), "m")} שקל`)
      // Percentages.
      .replace(/(\d+)\s?%/g, (_, n) => `${heNumber(Number(n), "m")} אחוז`)
      // Any other whole number: the counting form; a prefix letter stays attached (ב-3 → בשלוש).
      .replace(/([בלמהו])?-?(\d{1,3}(?:,\d{3})+|\d+)(?![\d:])/g, (_, pre, n) => `${pre ?? ""}${heNumber(Number(n.replace(/,/g, "")), "f")}`)
  );
}
