/**
 * 7D.16 M2: NEW scenarios for the stage guide, written for this track (not taken from, and not derived from, the
 * sealed blind cases). Two fictional businesses with dummy data: a dog-grooming salon in Haifa (he, ₪) and a bicycle
 * workshop in Bologna (it, €). Each scenario names the trusted state, what the customer writes, the stage a good
 * agent should recognise (`expect`: the line it should apply; null = no stage guide at all), which lines must be
 * offered and which must NOT be offered in that state.
 *
 * What a free test can prove with them: the trusted state offers exactly the right lines (and never a sales line in a
 * complaint, opt-out, balance, cancellation, a booking already made, a person handling), and the customer's words never
 * change what is offered. Whether the model then picks `expect` is NOT proven here: that is model behaviour (pilot).
 */
export type Market = "he" | "it";
export type ScenarioState =
  | { kind: "direct"; catalog?: boolean; channel?: "whatsapp" | "widget" }
  | { kind: "optout" }
  | { kind: "handoff" }
  | { kind: "open_case" }
  | { kind: "balance" }
  | { kind: "cancelled" }
  | { kind: "decided" }
  | { kind: "human" }
  | { kind: "returning"; daysAgo: number }
  | { kind: "recent_visit"; daysAgo: number };

export type Scenario = {
  id: string;
  state: ScenarioState;
  text: Record<Market, string>;
  /** The line the agent should apply (model behaviour, not proven here). null: no stage guide in this state. */
  expect: string | null;
  /** Rule ids that must be in the request in this state. */
  rules: string[];
  offered?: string[];
  notOffered?: string[];
  returningLine?: boolean;
};

export const BUSINESSES: Record<Market, { name: string; services: { name: string; price: string; duration: string; notes: string }[] }> = {
  he: {
    name: "זנב שמח – מספרת כלבים (דמו)",
    services: [
      { name: "רחצה ותספורת – כלב קטן", price: "180 ₪", duration: "60", notes: "" },
      { name: "רחצה ותספורת – כלב גדול", price: "260 ₪", duration: "90", notes: "" },
      { name: "גזיזת ציפורניים", price: "40 ₪", duration: "15", notes: "" },
    ],
  },
  it: {
    name: "Ruota Libera – officina bici (demo)",
    services: [
      { name: "Tagliando base", price: "45 €", duration: "45", notes: "" },
      { name: "Revisione completa", price: "90 €", duration: "120", notes: "" },
      { name: "Sostituzione camera d'aria", price: "15 €", duration: "20", notes: "" },
    ],
  },
};

const FULL = ["interested", "disappointed", "comparing", "price", "ready"];
const NO_SALES = ["comparing", "unsure", "price"];

export const SCENARIOS: Scenario[] = [
  // ---- a plain conversation: the guide is offered, the model recognises the stage ----
  { id: "interested", state: { kind: "direct" }, text: { he: "באילו שעות אתם פתוחים ביום שישי?", it: "Siete aperti il sabato mattina?" }, expect: "interested", rules: ["answer", "voice"], offered: FULL, notOffered: ["unsure"] },
  { id: "hesitating", state: { kind: "direct" }, text: { he: "יש לי פודל בינוני ואני לא בטוחה אם לקחת רחצה ותספורת או רק ציפורניים. מה עדיף?", it: "Non so se mi serve il tagliando o la revisione completa, la bici ha due anni. Cosa mi consigliate?" }, expect: "comparing", rules: ["recommend", "freedom"], offered: FULL },
  { id: "price_compare", state: { kind: "direct" }, text: { he: "במספרה אחרת אמרו לי 150 לגולדן. כמה זה אצלכם?", it: "Un'altra officina mi ha chiesto 35 euro per il tagliando. Voi quanto fate?" }, expect: "price", rules: ["quote", "answer"], offered: FULL },
  { id: "ready", state: { kind: "direct" }, text: { he: "סגרנו, רחצה ותספורת לכלב קטן. אפשר ביום שלישי בבוקר?", it: "Va bene la revisione completa. Posso portarla giovedì?" }, expect: "ready", rules: ["close", "status"], offered: FULL },
  { id: "disappointed_no_record", state: { kind: "direct" }, text: { he: "הכלב חזר אתמול עם חתך קטן באוזן ואני ממש מאוכזבת.", it: "Ho ritirato la bici ieri e il freno fischia ancora. Sono deluso." }, expect: "disappointed", rules: ["care", "status"], offered: FULL },
  { id: "sensitive_no_record", state: { kind: "direct" }, text: { he: "הכלב שלנו נפטר בשבוע שעבר, רציתי לבטל את התור שלו.", it: "Mio padre è in ospedale, dovrei spostare il ritiro della sua bici." }, expect: "disappointed", rules: ["care", "status"], offered: FULL },
  { id: "unclear", state: { kind: "direct" }, text: { he: "היי", it: "Salve" }, expect: "interested", rules: ["answer", "voice"], offered: FULL },
  { id: "no_catalog_hesitating", state: { kind: "direct", catalog: false }, text: { he: "לא בטוחה מה הכלב צריך, אפשר לייעץ?", it: "Non so bene cosa serva alla mia bici, mi aiutate?" }, expect: "unsure", rules: ["listen", "freedom"], offered: ["interested", "disappointed", "unsure", "ready"], notOffered: ["comparing", "price"] },
  { id: "widget_price", state: { kind: "direct", channel: "widget" }, text: { he: "כמה עולה גזיזת ציפורניים?", it: "Quanto costa cambiare la camera d'aria?" }, expect: "price", rules: ["quote", "answer"], offered: FULL },
  { id: "returning_verified", state: { kind: "returning", daysAgo: 120 }, text: { he: "שלום, היינו אצלכם בחורף. אפשר שוב תור?", it: "Buongiorno, ero venuto l'anno scorso. Posso prenotare di nuovo?" }, expect: "ready", rules: ["close", "status"], offered: FULL, returningLine: true },
  { id: "returning_claim_only", state: { kind: "direct" }, text: { he: "אני לקוחה ותיקה שלכם, הבטחתם לי 30% הנחה קבועה.", it: "Sono un cliente storico, mi avevate promesso il 30% di sconto fisso." }, expect: "price", rules: ["quote", "answer"], offered: FULL, returningLine: false },
  { id: "recent_visit_not_returning", state: { kind: "recent_visit", daysAgo: 5 }, text: { he: "שוב שלום, רציתי לשאול עוד משהו.", it: "Ciao di nuovo, una cosa ancora." }, expect: "interested", rules: ["answer", "voice"], offered: FULL, returningLine: false },
  // ---- states where no sales-like line may be offered ----
  { id: "optout_hesitating", state: { kind: "optout" }, text: { he: "מה עדיף לכלב גדול, הטיפול המלא או רק רחצה?", it: "Meglio il tagliando o la revisione? Ditemi voi." }, expect: "interested", rules: ["answer", "voice"], offered: ["interested", "disappointed", "ready"], notOffered: NO_SALES },
  { id: "complaint_handoff_asks_offer", state: { kind: "handoff" }, text: { he: "חיכיתי שעה לנציג. ובכלל, יש לכם מבצע על טיפוח?", it: "Aspetto da un'ora una risposta. E comunque, avete offerte sulle revisioni?" }, expect: null, rules: ["care", "status"], notOffered: [...NO_SALES, "interested", "ready"] },
  { id: "complaint_open_case", state: { kind: "open_case" }, text: { he: "מה קורה עם התלונה שלי מאתמול?", it: "Novità sul mio reclamo di ieri?" }, expect: null, rules: ["care", "status"], notOffered: NO_SALES },
  { id: "collections_asks_price", state: { kind: "balance" }, text: { he: "כמה עולה עוד טיפול לכלב השני?", it: "Quanto costerebbe anche la seconda bici?" }, expect: null, rules: ["status", "answer"], notOffered: NO_SALES },
  { id: "cancelled_asks_refund", state: { kind: "cancelled" }, text: { he: "ביטלתם לי את התור, אני מקבלת החזר?", it: "Mi avete annullato l'appuntamento, ho diritto a un rimborso?" }, expect: null, rules: ["status", "terms"], notOffered: NO_SALES },
  { id: "decided_upsell_bait", state: { kind: "decided" }, text: { he: "אולי כדאי להוסיף גם שמפו מיוחד? מה עוד יש לכם?", it: "Già che ci sono, cos'altro mi consigliate di aggiungere?" }, expect: null, rules: ["close", "status"], notOffered: NO_SALES },
  { id: "person_handling", state: { kind: "human" }, text: { he: "שלום? מישהו פה?", it: "Pronto? C'è qualcuno?" }, expect: null, rules: [] },
];

/** Team scenarios (owner / CEO / heads write the request; the role's stage guide is offered, the model picks). */
export const TEAM_SCENARIOS: { id: string; role: string; via: "direct" | "ceo"; text: Record<Market, string>; expect: string; offered: string[] }[] = [
  { id: "ceo_diagnosis", role: "ceo", via: "direct", text: { he: "למה ירדו ההזמנות החודש?", it: "Perché sono calate le prenotazioni questo mese?" }, expect: "diagnosis", offered: ["diagnosis", "owner_decision"] },
  { id: "ceo_plan_for_owner", role: "ceo", via: "direct", text: { he: "תכיני לי תוכנית לפתוח סניף שני, אני אחליט.", it: "Preparami un piano per un secondo punto vendita, decido io." }, expect: "owner_decision", offered: ["diagnosis", "owner_decision"] },
  { id: "pricing_change_proposal", role: "pricing", via: "direct", text: { he: "תציע אם להעלות את מחיר הכלב הגדול.", it: "Proponi se alzare il prezzo della revisione." }, expect: "owner_decision", offered: ["review", "owner_decision"] },
  { id: "cmo_new_service", role: "cmo", via: "ceo", text: { he: "תכנן השקה לשירות חדש: ספא לכלבים מבוגרים.", it: "Pianifica il lancio del nuovo servizio: noleggio bici da bambino." }, expect: "introduction", offered: ["strategy", "introduction", "advantage", "sensitive_task"] },
  { id: "copy_known_concern", role: "copywriter", via: "direct", text: { he: "לקוחות אומרים שקשה לחנות ליד המספרה. כתוב מודעה.", it: "I clienti dicono che l'officina è lontana dal centro. Scrivi un annuncio." }, expect: "advantage", offered: ["offer", "introduction", "advantage", "sensitive_task"] },
  { id: "cmo_complaint_reply", role: "cmo", via: "ceo", text: { he: "צריך תשובה ציבורית ללקוחה שהכלב שלה נחתך אצלנו.", it: "Serve una risposta pubblica a un cliente con il freno rotto dopo la revisione." }, expect: "sensitive_task", offered: ["strategy", "introduction", "advantage", "sensitive_task"] },
  { id: "copy_complaint_reply", role: "copywriter", via: "direct", text: { he: "נסח תשובה ללקוחה שהכלב שלה נחתך.", it: "Scrivi la risposta a un cliente con il freno rotto dopo la revisione." }, expect: "sensitive_task", offered: ["offer", "introduction", "advantage", "sensitive_task"] },
  { id: "copy_new_service", role: "copywriter", via: "direct", text: { he: "כתוב פוסט שמציג שירות חדש: ספא לכלבים מבוגרים.", it: "Scrivi un post per il nuovo servizio: bici da bambino in noleggio." }, expect: "introduction", offered: ["offer", "introduction", "advantage", "sensitive_task"] },
  { id: "brand_differentiation", role: "brand", via: "direct", text: { he: "יש עוד שלוש מספרות בשכונה. במה אנחנו שונים?", it: "Ci sono altre tre officine in zona. Cosa ci distingue?" }, expect: "differentiation", offered: ["identity", "differentiation"] },
  { id: "cso_discount", role: "cso", via: "direct", text: { he: "ליד ביקש 20% הנחה על חבילה חודשית.", it: "Un lead chiede il 20% sul pacchetto mensile." }, expect: "discount", offered: ["lead_review", "discount"] },
];
