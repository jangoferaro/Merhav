import { describe, expect, it } from "vitest";
import { heNumber, heTime, speakHebrewNumbers } from "../shared/heNumbers";

describe("Hebrew numbers for speech", () => {
  it("says numbers in words, feminine for counting and masculine for shekels", () => {
    expect(heNumber(3)).toBe("שלוש");
    expect(heNumber(30, "m")).toBe("שלושים");
    expect(heNumber(25)).toBe("עשרים וחמש");
    expect(heNumber(120, "m")).toBe("מאה ועשרים");
    expect(heNumber(1500, "m")).toBe("אלף וחמש מאות");
    expect(heNumber(12)).toBe("שתים עשרה");
  });
  it("says times the way Israelis do", () => {
    expect(heTime(18, 30)).toBe("שש וחצי בערב");
    expect(heTime(9, 15)).toBe("תשע ורבע בבוקר");
    expect(heTime(16, 45)).toBe("רבע לחמש אחר הצהריים");
    expect(heTime(12, 0)).toBe("שתים עשרה בצהריים");
  });
  it("rewrites a real phone answer", () => {
    expect(speakHebrewNumbers("אימון ניסיון עולה 30 ₪, ויש מקום מחר ב-18:30 או ב-20:00.")).toBe("אימון ניסיון עולה שלושים שקל, ויש מקום מחר בשש וחצי בערב או בשמונה בערב.");
    expect(speakHebrewNumbers("הנחה של 20% לכרטיסייה")).toBe("הנחה של עשרים אחוז לכרטיסייה");
    expect(speakHebrewNumbers("התקשרו ל-050-1234567")).toContain("אפס חמש אפס אחת שתיים שלוש");
  });
});
