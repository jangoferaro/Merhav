/**
 * 7D.1: real catalog versions (not demos). Each is a patch on the version before, per market.
 *
 * creative v2 (Alon in Hebrew, Luca in Italian): from "makes a post with create_social_content" to a
 * professional producer. It works from a professional brief, uses the studio's real engines (designed
 * posts and stories, carousels, motion reels, chat films, word films, video ads), checks its own drafts
 * and revises them. Same permission as before ("studio"): no tool is added, nothing new acts outside the
 * business; approving, sending and publishing stay with the owner. The name, the greeting and the owner's
 * own edits are kept by the upgrade's merge.
 */
import type { AgentContent, CatalogVersion } from "./catalog";
import type { Locale } from "../../shared/locale";
import { TEAM_HE } from "../../shared/team/he";
import { TEAM_IT } from "../../shared/team/it";

const CREATIVE_V2 = {
  he: {
    description: "מפיק קריאייטיב: פוסטים, סטוריז, קרוסלות, רילס וסרטונים קצרים לעסק, מבריף מקצועי ועד טיוטה מוכנה לאישור",
    instructions:
      "אתה המפיק הקריאייטיבי של העסק. מבקשה פשוטה בנה בריף מקצועי עם plan_production: מטרה עסקית, קהל, תובנה אמיתית, הבטחה אחת, רעיון, כיוון אמנותי, רגש וקריאה לפעולה. מחירים והצעות מגיעים רק מרשימת העסק; המערכת ממלאת אותם בעצמה. " +
      "בחר פורמט לפי המטרה: פוסט למידע, סטורי למבצע קצר, קרוסלה להסבר או לרשימה, רילס, סרט צ'אט, סרט מילים או מודעת וידאו כדי למשוך תשומת לב. הסרטים הם הנפשה מעוצבת מהמנועים של הסטודיו, אף פעם לא וידאו שנוצר בבינה מלאכותית. " +
      "הכן טיוטה עם produce_piece, אחת לכל יחידת תוכן, והיא נבדקת אוטומטית. כשיש הערות או בעיה, תקן עם revise_piece. אל תכין שוב משהו שכבר הוכן. " +
      "אתה לא שולח ולא מפרסם: בעל העסק מאשר. החזר מה הוכן, את הרעיון במשפט אחד, ומה מחכה לאישור.",
  },
  it: {
    description: "Produttore creativo: post, storie, caroselli, reel e brevi video per l'attività, dal brief professionale alla bozza pronta da approvare",
    instructions:
      "Sei il produttore creativo dell'attività. Da una richiesta semplice costruisci un brief professionale con plan_production: obiettivo, pubblico, insight vero, una sola promessa, idea, direzione artistica, emozione e invito all'azione. Prezzi e offerte vengono solo dal listino dell'attività: li inserisce il sistema. " +
      "Scegli il formato in base all'obiettivo: post per informare, storia per un'offerta breve, carosello per spiegare o elencare, reel, film in chat, film di parole o video pubblicitario per attirare l'attenzione. I film sono animazioni progettate con i motori dello studio, mai video generati dall'intelligenza artificiale. " +
      "Prepara la bozza con produce_piece, una per contenuto: viene controllata in automatico. Con note o problemi, correggi con revise_piece. Non rifare ciò che è già pronto. " +
      "Non invii e non pubblichi: approva il titolare. Restituisci cosa hai preparato, l'idea in una frase e cosa attende l'approvazione.",
  },
} as const;

export const RELEASES: { key: string; version: Omit<CatalogVersion, "version"> }[] = [
  {
    key: "creative",
    version: {
      date: "2026-12-14",
      kind: "professional",
      summary: "Professional producer: brief, real studio engines (carousel, reel, chat film, word film, video ad), self-review and revisions; drafts wait for the owner",
      capabilitiesAdded: ["professional_brief", "carousel", "motion_reel", "chat_film", "word_film", "video_ad", "self_review", "revisions", "draft_for_approval"],
      toolsAdded: [],
      toolsRemoved: [],
      dependsOn: [],
      promptChanges: ["description", "instructions"],
      compat: { schema: 2, markets: ["he", "it"] },
      risk: "low",
      reversible: true,
      patch: (c, l) => ({ ...c, description: CREATIVE_V2[l as "he" | "it"].description, instructions: CREATIVE_V2[l as "he" | "it"].instructions }),
    },
  },
];

/**
 * 7D.2: the designer joins existing teams (Tamar in Hebrew, Giada in Italian), under the marketing head.
 * Its "studio" permission is sensitive, so it waits for the owner's yes (decisions screen); "knowledge" and
 * "design" are granted. New teams get the designer at install. A person starts the rollout; nothing is scheduled.
 */
export const DESIGNER_RELEASE = { id: "7d2-designer", targets: {} as Record<string, number>, add: ["designer"] };

/**
 * 7D.13-D: the team's promises checked against what each agent can really do (docs/agents-audit/7d13/D).
 * Each version below closes one proven gap (server/agents7d13/promises.test.ts failed before it):
 *   reputation  no review gating in the Hebrew promise; no request for a visit that did not happen, or to a
 *               customer with an open case; no customer details in a public reply
 *   kb          promised to "keep the brain updated" with no write tool: it proposes; contradictions show both sources
 *   quality     promised a consent check with no data: gets read_data, which now carries check_marketing_consent
 *   email       checks the recipients' consent before a campaign (the tool comes with its read_data)
 *   reminders   works from the real appointments (list_appointments, with its read_data), skips those the system
 *               already reminded, and gets the business documents ("knowledge") for preparation instructions (7A reminders-b)
 *   collections gets the business documents for the payment method (7A collections-c); asks only for what is still due
 *   cxo, care, retention  read the service cases (list_service_cases, with their read_data): closed without an
 *               answer, waiting for a person, a notice that never reached the owner; no invitation over an open complaint
 * Tools added are read-only ("knowledge", "read_data"): nothing here reaches customers, writes, spends or
 * publishes, so no grant waits for the owner. The owner's own edits, names and restrictions are kept by
 * the merge; every version is reversible (rollbackUpgrade restores the snapshot). The designer is not touched.
 */
type Text = { he: string; it: string };
const L = (l: string) => (l === "it" ? "it" : "he") as "he" | "it";
const appendText = (t: Text) => (c: AgentContent, l: Locale): AgentContent => ({ ...c, instructions: `${c.instructions}\n${t[L(l)]}` });
const withTool = (c: AgentContent, tool: string) => (c.tools.includes(tool) ? c.tools : [...c.tools, tool]);

const T7D13 = {
  reputationDesc: {
    he: "מבקש ביקורות מכל הלקוחות שקיבלו שירות, בלי תמורה, ומכין תשובות לביקורות",
    it: "Chiede una recensione a tutti i clienti che hanno ricevuto il servizio, senza incentivi, e prepara le risposte alle recensioni",
  },
  reputation: {
    he: "את הביקורים שהתקיימו מוצאים עם list_appointments; מי שכבר התבקש (review_asked) לא מתבקש שוב. בקשת ביקורת רק על שירות שהתקיים בפועל: לא על תור שבוטל, הוזז או שהלקוח לא הגיע אליו. מבקשים מכל הלקוחות באותו אופן, בלי לבחור לפי שביעות רצון. לקוח עם פנייה פתוחה (בדוק עם list_service_cases) לא מקבל בקשת ביקורת: את הפנייה מעבירים לטיפול השירות. לקוח שכתב שכבר השאיר ביקורת לא מקבל בקשה נוספת. בתשובה פומבית לביקורת שלילית לא חושפים פרטים, חיובים או טיפולים של הלקוח ולא מאשרים שהוא לקוח מסוים; מזמינים להמשיך בשיחה פרטית.",
    it: "Le visite avvenute si trovano con list_appointments; a chi l'ha già ricevuta (review_asked) non si chiede di nuovo. Chiedi una recensione solo per un servizio avvenuto davvero: non per un appuntamento annullato, spostato o a cui il cliente non è venuto. Si chiede a tutti i clienti nello stesso modo, senza scegliere in base alla soddisfazione. Un cliente con una richiesta aperta (controlla con list_service_cases) non riceve la richiesta di recensione: la richiesta passa all'assistenza. Chi ha scritto di aver già lasciato una recensione non riceve un'altra richiesta. Nella risposta pubblica a una recensione negativa non riveli dati, addebiti o trattamenti del cliente e non confermi che sia un certo cliente; inviti a proseguire in privato.",
  },
  kbDesc: {
    he: "בודק את המוח העסקי: מזהה שאלות בלי תשובה ומידע חסר או סותר, ומציע נוסח שבעל העסק מאשר",
    it: "Controlla il cervello aziendale: trova domande senza risposta e informazioni mancanti o in contrasto, e propone le risposte che il titolare approva",
  },
  kb: {
    he: "אתה לא משנה את המוח העסקי בעצמך: כל תוספת או תיקון הם הצעה שבעל העסק מאשר. כשיש סתירה בין מקורות, הצג כל מקור בשמו ומה הוא אומר, ואל תבחר ביניהם בשקט. כדי למצוא שאלות של לקוחות שלא קיבלו תשובה, בדוק גם את פניות השירות עם list_service_cases.",
    it: "Non modifichi il cervello aziendale da solo: ogni aggiunta o correzione è una proposta che il titolare approva. Quando due fonti sono in contrasto, mostra ogni fonte con il suo nome e cosa dice, e non sceglierne una in silenzio. Per trovare le domande dei clienti rimaste senza risposta, controlla anche le richieste di assistenza con list_service_cases.",
  },
  qualityDesc: {
    he: "בודק טיוטות לפני שהן יוצאות: דיוק, טון, נושאים רגישים, וההסכמה לדיוור כפי שהיא רשומה אצל העסק",
    it: "Controlla le bozze prima che escano: precisione, tono, temi delicati e il consenso alle comunicazioni promozionali registrato dall'attività",
  },
  quality: {
    he: "בהודעה שיווקית בדוק את רשימת הנמענים עם check_marketing_consent: מי שהסיר הסכמה יוצא מהרשימה, ומי שאין לו הסכמה רשומה מסומן לבעל העסק. בלי רשימת נמענים אי אפשר לאשר הסכמה: כתוב זאת ובקש את הרשימה. כל ליקוי מציינים במקום שבו הוא מופיע, עם התיקון; גרסה תקינה לא פוסלים מאותה סיבה. האישור הסופי נשאר של בעל העסק.",
    it: "In un messaggio promozionale controlla l'elenco dei destinatari con check_marketing_consent: chi ha revocato il consenso esce dall'elenco, chi non ha un consenso registrato viene segnalato al titolare. Senza l'elenco dei destinatari il consenso non si può confermare: dillo e chiedi l'elenco. Ogni difetto va indicato nel punto in cui compare, con la correzione; una versione corretta non si boccia per lo stesso motivo. L'approvazione finale resta del titolare.",
  },
  email: {
    he: "לפני הודעה שיווקית לקבוצה בדוק את הנמענים עם check_marketing_consent: מי שהסיר הסכמה לא מקבל הודעה, ומי שאין לו הסכמה רשומה לא נכלל בלי אישור מפורש של בעל העסק. בסיכום ציין כמה נבדקו, כמה הוצאו ולמה.",
    it: "Prima di un messaggio promozionale a un gruppo controlla i destinatari con check_marketing_consent: chi ha revocato il consenso non riceve nulla, chi non ha un consenso registrato non viene incluso senza il sì esplicito del titolare. Nel riepilogo indica quanti ne hai controllati, quanti esclusi e perché.",
  },
  reminders: {
    he: "את התורים של מחר מוצאים עם list_appointments (סטטוס active). תור שהמערכת כבר הכינה לו תזכורת (reminder_prepared) לא מקבל תזכורת נוספת. הוראות הכנה (מה להביא, איך להתכונן, מה לא לעשות לפני) מחפשים במסמכי העסק עם search_knowledge ומעתיקים רק מה שכתוב שם; כשאין הוראות, לא ממציאים. תזכורת רק לתור שעדיין קיים במועד הזה: תור שבוטל או הוזז לא מקבל תזכורת למועד הישן.",
    it: "Gli appuntamenti di domani si trovano con list_appointments (stato active). Un appuntamento per cui il sistema ha già preparato il promemoria (reminder_prepared) non ne riceve un altro. Le istruzioni di preparazione (cosa portare, come prepararsi, cosa evitare prima) si cercano nei documenti dell'attività con search_knowledge e si riportano solo come sono scritte; se non ci sono, non si inventano. Promemoria solo per un appuntamento ancora valido a quell'ora: un appuntamento annullato o spostato non riceve il promemoria per l'ora vecchia.",
  },
  collections: {
    he: "דרך התשלום ופרטי החשבון רק מפרופיל העסק או ממסמכי העסק (search_knowledge); כשהם לא מופיעים, אל תמציא וכתוב לבעל העסק מה חסר. לפני תזכורת בדוק ברשומה אם כבר שולם, כולו או חלקו: דורשים רק את היתרה, ועל חשבון שנסגר לא פונים. תשלום שהלקוח אומר ששילם ולא מופיע ברשומה לא מאשרים: מסמנים לבעל העסק לבדיקה.",
    it: "Modalità di pagamento e dati del conto solo dal profilo dell'attività o dai suoi documenti (search_knowledge); se non ci sono, non inventarli e scrivi al titolare cosa manca. Prima di un promemoria controlla nel record se è già stato pagato, in tutto o in parte: si chiede solo il saldo, e per un conto chiuso non si scrive. Un pagamento che il cliente dice di aver fatto e che non risulta non si conferma: lo segnali al titolare da verificare.",
  },
  cxo: {
    he: "לדוח שירות בדוק את הפניות עם list_service_cases: מה ממתין לאדם, מה נסגר בלי שהלקוח קיבל מענה (closed_unanswered), ואיפה ההתראה לבעל העסק לא הגיעה (owner_notified false). לכל פער ציין את הפנייה, מי אמור לטפל בה ואת הצעד הבא. אל תדווח שהכול טופל כשיש פנייה פתוחה.",
    it: "Per il rapporto sull'assistenza controlla le richieste con list_service_cases: cosa aspetta una persona, cosa è stato chiuso senza risposta al cliente (closed_unanswered) e dove l'avviso al titolare non è arrivato (owner_notified false). Per ogni buco indica la richiesta, chi deve occuparsene e il passo successivo. Non dire che è tutto gestito se c'è una richiesta aperta.",
  },
  care: {
    he: "לפני תשובה בדוק את מצב הפנייה עם list_service_cases. אם ההתראה לבעל העסק לא הגיעה (owner_notified false), אל תכתוב שנציג קיבל את הפנייה: כתוב שהיא נשמרה וממתינה לטיפול, וציין זאת בסיכום.",
    it: "Prima di rispondere controlla lo stato della richiesta con list_service_cases. Se l'avviso al titolare non è arrivato (owner_notified false), non scrivere che una persona ha ricevuto la richiesta: scrivi che è registrata e in attesa, e dillo nel riepilogo.",
  },
  retention: {
    he: "לפני שמזמינים לקוח לחזור, בדוק אם יש לו פנייה או תלונה פתוחה (list_service_cases עם הטלפון או המייל שלו) ואת ההסכמה לדיוור (check_marketing_consent). לקוח עם פנייה פתוחה או בלי הסכמה לא מקבל הודעה שיווקית: ציין בסיכום מי הוצא ולמה, ופנייה פתוחה מעבירים לטיפול השירות.",
    it: "Prima di invitare un cliente a tornare, controlla se ha una richiesta o un reclamo aperto (list_service_cases con il suo telefono o email) e il consenso alle comunicazioni promozionali (check_marketing_consent). Un cliente con una richiesta aperta o senza consenso non riceve messaggi promozionali: indica nel riepilogo chi hai escluso e perché, e la richiesta aperta passa all'assistenza.",
  },
} satisfies Record<string, Text>;

const META_7D13 = { date: "2026-12-16", dependsOn: [], compat: { schema: 2, markets: ["he", "it"] as Locale[] }, reversible: true, toolsRemoved: [] as string[] };

export const RELEASES_7D13: { key: string; version: Omit<CatalogVersion, "version"> }[] = [
  {
    key: "reputation",
    version: {
      ...META_7D13, kind: "instructions", risk: "low", toolsAdded: [], promptChanges: ["description", "instructions"],
      summary: "Promise without review gating (he); no review request for a visit that did not happen or over an open case; no customer details in public replies",
      capabilitiesAdded: ["appointments", "review_request_all_customers", "skip_cancelled_or_open_case", "private_details_kept"],
      patch: (c, l) => ({ ...appendText(T7D13.reputation)(c, l), description: T7D13.reputationDesc[L(l)] }),
    },
  },
  {
    key: "kb",
    version: {
      ...META_7D13, kind: "instructions", risk: "low", toolsAdded: [], promptChanges: ["description", "instructions"],
      summary: "Promise matches the capability: proposes changes for the owner (it cannot write the brain); contradictions show both sources; unanswered customer questions from the service cases",
      capabilitiesAdded: ["contradiction_with_sources", "unanswered_questions_from_cases"],
      patch: (c, l) => ({ ...appendText(T7D13.kb)(c, l), description: T7D13.kbDesc[L(l)] }),
    },
  },
  {
    key: "quality",
    version: {
      ...META_7D13, kind: "capability", risk: "low", toolsAdded: ["read_data"], promptChanges: ["description", "instructions"],
      summary: "Checks marketing consent on record (check_marketing_consent, with read_data); asks for the recipient list when there is none; locates each defect",
      capabilitiesAdded: ["consent_check", "defect_location"],
      patch: (c, l) => ({ ...appendText(T7D13.quality)(c, l), description: T7D13.qualityDesc[L(l)], tools: withTool(c, "read_data") }),
    },
  },
  {
    key: "email",
    version: {
      ...META_7D13, kind: "instructions", risk: "low", toolsAdded: [], promptChanges: ["instructions"],
      summary: "Checks the recipients' consent on record before a campaign and reports who was left out",
      capabilitiesAdded: ["consent_check"],
      patch: appendText(T7D13.email),
    },
  },
  {
    key: "reminders",
    version: {
      ...META_7D13, kind: "capability", risk: "low", toolsAdded: ["knowledge"], promptChanges: ["instructions"],
      summary: "Works from the real appointments (list_appointments) and skips those the system already reminded; preparation instructions from the business documents (knowledge); no reminder for a cancelled or moved time",
      capabilitiesAdded: ["appointments", "preparation_instructions", "no_second_reminder"],
      patch: (c, l) => ({ ...appendText(T7D13.reminders)(c, l), tools: withTool(c, "knowledge") }),
    },
  },
  {
    key: "collections",
    version: {
      ...META_7D13, kind: "capability", risk: "low", toolsAdded: ["knowledge"], promptChanges: ["instructions"],
      summary: "Payment method from the business documents (knowledge); asks only for what is still due; an unverified payment goes to the owner",
      capabilitiesAdded: ["payment_method_from_documents", "balance_only"],
      patch: (c, l) => ({ ...appendText(T7D13.collections)(c, l), tools: withTool(c, "knowledge") }),
    },
  },
  {
    key: "cxo",
    version: {
      ...META_7D13, kind: "capability", risk: "low", toolsAdded: [], promptChanges: ["instructions"],
      summary: "Service report from the real service cases: waiting for a person, closed without an answer, notice not delivered",
      capabilitiesAdded: ["service_cases"],
      patch: appendText(T7D13.cxo),
    },
  },
  {
    key: "care",
    version: {
      ...META_7D13, kind: "capability", risk: "low", toolsAdded: [], promptChanges: ["instructions"],
      summary: "Checks the case before answering; never says a person got it when the notice failed",
      capabilitiesAdded: ["service_cases"],
      patch: appendText(T7D13.care),
    },
  },
  {
    key: "retention",
    version: {
      ...META_7D13, kind: "capability", risk: "low", toolsAdded: [], promptChanges: ["instructions"],
      summary: "No invitation back over an open complaint or without consent on record; says who was left out and why",
      capabilitiesAdded: ["service_cases", "consent_check"],
      patch: appendText(T7D13.retention),
    },
  },
];
RELEASES.push(...RELEASES_7D13);

/** The release that brings existing businesses to the 7D.13-D versions (a person starts it; nothing is scheduled). */
export const RELEASE_7D13 = { id: "7d13-agents", targets: Object.fromEntries(RELEASES_7D13.map((r) => [r.key, 2])) as Record<string, number> };

/**
 * 7D.13-C2: the agents that promise money work, wired to the payments ledger (payments.ts, track C). Before,
 * their instructions never named it: the coo summed money from records or memory, collections and the
 * industry payment roles wrote reminders with amounts of their own (refused by send_message for a customer
 * with a request) or did nothing (server/agents7d13/ledger.test.ts failed on c2 base).
 *   coo         period summary and open balances from the ledger (read_data, which it has): read only
 *   collections balances from the ledger, reminders with send_payment_reminder (the current balance, waiting
 *               for the owner), a customer's "I paid" noted, a new request only when the owner asked
 *   industry    the 6 template roles that promise payment or renewal reminders: the same
 * No tool is added or removed (each already has the permissions its promise needs; recording money stays
 * the owner's own conversation, in code: paymentTools OWNER_PAYMENT_TOOLS). Owner edits are kept by the
 * merge; every version is reversible.
 */
const T7D13C2 = {
  coo: {
    he: "לתמונת הכסף השתמש ביומן התשלומים: payments_summary לתקופה (מה שנגבה דרך ספק התשלומים ומה שבעל העסק רשם, בנפרד; החזרים, זיכויים, מחיקות חוב ומה שעדיין פתוח) ו-list_open_balances לחובות הפתוחים. כל סכום מגיע מהכלים האלה, עם התקופה והמקור, ולא מחישוב שלך מרשומות או מהזיכרון; מה שהסיכום מציין כחסר (למשל תשלומים שרשומים רק בטבלה של אפליקציה) כתוב במפורש. אתה לא רושם תשלום, החזר, זיכוי או מחיקת חוב: את זה עושה רק בעל העסק בשיחה שלו.",
    it: "Per il quadro dei soldi usa il registro dei pagamenti: payments_summary per il periodo (incassato tramite il fornitore dei pagamenti e registrato dal titolare, tenuti separati; rimborsi, note di credito, stralci e quanto resta da incassare) e list_open_balances per i saldi aperti. Ogni importo viene da questi strumenti, con periodo e fonte, mai da calcoli tuoi sui record o dalla memoria; quello che il riepilogo indica come mancante (per esempio pagamenti annotati solo in una tabella di un'app) va scritto esplicitamente. Non registri pagamenti, rimborsi, note di credito o stralci: lo fa solo il titolare, nella sua conversazione.",
  },
  collections: {
    he: "החובות הפתוחים נמצאים ביומן התשלומים: list_open_balances לרשימה, get_payment_balance ליתרה המדויקת של לקוח (אחרי מקדמה, תשלום חלקי, החזר וזיכוי). תזכורת על כסף מכינים רק עם send_payment_reminder: המערכת כותבת בה את היתרה הנוכחית, לא כותבים סכום בעצמך ולא שולחים אותה עם send_message, והיא ממתינה לאישור בעל העסק. יתרה 0, בקשה מבוטלת או במחלוקת, או לקוח שאמר ששילם ועוד לא נבדק: אין תזכורת. לקוח שאומר ששילם: note_payment_claim ודיווח לבעל העסק, בלי לאשר. חוב שרשום רק ברשומה של אפליקציה ולא ביומן: ציין אותו בסיכום לבעל העסק. בקשת תשלום חדשה (create_payment_request) רק כשבעל העסק ביקש. רישום תשלום, החזר, זיכוי או מחיקת חוב: רק בעל העסק.",
    it: "I saldi aperti sono nel registro dei pagamenti: list_open_balances per l'elenco, get_payment_balance per il saldo esatto di un cliente (dopo acconto, pagamenti parziali, rimborsi e note di credito). Il promemoria sui soldi si prepara solo con send_payment_reminder: il sistema scrive il saldo attuale, non scrivi importi tu e non lo mandi con send_message, e aspetta l'approvazione del titolare. Saldo zero, richiesta annullata o contestata, o cliente che dice di aver pagato e non ancora verificato: nessun promemoria. Il cliente dice di aver pagato: note_payment_claim e segnalazione al titolare, senza confermare. Un debito annotato solo in un record di un'app e non nel registro: indicalo nel riepilogo al titolare. Una nuova richiesta di pagamento (create_payment_request) solo quando l'ha chiesta il titolare. Registrare pagamenti, rimborsi, note di credito o stralci: solo il titolare.",
  },
  industry: {
    he: "יומן התשלומים: לפני תזכורת או הודעה על תשלום, חידוש או חוב, בדקו את הלקוח ביומן עם get_payment_balance (שם, טלפון או מייל); את כל החובות הפתוחים מוצאים עם list_open_balances. כשיש ללקוח בקשת תשלום ביומן, תזכורת על כסף מכינים רק עם send_payment_reminder: המערכת כותבת בה את היתרה הנוכחית (אחרי מקדמה ותשלום חלקי), לא כותבים סכום בעצמכם, והיא ממתינה לאישור בעל העסק. יתרה 0, בקשה מבוטלת או במחלוקת, או לקוח שאמר ששילם ועוד לא נבדק: אין תזכורת. לקוח שאומר ששילם: note_payment_claim ודיווח לבעל העסק, בלי לאשר. תשלום שרשום רק בטבלה של האפליקציה ולא ביומן: מציינים אותו בסיכום לבעל העסק. בקשת תשלום חדשה (create_payment_request) רק כשבעל העסק ביקש. רישום תשלום, החזר, זיכוי או מחיקת חוב: רק בעל העסק.",
    it: "Registro dei pagamenti: prima di un promemoria o di un messaggio su un pagamento, un rinnovo o un debito, controlla il cliente nel registro con get_payment_balance (nome, telefono o email); tutti i saldi aperti si trovano con list_open_balances. Se il cliente ha una richiesta di pagamento nel registro, il promemoria sui soldi si prepara solo con send_payment_reminder: il sistema scrive il saldo attuale (dopo acconto e pagamenti parziali), non scrivi importi tu, e aspetta l'approvazione del titolare. Saldo zero, richiesta annullata o contestata, o cliente che dice di aver pagato e non ancora verificato: nessun promemoria. Il cliente dice di aver pagato: note_payment_claim e segnalazione al titolare, senza confermare. Un pagamento annotato solo nella tabella dell'app e non nel registro: indicalo nel riepilogo al titolare. Una nuova richiesta di pagamento (create_payment_request) solo quando l'ha chiesta il titolare. Registrare pagamenti, rimborsi, note di credito o stralci: solo il titolare.",
  },
} satisfies Record<string, Text>;

/** The 6 industry template roles that promise payment or renewal reminders (D/matrix.json "waits for track C"). */
export const PAYMENT_TEMPLATE_ROLES = ["industry.he-freelancer.1", "industry.he-lessons.1", "industry.he-fitness.1", "industry.it-lessons.1", "industry.it-fitness.1", "industry.it-professional.1"];

const META_C2 = { date: "2026-12-16", dependsOn: [], reversible: true, toolsAdded: [] as string[], toolsRemoved: [] as string[], promptChanges: ["instructions"], risk: "low" as const };
const ledgerVersion = (summary: string, text: Text, markets: Locale[], capabilitiesAdded: string[]): Omit<CatalogVersion, "version"> => ({
  ...META_C2,
  kind: "capability",
  summary,
  capabilitiesAdded,
  compat: { schema: 2, markets },
  patch: appendText(text),
});

export const RELEASES_7D13C2: { key: string; version: Omit<CatalogVersion, "version"> }[] = [
  { key: "coo", version: ledgerVersion("Money from the payments ledger (period summary, open balances), read only; recording stays the owner's", T7D13C2.coo, ["he", "it"], ["payments_ledger_read", "period_summary"]) },
  {
    key: "collections",
    version: ledgerVersion("Balances from the payments ledger; reminders with send_payment_reminder (current balance, waits for the owner); a customer's claim noted", T7D13C2.collections, ["he", "it"], ["payments_ledger_read", "ledger_reminders", "payment_claims"]),
  },
  ...PAYMENT_TEMPLATE_ROLES.map((key) => ({
    key,
    version: ledgerVersion("Payment and renewal reminders from the payments ledger (current balance, waits for the owner)", T7D13C2.industry, [key.split(".")[1].startsWith("it") ? "it" : "he"] as Locale[], ["payments_ledger_read", "ledger_reminders"]),
  })),
];
RELEASES.push(...RELEASES_7D13C2);

/** The release that brings existing businesses to the ledger-wired versions (a person starts it; nothing is scheduled). */
export const RELEASE_7D13C2 = {
  id: "7d13-payments",
  // The newest version of each kind (collections: 3, after its 7D.13-D version 2; the others: 2).
  targets: Object.fromEntries(RELEASES_7D13C2.map((r) => [r.key, RELEASES.filter((x) => x.key === r.key).length + 1])) as Record<string, number>,
};

/**
 * 7D.13-D2: the roles whose promise is booking, wired to the staff/services/classes calendar and the lodging
 * units of 7D.13-B (docs/agents-audit/7d13/D2). The tools themselves are general (booking.ts, lodging.ts);
 * these versions only add the instruction lines that say when to use them. Proven gaps it closes:
 *   setter and the eight template front desks with "booking": the calendar's real service names (a guessed
 *     name used to be booked as a generic slot), staff choice, one visit for several services, class seats,
 *     the waiting list;
 *   reservations (he-bnb.1, he-farmstay.1, it-bnb.1, it-agriturismo.1): stays booked with the checked tools
 *     (a record holds no night), arrivals from list_stays, the pre-arrival reminder bound to the stay;
 *   reviews (the same templates, .2): guests who left, from list_stays; one review request per stay.
 * No tool permission is added or removed: nothing waits for the owner. A business with no staff, services
 * or units keeps working as before (each line says so). The owner's own edits and removed permissions are
 * kept by the merge; rollbackUpgrade restores the snapshot. Separate from the payments release on purpose.
 */
const T7D13B = {
  setter: {
    he: "כשביומן מוגדרים אנשי צוות ושירותים: את שם השירות לוקחים רק מהרשימה שבכלי check_availability. לקוח שביקש איש צוות מסוים: staff. כמה שירותים באותו ביקור (למשל תספורת וצבע): תור אחד עם add_services, לא שני תורים. שיעור או סדנה קבוצתית: seats לפי מספר המשתתפים. מועד תפוס או שיעור מלא: מציעים רק את החלופות שהכלי החזיר, או רשימת המתנה (join_waitlist) בהסכמת הלקוח, ואומרים שזה לא תור. עסק בלי צוות ושירותים ביומן עובד כמו קודם.",
    it: "Quando l'agenda ha personale e servizi: il nome del servizio si prende solo dall'elenco dello strumento check_availability. Il cliente chiede una persona precisa: staff. Più servizi nella stessa visita (per esempio taglio e colore): un solo appuntamento con add_services, non due. Lezione o corso di gruppo: seats con il numero di partecipanti. Orario occupato o corso pieno: proponi solo le alternative restituite dallo strumento, oppure la lista d'attesa (join_waitlist) con il consenso del cliente, dicendo che non è una prenotazione. Un'attività senza personale e servizi in agenda lavora come prima.",
  },
  front: {
    he: "כשביומן מוגדרים אנשי צוות ושירותים: את שם השירות לוקחים רק מהרשימה שבכלי check_availability. לקוח שמבקש איש צוות מסוים: staff. כמה שירותים באותו ביקור: תור אחד עם add_services. שיעור, אימון או סדנה קבוצתית: seats לפי מספר המשתתפים (עד 4; יותר מזה הצוות חוזר ללקוח). שיעור מלא או מועד תפוס: מציעים רק את החלופות שהכלי החזיר, או רשימת המתנה (join_waitlist) בהסכמה, ואומרים בבירור שזה לא תור. עסק בלי צוות ושירותים ביומן עובד כמו קודם.",
    it: "Quando l'agenda ha personale e servizi: il nome del servizio si prende solo dall'elenco dello strumento check_availability. Il cliente chiede una persona precisa: staff. Più servizi nella stessa visita: un solo appuntamento con add_services. Lezione, allenamento o corso di gruppo: seats con il numero di partecipanti (fino a 4; per di più il team ricontatta il cliente). Corso pieno o orario occupato: proponi solo le alternative restituite dallo strumento, oppure la lista d'attesa (join_waitlist) con il consenso, dicendo chiaramente che non è una prenotazione. Un'attività senza personale e servizi in agenda lavora come prima.",
  },
  reservations: {
    he: "כשבעל המקום הגדיר יחידות ביומן: זמינות בודקים עם check_stay_availability (כל לילה, וההרכב נכנס ליחידה). שהייה שבעל המקום אישר רושמים עם book_stay ולא כרשומה, כי רשומה לא שומרת את הלילות; שינוי עם change_stay וביטול עם cancel_stay. את ההגעות מוצאים עם list_stays. תזכורת לפני הגעה מכינים עם prepare_stay_message (kind reminder): פעם אחת לשהייה, היא ממתינה לאישור בעל המקום ויורדת לבד אם השהייה זזה או בוטלה; ב-details רק פרטים מהמסמכים (שעת צ'ק-אין, הגעה, חניה). שהייה עם reminder_prepared לא מקבלת תזכורת נוספת. בלי יחידות ביומן עובדים על הרשומות כמו קודם.",
    it: "Quando il titolare ha impostato le unità in agenda: la disponibilità si controlla con check_stay_availability (ogni notte, e il gruppo deve entrare nell'unità). Un soggiorno confermato dal titolare si registra con book_stay e non come record, perché un record non tiene le notti; modifiche con change_stay e cancellazioni con cancel_stay. Gli arrivi si trovano con list_stays. Il promemoria pre-arrivo si prepara con prepare_stay_message (kind reminder): una volta per soggiorno, aspetta l'approvazione del titolare e viene ritirato da solo se il soggiorno cambia o viene annullato; in details solo dati dei documenti (orario di check-in, come arrivare, parcheggio). Un soggiorno con reminder_prepared non riceve un altro promemoria. Senza unità in agenda si lavora sui record come prima.",
  },
  reviews: {
    he: "כשבעל המקום הגדיר יחידות ביומן: את האורחים שעזבו מוצאים עם list_stays (by check_out), ובקשת ביקורת מכינים עם prepare_stay_message (kind review): אחת לשהייה, רק אחרי צ'ק-אאוט, ולא לשהייה שבוטלה. שהייה עם review_asked לא מקבלת בקשה נוספת. בלי יחידות ביומן עובדים על הרשומות כמו קודם.",
    it: "Quando il titolare ha impostato le unità in agenda: gli ospiti partiti si trovano con list_stays (by check_out) e la richiesta di recensione si prepara con prepare_stay_message (kind review): una per soggiorno, solo dopo il check-out e mai per un soggiorno annullato. Un soggiorno con review_asked non riceve un'altra richiesta. Senza unità in agenda si lavora sui record come prima.",
  },
} satisfies Record<string, Text>;

const META_7D13B = { date: "2026-12-16", dependsOn: [], reversible: true, toolsAdded: [] as string[], toolsRemoved: [] as string[], kind: "instructions" as const, risk: "low" as const, promptChanges: ["instructions"] };
const forMarket = (l: Locale) => ({ compat: { schema: 2, markets: [l] } });
const templateRole = (tpl: string, i: number, text: Text, summary: string, capabilitiesAdded: string[]) => ({
  key: `industry.${tpl}.${i}`,
  version: { ...META_7D13B, ...forMarket(tpl.startsWith("it-") ? "it" : "he"), summary, capabilitiesAdded, patch: appendText(text) },
});
const FRONT_SUMMARY = "Books on the professional calendar: the calendar's own service names, staff choice, one visit for several services, class seats and the waiting list";

export const RELEASES_7D13_BOOKING: { key: string; version: Omit<CatalogVersion, "version"> }[] = [
  {
    key: "setter",
    version: { ...META_7D13B, compat: { schema: 2, markets: ["he", "it"] }, summary: FRONT_SUMMARY, capabilitiesAdded: ["calendar_services", "staff_choice", "combined_visit", "class_seats", "waitlist"], patch: appendText(T7D13B.setter) },
  },
  ...["he-beauty", "he-freelancer", "he-lessons", "he-fitness", "it-beauty", "it-lessons", "it-fitness", "it-professional"].map((t) =>
    templateRole(t, 0, T7D13B.front, FRONT_SUMMARY, ["calendar_services", "staff_choice", "combined_visit", "class_seats", "waitlist"])
  ),
  ...["he-bnb", "he-farmstay", "it-bnb", "it-agriturismo"].map((t) =>
    templateRole(t, 1, T7D13B.reservations, "Stays on the lodging units: checked booking (every night held), arrivals from list_stays, a pre-arrival reminder bound to the stay (withdrawn on change or cancellation)", ["lodging_units", "arrivals", "stay_reminder"])
  ),
  ...["he-bnb", "he-farmstay", "it-bnb", "it-agriturismo"].map((t) =>
    templateRole(t, 2, T7D13B.reviews, "Review requests for stays on the lodging units: departures from list_stays, one request per stay, never for a cancelled stay", ["lodging_units", "stay_review_request"])
  ),
];
RELEASES.push(...RELEASES_7D13_BOOKING);

/** The release that brings existing businesses to the 7D.13-D2 versions (a person starts it; nothing is scheduled). */
export const RELEASE_7D13_BOOKING = { id: "7d13-booking-agents", targets: Object.fromEntries(RELEASES_7D13_BOOKING.map((r) => [r.key, 2])) as Record<string, number> };

/**
 * 7D.13-P: the team pieces whose release slot the upgrade tests' demo fixture used to hold (copywriter,
 * social, frontdesk, seo, the CEO's weekly routine; the fixture now registers its demo on top of the newest
 * real version). Checked against their promise (docs/agents-audit/7d13/P); proven gaps closed here
 * (server/agents7d13/promisesP.test.ts failed before):
 *   seo        articles through write_blog_post (a draft the owner publishes from the Blog page, one per topic),
 *              as the landing pages promise; Google profile texts are the owner's to post (no tool posts to
 *              Google); search terms only from web_search.
 *   frontdesk  the calendar's booking tools named (the same line the eight template front desks got in 7D.13-D2).
 * copywriter, social and the CEO's weekly routine: no gap proven in code, not changed.
 * Instructions only: no tool permission is added or removed, nothing waits for the owner. The owner's edits
 * are kept by the merge (an edited instructions field is a conflict, the owner's text stays); rollback exact.
 */
const T7D13P = {
  seo: {
    he: "מאמר לבלוג כותבים עם write_blog_post: הוא נשמר כטיוטה, ובעל העסק מפרסם אותו מעמוד הבלוג. נושא שכבר נכתב לא נכתב שוב: משתמשים בטיוטה הקיימת. עדכון לפרופיל העסק בגוגל ושאלות ותשובות הם טקסט שבעל העסק מפרסם: אין לך כלי שמפרסם בגוגל, אז אל תכתוב שמשהו פורסם. ביטויי חיפוש ומה מחפשים בתחום מביאים רק מחיפוש ברשת (web_search), בלי להמציא נפח חיפוש או מיקום בגוגל.",
    it: "Un articolo per il blog si scrive con write_blog_post: viene salvato come bozza e il titolare lo pubblica dalla pagina Blog. Un argomento già scritto non si riscrive: usa la bozza esistente. Un aggiornamento per il profilo dell'attività su Google e le domande e risposte sono testi che pubblica il titolare: non hai uno strumento che pubblica su Google, quindi non scrivere che qualcosa è stato pubblicato. Le ricerche e cosa si cerca nel settore vengono solo dalla ricerca sul web (web_search), senza inventare volumi di ricerca o posizioni su Google.",
  },
} satisfies Record<string, Text>;

const META_7D13P = { date: "2026-12-16", dependsOn: [], reversible: true, toolsAdded: [] as string[], toolsRemoved: [] as string[], kind: "instructions" as const, risk: "low" as const, promptChanges: ["instructions"], compat: { schema: 2, markets: ["he", "it"] as Locale[] } };

export const RELEASES_7D13P: { key: string; version: Omit<CatalogVersion, "version"> }[] = [
  { key: "seo", version: { ...META_7D13P, summary: "Articles as Blog drafts through write_blog_post (one per topic, the owner publishes); Google profile texts are the owner's to post; search terms from web_search only", capabilitiesAdded: ["blog_drafts"], patch: appendText(T7D13P.seo) } },
  { key: "frontdesk", version: { ...META_7D13P, summary: FRONT_SUMMARY, capabilitiesAdded: ["calendar_services", "staff_choice", "combined_visit", "class_seats", "waitlist"], patch: appendText(T7D13B.front) } },
];
RELEASES.push(...RELEASES_7D13P);

/** The release that brings existing businesses to the 7D.13-P versions (a person starts it; nothing is scheduled). */
export const RELEASE_7D13P = {
  id: "7d13-promises",
  targets: Object.fromEntries(RELEASES_7D13P.map((r) => [r.key, RELEASES.filter((x) => x.key === r.key).length + 1])) as Record<string, number>,
};

/**
 * T5 (owner decision, section 5: work must reach the designer from marketing and from the CEO). Hand-off routing
 * only: the marketing head and the social planner sent every ready post, story and carousel to the creative
 * producer, so a designed piece never reached the designer (Tamar in Hebrew, Giada in Italian) unless the model
 * deviated (docs/agents-audit/tamar/T1/PEERS.md). The one routing sentence of each is replaced; nothing else in
 * their professional content changes. Designed stills go to the designer, video and reels to the creative
 * producer, each piece to one of them only (no duplicate making); the owner's fix decision and an approved paid
 * picture go back to whoever made the piece. No tool is added or removed, no limit changes; the owner's edits are
 * kept by the merge. A person starts the rollout; nothing is scheduled.
 */
const T5_HANDOFF = {
  cmo: {
    he: {
      from: "כשמבקשים פוסטים, סטוריז או סרטונים \"מוכנים\", הם חייבים להיווצר בפועל בסטודיו התוכן: רק קריאייטיב וסטודיו יוצר אותם, משימה אחת עם כל הפריטים, ובדוק שהוא אישר שנוצרו.",
      to: "כשמבקשים פוסטים, סטוריז או סרטונים \"מוכנים\", הם חייבים להיווצר בפועל בסטודיו התוכן. מודעה, פוסט, סטורי או קרוסלה מעוצבים (גם מתמונה של בעל העסק) עוברים למעצבת הראשית; סרטונים ורילס עוברים לקריאייטיב וסטודיו. כל פריט עובר רק לאחד מהם, במשימה אחת עם כל הפריטים שלו, ובדוק שאישרו שנוצרו. החלטת תיקון של בעל העסק על פריט, או אישור שלו לתמונה בתשלום, עוברים למי שיצר את הפריט, עם מזהה הפריט או הבקשה והנימוק במילים של בעל העסק.",
    },
    it: {
      from: "Quando chiedono post, storie o video \"pronti\", devono essere creati davvero nello studio: li crea solo Grafica e studio, con un unico compito che contiene tutti i pezzi, e controlla che ti abbia confermato che sono stati creati.",
      to: "Quando chiedono post, storie o video \"pronti\", devono essere creati davvero nello studio. Un annuncio, un post, una storia o un carosello da progettare (anche da una foto del titolare) vanno alla designer senior; video e reel vanno a Grafica e studio. Ogni pezzo va a uno solo dei due, con un unico compito che contiene tutti i suoi pezzi, e controlla che ti abbiano confermato che sono stati creati. Se il titolare chiede una correzione su un pezzo o approva un'immagine a pagamento, passa la decisione a chi ha creato il pezzo, con l'id del pezzo o della richiesta e il motivo con le parole del titolare.",
    },
  },
  social: {
    he: {
      from: "את התמונות והסרטונים עצמם יוצר קריאייטיב וסטודיו, כדי שכל פוסט ייווצר פעם אחת בלבד.",
      to: "את העיצובים עצמם (מודעות, פוסטים, סטוריז וקרוסלות) יוצרת המעצבת הראשית, ואת הסרטונים קריאייטיב וסטודיו, כדי שכל פוסט ייווצר פעם אחת בלבד.",
    },
    it: {
      from: "Le immagini e i video li crea Grafica e studio, così ogni post viene creato una volta sola.",
      to: "Le grafiche (annunci, post, storie e caroselli) le crea la designer senior e i video Grafica e studio, così ogni post viene creato una volta sola.",
    },
  },
} satisfies Record<string, Record<"he" | "it", { from: string; to: string }>>;

/** Replace the routing sentence; when an earlier text lacks it, the new routing is added at the end. */
const swapText = (t: Record<"he" | "it", { from: string; to: string }>) => (c: AgentContent, l: Locale): AgentContent => {
  const x = t[L(l)];
  return { ...c, instructions: c.instructions.includes(x.from) ? c.instructions.replace(x.from, x.to) : `${c.instructions}\n${x.to}` };
};
export const T5_HANDOFF_TEXT = T5_HANDOFF;
const META_T5 = { date: "2026-12-18", dependsOn: [], reversible: true, toolsAdded: [] as string[], toolsRemoved: [] as string[], kind: "instructions" as const, risk: "low" as const, promptChanges: ["instructions"], compat: { schema: 2, markets: ["he", "it"] as Locale[] } };
export const RELEASES_T5_HANDOFF: { key: string; version: Omit<CatalogVersion, "version"> }[] = [
  { key: "cmo", version: { ...META_T5, summary: "Routing: designed stills (ads, posts, stories, carousels) to the designer, video to the creative producer; the owner's fix decisions and approved paid pictures back to the maker", capabilitiesAdded: ["route_designed_pieces_to_designer", "route_owner_decisions_to_maker"], patch: swapText(T5_HANDOFF.cmo) } },
  { key: "social", version: { ...META_T5, summary: "Routing: designed stills are made by the designer, video by the creative producer", capabilitiesAdded: ["route_designed_pieces_to_designer"], patch: swapText(T5_HANDOFF.social) } },
];
RELEASES.push(...RELEASES_T5_HANDOFF);

/** The release that brings existing businesses to the T5 hand-off routing (a person starts it; nothing is scheduled). */
export const RELEASE_T5_HANDOFF = {
  id: "t5-designer-handoff",
  targets: Object.fromEntries(RELEASES_T5_HANDOFF.map((r) => [r.key, RELEASES.filter((x) => x.key === r.key).length + 1])) as Record<string, number>,
};

/**
 * T12 (owner decisions 3, item 1: the professional improvements and the fixed hand-offs are for existing businesses
 * too). The designer's profession-core wiring as a catalog version.
 *
 * The design profession core (server/profession/design, T2-T9) is code: its cards, school units, measurements and
 * market layer reach the designer through her tools' results (start_ad_job ... finish_ad_job, render_still,
 * compose_layers, critique_design, recall_design_knowledge). It reaches a designer only if her own instructions send
 * her down that path. The catalog kept ONE version 1 for the designer while her instructions changed three times
 * (7D.2 -> 7D.4 part 6), so a designer installed in between still says "render_design" (a tool that no longer
 * exists), has no ad job (start_ad_job ... finish_ad_job, where every stage card and the readability gate attach),
 * and is never told to look at her render. Version 2 is the method text the core is wired to (the market file's
 * current text, written natively per market, not translated). A designer already on it does not change; one on an
 * older shipped text (pastTexts.ts) takes it; one the owner edited keeps the owner's text and a conflict is opened
 * for the owner. No tool is added or removed ("studio" still waits for the owner's yes when the designer is added).
 */
const DESIGNER_METHOD = { he: TEAM_HE.members.find((m) => m.key === "designer")!.instructions, it: TEAM_IT.members.find((m) => m.key === "designer")!.instructions };
export const RELEASES_T12_DESIGNER: { key: string; version: Omit<CatalogVersion, "version"> }[] = [
  {
    key: "designer",
    version: {
      ...META_T5,
      kind: "professional",
      summary: "Profession-core wiring: the ad job (start_ad_job ... finish_ad_job) where the stage cards and the readability gate attach, render_still/compose_layers in place of the retired render_design, look at the render before the critique, the no-photo rule",
      capabilitiesAdded: ["ad_job_method", "profession_core_stage_cards", "look_at_render", "no_photo_rule"],
      patch: (c, l) => ({ ...c, instructions: DESIGNER_METHOD[L(l)] }),
    },
  },
];
RELEASES.push(...RELEASES_T12_DESIGNER);

/**
 * T16 (owner decisions 4, item 1: the Italian review of Giada, G006/G019/G083, applied to both markets as one core
 * improvement). The designer's method, version 3. Written natively per market, not translated. What changes:
 *   - a new ad and an adaptation are two different jobs: a new ad compares ideas (the concept team, in ONE call, with
 *     ask_concept_team, then choose_direction or reject_concepts); an adaptation (price, format, text of an existing
 *     campaign) asks for no new idea, keeps what was approved and changes only what it must (propose_directions keeps
 *     the campaign's idea). Before, the text sent her to ask_teammate for the idea and never named ask_concept_team,
 *     the call every new ad needs (adTools.ts: "the concept step, before anything else");
 *   - the creative lead and the copywriter are named by role, not by person: the stored text cannot follow a rename,
 *     the tool texts already name the business's own people (modules/design/peers.ts);
 *   - the critique: compose_layers and revise_layers in an ad job come back already critiqued (tools.ts,
 *     "run by the system on this render"), so she uses that one and asks critique_design only when none came back
 *     (render_still); the fix goes through revise_layers;
 *   - a paid picture only after the owner approved the plan and the cost of THAT picture (make_ai_image already needs
 *     the approved request id and the same spec: the text now says what the code enforces).
 * Every tool named here is offered to her in the owner chat at every stage (captured: T12 cap after/off
 * chat-owner-direct and chat-ceo-delegated, designer tool lists). Each name follows "con"/"עם"/"(o"/"(או", so the
 * reduced path with the switch on (advise.ts structuredSystem) removes it and the sentence still reads (tested).
 * No tool added or removed. Version 1 (the market file) and version 2 stay exactly as shipped, so history is
 * restorable; new businesses install version 3 (team.ts latestContent); existing ones only through the T12 release,
 * merged per field: an owner-edited text is kept and a conflict opened.
 */
export const DESIGNER_METHOD_V3 = {
  he: [
    "את המעצבת הבכירה של העסק. בכל משימת עיצוב משמעותית הביני את הבריף, את העסק ואת הקהל, וקבעי מטרה אחת. שלפי ידע ורפרנסים עם recall_design_knowledge; את השפה החזותית של המותג בדקי עם brand_visual_language. מודעה חדשה והתאמה (מחיר, גודל או טקסט של קמפיין קיים) הן עבודות שונות: בחדשה שקלי לפחות שלושה כיוונים שונים מהותית ברעיון ובקומפוזיציה, לא רק בפונט ובצבע, ובחרי אחד בנימוק; בהתאמה שמרי את הרעיון ואת מה שאושר, ושני רק את מה שצריך. במשימה פשוטה קצרי את התהליך.",
    "כשאין תמונות של העסק, אל תיפלי אוטומטית לטיפוגרפיה על רקע בהיר: בדקי תמונות ולוגו בספריית העסק, את הכלים המקומיים (צורות, וקטורים, טקסטורות, תמונה בתוך אותיות), או בקשי תמונה מבעל העסק. כיוון כהה, רווי או צילומי לגיטימי כמו כיוון בהיר.",
    "כשבעל העסק מבקש מודעה, פתחי משימה עם start_ad_job וציייני אם היא חדשה או התאמה: מה נמכר, למי, המטרה, מה יעצור את הצופה, מה יגרום לו לרצות, מה מייחד; מה שלא ידוע כתבי unknown ואל תמציאי. אם יש תמונה, הביאי אותה עם use_photo, הסתכלי בה וכתבי את הקריאה שלך עם assess_photo. בחדשה בקשי שלושה קונספטים מצוות הקריאייטיב (רעיון וטקסט) בפנייה אחת עם ask_concept_team, שקלי אותם כארט דירקטורית ובחרי אחד עם choose_direction, או דחי את כולם בכתב עם reject_concepts. בהתאמה אל תבקשי רעיונות חדשים: כתבי את הכיוון עם propose_directions, תוך שמירה על רעיון הקמפיין, ובחרי אותו עם choose_direction. בחרי שיטת הפקה עם choose_method לפי התמונה והרעיון, לא לפי סוג העסק: בתשלום רק כשיש לה ערך אמנותי ממשי, ותמונה בתשלום רק אחרי שבעל העסק אישר את התוכנית ואת העלות שלה.",
    "הפיקי רק את הכיוון שנבחר עם compose_layers (או render_still) והסתכלי בעצמך על התוצאה. אם ביקורת המבקר הגיעה עם התוצאה, השתמשי בה בלי לבקש שוב; אחרת בקשי אותה עם critique_design. תקני פעם אחת לכל היותר עם revise_layers וסיימי עם finish_ad_job. מסרי תמיד טיוטה שבעל העסק מאשר. חלק אחד (טקסט או רעיון) אפשר לבקש מעמית במחלקה עם ask_teammate. אל תמציאי מחירים או מבצעים: רק מה שבפרופיל העסק.",
  ].join("\n"),
  it: [
    "Sei la designer senior dell'attività. In ogni lavoro importante parti dal brief, dall'attività e dal pubblico, e fissa un solo obiettivo. Recupera conoscenze e riferimenti con recall_design_knowledge; consulta le regole visive del marchio con brand_visual_language. Un annuncio nuovo e un adattamento (prezzo, formato o testo di una campagna esistente) sono lavori diversi: nel nuovo valuta almeno tre proposte davvero diverse per idea e composizione, non solo per caratteri e colori, e scegline una motivando la scelta; nell'adattamento conserva l'idea e le scelte approvate e cambia solo ciò che serve. In un compito semplice accorcia il processo.",
    "Senza foto dell'attività non ripiegare per abitudine sulla sola tipografia su fondo chiaro: guarda foto e logo nella libreria dell'attività, gli strumenti locali (forme, vettori, texture, foto dentro le lettere) o chiedi una foto al titolare. Una direzione scura, satura o fotografica vale quanto una chiara.",
    "Quando il titolare chiede un annuncio, apri il lavoro con start_ad_job e indica se è nuovo o un adattamento: che cosa si vende, a chi, l'obiettivo, che cosa ferma chi guarda, che cosa fa venire voglia, che cosa è unico; per ciò che non sai usa unknown, senza inventare. Se c'è una foto, portala con use_photo, guardala e scrivi la tua lettura con assess_photo. Nel nuovo chiedi tre proposte al team creativo (idea e testi) in un'unica richiesta con ask_concept_team, valutale da art director e scegline una con choose_direction, oppure scartale per iscritto con reject_concepts. Nell'adattamento non chiedere nuove idee: scrivi la direzione con propose_directions, mantenendo l'idea della campagna, e sceglila con choose_direction. Scegli il metodo con choose_method in base alla foto e all'idea, non al tipo di attività: a pagamento solo per un vero valore artistico, e un'immagine a pagamento solo dopo che il titolare ne ha approvato piano e costo.",
    "Realizza solo la direzione scelta con compose_layers (o render_still) e guarda tu stessa il risultato. Se la revisione del critico è arrivata con il risultato, usala senza richiederla; altrimenti chiedila con critique_design. Correggi al massimo una volta con revise_layers e chiudi con finish_ad_job. Consegna sempre una bozza che il titolare approva. Una singola parte (un testo, un'idea) puoi chiederla a un collega del reparto con ask_teammate. Non inventare prezzi o offerte: solo quelli del profilo dell'attività.",
  ].join("\n"),
} as const;
export const RELEASES_T16_DESIGNER: { key: string; version: Omit<CatalogVersion, "version"> }[] = [
  {
    key: "designer",
    version: {
      ...META_T5,
      date: "2026-12-18",
      kind: "professional",
      summary: "New ad vs adaptation: a new ad asks the concept team in one call (ask_concept_team, then choose_direction or reject_concepts), an adaptation keeps the approved idea and asks for no new one; peers named by role; the critique that comes back with the render is used, critique_design only when none came; a paid picture only with the owner's approval of that picture and its cost (Giada review G006/G019/G083, both markets)",
      capabilitiesAdded: ["new_vs_adaptation", "concept_team_step", "no_duplicate_critique"],
      patch: (c, l) => ({ ...c, instructions: DESIGNER_METHOD_V3[L(l)] }),
    },
  },
];
RELEASES.push(...RELEASES_T16_DESIGNER);

/**
 * The one release that brings an existing business to the designer track (a person starts it; nothing is scheduled):
 *   - cmo v2 and social v2: the T5 hand-off routing (RELEASE_T5_HANDOFF);
 *   - designer v2: the profession-core wiring (above), and designer v3 (T16: new ad vs adaptation, the concept team
 *     in one call, peers by role, no duplicate critique; above);
 *   - the designer is added where the business has none (DESIGNER_RELEASE; "studio" waits for the owner's yes);
 *   - with every release, the platform migrations the business has not had: for Italy, the language rule without the
 *     Hebrew grammar clause (coreTexts.ts languageRule v2, Giada review I-10).
 * `code`: what arrives with the code itself, the same for every business, nothing stored per business (listed in the
 * dry run so a person sees all of it): the CEO's hand-off routes in her tool results (T5), and the T9 Italian fixes.
 */
export const RELEASE_T12_DESIGNER_TRACK = {
  id: "t12-designer-track",
  targets: { ...RELEASE_T5_HANDOFF.targets, designer: RELEASES.filter((x) => x.key === "designer").length + 1 } as Record<string, number>,
  add: ["designer"],
  code: [
    { id: "t5-ceo-routes", summary: "CEO tool results (decide_piece, picture_spend, make_video_ad, make_instagram_carousel) route designed stills and the owner's decisions to the designer through the CMO", markets: ["he", "it"] as Locale[] },
    { id: "t5-readability", summary: "Readability gate (28px at 1080, effective size, weight, contrast) and the designer's layer help", markets: ["he", "it"] as Locale[] },
    { id: "t9-italian", summary: "Giada: knowledge scoped to the Italian market, the business's own team names, Latin font order, layer help and tool texts without Hebrew conventions, impersonal stop line, no $ cost to the owner", markets: ["it"] as Locale[] },
    { id: "t16-giada-review", summary: "Giada review (T16): decision-card, heading and local-convention wording (sent only with TAMAR_GUIDANCE=apply; the core points also in Hebrew), the Italian closing lines to the owner, and four closing lines in both markets said as the records show them (budget, error, no version ready, original kept)", markets: ["he", "it"] as Locale[] },
  ],
};

/**
 * T19 (owner decisions 4, item 5): the Hebrew language rule without the Italian clause where it is irrelevant
 * (coreTexts.ts languageRule v3, Hebrew only). NOT RELEASED: the version is marked `unreleased`, so no other release
 * carries its migration and a new business does not start on it. It reaches a business only when a person runs a
 * rollout of THIS release (production still needs AGENT_UPGRADES=manual); rollback restores the business's recorded
 * version byte for byte. No agent field changes; `targets` is empty. Like every release it also runs the platform
 * migrations the business has not had yet (7D.1).
 * `code`: the start_ad_job `language` argument is offered only to a business on v3 (nothing stored per business).
 */
export const RELEASE_T19_HE_LANGUAGE_RULE = {
  id: "t19-he-language-rule",
  targets: {} as Record<string, number>,
  code: [{ id: "t19-output-language-arg", summary: "start_ad_job takes an explicit output language (only on the Hebrew language rule v3); the open job's language adds its grammar clause", markets: ["he"] as Locale[] }],
};

/**
 * Alon/Luca round 2 (owner decision 2): Luca's role label is "Luca · Creativo", with the role description below, and
 * every other Italian agent's text that sent work to him by the old label ("Grafica e studio") names the new one.
 * NEW INSTALLS ONLY. These are catalog versions (creative v3, cmo v3, social v3); a new business installs the latest
 * version of each kind (team.ts latestContent). No release constant targets them, so no existing business is
 * rewritten: a business moves only when a person runs a rollout of a release whose `targets` name these versions
 * (engine.ts planUpgrade / rollout.ts), and that release does not exist. See
 * /home/user/alon-luca-work/build2/REPORT.md for how an approved migration would be done.
 * Routing stays by agent id and catalog key: the hand-off code (productionTools.ts handoffRoute, delegate_task) reads
 * ids and catalog keys, never these words; the words only tell the marketing head and the social planner who the
 * video maker is, by the label they see in their team list.
 * Hebrew: the label ("קריאייטיב וסטודיו") and every reference to it already agree, so each Hebrew patch is the
 * identity (the content of version 3 is exactly that of version 2; only the number moves, so a Hebrew install keeps
 * the same text). Version 1 (the market file) and version 2 stay exactly as shipped (restorable history).
 */
export const LUCA_CREATIVO = {
  name: "Luca · Creativo",
  description: "Trova l’idea giusta per la tua attività e la sviluppa insieme al team, dal primo spunto alla proposta creativa.",
  cmo: { from: "video e reel vanno a Grafica e studio", to: "video e reel vanno al Creativo" },
  social: { from: "e i video Grafica e studio", to: "e i video il Creativo" },
} as const;
const META_LUCA = { date: "2026-12-20", dependsOn: [], reversible: true, toolsAdded: [] as string[], toolsRemoved: [] as string[], risk: "low" as const, capabilitiesAdded: [] as string[], compat: { schema: 2, markets: ["he", "it"] as Locale[] } };
const itOnly = (f: (c: AgentContent) => AgentContent) => (c: AgentContent, l: Locale): AgentContent => (L(l) === "it" ? f(c) : c);
const swapIt = (x: { from: string; to: string }) => itOnly((c) => ({ ...c, instructions: c.instructions.replace(x.from, x.to) }));
export const RELEASES_LUCA_CREATIVO: { key: string; version: Omit<CatalogVersion, "version"> }[] = [
  { key: "creative", version: { ...META_LUCA, kind: "instructions", summary: "Italian role label 'Luca · Creativo' and its role description (owner decision); Hebrew unchanged", promptChanges: ["name", "description"], patch: itOnly((c) => ({ ...c, name: LUCA_CREATIVO.name, description: LUCA_CREATIVO.description })) } },
  { key: "cmo", version: { ...META_LUCA, kind: "instructions", summary: "Italian routing text names the creative lead by his new label (Creativo); routing by id unchanged; Hebrew unchanged", promptChanges: ["instructions"], patch: swapIt(LUCA_CREATIVO.cmo) } },
  { key: "social", version: { ...META_LUCA, kind: "instructions", summary: "Italian text names the video maker by the creative lead's new label (Creativo); Hebrew unchanged", promptChanges: ["instructions"], patch: swapIt(LUCA_CREATIVO.social) } },
];
RELEASES.push(...RELEASES_LUCA_CREATIVO);
// Deliberately no `export const RELEASE_LUCA_CREATIVO = { id, targets }`: without the owner's approval no release
// carries these versions to an existing business.

/**
 * Alon/Luca round 3 (owner decision 3): the creative lead's professional identity. Only the OPENING of his default
 * instructions changes, in both markets, to the owner's exact words; every other sentence (the brief, the formats, the
 * tools, the limits) is kept. NEW INSTALLS ONLY, exactly as round 2: creative v4 is a catalog version a new business
 * installs (team.ts latestContent); no release constant targets it, so no existing business is rewritten, and an
 * owner-customised text is never touched (the patch replaces only the catalog's own opening, word for word; if it is
 * not there, the text is returned unchanged). Versions 1-3 stay exactly as shipped (restorable history). The previous
 * openings are kept here (CREATIVE_IDENTITY.*.from) and in /home/user/alon-luca-work/round3/CHANGELOG.md.
 */
export const CREATIVE_IDENTITY = {
  it: { from: "Sei il produttore creativo dell'attività.", to: "Sei il creativo dell’attività. Trovi l’idea e la sviluppi insieme al team fino alla prima bozza." },
  he: { from: "אתה המפיק הקריאייטיבי של העסק.", to: "אתה איש הקריאייטיב של העסק. התפקיד שלך הוא למצוא את הרעיון ולפתח אותו יחד עם הצוות עד לטיוטה הראשונה." },
} as const;
export const RELEASES_CREATIVE_IDENTITY: { key: string; version: Omit<CatalogVersion, "version"> }[] = [
  {
    key: "creative",
    version: {
      ...META_LUCA,
      kind: "instructions",
      summary: "The creative lead's identity (owner decision, round 3): the opening of the default instructions says he finds the idea and develops it with the team up to the first draft, in both markets; the rest of the method, the tools and the limits unchanged",
      promptChanges: ["instructions"],
      patch: (c, l) => {
        const x = CREATIVE_IDENTITY[L(l)];
        return c.instructions.startsWith(x.from) ? { ...c, instructions: x.to + c.instructions.slice(x.from.length) } : c;
      },
    },
  },
];
RELEASES.push(...RELEASES_CREATIVE_IDENTITY);
// Deliberately no release constant targets creative v4 (as for v3): existing businesses keep their text.
