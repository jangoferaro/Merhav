/**
 * Italian demo (AIUTO.it): "B&B Il Glicine" in Siena, built from the it-bnb template with its
 * documents filled in, sample stays, requests, reviews, conversations and outbox drafts.
 * No AI calls, no real people: names, numbers and links are invented.
 * Login: demo@example.it / demo12345
 */
import { db, newId, now } from "./db";
import { createUserWithWorkspace } from "./auth";
import { findEntity } from "./modules/apps";
import { createRecord } from "./modules/apps";
import { addDocument, deleteDocument, listDocuments } from "./modules/brain";
import { installTemplate } from "./modules/templates";
import type { AppSpec } from "../shared/appSpec";

const EMAIL = "demo@example.it";
const DAY = 864e5;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

const DOCS: Record<string, string> = {
  "La struttura": `B&B Il Glicine è un B&B a Siena, in Via dei Pellegrini 12 (demo), a 5 minuti a piedi da Piazza del Campo.
Camere: 4 camere con bagno privato e aria condizionata – 2 matrimoniali (una con vista sui tetti), 1 tripla, 1 familiare per 4 persone.
Servizi: colazione inclusa dalle 8:00 alle 10:00 con dolci fatti in casa, Wi-Fi gratuito, parcheggio convenzionato a 300 m, animali piccoli ammessi su richiesta, terrazza comune.
Lingue parlate: italiano, inglese, tedesco.
Contatti: +39 0577 000000 (demo), info@ilglicine.example. Rispondiamo di solito entro 2 ore.`,
  "Check-in e check-out": `Check-in: dalle 14:00 alle 20:00. Arrivi dopo le 20:00: avvisaci entro le 18:00, lasciamo le chiavi nella cassetta con codice.
Check-out: entro le 10:30. Deposito bagagli gratuito fino alle 18:00.
All'arrivo servono i documenti d'identità di tutti gli ospiti: per legge comunichiamo i dati degli alloggiati alla Questura (Alloggiati Web) entro 24 ore.
Chiediamo a tutti gli ospiti di comunicarci l'orario di arrivo previsto il giorno prima.`,
  "Prezzi, caparra e cancellazione": `Prezzi indicativi a notte, colazione inclusa: matrimoniale da 95 € (bassa stagione) a 140 € (aprile-ottobre); tripla da 120 € a 170 €; familiare da 150 € a 210 €. I prezzi definitivi li conferma il titolare.
Soggiorno minimo: 2 notti (in alta stagione e durante il Palio 3 notti).
Caparra: 30% del totale alla conferma, con bonifico o link di pagamento. Il saldo si paga all'arrivo con contanti, carta o Satispay.
Cancellazione: gratuita fino a 14 giorni prima dell'arrivo; dopo, la caparra non è rimborsabile.
Prenotando direttamente: miglior prezzo garantito rispetto ai portali e check-out alle 12:00 se la camera è libera.`,
  "Tassa di soggiorno": `Il Comune di Siena applica la tassa di soggiorno (importo demo): 3 € a persona a notte, per massimo 5 notti consecutive.
Esenzioni: minori di 12 anni.
Si paga all'arrivo, separatamente dal soggiorno.`,
  "Regole della casa": `Silenzio dalle 23:00 alle 8:00. Vietato fumare nelle camere e in terrazza. Animali piccoli ammessi su richiesta (15 € a soggiorno).
Ospiti esterni: non ammessi nelle camere. Feste ed eventi: non ammessi.
In caso di danni o problemi in camera, avvisaci subito al +39 0577 000000.`,
  "Come arrivare e parcheggio": `In auto: uscita Siena Ovest dal raccordo Firenze-Siena, poi seguire per Porta San Marco. Il centro è ZTL: non entrare con l'auto.
Parcheggio: convenzionato "Il Duomo" a 300 m, 18 € al giorno per i nostri ospiti.
In treno: stazione di Siena a 2 km; bus urbano o taxi (circa 12 €).
Aeroporto più vicino: Firenze Peretola a 80 km; Pisa a 110 km.`,
  "Consigli sulla zona": `Ristoranti che consigliamo: Osteria del Vicolo – cucina senese – 3 minuti; Trattoria La Torre – pici e carne – 8 minuti (nomi demo).
Da vedere: Piazza del Campo e Torre del Mangia, Duomo e Libreria Piccolomini, gita a Monteriggioni (20 minuti in auto) e in Val d'Orcia (1 ora).
Esperienze: degustazioni di Chianti Classico a Castellina (30 minuti), mercato del mercoledì alla Fortezza.
Farmacia e bancomat in Via di Città, supermercato a 400 m.`,
  "Domande frequenti": `C'è l'aria condizionata? Sì, in tutte le camere.
Si può arrivare dopo le 22? Sì, con la cassetta delle chiavi: avvisaci entro le 18.
Accettate animali? Sì, animali piccoli su richiesta, 15 € a soggiorno.
Si può pagare con carta? Sì, anche Satispay.
C'è una culla? Sì, gratuita su richiesta.
Fate fattura? Sì, chiedi i dati di fatturazione (codice fiscale o partita IVA) prima della partenza.`,
};

const GUESTS: [string, string, string, string][] = [
  ["Anna Bianchi", "anna.bianchi@example.it", "347 111 2233", "Diretto (sito)"],
  ["Thomas Müller", "t.mueller@example.de", "+49 151 0000001", "Booking.com"],
  ["Sarah Johnson", "sarah.j@example.com", "+1 555 0100", "Diretto (sito)"],
  ["Marco Rossi", "marco.rossi@example.it", "333 444 5566", "WhatsApp"],
  ["Claire Martin", "claire.m@example.fr", "+33 6 00 00 00 01", "Airbnb"],
  ["Luca Ferri", "luca.ferri@example.it", "339 777 8899", "Telefono"],
  ["Emma Schneider", "emma.s@example.de", "+49 160 0000002", "Diretto (sito)"],
  ["Giorgio Conti", "g.conti@example.it", "320 123 9876", "Booking.com"],
  ["Laura Gallo", "laura.gallo@example.it", "348 555 0011", "Diretto (sito)"],
  ["James Wilson", "j.wilson@example.co.uk", "+44 7700 900001", "Email"],
  ["Sofia Romano", "sofia.romano@example.it", "345 222 3344", "WhatsApp"],
  ["Peter Brown", "p.brown@example.com", "+1 555 0101", "Diretto (sito)"],
];

const QUESTIONS = [
  "Buongiorno, avete una matrimoniale libera dal 12 al 14 maggio?",
  "Hi! Is breakfast included? And is there parking nearby?",
  "Guten Tag, kann man nach 21 Uhr einchecken?",
  "Quanto costa la tassa di soggiorno?",
  "Do you accept small dogs?",
  "Siamo in 4 con due bambini, avete una camera familiare?",
  "Qual è la politica di cancellazione?",
  "Wie weit ist es zur Piazza del Campo?",
];

export function seedItalianDemo() {
  if (db().prepare("SELECT 1 FROM users WHERE email = ?").get(EMAIL)) {
    console.log("Italian demo already exists:", EMAIL, "/ demo12345");
    return;
  }
  const d = db();
  const { workspaceId } = createUserWithWorkspace(EMAIL, "Giulia", "demo12345", "B&B Il Glicine", "it");
  d.prepare(
    "UPDATE workspaces SET legal_name = ?, vat_id = ?, address = ?, privacy_email = ?, marketing_consent = 1 WHERE id = ?"
  ).run("Il Glicine di Giulia Rossi (demo)", "00000000000", "Via dei Pellegrini 12, 53100 Siena (demo)", "privacy@ilglicine.example", workspaceId);

  const installed = installTemplate(workspaceId, "it-bnb");
  d.prepare("UPDATE workspaces SET business_description = ? WHERE id = ?").run(
    "B&B Il Glicine a Siena, 4 camere nel centro storico. Ospiti italiani e stranieri (soprattutto tedeschi, americani, inglesi). Vogliamo più prenotazioni dirette, meno no-show e più recensioni su Google.",
    workspaceId
  );

  // The demo has its details filled in: replace the template documents with completed ones.
  for (const doc of listDocuments(workspaceId) as { id: string; title: string }[]) {
    const body = DOCS[doc.title];
    if (!body) continue;
    deleteDocument(workspaceId, doc.id);
    addDocument(workspaceId, doc.title, body, "template");
  }
  for (const [from, to] of [
    ["[tempo di risposta]", "2 ore"],
    ["[link recensioni Google]", "https://g.page/r/ilglicine-demo/review"],
  ])
    d.prepare("UPDATE agents SET instructions = replace(instructions, ?, ?), rules = replace(rules, ?, ?) WHERE workspace_id = ?").run(from, to, from, to, workspaceId);

  // Publish the booking app under a fixed address: /a/glicine-demo
  const appId = installed.apps[0];
  d.prepare("UPDATE apps SET slug = 'glicine-demo', published = 1 WHERE id = ?").run(appId);
  const spec = JSON.parse((d.prepare("SELECT spec FROM apps WHERE id = ?").get(appId) as { spec: string }).spec) as AppSpec;
  const requests = findEntity(spec, "booking_requests")!;
  const stays = findEntity(spec, "stays")!;
  const reviews = findEntity(spec, "reviews")!;
  const t0 = now();
  const backdate = (id: string, when: number) => d.prepare("UPDATE records SET created_at = ?, updated_at = ? WHERE id = ?").run(when, when, id);

  // Stays over the last month and the next weeks.
  const stayPlan: [number, number, string, string, number, boolean][] = [
    // [check-in offset days, nights, room, status, total, deposit paid]
    [-28, 2, "Camera matrimoniale", "Partito", 260, true],
    [-24, 3, "Camera doppia", "Partito", 345, true],
    [-20, 2, "Camera familiare", "Partito", 380, true],
    [-15, 2, "Camera matrimoniale", "No-show", 250, false],
    [-12, 4, "Camera tripla", "Partito", 600, true],
    [-6, 2, "Camera doppia", "Partito", 230, true],
    [-1, 3, "Camera matrimoniale", "In casa", 390, true],
    [1, 2, "Camera familiare", "Confermato", 400, true],
    [3, 3, "Camera doppia", "Confermato", 345, true],
    [8, 2, "Camera tripla", "Confermato", 300, false],
    [15, 4, "Camera matrimoniale", "Confermato", 520, true],
    [22, 2, "Camera doppia", "Confermato", 230, false],
  ];
  stayPlan.forEach(([offset, nights, room, status, total, paid], i) => {
    const [guest, email, phone, channel] = GUESTS[i];
    const ci = t0 + offset * DAY;
    const r = createRecord(workspaceId, appId, stays, {
      guest, email, phone, room, channel, status, total,
      check_in: iso(ci), check_out: iso(ci + nights * DAY), guests: room === "Camera familiare" ? 4 : room === "Camera tripla" ? 3 : 2,
      deposit: Math.round(total * 0.3), deposit_paid: paid,
      review_requested: status === "Partito" && offset < -5,
    });
    backdate(r.id, ci - 20 * DAY);
  });

  // Booking requests: a few new ones from the public form, others already handled.
  const reqPlan: [number, string, string][] = [
    [0, "Nuova", "Arriviamo in treno, è lontana la stazione?"],
    [-1, "Nuova", ""],
    [-2, "Proposta inviata", "Anniversario di matrimonio: possibile una sorpresa in camera?"],
    [-4, "Confermata", ""],
    [-6, "Non disponibile", ""],
    [-9, "Confermata", "Viaggiamo con un cane piccolo."],
    [-13, "Proposta inviata", ""],
    [-18, "Annullata", ""],
  ];
  reqPlan.forEach(([offset, status, message], i) => {
    const [name, email, phone] = GUESTS[(i + 4) % GUESTS.length];
    const arrive = t0 + (offset + 30 + i * 5) * DAY;
    const r = createRecord(
      workspaceId, appId, requests,
      { name, email, phone, check_in: iso(arrive), check_out: iso(arrive + 2 * DAY), guests: 2, language: email.endsWith(".it") ? "Italiano" : email.endsWith(".de") ? "Deutsch" : "English", message, status },
      "public_form"
    );
    backdate(r.id, t0 + offset * DAY - (i % 2 ? 3 : 14) * 3600e3);
  });

  // Reviews with replies drafted by the assistant.
  const revPlan: [string, string, number, string, string][] = [
    ["Anna Bianchi", "Google", 5, "Posizione perfetta e colazione buonissima. Giulia gentilissima!", "Risposto"],
    ["Thomas Müller", "Booking.com", 9, "Sehr sauber, tolle Lage, freundliche Gastgeberin.", "Risposto"],
    ["Sarah Johnson", "Google", 5, "Lovely rooftop view and great local tips.", "Risposto"],
    ["Claire Martin", "Airbnb", 4, "Très bien situé, un peu de bruit le samedi soir.", "Bozza pronta"],
    ["Luca Ferri", "Google", 5, "Tutto perfetto, torneremo per il Palio.", "Da rispondere"],
  ];
  revPlan.forEach(([guest, platform, rating, text, status], i) => {
    const r = createRecord(workspaceId, appId, reviews, {
      guest, platform, rating, text, status, date: iso(t0 - (20 - i * 4) * DAY),
      reply: status === "Da rispondere" ? "" : `Grazie ${guest.split(" ")[0]}! Siamo felici che il soggiorno ti sia piaciuto. Ti aspettiamo di nuovo a Siena.`,
    });
    backdate(r.id, t0 - (20 - i * 4) * DAY);
  });

  // Guest conversations over 30 days, many in the evening or at night (sample data for Results).
  const manager = d.prepare("SELECT id FROM agents WHERE workspace_id = ? AND role = 'manager'").get(workspaceId) as { id: string };
  const insConv = d.prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES (?,?,?,'agent',?,?,?,?,?)");
  const insMsg = d.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)");
  for (let i = 0; i < 52; i++) {
    const dayStart = new Date(t0 - Math.floor((i * 30) / 52) * DAY);
    dayStart.setHours([8, 11, 15, 19, 21, 22, 23, 6][i % 8], (i * 7) % 60, 0, 0);
    const when = Math.min(dayStart.getTime(), t0 - 60e3);
    const channel = i % 3 === 0 ? "whatsapp" : i % 7 === 0 ? "email" : "widget";
    const id = newId();
    const q = QUESTIONS[i % QUESTIONS.length];
    insConv.run(id, workspaceId, manager.id, channel, `demo-it-${i}`, q, when, when);
    insMsg.run(id, "user", JSON.stringify(q), when);
    insMsg.run(id, "assistant", JSON.stringify([{ type: "text", text: "(risposta demo)" }]), when + 5000);
  }

  // Outbox: pre-arrival reminders and review requests, most already sent.
  const insOut = d.prepare("INSERT INTO outbox (workspace_id, channel, recipient, subject, body, status, created_at) VALUES (?,?,?,?,?,?,?)");
  const reminder = (n: string) => `Ciao ${n}, ti aspettiamo domani al B&B Il Glicine! Check-in dalle 14:00 alle 20:00, Via dei Pellegrini 12. Ricorda i documenti d'identità. A che ora pensi di arrivare?`;
  const reviewAsk = (n: string) => `Ciao ${n}, grazie per aver soggiornato da noi! Se ti va, lasciaci una recensione: https://g.page/r/ilglicine-demo/review. A presto, Giulia`;
  for (let i = 0; i < 7; i++) {
    const [name, email] = GUESTS[i];
    insOut.run(workspaceId, "email", email, "Il tuo arrivo di domani", reminder(name.split(" ")[0]), i < 6 ? "sent" : "pending", t0 - (28 - i * 4) * DAY);
  }
  for (let i = 0; i < 5; i++) {
    const [name, email] = GUESTS[i];
    insOut.run(workspaceId, "email", email, "Grazie per il soggiorno", reviewAsk(name.split(" ")[0]), i < 4 ? "sent" : "pending", t0 - (24 - i * 4) * DAY);
  }

  console.log("Italian demo created:", EMAIL, "/ demo12345 · public form: /a/glicine-demo");
}
