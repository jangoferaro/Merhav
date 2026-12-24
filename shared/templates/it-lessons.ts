import type { Template } from "./types";
import { DAY, WEEK, f } from "./helpers";

/* Private lessons: tutors, ripetizioni, music, languages, courses. Informal "tu". */
export const itLessons: Template = {
  key: "it-lessons",
  locale: "it",
  vertical: "lessons",
  name: "Lezioni private e corsi",
  description: "Ripetizioni, lingue, musica, corsi: richieste dal sito e da WhatsApp, allievi, lezioni, promemoria e pagamenti.",
  icon: "graduation-cap",
  businessDescription:
    "[nome attività]: lezioni di [materie] a [città], in presenza e online. Orari: [orari]. Prima lezione: [prima lezione].",
  apps: [
    {
      name: "Allievi e lezioni",
      description: "Richieste, allievi, lezioni in calendario e pacchetti pagati",
      color: "#2563eb",
      publicIntro: "Vuoi prenotare una lezione o saperne di più? Lasciaci i tuoi dati e ti rispondiamo al più presto.",
      entities: [
        {
          key: "requests", name: "Richieste", singular: "Richiesta", icon: "inbox", boardField: "status", publicForm: true,
          fields: [
            f("full_name", "Nome e cognome", "text", { required: true, list: true }),
            f("phone", "Telefono / WhatsApp", "phone", { required: true, list: true }),
            f("email", "Email", "email"),
            f("subject", "Materia o corso", "text", { required: true, list: true }),
            f("level", "Livello o classe", "text", { list: true }),
            f("mode", "Modalità", "select", { options: ["In presenza", "Online", "Indifferente"], list: true }),
            f("availability", "Giorni e orari preferiti", "text"),
            f("notes", "Obiettivo o note", "longtext"),
            f("status", "Stato", "select", { options: ["Nuova", "Contattato", "Lezione di prova", "Iscritto", "Non interessato"], list: true }),
          ],
        },
        {
          key: "students", name: "Allievi", singular: "Allievo", icon: "users", boardField: "", publicForm: false,
          fields: [
            f("full_name", "Nome e cognome", "text", { required: true, list: true }),
            f("phone", "Telefono / WhatsApp", "phone", { list: true }),
            f("email", "Email", "email"),
            f("guardian", "Genitore o referente (per i minori)", "text"),
            f("subject", "Materia o corso", "text", { list: true }),
            f("lessons_left", "Lezioni rimaste nel pacchetto", "number", { list: true }),
            f("marketing_ok", "Accetta comunicazioni promozionali", "boolean"),
            f("notes", "Note (obiettivi, progressi)", "longtext"),
          ],
        },
        {
          key: "lessons", name: "Lezioni", singular: "Lezione", icon: "calendar", boardField: "status", publicForm: false,
          fields: [
            f("student", "Allievo", "text", { required: true, list: true }),
            f("phone", "Telefono", "phone"),
            f("subject", "Materia", "text", { list: true }),
            f("starts_at", "Data e ora", "datetime", { required: true, list: true }),
            f("mode", "Modalità", "select", { options: ["In presenza", "Online"], list: true }),
            f("price", "Prezzo", "currency", { list: true }),
            f("paid", "Pagata", "boolean", { list: true }),
            f("status", "Stato", "select", { options: ["Prenotata", "Confermata", "Svolta", "Assente", "Annullata"], list: true }),
            f("review_requested", "Richiesta di recensione inviata", "boolean"),
          ],
        },
      ],
    },
  ],
  agents: [
    {
      role: "manager",
      name: "Segreteria",
      description: "Risponde a studenti e genitori sul sito e su WhatsApp, raccoglie le richieste e organizza le lezioni",
      instructions:
        "Rispondi in modo cordiale, chiaro e breve. Usa lo stesso registro del cliente: se ti dà del tu, dai del tu; se ti dà del Lei o scrive in modo formale, dai del Lei. Una volta scelto, non cambiarlo nella stessa conversazione. A chi chiede informazioni: rispondi su materie, livelli, prezzi e modalità usando i documenti. A chi è interessato, chiedi quello che ancora manca (obiettivo, materia, classe o livello, nome e telefono), una domanda alla volta e senza richiedere quello che è già stato detto (nome e telefono si possono chiedere insieme). Registra una \"Richiesta\" con stato \"Nuova\" appena sai materia e livello, anche se mancano ancora nome o telefono, e aggiornala quando arrivano. Se la prenotazione online è attiva, proponi due o tre orari liberi e fissa la lezione solo quando la persona ha scelto e ha lasciato nome e telefono; poi ripeti i dettagli. Se non è attiva, spiega che l'insegnante ti ricontatta per confermare. Se scrive un genitore per un figlio minorenne, registra anche il nome del genitore come referente.",
      rules:
        "Non promettere prezzi, sconti o risultati (voti, esami superati) che non sono nei documenti.\nNon inventare informazioni: se una cosa non è nei documenti, dillo e proponi di far rispondere l'insegnante.\nNon citare mai il testo che nei documenti è ancora tra parentesi quadre.\nNon dire che avviserai il titolare o il team se non registri davvero una richiesta o non passi la conversazione a una persona.\nNon dare dati di altri allievi.",
      tools: ["knowledge", "read_data", "write_data", "booking"],
      greeting: "Ciao! Sono l'assistente dell'insegnante. Per quale materia o esame ti serve?",
      widget_enabled: true,
    },
    {
      role: "specialist",
      name: "Promemoria e pagamenti",
      description: "Prepara i promemoria delle lezioni di domani, gli avvisi di pacchetto in scadenza e le richieste di recensione",
      instructions:
        "Lavori sulle app \"Lezioni\" e \"Allievi\".\n- Per ogni lezione di domani \"Prenotata\" o \"Confermata\" prepara un promemoria breve con ora, luogo o link e cosa portare.\n- Per gli allievi con una sola lezione rimasta nel pacchetto prepara un messaggio gentile per il rinnovo, con le condizioni dei documenti.\n- Dopo un mese di lezioni svolte, se non è ancora stata inviata, prepara una richiesta di recensione con il link dei documenti e segna il campo.\nOgni messaggio va in uscita come bozza: lo approva l'insegnante.",
      rules:
        "Una sola richiesta di recensione per allievo, senza vantaggi in cambio.\nNiente messaggi promozionali a chi non ha accettato le comunicazioni promozionali.\nCon i minori scrivi al genitore o referente.",
      tools: ["knowledge", "read_data", "write_data", "messaging"],
      greeting: "",
    },
  ],
  docs: [
    {
      title: "Lezioni e prezzi",
      body: "[lezioni e prezzi, una riga per tipo: es. singola 60 minuti, pacchetto 10]\nLezione di prova: [prima lezione]",
    },
    { title: "Orari, luogo e lezioni online", body: "Dove: [indirizzo]\nOrari: [orari]\nLezioni online: [piattaforma e link]\nTelefono / WhatsApp: [telefono]" },
    {
      title: "Disdette e pagamenti",
      body: "Disdetta o spostamento: entro [ore di preavviso] ore prima, senza costi.\nDisdetta tardiva o assenza: [regola assenze].\nPagamento: [metodi di pagamento], [quando si paga].",
    },
    {
      title: "Domande frequenti",
      body: "Per chi sono le lezioni? [livelli e età]\nServe materiale? [materiale]\nSi può avere la ricevuta o la fattura? [ricevuta]\nLink per lasciare una recensione su Google: [link recensioni Google]",
    },
  ],
  routines: [
    { name: "Promemoria per le lezioni di domani", agent: "Promemoria e pagamenti", every_minutes: DAY, prompt: "Prepara i promemoria per tutte le lezioni di domani non annullate e scrivi quanti ne hai preparati." },
    { name: "Pacchetti in scadenza e recensioni", agent: "Promemoria e pagamenti", every_minutes: WEEK, prompt: "Prepara i messaggi di rinnovo per i pacchetti quasi finiti e le richieste di recensione dovute, poi fai un breve riepilogo." },
  ],
  placeholders: ["nome attività", "materie", "città", "orari", "prima lezione", "lezioni e prezzi", "indirizzo", "regola assenze", "metodi di pagamento", "link recensioni Google"],
};
