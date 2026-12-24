/**
 * T22: quantity offers ("1+1", "2 במחיר 1", "il secondo a metà prezzo", "prendi 2 paghi 1", "3x2") and the owner's
 * reason naming the text. Pure code, no model, no browser.
 *   - dealsIn reads them in he, it and en, and not prices, formats, times or percentages;
 *   - the business's offers come from its structured business-detail fields only (businessDeals, offerFacts), never
 *     from the description, the chat or a learned preference;
 *   - the design gate (apply only, techCheck deals) blocks a quantity offer the business does not have;
 *   - ownerReasons names the text for a story interface, a split price, an overlap, a covered product, direction.
 */
import { describe, expect, it } from "vitest";
import { dealsIn, businessDeals, dealFindings } from "../precedence";
import { parseProfile } from "../../shared/profile";
import { offerFacts } from "../modules/design/delivery";
import { techReasons, reasonLines, layerTexts } from "../modules/design/ownerReasons";
import { techCheck } from "../modules/design/techCheck";
import type { Inspection } from "../modules/studio/render";

const prof = (o: Record<string, unknown>) => parseProfile(JSON.stringify({ services: [], hours: "", address: "", ...o }));

describe("T22 quantity offers", () => {
  it.each([
    ["he", "מבצע 1+1 על כל הקפה", "2/1"],
    ["he", "2 במחיר 1 בימי שלישי", "2/1"],
    ["he", "שתיים במחיר אחת", "2/1"],
    ["he", "3 ב-2 על כל המאפים", "3/2"],
    ["he", "קנו 2 קבלו 1 מתנה", "3/2"],
    ["he", "השני בחצי מחיר", "2nd@half"],
    ["he", "השנייה במתנה", "2/1"],
    ["it", "il secondo a metà prezzo", "2nd@half"],
    ["it", "la seconda pizza a metà prezzo", "2nd@half"],
    ["it", "prendi 2 paghi 1", "2/1"],
    ["it", "prendi tre paghi due", "3/2"],
    ["it", "3x2 su tutti i dolci", "3/2"],
    ["it", "2 al prezzo di 1", "2/1"],
    ["it", "il secondo caffè in omaggio", "2/1"],
    ["en", "buy one get one free", "2/1"],
  ])("%s: %s → %s", (_m, text, key) => {
    expect(dealsIn(text)).toEqual([key]);
  });

  it.each(["1080x1350", "מחיר 89 ₪", "20% הנחה", "פתוח 9-13", "12,90 €", "3 ב-20 ₪", "קפה + מאפה ב-19 ₪", "2+2=4", "ore 8:30–12:30", "Sconto del 20%"])("not an offer: %s", (text) => {
    expect(dealsIn(text)).toEqual([]);
  });

  it("the same offer said two ways is one key (1+1 = 2 במחיר 1 = prendi 2 paghi 1)", () => {
    expect(dealsIn("1+1")).toEqual(dealsIn("2 במחיר 1"));
    expect(dealsIn("prendi 2 paghi 1")).toEqual(dealsIn("1+1"));
  });

  for (const m of ["he", "it"] as const) {
    const OFFER = m === "he" ? "מבצע 1+1 על כל המאפים עד סוף החודש" : "Prendi 2 paghi 1 su tutti i cornetti fino a fine mese";
    it(`${m}: offerFacts takes the offer from the structured fields (other policies, a service's notes), never from the description`, () => {
      const p = prof({ otherPolicies: OFFER, services: [{ name: m === "he" ? "מאפה" : "Cornetto", price: m === "he" ? "12 ₪" : "1,50 €", duration: "", notes: m === "he" ? "השני בחצי מחיר בימי ראשון" : "il secondo a metà prezzo la domenica" }], description: m === "he" ? "מבצע 3 ב-2 בתיאור" : "3x2 nella descrizione" });
      const f = offerFacts(p);
      expect(f[0]).toBe(`offer: ${OFFER} [business details: other policies]`);
      expect(f[1]).toMatch(/\[business details: services: /);
      expect(f.join("\n")).not.toMatch(/3 ב-2|3x2/);
      expect(businessDeals(p).sort()).toEqual(["2/1", "2nd@half"]);
    });

    it(`${m}: the gate (apply flag) blocks a quantity offer the business does not have, and passes the one it has`, () => {
      const none = prof({});
      const has = prof({ otherPolicies: OFFER });
      const said = m === "he" ? "2 במחיר 1" : "1+1";
      expect(dealFindings(said, none)).toHaveLength(1);
      expect(dealFindings(said, none)[0]).toMatch(/not among the business's offers/);
      expect(dealFindings(said, has)).toEqual([]);
      expect(dealFindings(m === "he" ? "3 ב-2" : "3x2", has)).toHaveLength(1);
      // through techCheck: only with the apply flag
      const ins = { runs: [{ text: said, layer: "p", box: { x0: 100, x1: 600, y0: 500, y1: 560 }, size: 48, eff: 48, weight: 700, dir: "ltr", contrast: 10, el: 0, inLogo: false, inArt: false, blend: false, visualLtr: said, flat: { x0: 100, x1: 600, y0: 500, y1: 560 }, font: true, family: "Heebo", clipped: false, color: "#000" }], images: [], logo: null, image: Buffer.alloc(0) } as unknown as Inspection;
      const off = techCheck(ins, { w: 1080, h: 1350 }, "portrait", { profile: none });
      const on = techCheck(ins, { w: 1080, h: 1350 }, "portrait", { profile: none, deals: true });
      expect(off.filter((x) => x.check === "offer")).toEqual([]);
      expect(on.filter((x) => x.check === "offer" && x.severity === "block")).toHaveLength(1);
    });
  }

  it("a learned preference is not a source: only the business-detail fields count", () => {
    // businessDeals reads the profile's fields; a preference row ("the owner likes 1+1") is not one of them.
    expect(businessDeals(prof({}))).toEqual([]);
    expect(dealFindings("1+1", prof({}))).toHaveLength(1);
  });
});

describe("T22 the owner's reason names the text", () => {
  const quoteHe = (xs: string[]) => xs.map((x) => `"${x}"`).join(", ");
  const quoteIt = (xs: string[]) => { const q = xs.map((x) => `«${x}»`); return q.length > 1 ? `${q.slice(0, -1).join(", ")} e ${q.at(-1)}` : q[0] ?? ""; };
  const tech = [
    { check: "safe_zone", severity: "block", detail: '"כניסה 40 ₪" is the price, under the app\'s interface (the bottom 340px of a 1080x1920 story...)' },
    { check: "safe_zone", severity: "warn", detail: '"ערב ג\'אז" where the app\'s interface covers it' },
    { check: "price_split", severity: "block", detail: '"89 ₪" is split over two lines on screen (reads "89 / ₪"): a price and its currency stay on one line' },
    { check: "overlap", severity: "block", detail: '"קפה קר בקיץ" and "16" overlap' },
    { check: "overlap", severity: "block", detail: '"מבצע" on the logo' },
    { check: "resolution", severity: "block", detail: "product: protected product covered without a declared reason: 8.2% of the product (20.4% of its centre) is covered by price and no cover was declared: declare it" },
    { check: "rtl", severity: "block", detail: '"פתוח 09:00–13:00" reads as "13:00–09:00": the range is reversed on screen' },
    { check: "legibility", severity: "block", detail: '"tiny" at 20px is under the 28px minimum' },
  ];
  const layers = layerTexts({ layers: [{ id: "h", text: "קפה קר בקיץ" }, { id: "g", children: [{ id: "price", text: "רק 16 ₪" }] }] });

  it("he: each blocking kind is a line naming its text; a run's piece is widened to its layer's text; warnings and readability are not here", () => {
    const r = techReasons(tech, layers);
    expect(r.map((x) => x.kind)).toEqual(["story_ui", "split_price", "overlap", "logo", "product", "direction"]);
    expect(r.find((x) => x.kind === "overlap")!.texts).toEqual(["קפה קר בקיץ", "רק 16 ₪"]);
    expect(r.find((x) => x.kind === "product")!.texts).toEqual(["רק 16 ₪"]);
    const lines = reasonLines("he", r, quoteHe);
    expect(lines[0]).toBe('בסטורי, הכפתורים והכיתובים של האפליקציה מסתירים טקסט חשוב: "כניסה 40 ₪".');
    expect(lines[1]).toBe('מחיר נשבר בין שתי שורות: "89 ₪".');
    expect(lines.at(-1)).toBe("אפשר לראות את המודעה, אבל היא נשארת טיוטה.");
    expect(reasonLines("he", r, quoteHe, true).at(-1)).not.toBe("אפשר לראות את המודעה, אבל היא נשארת טיוטה.");
    expect(lines.join("\n")).not.toMatch(/tiny|ערב ג'אז/);
  });

  it("it: the same reasons in Italian, quoted with «» and 'e'", () => {
    const it_ = [
      { check: "safe_zone", severity: "block", detail: '"Prenota al bancone" is the call to action, under the app\'s interface' },
      { check: "price_split", severity: "block", detail: '"12,90 €" is split over two lines on screen' },
      { check: "overlap", severity: "block", detail: '"Caffè freddo" and "3 €" overlap' },
    ];
    const lines = reasonLines("it", techReasons(it_), quoteIt);
    expect(lines).toEqual([
      "Nelle storie, i pulsanti e le scritte dell’app coprono un testo importante: «Prenota al bancone».",
      "Un prezzo è spezzato su due righe: «12,90 €».",
      "Alcuni testi si sovrappongono: «Caffè freddo» e «3 €».",
      "Puoi vedere l’annuncio, ma resta in bozza.",
    ]);
  });

  it("nothing named: no reason lines (the generic line stays the caller's)", () => {
    expect(techReasons([{ check: "format", severity: "block", detail: "canvas 1000x1000" }])).toEqual([]);
    expect(reasonLines("he", [], quoteHe)).toEqual([]);
  });
});
