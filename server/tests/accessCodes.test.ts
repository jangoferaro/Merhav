import { describe, it, expect } from "vitest";
import { hideAccessCodes } from "../modules/brain";

describe("release: entry codes never reach customers through knowledge search", () => {
  it("hides a key-box code in Hebrew and Italian, keeps the sentence", () => {
    expect(hideAccessCodes("הגעה מאוחרת: קוד לתיבת מפתחות 4721, לעדכן עד 18:00")).toBe("הגעה מאוחרת: קוד לתיבת מפתחות [***], לעדכן עד 18:00");
    expect(hideAccessCodes("Cassetta chiavi, codice 9 3 1 8.")).toBe("Cassetta chiavi, codice [***].");
    expect(hideAccessCodes("Wi-Fi password: 55667788")).toBe("Wi-Fi password: [***]");
    expect(hideAccessCodes("קוד השער הוא #1234")).toBe("קוד השער הוא #[***]");
  });
  it("leaves prices, times, phone numbers and dates alone", () => {
    const t = "צ'ק-אין מ-15:00. מחיר 850 ₪ ללילה. טלפון 052-1234567. Prezzo 120 €, check-in dalle 15. Shopping 100 metri, spinning 3 volte.";
    expect(hideAccessCodes(t)).toBe(t);
  });
});
