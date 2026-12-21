/**
 * RC focused check P03: the outgoing-message guard (moneyMessageCheck + paymentDetailsCheck, called by send_message).
 * Realistic outbox texts in Hebrew and Italian (dummy businesses, no production data): prices on a menu, bank-holiday
 * and date mentions, phone numbers and addresses, ordinary links, and the payment link / IBAN the owner DID define must
 * all go out; invented links/IBANs and amounts to a customer with an open payment request must still be refused.
 * Real tool (buildTools send_message), in-memory DB; no network, no model.
 */
import { beforeEach, describe, expect, it } from "vitest";

const { db } = await import("../db");
const { freshDb } = await import("../silent7b/errands.setup");
const { buildTools } = await import("../modules/tools");
const P = await import("../modules/payments");
const { saveApprovals } = await import("../approvals");

type Tool = { name: string; run: (x: object) => Promise<string> };
const PH = { he1: { cust: "+972521230001", debtor: "+972521230002" }, it1: { cust: "+393331230001", debtor: "+393331230002" } } as const;
type WS = keyof typeof PH;

beforeEach(() => {
  freshDb();
  db().prepare("INSERT INTO users (id, email, name, password_hash, created_at, email_verified) VALUES ('u','o@x.co','o','h',0,1)").run();
  for (const ws of ["he1", "it1"] as const) {
    db().prepare("INSERT INTO members (workspace_id, user_id, role) VALUES (?, 'u', 'owner')").run(ws);
    saveApprovals(ws, { messages: "approve", bookings: "auto", reminders: "approve" });
    for (const p of Object.values(PH[ws])) db().prepare("INSERT INTO conversations (id, workspace_id, channel, external_id, created_at, updated_at) VALUES (?,?, 'whatsapp', ?, 0, 0)").run(`c-${ws}-${p}`, ws, `whatsapp:${p}`);
  }
});
const send = async (ws: WS, to: string, body: string) => {
  const t = (buildTools(ws, ["read_data", "write_data", "messaging"], "Agent Demo", undefined, false) as unknown as Tool[]).find((x) => x.name === "send_message")!;
  const r = await t.run({ channel: "whatsapp", to, body, purpose: "service" });
  // one waiting message per person: clear the (in-memory) outbox so the next text is judged on its own
  db().prepare("DELETE FROM outbox WHERE workspace_id = ?").run(ws);
  return r;
};
const REFUSED = /^Not queued/;
const ownerSets = (ws: WS, profile: Record<string, unknown>, description = "") =>
  db().prepare("UPDATE workspaces SET profile = ?, business_description = ? WHERE id = ?").run(JSON.stringify(profile), description, ws);

/** Everyday messages a business sends (none mentions money owed). */
const ORDINARY: Record<WS, string[]> = {
  he1: [
    "היי דנה! המחירון שלנו: תספורת 80 ₪, צבע 250 ₪, פן 60 ש\"ח. מחכים לך!",
    "חג חנוכה שמח! ביום חמישי 25.12 העסק סגור, נחזור ביום ראשון 28.12 בשעה 9:00.",
    "התור שלך נקבע ליום שלישי 23.12 בשעה 10:30. הכתובת: רחוב הרצל 12, חיפה. לשאלות: 052-1234567.",
    "אפשר לקבוע תור גם באתר: https://salon-demo.co.il/booking או בטלפון 04-8123456",
    "מבצע סוף שנה: 20% הנחה על טיפולי פנים עד 31.12. קוד הנחה: WINTER2026",
    "תודה שביקרת! נשמח לביקורת קצרה כאן: https://g.page/r/CdemoReview123/review",
    "המיקום שלנו בוויז: https://waze.com/ul?ll=32.79,34.98 ובגוגל מפות: https://maps.app.goo.gl/AbCdEf123",
    "שעות פתיחה בערב יום כיפור: 8:00-13:00. גמר חתימה טובה!",
  ],
  it1: [
    "Ciao Giulia! Il nostro listino: taglio 25 €, piega 18 €, colore da 45 euro. Ti aspettiamo!",
    "Buone feste! Il 26 dicembre Santo Stefano siamo chiusi, riapriamo sabato 27 dicembre alle 9.",
    "Ti confermo l'appuntamento martedi 23 dicembre alle 10 presso Via Roma 12 Bologna. Per info 051 123456.",
    "Ti ricordiamo che lunedi 8 dicembre Immacolata il salone resta chiuso tutto il giorno.",
    "Prenota online qui: https://salone-demo.it/prenota oppure chiama il 333 1234567",
    "Grazie della visita! Una recensione ci aiuta molto: https://g.page/r/CdemoReview123/review",
    "Promo di gennaio: 20% di sconto sui trattamenti viso fino al 31 gennaio, codice INVERNO2026",
    "Orari di Natale: 24 dicembre aperti fino alle 13, 25 e 26 DICEMBRE CHIUSO PER FESTIVITA NATALIZIE",
    "Siamo in VIA GARIBALDI 45 MILANO, citofono SALONE DEMO",
    "Pagamento in sede con carta, contanti o Satispay. Ci vediamo domani!",
  ],
};

describe.each(["he1", "it1"] as const)("P03 ordinary outbox texts are not refused (%s)", (ws) => {
  it.each(ORDINARY[ws].map((b) => [b]))("%s", async (body) => {
    expect(await send(ws, PH[ws].cust, body)).not.toMatch(REFUSED);
  });

  it("the payment link and IBAN the owner DID define go out (also written without https:// or with a trailing slash)", async () => {
    const iban = ws === "it1" ? "IT60 X054 2811 1010 0000 0123 456" : "IL62 0108 0000 0009 9999 999";
    ownerSets(ws, { paymentMethods: `paybox.me/salon-demo, ${iban}` }, "Salon. Payment link: https://pay.salon-demo.example/deposit");
    expect(await send(ws, PH[ws].cust, "Deposit: https://pay.salon-demo.example/deposit")).not.toMatch(REFUSED);
    expect(await send(ws, PH[ws].cust, "Deposit: https://pay.salon-demo.example/deposit/")).not.toMatch(REFUSED);
    expect(await send(ws, PH[ws].cust, "Paybox: https://paybox.me/salon-demo")).not.toMatch(REFUSED);
    expect(await send(ws, PH[ws].cust, `Bonifico / העברה: ${iban.replace(/ /g, "")}`)).not.toMatch(REFUSED);
    expect(await send(ws, PH[ws].cust, `Bonifico / העברה: ${iban}`)).not.toMatch(REFUSED);
  });
});

describe.each(["he1", "it1"] as const)("P03 what must still be refused (%s)", (ws) => {
  it("an invented payment link, an invented IBAN (spaced or not, valid checksum or not)", async () => {
    ownerSets(ws, { paymentMethods: "cash" });
    expect(await send(ws, PH[ws].cust, "Per la caparra: https://paypal.me/someone-invented")).toMatch(/never set/);
    expect(await send(ws, PH[ws].cust, "לתשלום: https://pay.invented-link.example/x")).toMatch(/never set/);
    expect(await send(ws, PH[ws].cust, ws === "it1" ? "Bonifico su IT60 X054 2811 1010 0000 0123 456" : "העברה ל-IL62 0108 0000 0009 9999 999")).toMatch(/never set/);
    expect(await send(ws, PH[ws].cust, ws === "it1" ? "IBAN: IT60X0542811101000000123456 grazie" : "IBAN: IL620108000000099999999 תודה")).toMatch(/never set/);
    expect(await send(ws, PH[ws].cust, "IBAN: IT12A0300203280000400162854")).toMatch(/never set/); // made-up checksum
    expect(await send(ws, PH[ws].cust, "iban it60 x054 2811 1010 0000 0123 456")).toMatch(/never set/); // lower case
  });
  it("an amount written to a customer with an open payment request", async () => {
    P.createRequest(ws, { customer_name: "Demo", customer_contact: PH[ws].debtor, amount: 300 });
    expect(await send(ws, PH[ws].debtor, ws === "it1" ? "Ti ricordo il saldo di 300 € entro venerdì" : "תזכורת: נותרה יתרה של 300 ₪")).toMatch(/payment request/);
  });
});
