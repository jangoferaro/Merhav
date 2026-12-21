/**
 * Release 2026-12-21: entry codes never reach a customer, for existing businesses too, and not only when a keyword
 * sits next to digits. The codes are learned from what the owner wrote and hidden wherever they appear.
 */
import { describe, expect, it } from "vitest";

const { openDb, setDb, db } = await import("../db");
const { accessSecrets, hideAccessSecrets, hideAccessSecretsDeep, forgetAccessSecrets } = await import("../modules/accessSecrets");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, business_description) VALUES ('he','צימר הגליל','he','business',0, ?), ('it','Casa Mare','it','business',0, ?)").run(
  "צימר זוגי. סיסמת הוויפיי: shkediya. צ'ק-אין מ-15:00, 850 ₪ ללילה.",
  "Appartamento sul mare. Wi-Fi: CasaMare2024. Check-in dalle 15:00, 120 € a notte."
);
const doc = (ws: string, content: string) => db().prepare("INSERT INTO docs (id, workspace_id, title, source, content, created_at) VALUES (?,?,?,?,?,0)").run(`d-${ws}-${content.length}`, ws, "x", "text", content);
doc("he", "הגעה עצמאית: תיבת מפתחות ליד הדלת, 4721. השער נפתח עם #9081.\nטלפון בעל המקום 052-1234567.");
doc("it", "Arrivo autonomo: cassetta chiavi accanto al portone, combinazione 3318. Allarme: A7K9.");
forgetAccessSecrets();

describe("entry codes are learned from the business's own data (existing businesses, no data change)", () => {
  it("finds the codes and passwords, not the times, prices or phone (he)", () => {
    const s = accessSecrets("he");
    expect(s).toEqual(expect.arrayContaining(["4721", "#9081", "shkediya"]));
    expect(s.join(" ")).not.toMatch(/15|850|052|1234567/);
  });
  it("finds the codes and passwords, not the times or prices (it)", () => {
    const s = accessSecrets("it");
    expect(s).toEqual(expect.arrayContaining(["3318", "A7K9", "CasaMare2024"]));
    expect(s.join(" ")).not.toMatch(/\b15\b|120/);
  });
});

describe("hidden wherever they appear in what a customer gets", () => {
  it("a code written with no keyword beside it (he)", () => {
    expect(hideAccessSecrets("he", "כשתגיעו פשוט תקישו 4721 ותיכנסו")).toBe("כשתגיעו פשוט תקישו [***] ותיכנסו");
  });
  it("a letters-only password (he) and a mixed one (it)", () => {
    expect(hideAccessSecrets("he", "האינטרנט: shkediya")).toBe("האינטרנט: [***]");
    expect(hideAccessSecrets("it", "La rete è CasaMare2024, buon soggiorno")).toBe("La rete è [***], buon soggiorno");
  });
  it("leaves the rest alone: times, prices, phone, other numbers", () => {
    const t = "צ'ק-אין מ-15:00, 850 ₪ ללילה, טלפון 052-1234567, 47210 צפיות";
    expect(hideAccessSecrets("he", t)).toBe(t);
  });
  it("still hides a code after a keyword even if the owner never wrote it", () => {
    expect(hideAccessSecrets("it", "il codice del cancello è 5566")).toBe("il codice del cancello è [***]");
  });
  it("one business's codes do not affect another's text", () => {
    expect(hideAccessSecrets("it", "Abbiamo 4721 recensioni")).toBe("Abbiamo 4721 recensioni");
  });
  it("covers every string of a public page", () => {
    const page = hideAccessSecretsDeep("he", { business: "צימר", content: { about: "קוד: 4721", faq: [{ a: "סיסמה shkediya" }] }, n: 3 });
    expect(JSON.stringify(page)).not.toMatch(/4721|shkediya/);
    expect(page.n).toBe(3);
  });
});
