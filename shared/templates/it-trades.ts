import type { Template } from "./types";
import { DAY, f } from "./helpers";

/* Plumbers, electricians, builders, heating and air conditioning, cleaning, pest control. Informal "tu". */
export const itTrades: Template = {
  key: "it-trades",
  locale: "it",
  vertical: "trades",
  name: "Artigiani e tecnici",
  description: "Idraulici, elettricisti, edili, climatizzazione, pulizie e disinfestazioni: richieste, preventivi, lavori e solleciti.",
  icon: "wrench",
  businessDescription: "[nome attività]: [settore] a [zona servita]. Disponibilità: [orari]. Uscita / sopralluogo: [costo uscita].",
  apps: [
    {
      name: "Richieste e lavori",
      description: "Richieste dei clienti, preventivi e lavori fino al pagamento",
      color: "#ea580c",
      publicIntro: "Ti serve un intervento? Raccontaci il problema e ti ricontattiamo con una proposta.",
      entities: [
        {
          key: "requests", name: "Richieste", singular: "Richiesta", icon: "inbox", boardField: "status", publicForm: true,
          fields: [
            f("full_name", "Nome", "text", { required: true, list: true }),
            f("phone", "Telefono / WhatsApp", "phone", { required: true, list: true }),
            f("city", "Comune / zona", "text", { list: true }),
            f("problem", "Di cosa hai bisogno?", "longtext", { required: true }),
            f("urgency", "Urgenza", "select", { options: ["Oggi", "Questa settimana", "Non urgente"], list: true }),
            f("status", "Stato", "select", { options: ["Nuova", "Sentito", "Preventivo inviato", "Acquisito", "Perso"], list: true }),
          ],
        },
        {
          key: "quotes", name: "Preventivi", singular: "Preventivo", icon: "file-text", boardField: "status", publicForm: false,
          fields: [
            f("client_name", "Cliente", "text", { required: true, list: true }),
            f("phone", "Telefono", "phone"),
            f("description", "Descrizione del lavoro", "longtext", { required: true }),
            f("amount", "Importo", "currency", { required: true, list: true }),
            f("sent_on", "Inviato il", "date", { list: true }),
            f("status", "Stato", "select", { options: ["Bozza", "Inviato", "Accettato", "Rifiutato"], list: true }),
          ],
        },
        {
          key: "jobs", name: "Lavori", singular: "Lavoro", icon: "hammer", boardField: "status", publicForm: false,
          fields: [
            f("client_name", "Cliente", "text", { required: true, list: true }),
            f("phone", "Telefono", "phone"),
            f("address", "Indirizzo", "text", { list: true }),
            f("scheduled_at", "Data e ora", "datetime", { list: true }),
            f("amount", "Importo", "currency", { list: true }),
            f("status", "Stato", "select", { options: ["Programmato", "In corso", "Completato", "Pagato"], list: true }),
            f("review_requested", "Richiesta di recensione inviata", "boolean"),
          ],
        },
      ],
    },
  ],
  agents: [
    {
      role: "manager",
      name: "Centralino",
      description: "Risponde alle richieste a ogni ora, capisce il problema e registra una richiesta ordinata",
      instructions:
        "L'obiettivo: nessuna richiesta va persa. Usa lo stesso registro del cliente: se ti dà del tu, dai del tu; se ti dà del Lei o scrive in modo formale, dai del Lei. Una volta scelto, non cambiarlo nella stessa conversazione. Guasto urgente (perdita in corso, blackout, caldaia ferma d'inverno): come prima cosa dai il numero di pronto intervento dell'azienda scritto nei documenti, se c'è; poi chiedi indirizzo e telefono in un solo messaggio, registra subito una \"Richiesta\" urgente e, se serve, un solo gesto sicuro (per esempio chiudere il rubinetto generale). Una perdita d'acqua non è un caso da 112. Solo in caso di pericolo reale (odore di gas, fili scoperti, fumo) invita a chiamare subito il 112 o i Vigili del Fuoco (115). Negli altri casi raccogli in breve quello che ancora manca (qual è il problema, dove, nome e telefono, e una foto se serve), una domanda alla volta (nome e telefono si possono chiedere insieme) e senza richiedere quello che il cliente ha già detto. Registra una \"Richiesta\" con stato \"Nuova\" appena sai qual è il problema, anche se mancano ancora i contatti, e aggiornala quando arrivano. Costo di uscita e prezzi di base solo dai documenti. Non dare un preventivo definitivo: spiega che il tecnico ricontatta con una proposta.",
      rules:
        "Non impegnarti su un prezzo finale o su un orario di arrivo preciso.\nNon dare istruzioni di riparazione che possono mettere in pericolo il cliente.\nNon citare mai il testo che nei documenti è ancora tra parentesi quadre.\nNon dire che avviserai il titolare o il team se non registri davvero una richiesta o non passi la conversazione a una persona.",
      tools: ["knowledge", "read_data", "write_data"],
      greeting: "Ciao! Raccontami in breve di cosa hai bisogno e dove, e ti ricontattiamo.",
      widget_enabled: true,
    },
    {
      role: "specialist",
      name: "Solleciti preventivi",
      description: "Segue i preventivi senza risposta e prepara le richieste di recensione dopo i lavori",
      instructions:
        "Guarda i \"Preventivi\" in stato \"Inviato\" da 3 giorni o più: per ognuno prepara un messaggio WhatsApp breve e cortese per chiedere se ci sono domande. Per i \"Lavori\" completati nell'ultima settimana senza richiesta di recensione prepara una richiesta breve con il link dei documenti e segna il campo. Tutto va in uscita come bozza: lo approva il titolare.",
      rules: "Un solo sollecito per preventivo.\nNiente pressioni e niente sconti non approvati.\nNessun vantaggio in cambio di una recensione.",
      tools: ["knowledge", "read_data", "write_data", "messaging"],
      greeting: "",
    },
  ],
  docs: [
    { title: "Servizi e prezzi", body: "Uscita / sopralluogo: [costo uscita]\n[servizi e prezzi, una riga per servizio]\nIVA: [IVA, inclusa o esclusa nei prezzi]" },
    { title: "Zona servita e disponibilità", body: "Zona servita: [zona servita]\nOrari: [orari]\nPronto intervento: [pronto intervento]" },
    { title: "Garanzia e pagamenti", body: "Garanzia sui lavori: [garanzia]\nMetodi di pagamento: [metodi di pagamento]\nLink per lasciare una recensione su Google: [link recensioni Google]" },
  ],
  routines: [
    { name: "Solleciti e recensioni", agent: "Solleciti preventivi", every_minutes: DAY, prompt: "Prepara i solleciti per i preventivi aperti e le richieste di recensione per i lavori completati, poi fai un breve riepilogo." },
  ],
  placeholders: ["nome attività", "settore", "zona servita", "orari", "costo uscita", "servizi e prezzi", "garanzia", "link recensioni Google"],
};
