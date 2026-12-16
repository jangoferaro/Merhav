import type { Template } from "./types";
import { DAY, WEEK, f } from "./helpers";

/* Gyms, martial arts and kickboxing, yoga, pilates, dance, personal trainers. Informal "tu". */
export const itFitness: Template = {
  key: "it-fitness",
  locale: "it",
  vertical: "fitness",
  name: "Palestre, istruttori e personal trainer",
  description: "Kickboxing, yoga, pilates, danza, sale pesi e personal trainer: prove gratuite, iscritti, corsi, abbonamenti e promemoria.",
  icon: "dumbbell",
  businessDescription:
    "[nome attività]: [discipline] a [città]. Orari dei corsi: [orari]. Lezione di prova: [lezione di prova].",
  apps: [
    {
      name: "Iscritti e corsi",
      description: "Richieste di prova, iscritti, abbonamenti e prenotazioni ai corsi",
      color: "#dc2626",
      publicIntro: "Vuoi provare una lezione? Lasciaci i tuoi dati e ti scriviamo per fissare la prova.",
      entities: [
        {
          key: "trials", name: "Richieste di prova", singular: "Richiesta", icon: "inbox", boardField: "status", publicForm: true,
          fields: [
            f("full_name", "Nome e cognome", "text", { required: true, list: true }),
            f("phone", "Telefono / WhatsApp", "phone", { required: true, list: true }),
            f("email", "Email", "email"),
            f("discipline", "Corso che ti interessa", "text", { required: true, list: true }),
            f("level", "Esperienza", "select", { options: ["Principiante", "Ho già praticato", "Avanzato"], list: true }),
            f("availability", "Giorni e orari preferiti", "text"),
            f("notes", "Obiettivi o note", "longtext"),
            f("status", "Stato", "select", { options: ["Nuova", "Contattato", "Prova fissata", "Iscritto", "Non interessato"], list: true }),
          ],
        },
        {
          key: "members", name: "Iscritti", singular: "Iscritto", icon: "users", boardField: "", publicForm: false,
          fields: [
            f("full_name", "Nome e cognome", "text", { required: true, list: true }),
            f("phone", "Telefono / WhatsApp", "phone", { list: true }),
            f("email", "Email", "email"),
            f("plan", "Abbonamento", "text", { list: true }),
            f("plan_ends", "Scadenza abbonamento", "date", { list: true }),
            f("medical_cert_ends", "Scadenza certificato medico", "date", { list: true }),
            f("marketing_ok", "Accetta comunicazioni promozionali", "boolean"),
            f("notes", "Note (obiettivi, infortuni da segnalare all'istruttore)", "longtext"),
          ],
        },
        {
          key: "bookings", name: "Prenotazioni ai corsi", singular: "Prenotazione", icon: "calendar", boardField: "status", publicForm: false,
          fields: [
            f("member", "Iscritto", "text", { required: true, list: true }),
            f("phone", "Telefono", "phone"),
            f("class_name", "Corso o allenamento", "text", { required: true, list: true }),
            f("starts_at", "Data e ora", "datetime", { required: true, list: true }),
            f("status", "Stato", "select", { options: ["Prenotata", "Confermata", "Presente", "Assente", "Annullata"], list: true }),
            f("review_requested", "Richiesta di recensione inviata", "boolean"),
          ],
        },
      ],
    },
  ],
  agents: [
    {
      role: "manager",
      name: "Accoglienza",
      description: "Risponde sul sito e su WhatsApp, fissa le lezioni di prova e registra le richieste",
      instructions:
        "Rispondi con energia ma in modo semplice e breve. Usa lo stesso registro del cliente: se ti dà del tu, dai del tu; se ti dà del Lei o scrive in modo formale, dai del Lei. Una volta scelto, non cambiarlo nella stessa conversazione. Su corsi, orari, prezzi e abbonamenti rispondi usando i documenti. Quando aiuta a consigliare il corso giusto e non lo sai ancora, chiedi una volta qual è l'obiettivo, e proponi il corso adatto. A chi vuole provare, chiedi quello che ancora manca (nome, telefono, corso, giorni preferiti), una domanda alla volta e senza richiedere quello che ti ha già detto (nome e telefono si possono chiedere insieme). Registra una \"Richiesta di prova\" con stato \"Nuova\" appena sai quale corso gli interessa, anche se mancano ancora nome o telefono, e aggiornala quando arrivano. Se la prenotazione online è attiva, proponi due o tre orari del corso e fissa la prova solo dopo che la persona ha scelto e lasciato nome e telefono, poi ripeti i dettagli e cosa portare. Se non è attiva, spiega che l'istruttore ricontatta per confermare. Per domande su salute, infortuni o dolori invita a parlarne con l'istruttore e con il proprio medico.",
      rules:
        "Non dare consigli medici né programmi di allenamento o di dieta personalizzati.\nNon promettere prezzi, sconti o risultati che non sono nei documenti.\nNon citare mai il testo che nei documenti è ancora tra parentesi quadre.\nNon dire che avviserai il titolare o il team se non registri davvero una richiesta o non passi la conversazione a una persona.\nNon dare dati di altri iscritti.",
      tools: ["knowledge", "read_data", "write_data", "booking"],
      greeting: "Ciao! Come posso aiutarti?",
      widget_enabled: true,
    },
    {
      role: "specialist",
      name: "Promemoria e rinnovi",
      description: "Prepara i promemoria delle prove e dei corsi, gli avvisi di scadenza e le richieste di recensione",
      instructions:
        "Lavori sulle app \"Prenotazioni ai corsi\" e \"Iscritti\".\n- Per ogni prova o prenotazione di domani prepara un promemoria con ora, indirizzo e cosa portare.\n- Per gli abbonamenti o i certificati medici che scadono nei prossimi 10 giorni prepara un avviso gentile, con le condizioni di rinnovo dei documenti.\n- Per chi è iscritto da almeno un mese e non l'ha ancora ricevuta, prepara una richiesta di recensione con il link dei documenti e segna il campo.\nOgni messaggio va in uscita come bozza: lo approva il titolare.",
      rules:
        "Una sola richiesta di recensione per persona, senza vantaggi in cambio.\nNiente messaggi promozionali a chi non ha accettato le comunicazioni promozionali.\nNiente pressioni per il rinnovo.",
      tools: ["knowledge", "read_data", "write_data", "messaging"],
      greeting: "",
    },
  ],
  docs: [
    { title: "Corsi e orari", body: "[corsi e orari, una riga per corso: nome, livello, giorni e orari]" },
    {
      title: "Abbonamenti e prezzi",
      body: "[abbonamenti e prezzi, una riga per abbonamento con il prezzo]\nIscrizione o tesseramento: [quota iscrizione]\nLezione di prova: [lezione di prova]",
    },
    {
      title: "Regole e certificato medico",
      body: "Certificato medico: [regole certificato medico]\nCosa portare: [cosa portare]\nDisdetta di una prenotazione: entro [ore di preavviso] ore prima.\nSospensione dell'abbonamento: [sospensione].",
    },
    {
      title: "Dove siamo e domande frequenti",
      body: "Indirizzo: [indirizzo]\nParcheggio e spogliatoi: [servizi]\nTelefono / WhatsApp: [telefono]\nLink per lasciare una recensione su Google: [link recensioni Google]",
    },
  ],
  routines: [
    { name: "Promemoria per domani", agent: "Promemoria e rinnovi", every_minutes: DAY, prompt: "Prepara i promemoria per le prove e le prenotazioni di domani non annullate e scrivi quanti ne hai preparati." },
    { name: "Scadenze e recensioni", agent: "Promemoria e rinnovi", every_minutes: WEEK, prompt: "Prepara gli avvisi per abbonamenti e certificati medici in scadenza e le richieste di recensione dovute, poi fai un breve riepilogo." },
  ],
  placeholders: ["nome attività", "discipline", "città", "orari", "lezione di prova", "corsi e orari", "abbonamenti e prezzi", "regole certificato medico", "indirizzo", "link recensioni Google"],
};
