/**
 * Studio spot test (spot-1): the owner's real messages (he G1, it K1), and what the product now makes of them
 * (ownerText.ts polishOwnerText, deliveryLine.ts): no internal ids, one status block, no retry nobody scheduled, no
 * advice to change the fixed profile price after a one-off price, no "only the price changed" when the design changed
 * too (the measured layer diff is said instead), and a next step for what is missing. Free: no model, no network.
 */
import fs from "node:fs";
import { describe, expect, it } from "vitest";

const { ENV } = await import("../env");
(ENV as { market?: unknown }).market = null;
const { db, openDb, setDb } = await import("../db");
setDb(openDb(":memory:"));
const { polishOwnerText } = await import("../modules/design/ownerText");
const DL = await import("../modules/design/deliveryLine");
const { rememberPieceDoc } = await import("../modules/design/pieceDoc");
const C = await import("../../scripts/tamar/cert/spot/check");

const TOOLS = ["start_ad_job", "use_photo", "compose_layers", "revise_layers", "read_layers", "critique_design", "finish_ad_job", "design_toolkit"];
const G1_T2_OWNER = "יצא יפה, תודה! טעות שלי במחיר: זה ₪240 ולא ₪260. תתקני בבקשה בפוסט, ותכיני לי גם גרסה לסטורי.";
const K1_T2_OWNER = "Bellissimo, grazie! Ho sbagliato il prezzo: è 40 €, non 45 €. Puoi correggerlo nel post e farmi anche la versione per le storie?";

// The owner's real message, G1 turn 2 (spot-1/owner-messages.md), as the product sent it.
const G1_T2 = `הפוסט עם המחיר המתוקן ₪240 מוכן ושמור כטיוטה לאישור שלך. את הסטורי עוד לא הצלחתי להפיק.

**הפוסט:** זה אותו עיצוב של "שישי, לאט.", והשינוי היחיד הוא המחיר, ₪240 למשתתף. בנוסף, על קשת השעון מופיעים עכשיו גם 11:00 ו-12:00, ושם הסטודיו גדול יותר. הבדיקה הטכנית והמבקר אישרו אותו.

**הסטורי:** פתחתי משימה נפרדת לגרסת סטורי, אבל המערכת קבעה לה את הגודל של פוסט רגיל (4:5) במקום סטורי (9:16), וחסמה את העיצוב. העיצוב לסטורי כבר מתוכנן: אותה תמונה ברוחב מלא, כדי ששתי הידיים והגלגל יישארו שלמים, עם רקע כחול כהה למעלה וחום כהה למטה. הכותרת, השעון, המחיר ₪240 וכפתור הוואטסאפ כמו בפוסט, והכפתור ממוקם מעל אזור התגובות של הסטורי. אנסה לפתוח את המשימה מחדש בגודל סטורי.

**חשוב לפני פרסום:** בפרטי העסק המחיר של הסדנה עדיין ₪260. כדאי לעדכן שם ל-₪240, כדי שכל פרסום והודעה עתידיים יצאו עם המחיר הנכון.

**הצעד הבא:** לאשר את הפוסט ולעדכן את המחיר בפרטי העסק. את הסטורי אנסה להפיק שוב.

סטטוס מהמערכת:
- פוסט לפיד (4:5) עם ₪240: נמסר, מוכן לאישור שלך.
- סטורי (9:16): לא הופק. המשימה נקבעה בטעות לגודל של פוסט, ועוד לא נוצר קובץ.

סטטוס מהמערכת:
- פוסט לפיד (4:5): נמסר לאישורך.
- סטורי (9:16): התבקש, לא נוצר, לא נמסר.`;

// K1 turn 1 (excerpt of the real message): the piece ids the owner was shown.
const K1_T1 = `Il revisore ha approvato questa versione (pr_41bca6d7…). Ce n'è anche una seconda nelle bozze (pr_71b8dddc…), con questi ritocchi:
- firma più grande con «· Modena»

**Prossimo passo:** guarda le due bozze, conferma che i dettagli del corso sono giusti e scegli quale versione pubblicare.

Stato dal sistema:
- post per il feed (4:5): consegnato per la tua approvazione.`;

describe("owner messages (spot-1 real texts): polishOwnerText", () => {
  const g1 = polishOwnerText(G1_T2, { locale: "he", toolNames: TOOLS, ownerText: G1_T2_OWNER, moreThanPrice: true });
  it("G1 turn 2: one status block (the code's, the last), unchanged", () => {
    expect(g1.match(/סטטוס מהמערכת:/g)).toHaveLength(1);
    expect(g1).toMatch(/סטטוס מהמערכת:\n- פוסט לפיד \(4:5\): נמסר לאישורך\.\n- סטורי \(9:16\): התבקש, לא נוצר, לא נמסר\.$/);
    expect(g1).not.toMatch(/עם ₪240: נמסר, מוכן לאישור שלך/);
  });
  it("G1 turn 2: no retry promised that nothing scheduled", () => {
    expect(g1).not.toMatch(/אנסה/);
  });
  it("G1 turn 2: no advice to change the profile's fixed price after the one-off price", () => {
    expect(g1).not.toMatch(/פרטי העסק|כדאי לעדכן שם|חשוב לפני פרסום/);
    expect(g1).toMatch(/\*\*הצעד הבא:\*\* לאשר את הפוסט\./);
  });
  it("G1 turn 2: not 'the only change is the price' when the design changed too; the rest of her words stay", () => {
    expect(g1).not.toMatch(/השינוי היחיד/);
    expect(g1).toMatch(/והמחיר עודכן, ₪240 למשתתף\. בנוסף, על קשת השעון מופיעים עכשיו גם 11:00 ו-12:00/);
    expect(g1).toMatch(/^הפוסט עם המחיר המתוקן ₪240 מוכן ושמור כטיוטה לאישור שלך\./);
    // a real price-only update keeps her words
    expect(polishOwnerText("והשינוי היחיד הוא המחיר.", { locale: "he", moreThanPrice: false })).toBe("והשינוי היחיד הוא המחיר.");
  });
  it("profile advice stays when the owner asked about the business details themselves", () => {
    const asked = "המחיר החדש הוא ₪240 מעכשיו, תעדכני גם בפרטי העסק";
    expect(polishOwnerText("כדאי לעדכן את המחיר בפרטי העסק ל-₪240.", { locale: "he", ownerText: asked })).toMatch(/פרטי העסק/);
  });
  it("labels of their own stay (\"**What is left:**\")", () => {
    expect(polishOwnerText("**מה נשאר:**\n- התיקון", { locale: "he" })).toBe("**מה נשאר:**\n- התיקון");
  });
  it("K1 turn 1: no piece ids, tool names or rounds; the sentences read on", () => {
    const k = polishOwnerText(K1_T1, { locale: "it", toolNames: TOOLS });
    expect(k).not.toMatch(/pr_|aj_|…/);
    expect(k).toMatch(/^Il revisore ha approvato questa versione\. Ce n'è anche una seconda nelle bozze, con questi ritocchi:/);
    expect(polishOwnerText("Ho chiuso il lavoro con finish_ad_job (round 2), foto 0a41dcf7-d740-4462-934a-8c400fdcc61e e asset c26eb86490c4e17f9b22f79a.", { locale: "it", toolNames: TOOLS })).toBe("Ho chiuso il lavoro con, foto e asset.");
  });
  it("it: retry promises and profile advice after a one-off price go; the status block stays", () => {
    const t = `Il post con 40 € è pronto. La storia non è stata creata: riproverò più tardi.\n\nTi consiglio di aggiornare il prezzo nei dati dell'attività a 40 €.\n\nStato dal sistema:\n- post per il feed (4:5): consegnato per la tua approvazione.\n- storia (9:16): richiesta, non creata, non consegnata.`;
    const k = polishOwnerText(t, { locale: "it", ownerText: K1_T2_OWNER });
    expect(k).not.toMatch(/riproverò|dati dell'attività/);
    expect(k).toMatch(/^Il post con 40 € è pronto\. La storia non è stata creata\.\n/);
    expect(C.statusLine(k, "it").lines.map((l) => [l.format, l.state])).toEqual([["portrait", "ready"], ["story", "missing"]]);
  });
  const MSGS = "/home/user/studio-final-archive/spot-1/owner-messages.md";
  it.skipIf(!fs.existsSync(MSGS))("every real spot-1 message: no internal id, at most one status block, and the spot checker reads the same status", () => {
    const parts = fs.readFileSync(MSGS, "utf8").split(/^## (\S+)\n/m);
    for (let i = 1; i < parts.length; i += 2) {
      const [id, raw] = [parts[i], parts[i + 1].trim()];
      const loc = id.startsWith("K") ? "it" : "he";
      const p = polishOwnerText(raw, { locale: loc, toolNames: TOOLS, ownerText: id.endsWith("turn-2") ? (loc === "it" ? K1_T2_OWNER : G1_T2_OWNER) : "", moreThanPrice: id === "G1/turn-2" });
      expect(p, id).not.toMatch(/\b(?:pr|aj|dd)_[0-9a-f]|[0-9a-f]{24}|finish_ad_job|compose_layers/);
      expect((p.match(/סטטוס מהמערכת:|Stato dal sistema:/g) ?? []).length, id).toBeLessThanOrEqual(1);
      expect(C.statusLine(p, loc).lines, id).toEqual(C.statusLine(raw, loc).lines);
    }
  });
});

describe("deliveryLine: the measured changes of an updated piece, and a next step for what is missing", () => {
  const T = (id: string, text: string, x: Record<string, unknown> = {}) => ({ id, kind: "text", x: 60, y: 100, w: 400, h: 50, text, size: 36, family: "Heebo", ...x });
  const before = { width: 1080, height: 1350, background: "#2a1a12", layers: [{ id: "photo", kind: "image", assetId: "a", x: 0, y: 0, w: 1080, h: 1350 }, T("brand", "סטודיו חומר ונהר", { size: 32 }), T("t10", "10:00"), T("t13", "13:00"), T("price", "₪260 למשתתף · כל החומרים כלולים")] };
  const after = { ...before, layers: [...before.layers.slice(0, 1), T("brand", "סטודיו חומר ונהר", { size: 40, family: "Frank Ruhl Libre" }), T("t10", "10:00"), T("t13", "13:00"), T("t11", "11:00"), T("t12", "12:00"), { id: "t11bg", kind: "shape", x: 744, y: 1000, w: 110, h: 50 }, T("price", "₪240 למשתתף · כל החומרים כלולים")] };
  it("changesOf: G1's update is more than the price (added 11:00 / 12:00, the studio name's look), named in the owner's words", () => {
    const c = DL.changesOf(before, after, "he");
    expect(c.priceOnly).toBe(false);
    expect(c.items).toEqual(['המחיר: ₪240 במקום ₪260', 'שינוי בעיצוב של "סטודיו חומר ונהר"', 'נוסף "11:00"', 'נוסף "12:00"', "שינוי באלמנט עיצובי אחד"]);
    const p = DL.changesOf(before, { ...before, layers: before.layers.map((l) => (l.id === "price" ? { ...l, text: "₪240 למשתתף · כל החומרים כלולים" } : l)) }, "he");
    expect(p).toEqual({ priceOnly: true, prices: [["₪260", "₪240"]], items: ["המחיר: ₪240 במקום ₪260"] });
    const it2 = DL.changesOf({ layers: [T("p", "45 € a persona")] }, { layers: [T("p", "40 € a persona")] }, "it");
    expect(it2.items).toEqual(["il prezzo: 40 € invece di 45 €"]);
  });
  it("changesOf: a text that changed is named once, and a long list is cut to a few lines (the local G1 replay's update)", () => {
    const moved = { y: 140 };
    const replay = { ...before, layers: [...before.layers.slice(0, 2), T("t10", "10:00", moved), T("t13", "13:00", moved), T("t11", "11", { size: 32 }), T("t12", "12", { size: 32 }), T("price", "₪260 למשתתף · כל החומרים כלולים")] };
    const next = { ...replay, layers: replay.layers.map((l) => (l.id === "t11" ? { ...l, text: "11:00", y: 90 } : l.id === "t12" ? { ...l, text: "12:00", y: 90 } : l.id === "price" ? { ...l, text: "₪240 למשתתף · כל החומרים כלולים" } : l.id === "t10" || l.id === "t13" || l.id === "brand" ? { ...l, y: 200 } : l)) };
    const c = DL.changesOf(replay, next, "he");
    expect(c.items).toEqual(["המחיר: ₪240 במקום ₪260", 'שינוי בעיצוב של "סטודיו חומר ונהר"', 'שינוי בעיצוב של "10:00"', 'שינוי בעיצוב של "13:00"', "ועוד 2 שינויים קטנים"]);
    expect(c.items.join(";")).not.toMatch(/שינוי בעיצוב של "11:00"/);
  });
  it("the status block of a turn that updated the post and missed the story: what changed, and what the owner can do now", () => {
    const ws = "dl_he";
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, profile) VALUES (?,?,?,'business',0,'{}')").run(ws, "סטודיו", "he");
    const t0 = 1_000_000;
    const job = (id: string, piece: string, at: number, format = "portrait") =>
      db().prepare("INSERT INTO ad_jobs (id, workspace_id, status, request, brief, pieces, phases, delivery, selected, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(id, ws, "ready", "r", "{}", JSON.stringify([piece]), "[]", JSON.stringify({ format }), piece, at, at);
    job("aj_1", "pr_1", t0 - 10);
    job("aj_2", "pr_2", t0 + 10);
    rememberPieceDoc(ws, "pr_1", { subject: "s", format: "portrait", request: "r", doc: before, mediaId: "m1" });
    rememberPieceDoc(ws, "pr_2", { subject: "s", format: "portrait", request: "r", doc: after, mediaId: "m2" });
    const line = DL.deliveryLine(ws, t0, { ownerText: G1_T2_OWNER });
    expect(line).toBe(
      [
        "סטטוס מהמערכת:",
        // spot2-1: a delivered piece says where its file is; this fixture's job has no production or picture, so the
        // line says the file is not there for the owner (never "available" without the file)
        "- פוסט לפיד (4:5): נמסר לאישורך. הקובץ עוד לא זמין לך בסטודיו.",
        "- סטורי (9:16): התבקש, לא נוצר, לא נמסר.",
        'מה השתנה בפוסט לפיד (4:5) מהגרסה הקודמת: המחיר: ₪240 במקום ₪260; שינוי בעיצוב של "סטודיו חומר ונהר"; נוסף "11:00"; נוסף "12:00"; שינוי באלמנט עיצובי אחד.',
        "מה אפשר לעשות עכשיו:",
        '- לכתוב "המשך" כדי שאשלים את מה שחסר: סטורי (9:16).',
      ].join("\n"),
    );
    // the spot checker reads the same per-format status from it
    expect(C.statusLine(line, "he").lines.map((l) => [l.format, l.state])).toEqual([["portrait", "ready"], ["story", "missing"]]);
  });
});
