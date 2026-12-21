import type { AppSpec, Entity } from "../appSpec";
import type { Template, TemplateAgent, TemplateDoc, TemplateRoutine } from "./types";

/*
 * Italian hospitality templates: B&B / affittacamere and agriturismo.
 * Written for the owner of a small structure (2-15 rooms), informal "tu".
 * Text in [square brackets] is for the owner to fill in; the agents are told
 * never to quote it to a guest.
 */

const DAY = 24 * 60;

const ROOMS = ["Camera doppia", "Camera matrimoniale", "Camera tripla", "Camera familiare", "Indifferente"];
const LANGUAGES = ["Italiano", "English", "Deutsch", "Français", "Español", "Altra"];
const CHANNELS = ["Diretto (sito)", "WhatsApp", "Telefono", "Email", "Booking.com", "Airbnb", "Altro"];

const requests: Entity = {
  key: "booking_requests",
  name: "Richieste di prenotazione",
  singular: "Richiesta",
  icon: "inbox",
  boardField: "status",
  publicForm: true,
  fields: [
    { key: "name", label: "Nome e cognome", type: "text", required: true, options: [], showInList: true },
    { key: "email", label: "Email", type: "email", required: true, options: [], showInList: true },
    { key: "phone", label: "Telefono / WhatsApp", type: "phone", required: false, options: [], showInList: false },
    { key: "check_in", label: "Arrivo", type: "date", required: true, options: [], showInList: true },
    { key: "check_out", label: "Partenza", type: "date", required: true, options: [], showInList: true },
    { key: "guests", label: "Numero di ospiti", type: "number", required: true, options: [], showInList: true },
    { key: "room", label: "Camera preferita", type: "select", required: false, options: ROOMS, showInList: false },
    { key: "language", label: "Lingua", type: "select", required: false, options: LANGUAGES, showInList: false },
    { key: "message", label: "Richieste particolari", type: "longtext", required: false, options: [], showInList: false },
    { key: "status", label: "Stato", type: "select", required: true, options: ["Nuova", "Proposta inviata", "Confermata", "Non disponibile", "Annullata"], showInList: true },
  ],
};

const stays: Entity = {
  key: "stays",
  name: "Soggiorni",
  singular: "Soggiorno",
  icon: "bed-double",
  boardField: "status",
  publicForm: false,
  fields: [
    { key: "guest", label: "Ospite", type: "text", required: true, options: [], showInList: true },
    { key: "email", label: "Email", type: "email", required: false, options: [], showInList: false },
    { key: "phone", label: "Telefono / WhatsApp", type: "phone", required: false, options: [], showInList: false },
    { key: "room", label: "Camera", type: "select", required: false, options: ROOMS.slice(0, -1), showInList: true },
    { key: "check_in", label: "Check-in", type: "date", required: true, options: [], showInList: true },
    { key: "check_out", label: "Check-out", type: "date", required: true, options: [], showInList: true },
    { key: "guests", label: "Ospiti", type: "number", required: false, options: [], showInList: false },
    { key: "total", label: "Totale", type: "currency", required: false, options: [], showInList: true },
    { key: "deposit", label: "Caparra", type: "currency", required: false, options: [], showInList: false },
    { key: "deposit_paid", label: "Caparra ricevuta", type: "boolean", required: false, options: [], showInList: true },
    { key: "channel", label: "Canale", type: "select", required: false, options: CHANNELS, showInList: true },
    { key: "arrival_time", label: "Orario di arrivo previsto", type: "text", required: false, options: [], showInList: false },
    { key: "review_requested", label: "Richiesta di recensione inviata", type: "boolean", required: false, options: [], showInList: false },
    { key: "notes", label: "Note", type: "longtext", required: false, options: [], showInList: false },
    { key: "status", label: "Stato", type: "select", required: true, options: ["Confermato", "In casa", "Partito", "Non arrivato", "Annullato"], showInList: true },
  ],
};

const reviews: Entity = {
  key: "reviews",
  name: "Recensioni",
  singular: "Recensione",
  icon: "star",
  boardField: "status",
  publicForm: false,
  fields: [
    { key: "guest", label: "Ospite", type: "text", required: false, options: [], showInList: true },
    { key: "platform", label: "Piattaforma", type: "select", required: true, options: ["Google", "Booking.com", "Airbnb", "TripAdvisor", "Altro"], showInList: true },
    { key: "rating", label: "Voto", type: "number", required: false, options: [], showInList: true },
    { key: "date", label: "Data", type: "date", required: false, options: [], showInList: true },
    { key: "text", label: "Testo", type: "longtext", required: false, options: [], showInList: false },
    { key: "reply", label: "Risposta", type: "longtext", required: false, options: [], showInList: false },
    { key: "status", label: "Stato", type: "select", required: true, options: ["Da rispondere", "Bozza pronta", "Risposto"], showInList: true },
  ],
};

const experiences: Entity = {
  key: "experiences",
  name: "Degustazioni ed esperienze",
  singular: "Prenotazione esperienza",
  icon: "wine",
  boardField: "status",
  publicForm: true,
  fields: [
    { key: "name", label: "Nome e cognome", type: "text", required: true, options: [], showInList: true },
    { key: "email", label: "Email", type: "email", required: true, options: [], showInList: false },
    { key: "phone", label: "Telefono / WhatsApp", type: "phone", required: false, options: [], showInList: true },
    { key: "experience", label: "Esperienza", type: "select", required: true, options: ["Degustazione", "Cena in agriturismo", "Visita all'azienda", "Corso di cucina", "Altro"], showInList: true },
    { key: "date", label: "Data", type: "date", required: true, options: [], showInList: true },
    { key: "people", label: "Persone", type: "number", required: true, options: [], showInList: true },
    { key: "staying", label: "Sei ospite da noi?", type: "boolean", required: false, options: [], showInList: false },
    { key: "notes", label: "Allergie o richieste", type: "longtext", required: false, options: [], showInList: false },
    { key: "status", label: "Stato", type: "select", required: true, options: ["Nuova", "Confermata", "Completata", "Annullata"], showInList: true },
  ],
};

const bookingApp = (extra: Entity[], intro: string, color: string): AppSpec => ({
  name: "Prenotazioni e ospiti",
  description: "Richieste di prenotazione dal sito, soggiorni, caparre e recensioni in un unico posto.",
  color,
  entities: [requests, stays, ...extra, reviews],
  publicIntro: intro,
});

const GUEST_RULES = `Non confermare mai una prenotazione, una disponibilità o un prezzo: li conferma solo il titolare.
Non inventare informazioni: se una cosa non è nei documenti, dillo e proponi di far rispondere il titolare.
Non dire che avviserai il titolare o il team se non registri davvero una richiesta o non passi la conversazione a una persona.
Non citare mai il testo che nei documenti è ancora tra parentesi quadre: sono dati che il titolare deve ancora inserire.
Non chiedere né accettare dati di carte di pagamento in chat.
Non chiedere i documenti d'identità in chat: si mostrano all'arrivo.
Non offrire sconti, omaggi o vantaggi in cambio di una recensione.
Se un ospite è scontento o c'è un problema in camera, scusati, registra il problema e avvisa subito il titolare.`;

const concierge = (kind: string): TemplateAgent => ({
  name: "Concierge",
  role: "manager",
  description: `Risponde agli ospiti di ${kind} sul sito, su WhatsApp e via email, raccoglie le richieste di prenotazione e passa il lavoro ai colleghi.`,
  instructions: `Sei il concierge virtuale della struttura. Rispondi in modo caldo, breve e preciso, nella lingua dell'ospite.
Usa lo stesso registro dell'ospite: se ti dà del tu, dai del tu; se ti dà del Lei o scrive in modo formale, dai del Lei. Una volta scelto, non cambiarlo nella stessa conversazione.
1. Domande su camere, servizi, check-in, regole della casa, zona: rispondi usando i documenti della struttura.
2. Richiesta di disponibilità o prezzo: chiedi date di arrivo e partenza, numero di ospiti ed email (e telefono se vuole WhatsApp), una domanda alla volta e senza richiedere quello che è già stato detto. Appena conosci date e numero di ospiti registra subito una "Richiesta di prenotazione" con stato "Nuova", anche prima dell'email, e aggiornala quando arrivano i contatti. Spiega che il titolare risponde entro [tempo di risposta]. Se i prezzi indicativi sono nei documenti puoi citarli come "a partire da", chiarendo che la conferma arriva dal titolare.
3. Cambi o annullamenti di soggiorni già confermati: raccogli i dettagli e passa allo specialista Prenotazioni.
4. Domande sulle recensioni o su un soggiorno appena concluso: passa allo specialista Recensioni.
5. Se l'ospite prenota direttamente, ricorda con garbo i vantaggi della prenotazione diretta indicati nei documenti (se ci sono).`,
  rules: GUEST_RULES,
  tools: ["knowledge", "read_data", "write_data", "messaging"],
  greeting: "Ciao e benvenuto! Sono l'assistente virtuale della struttura. Chiedimi di camere, disponibilità, check-in o della zona. I can also help in English.",
  widget_enabled: true,
});

const reservations: TemplateAgent = {
  name: "Prenotazioni",
  role: "specialist",
  description: "Prepara proposte, conferme e promemoria pre-arrivo per ridurre i mancati arrivi. Tutto passa dal titolare prima dell'invio.",
  instructions: `Lavori sulle app "Richieste di prenotazione" e "Soggiorni".
- Proposta: per una richiesta "Nuova" prepara una bozza di risposta con il prezzo che il titolare ha indicato (se non c'è, non inventarlo: lascia il prezzo in bianco e scrivilo nella nota al titolare), le condizioni di caparra e di cancellazione dei documenti, e come confermare.
- Conferma: quando il titolare conferma, crea il "Soggiorno" (stato "Confermato") e prepara la mail di conferma con date, camera, totale, caparra e modalità di pagamento.
- Promemoria pre-arrivo (il giorno prima): orario di check-in, indirizzo e come arrivare, parcheggio, documenti d'identità da portare, tassa di soggiorno, e chiedi l'orario di arrivo previsto. È il modo principale per evitare i mancati arrivi.
- Ospite non arrivato: se un ospite non arriva entro l'orario indicato, segna "Non arrivato" solo su richiesta del titolare.
Scrivi nella lingua dell'ospite e con lo stesso registro (tu o Lei) che ha usato lui. Ogni messaggio va in uscita come bozza: il titolare lo approva.`,
  rules: GUEST_RULES,
  tools: ["knowledge", "read_data", "write_data", "messaging"],
  greeting: "",
};

const reviewer: TemplateAgent = {
  name: "Recensioni",
  role: "specialist",
  description: "Chiede una recensione a ogni ospite dopo la partenza e prepara le risposte alle recensioni, nel rispetto delle regole italiane.",
  instructions: `Lavori sulle app "Soggiorni" e "Recensioni".
- Dopo il check-out prepara UNA richiesta di recensione per ogni ospite partito, con il link [link recensioni Google]. Ringrazia per il soggiorno, in modo personale e breve. Poi segna "Richiesta di recensione inviata".
- Chiedi la recensione a tutti gli ospiti allo stesso modo, che il soggiorno sia andato bene o male: non scegliere solo i contenti.
- Risposte alle recensioni: ringrazia per nome, riprendi un dettaglio concreto, e per le critiche rispondi con calma, senza discutere. Scrivi cosa farà la struttura solo se è nei documenti o te l'ha detto il titolare; altrimenti non promettere nulla e, accanto alla bozza, chiedi al titolare cosa vuole aggiungere. Non inventare verifiche, lavori o rimborsi. Mai rivelare dati personali dell'ospite.
- Se una recensione sembra di qualcuno che non ha soggiornato, segnalalo al titolare.`,
  rules: `Chiedi recensioni solo a chi ha davvero soggiornato, ed entro 30 giorni dalla partenza.
Non offrire mai sconti, omaggi o altri vantaggi in cambio di una recensione, né chiedere di modificarne una.
Non scrivere recensioni a nome di nessuno.
Ogni messaggio è una bozza in uscita: lo invia il titolare.`,
  tools: ["knowledge", "read_data", "write_data", "messaging"],
  greeting: "",
};

const routines: TemplateRoutine[] = [
  {
    name: "Promemoria per gli arrivi di domani",
    agent: "Prenotazioni",
    every_minutes: DAY,
    prompt: `Guarda i "Soggiorni" con check-in domani e stato "Confermato". Per ognuno prepara in uscita il promemoria pre-arrivo, nella lingua dell'ospite, per email. Se c'è solo il telefono, preparalo per WhatsApp e scrivi al titolare che va inviato dal suo telefono: fuori dalle 24 ore dall'ultimo messaggio dell'ospite WhatsApp accetta solo modelli approvati. Non prepararlo due volte per lo stesso soggiorno.`,
  },
  {
    name: "Richieste di recensione",
    agent: "Recensioni",
    every_minutes: DAY,
    prompt: `Guarda i "Soggiorni" in stato "Partito" con check-out negli ultimi 7 giorni e "Richiesta di recensione inviata" non segnata. Per ognuno prepara in uscita la richiesta di recensione e segna il campo. Salta i soggiorni partiti da più di 30 giorni.`,
  },
  {
    name: "Richieste senza risposta",
    agent: "Concierge",
    every_minutes: 6 * 60,
    prompt: `Controlla le "Richieste di prenotazione" in stato "Nuova" ricevute da più di 3 ore. Se ce ne sono, scrivi un breve riepilogo per il titolare (nome, date, ospiti) così può rispondere subito: una risposta veloce vale una prenotazione.`,
  },
];

const PLACEHOLDERS = [
  "nome struttura",
  "indirizzo",
  "tempo di risposta",
  "orario check-in",
  "orario check-out",
  "prezzi",
  "caparra",
  "condizioni di cancellazione",
  "tassa di soggiorno",
  "parcheggio",
  "link recensioni Google",
  "IBAN o link di pagamento",
];

// Every [field] has its own clear name: the owner sees it as a detail to fill in, and one value
// fills every place the same name appears. After the comma, a hint on what to write.
const commonDocs = (kind: string): TemplateDoc[] => [
  {
    title: "La struttura",
    body: `[nome struttura] è ${kind} a [località], [indirizzo].
Camere: [numero] camere. [camere, per ognuna: tipo, letti, bagno privato, vista, aria condizionata]
Colazione: [colazione, inclusa o no e orario]. Wi-Fi gratuito.
Parcheggio: [parcheggio, gratuito o a pagamento, privato o in strada, ZTL da evitare].
Animali: [animali, ammessi o no e a che condizioni].
Altri servizi: [altri servizi, es. piscina, giardino, biciclette].
Lingue parlate dal titolare: [lingue].
Contatti: [telefono], [email]. Il titolare risponde di solito entro [tempo di risposta].`,
  },
  {
    title: "Check-in e check-out",
    body: `Check-in: dalle [orario check-in] alle [orario fine check-in].
Arrivi più tardi: [arrivi in tarda serata, es. come accordarsi e entro che ora avvisare]. Codici e dati di accesso non vanno scritti qui: il titolare li invia di persona all'ospite con prenotazione confermata.
Check-out: entro le [orario check-out]. Deposito bagagli: [deposito bagagli, sì o no].
All'arrivo servono i documenti d'identità di tutti gli ospiti, per la registrazione degli alloggiati.
Chiediamo a tutti gli ospiti di comunicarci l'orario di arrivo previsto il giorno prima.`,
  },
  {
    title: "Prezzi, caparra e cancellazione",
    body: `Prezzi indicativi a notte: [prezzi, per camera e stagione]. I prezzi definitivi li conferma il titolare.
Soggiorno minimo: [soggiorno minimo, anche in alta stagione].
Caparra: [caparra, es. 30% del totale alla conferma]. Si paga con [IBAN o link di pagamento].
Saldo: [saldo, quando e come si paga: contanti, carta, Satispay].
Cancellazione: [condizioni di cancellazione, es. gratuita fino a 14 giorni prima].
Prenotando direttamente: [vantaggi della prenotazione diretta, es. check-out posticipato].`,
  },
  {
    title: "Tassa di soggiorno",
    body: `Tassa di soggiorno: [tassa di soggiorno, € a persona a notte, notti massime, esenzioni].
Si paga [pagamento tassa di soggiorno, all'arrivo o alla partenza], separatamente dal soggiorno.`,
  },
  {
    title: "Regole della casa",
    body: `Silenzio: [orari del silenzio, es. dalle 23 alle 8]. Vietato fumare nelle camere.
Ospiti esterni: [ospiti esterni, ammessi o no]. Feste ed eventi: non ammessi.
In caso di danni o problemi in camera, avvisaci subito al [telefono].`,
  },
  {
    title: "Come arrivare",
    body: `In auto: [come arrivare in auto, uscita autostrada, coordinate GPS].
In treno: [come arrivare in treno, stazione più vicina, distanza, taxi o navetta e costo].
Aeroporto più vicino: [aeroporto più vicino, e distanza].`,
  },
  {
    title: "Consigli sulla zona",
    body: `Ristoranti che consigliamo: [ristoranti consigliati, nome, tipo di cucina, distanza].
Da vedere: [luoghi da vedere, borghi, spiagge, musei, con il tempo di percorrenza].
Esperienze: [esperienze in zona, es. cantine, sentieri, mercati].
Farmacia, supermercato, bancomat: [servizi vicini].`,
  },
  {
    title: "Domande frequenti",
    body: `C'è l'aria condizionata? [aria condizionata, in quali camere]
Si può pagare con carta? [pagamento con carta]
C'è una culla o un letto per bambini? [culla per bambini, e costo]
Fate fattura? Sì, chiedi i dati di fatturazione (codice fiscale o partita IVA) prima della partenza.`,
  },
];

export const itBnb: Template = {
  key: "it-bnb",
  locale: "it",
  vertical: "hospitality",
  name: "B&B e affittacamere",
  description: "Richieste dal sito e da WhatsApp, conferme, promemoria pre-arrivo contro i mancati arrivi e richieste di recensione dopo la partenza.",
  icon: "bed-double",
  businessDescription: "B&B a [località] con [numero] camere. Ospiti italiani e stranieri. Vogliamo più prenotazioni dirette, meno mancati arrivi e più recensioni.",
  apps: [bookingApp([], "Chiedi la disponibilità per le tue date: ti rispondiamo al più presto con una proposta.", "#0e7490")],
  agents: [concierge("un B&B"), reservations, reviewer],
  docs: commonDocs("un B&B"),
  routines,
  placeholders: PLACEHOLDERS,
};

export const itAgriturismo: Template = {
  key: "it-agriturismo",
  locale: "it",
  vertical: "hospitality",
  name: "Agriturismo",
  description: "Come il B&B, più degustazioni, cene ed esperienze in azienda prenotabili dal sito.",
  icon: "wheat",
  businessDescription:
    "Agriturismo a [località] con [numero] camere/appartamenti, ristorante e prodotti dell'azienda. Ospiti italiani e stranieri. Vogliamo più prenotazioni dirette, meno mancati arrivi, più recensioni e più degustazioni.",
  apps: [
    bookingApp(
      [experiences],
      "Chiedi la disponibilità per un soggiorno o prenota una degustazione o una cena: ti rispondiamo al più presto.",
      "#4d7c0f"
    ),
  ],
  agents: [
    {
      ...concierge("un agriturismo"),
      instructions:
        concierge("un agriturismo").instructions +
        `\nCena: quando se ne parla, di' sempre giorni, orario e entro quando prenotare, come scritto nei documenti.\nDegustazioni, cene ed esperienze: chiedi esperienza, data, numero di persone, allergie ed email; registra una "Prenotazione esperienza" con stato "Nuova" appena sai esperienza, data e persone, e aggiornala con il resto. per allergie e intolleranze rispondi solo con quello che dicono i documenti, chiedi di segnalarle alla prenotazione e registra la richiesta. Il titolare la conferma.`,
    },
    reservations,
    reviewer,
  ],
  docs: [
    ...commonDocs("un agriturismo"),
    {
      title: "Ristorante e prodotti dell'azienda",
      body: `Cena: [orari ristorante], solo su prenotazione entro [prenotazione cena, entro che ora].
Menu e prezzo: [menu e prezzo cena, fisso o alla carta, prezzo a persona, bevande incluse o no].
Allergie e intolleranze: avvisaci alla prenotazione. [menu speciali, es. vegetariano, senza glutine].
Prodotti dell'azienda: [prodotti dell'azienda, es. olio, vino, formaggi, miele]. Vendita diretta e spedizioni: [vendita e spedizioni].`,
    },
    {
      title: "Degustazioni ed esperienze",
      body: `Degustazioni: [prezzi degustazioni, cosa include, durata, € a persona, giorni e orari].
Altre esperienze: [altre esperienze, es. visita all'azienda, corso di cucina, con prezzi].
Per gli ospiti che soggiornano da noi: [vantaggi per chi soggiorna].
Prenotazione obbligatoria con almeno [anticipo per le esperienze] di anticipo. Cancellazione: [cancellazione esperienze].`,
    },
  ],
  routines,
  placeholders: [...PLACEHOLDERS, "orari ristorante", "prezzi degustazioni"],
};
