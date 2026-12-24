import type { Template } from "./types";
import { DAY, WEEK, f } from "./helpers";

/* Hairdressers, barbers, beauticians, nails, brows, make-up. Informal "tu". */
export const itBeauty: Template = {
  key: "it-beauty",
  locale: "it",
  vertical: "beauty",
  name: "Parrucchieri, barbieri ed estetiste",
  description: "Saloni, barbieri, centri estetici, unghie e sopracciglia: richieste, clienti, appuntamenti, promemoria e recensioni.",
  icon: "scissors",
  businessDescription: "[nome attività]: [servizi] a [città]. Orari: [orari]. Indirizzo: [indirizzo]. Appuntamenti su WhatsApp o dal sito.",
  apps: [
    {
      name: "Clienti e appuntamenti",
      description: "Richieste, clienti, appuntamenti e recensioni",
      color: "#db2777",
      publicIntro: "Vuoi prendere un appuntamento? Lasciaci i tuoi dati e ti confermiamo l'orario al più presto.",
      entities: [
        {
          key: "requests", name: "Richieste", singular: "Richiesta", icon: "inbox", boardField: "status", publicForm: true,
          fields: [
            f("full_name", "Nome e cognome", "text", { required: true, list: true }),
            f("phone", "Telefono / WhatsApp", "phone", { required: true, list: true }),
            f("service", "Servizio richiesto", "text", { list: true }),
            f("preferred_time", "Giorno e orario preferiti", "text"),
            f("source", "Come ci hai conosciuto", "select", { options: ["Instagram", "Facebook", "Google", "Passaparola", "Altro"], list: true }),
            f("status", "Stato", "select", { options: ["Nuova", "Contattato", "Appuntamento fissato", "Non interessato"], list: true }),
            f("notes", "Note", "longtext"),
          ],
        },
        {
          key: "clients", name: "Clienti", singular: "Cliente", icon: "users", boardField: "", publicForm: false,
          fields: [
            f("full_name", "Nome e cognome", "text", { required: true, list: true }),
            f("phone", "Telefono / WhatsApp", "phone", { required: true, list: true }),
            f("email", "Email", "email"),
            f("birthday", "Compleanno", "date", { list: true }),
            f("last_visit", "Ultima visita", "date", { list: true }),
            f("marketing_ok", "Accetta comunicazioni promozionali", "boolean"),
            f("notes", "Note (preferenze, allergie)", "longtext"),
          ],
        },
        {
          key: "appointments", name: "Appuntamenti", singular: "Appuntamento", icon: "calendar", boardField: "status", publicForm: false,
          fields: [
            f("client_name", "Cliente", "text", { required: true, list: true }),
            f("phone", "Telefono", "phone", { list: true }),
            f("service", "Servizio", "text", { required: true, list: true }),
            f("starts_at", "Data e ora", "datetime", { required: true, list: true }),
            f("price", "Prezzo", "currency", { list: true }),
            f("status", "Stato", "select", { options: ["Fissato", "Confermato", "Venuto", "Non venuto", "Annullato"], list: true }),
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
      description: "Risponde ai clienti sul sito e su WhatsApp, registra le richieste e fissa gli appuntamenti",
      instructions:
        "Rispondi con calore, in modo breve e alla mano. Usa lo stesso registro del cliente: se ti dà del tu, dai del tu; se ti dà del Lei o scrive in modo formale, dai del Lei. Una volta scelto, non cambiarlo nella stessa conversazione. Su servizi, durata, prezzi e come prepararsi rispondi usando i documenti. Se vuole prenotare, chiedi quello che ancora manca (nome, telefono, giorno preferito), una domanda alla volta (nome e telefono si possono chiedere insieme). Registra una \"Richiesta\" con stato \"Nuova\" appena sai cosa gli serve, anche se mancano ancora nome o telefono, e aggiornala quando arrivano. Se la prenotazione online è attiva, controlla la disponibilità, proponi due o tre orari liberi e fissa l'appuntamento solo dopo che il cliente ha scelto e lasciato nome e telefono; poi ripeti i dettagli. Se non è attiva, registra la richiesta e spiega che ti ricontattiamo per confermare. Per domande su reazioni della pelle o problemi di salute rimanda al titolare.",
      rules:
        "Non promettere sconti o prezzi che non sono nel listino.\nNon dare consigli medici.\nNon citare mai il testo che nei documenti è ancora tra parentesi quadre.\nNon dire che avviserai il titolare o il team se non registri davvero una richiesta o non passi la conversazione a una persona.\nNon dare dati di altri clienti.",
      tools: ["knowledge", "read_data", "write_data", "booking"],
      greeting: "Ciao! 😊 Sono l'assistente virtuale. Posso aiutarti con servizi, prezzi o per fissare un appuntamento?",
      widget_enabled: true,
    },
    {
      role: "specialist",
      name: "Promemoria e recensioni",
      description: "Prepara i promemoria per gli appuntamenti di domani e le richieste di recensione dopo il servizio",
      instructions:
        "Lavori sull'app \"Appuntamenti\".\n- Per ogni appuntamento di domani \"Fissato\" o \"Confermato\" prepara un promemoria WhatsApp breve con ora e indirizzo.\n- Per ogni appuntamento \"Venuto\" dell'ultima settimana senza richiesta di recensione prepara un messaggio breve e personale con il link dei documenti e segna il campo.\nOgni messaggio va in uscita come bozza: lo approva il titolare.",
      rules:
        "Una sola richiesta di recensione per appuntamento, senza vantaggi in cambio.\nNiente messaggi promozionali a chi non ha accettato le comunicazioni promozionali.",
      tools: ["knowledge", "read_data", "write_data", "messaging"],
      greeting: "",
    },
  ],
  docs: [
    { title: "Listino servizi", body: "[listino servizi, una riga per servizio: nome, durata, prezzo]" },
    { title: "Orari, indirizzo e parcheggio", body: "Indirizzo: [indirizzo]\nOrari: [orari]\nParcheggio: [parcheggio]\nTelefono / WhatsApp: [telefono]" },
    {
      title: "Disdette e ritardi",
      body: "Disdetta o spostamento: entro [ore di preavviso] ore prima, senza costi.\nDisdetta tardiva o mancata presentazione: [regola mancata presentazione].\nCon più di [minuti] minuti di ritardo il servizio potrebbe essere ridotto.",
    },
    {
      title: "Domande frequenti",
      body: "Come prepararsi? [preparazione]\nMetodi di pagamento: [metodi di pagamento]\nBuoni regalo: [buoni regalo]\nLink per lasciare una recensione su Google: [link recensioni Google]",
    },
  ],
  routines: [
    { name: "Promemoria per gli appuntamenti di domani", agent: "Promemoria e recensioni", every_minutes: DAY, prompt: "Prepara i promemoria WhatsApp per tutti gli appuntamenti di domani non annullati e scrivi quanti ne hai preparati." },
    { name: "Richieste di recensione settimanali", agent: "Promemoria e recensioni", every_minutes: WEEK, prompt: "Prepara le richieste di recensione per i clienti venuti nell'ultima settimana che non l'hanno ancora ricevuta, poi fai un breve riepilogo." },
  ],
  placeholders: ["nome attività", "servizi", "città", "orari", "indirizzo", "listino servizi", "regola mancata presentazione", "link recensioni Google"],
};
