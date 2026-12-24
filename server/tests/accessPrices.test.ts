/**
 * Hiding entry codes must cost no business its prices or its phone. Every trade has an entrance, a door, a key, a
 * "cassetta", or the letters קוד inside another word (ריקוד, נקודה, הקודם): on such a page, and in every answer to a
 * customer, prices came out as "[***] ₪" and phones as "[***] [***] [***]". Here ordinary businesses keep every
 * number, and the codes of those who have them stay hidden, wherever the owner wrote them.
 */
import { describe, expect, it } from "vitest";

const { openDb, setDb, db } = await import("../db");
const { accessSecrets, hideAccessCodes, hideAccessSecrets, hideAccessSecretsDeep } = await import("../modules/accessSecrets");
setDb(openDb(":memory:"));

type Biz = { about?: string; profile?: Record<string, unknown>; doc?: string; rooms?: boolean };
let n = 0;
function open(b: Biz) {
  const id = `w${++n}`;
  db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, business_description, profile) VALUES (?, 'x', 'he', 'business', 0, ?, ?)").run(id, b.about ?? "", JSON.stringify(b.profile ?? {}));
  if (b.doc) db().prepare("INSERT INTO docs (id, workspace_id, title, source, content, created_at) VALUES (?,?,'x','text',?,0)").run(`d${id}`, id, b.doc);
  if (b.rooms) db().prepare("INSERT INTO lodging_units (id, workspace_id, name, created_at) VALUES (?,?,'x',0)").run(`u${id}`, id);
  return id;
}
const service = (name: string, price: string, duration = "", notes = "") => ({ name, price, duration, notes });

describe("ordinary businesses keep every number", () => {
  const shops: Record<string, Biz & { says: string[] }> = {
    "a barber with an accessible entrance": {
      profile: { phone: "052 555 0199", otherPolicies: "יש כניסה נגישה לכיסאות גלגלים", services: [service("תספורת", "120 ₪", "30 דק'"), service("החלקה", "450", "180 דקות")] },
      says: ["תספורת 120 ₪, החלקה 450. טלפון 052 555 0199", "החלקה לוקחת 180 דקות ועולה 450"],
    },
    "a dance studio": {
      about: "סטודיו לריקוד מאז 1998, מעל 2000 רוקדים. 3 נקודות בעיר.",
      profile: { phone: "03-5550199", services: [service("ריקוד לילדים", "350 ₪ לחודש"), service("שיעור ניסיון", "50 ש\"ח")], faq: [{ q: "כמה עולה חוג ריקוד?", a: "חוג ריקוד: 350 ₪ לחודש, בחודש הקודם פתחנו גם קבוצה ב-420 ₪" }] },
      says: ["שיעורי ריקוד לילדים: 350 ₪ לחודש", "סטודיו לריקוד מאז 1998, מעל 2000 רוקדים", "בחודש הקודם היו 180 תלמידים"],
    },
    "a locksmith": {
      about: "מנעולן בחיפה. פריצת דלת בלי נזק, החלפת מנעול, כספות. מעל 5000 דלתות מאז 2004.",
      profile: { phone: "052 555 0199", hours: "24 שעות", services: [service("פריצת דלת", "350 ש\"ח"), service("החלפת מנעול", "החל מ-280 שקל"), service("שער חשמלי", "1200")], faq: [{ q: "כמה עולה לפרוץ דלת?", a: "פריצת דלת 350 שקל, כספת 900 שקלים" }] },
      says: ["פריצת דלת 350 ש\"ח, שער חשמלי 1200. להתקשר: 052 555 0199", "פתחנו מעל 5000 דלתות מאז 2004", "כספת: 900 שקלים"],
    },
    "a hairdresser (שער is hair, and a gate)": {
      profile: { phone: "054-555-0199", services: [service("החלקת שער", "650"), service("צבע שער", "280 ₪")], bookingInfo: "כניסה מרחוב ביאליק 118, קומה 2" },
      says: ["החלקת שער 650, צבע שער 280 ₪", "אנחנו בביאליק 118, הכניסה מהחניה"],
    },
    "a pool": {
      about: "דמי כניסה: 90 ש״ח, ילד 60 ש״ח. כניסה חופשית עד גיל 3. בריכה של 250 מ״ר.",
      profile: { phone: "09 555 0199", services: [service("כניסה יומית", "90 ש״ח"), service("כרטיסייה, 12 כניסות", "850 ש״ח")] },
      says: ["כניסה יומית 90 ש״ח, כרטיסייה 850 ש״ח", "הבריכה 250 מ״ר"],
    },
    "a plumber": {
      about: "Idraulica a Torino. Uso ancora la chiave a pappagallo di mio nonno, del 1961.",
      profile: { phone: "351 555 0199", services: [service("Perdita (rubinetto, sifone, cassetta del WC)", "60 €"), service("Scaldabagno", "da 180 €", "", "più l'apparecchio")] },
      says: ["Scaldabagno da 180 €, perdita 60 €. Chiamami: 351 555 0199", "La chiave è del 1961"],
    },
    "someone who copies keys and opens doors": {
      about: "Apertura porte e duplicazione chiavi a Milano dal 1987, oltre 4000 serrature cambiate.",
      profile: { phone: "02 5550 1990", services: [service("Apertura porta", "120 €"), service("Serratura europea", "150"), service("Porta blindata classe RC3", "1.200 €")] },
      says: ["Apertura porta 120 €, serratura europea 150", "Dal 1987 oltre 4000 serrature cambiate", "Porta blindata classe RC3: 1.200 €"],
    },
    "a gym with free Wi-Fi, a dress code and a discount code": {
      about: "Wi-Fi: gratuito. Dress code: comodo. Codice sconto: 2025.",
      profile: { phone: "+39 351 555 0199", services: [service("Pass mensile", "45 €"), service("Prova", "gratuito")] },
      says: ["Pass mensile 45 €, prova gratuito", "Vieni comodo: il Wi-Fi è gratuito", "Codice sconto 2025"],
    },
  };
  for (const [who, b] of Object.entries(shops))
    it(who, () => {
      const id = open(b), page = { about: b.about ?? "", ...b.profile };
      expect(accessSecrets(id)).toEqual([]);
      expect(hideAccessSecretsDeep(id, page)).toEqual(page);
      for (const t of b.says) expect(hideAccessSecrets(id, t)).toBe(t);
    });

  it("a price list among the owner's notes: a number we are not sure of still reads as a price", () => {
    const id = open({ doc: "מחירון דלתות: דלת פנים 1200, מנעול חכם 890.\nהחלפת צילינדר 280 ₪" });
    expect(hideAccessSecrets(id, "דלת פנים עולה 1200 ₪, מנעול חכם 890 ש\"ח, צילינדר 280 ₪")).toBe("דלת פנים עולה 1200 ₪, מנעול חכם 890 ש\"ח, צילינדר 280 ₪");
  });

  it("words that only look like one for a code, with no business behind them", () => {
    for (const t of ["שיעורי ריקוד: 350 ₪", "3 נקודות איסוף, 120 חניות", "סוקולוב 12, מיקוד 5822301", "לקבלת הקוד התקשרו 052-1234567", "קוד קופון 2024", "הקוד תקף 120 דקות", "Codice fiscale 12345678901", "Per il codice chiama il 351 555 0199", "promo code 2025"])
      expect(hideAccessCodes(t)).toBe(t);
  });
});

describe("codes stay hidden, wherever the owner wrote them", () => {
  // [what the owner wrote, the code in it]
  const written: [string, string][] = [
    ["הגעה עצמאית: תיבת מפתחות ליד הדלת, 4721.", "4721"],
    ["השער נפתח עם #9081.", "9081"],
    ["קודן בכניסה 2580", "2580"],
    ["להקיש את ה-4721 ולחכות לצפצוף בדלת", "4721"],
    ["הכספת בחדר נפתחת עם 0000", "0000"],
    ["4721 הוא הקוד לדלת", "4721"],
    ["הסיסמה ל-WiFi היא Galil2025", "Galil2025"],
    ["הקוד לשער הוא 9 3 1 8", "9 3 1 8"],
    ["Cassetta delle chiavi a sinistra: 3318", "3318"],
    ["Il cancello si apre con 2468#", "2468"],
    ["Allarme: A7K9.", "A7K9"],
    ["Per entrare digitare 1470 al citofono", "1470"],
    ["Password Wi-Fi: girasole", "girasole"],
    ["The gate code is 4455#", "4455"],
    ["Lockbox on the left, 9021", "9021"],
  ];
  const places: Record<string, (t: string) => Biz> = {
    "a document": (t) => ({ doc: t }),
    "the description": (t) => ({ about: t }),
    "an answer to a common question": (t) => ({ profile: { faq: [{ q: "איך נכנסים?", a: t }], services: [service("לילה", "850 ₪")] } }),
    "how to book": (t) => ({ profile: { bookingInfo: t } }),
    "the hours": (t) => ({ profile: { hours: `24/7. ${t}` } }),
    "the address": (t) => ({ profile: { address: `הגפן 5. ${t}` } }),
  };
  for (const [where, biz] of Object.entries(places))
    it(where, () => {
      for (const [t, code] of written) {
        const id = open(biz(t));
        expect(hideAccessSecrets(id, `כשתגיעו תראו שם ${code} ותיכנסו`), t).not.toContain(code);
        expect(JSON.stringify(hideAccessSecretsDeep(id, biz(t))), t).not.toContain(code);
      }
    });

  it("where rooms are let, a bare number beside a door is one too, also on the page", () => {
    for (const [t, code] of [["בדלת הראשית 4590, אחר כך ימינה.", "4590"], ["הכניסה מהחצר, 7410", "7410"], ["Portone, 8080", "8080"]]) {
      const id = open({ about: t, rooms: true });
      expect(hideAccessSecrets(id, `פשוט ${code}`), t).toBe("פשוט [***]");
      expect(hideAccessSecrets(open({ about: `${t} Check-in 15:00` }), `פשוט ${code}`), t).toBe("פשוט [***]");
    }
  });

  it("a code said slowly is hidden in both ways of writing it", () => {
    expect(hideAccessSecrets(open({ doc: "הקוד לשער הוא 9 3 1 8" }), "תקישו 9318, כלומר 9 3 1 8")).toBe("תקישו [***], כלומר [***]");
  });

  it("a phone number that serves as the Wi-Fi password is hidden beside the word, and stays a phone number elsewhere", () => {
    const t = "ויי-פיי: רשת Tzimer, סיסמה 0521234567", id = open({ about: t });
    expect(hideAccessSecrets(id, t)).toBe("ויי-פיי: רשת Tzimer, סיסמה [***]");
    expect(hideAccessSecrets(id, "להתקשר: 0521234567")).toBe("להתקשר: 0521234567");
  });

  it("a customer's note with ten thousand digits holds nobody up", () => {
    const t0 = Date.now(), id = open({ about: `קוד ${"1".repeat(10_000)} דלת ${"1 ".repeat(5000)}` });
    hideAccessSecrets(id, `קוד ${"1".repeat(10_000)}`);
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  it("a code we are sure of is hidden also when a price sign is put after it; the business's phone is not", () => {
    const id = open({ doc: "קוד לשער: 0199", profile: { phone: "" } });
    expect(hideAccessSecrets(id, "0199 ₪")).toBe("[***] ₪");
    expect(hideAccessSecrets(id, "טלפון 052-555-0199, 052 555 0199")).toBe("טלפון 052-555-0199, 052 555 0199");
  });
});
