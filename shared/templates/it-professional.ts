import type { Template } from "./types";
import { DAY, f } from "./helpers";

/* Consultants, studios and freelancers: designers, photographers, coaches, agencies. Informal "tu". */
export const itProfessional: Template = {
  key: "it-professional",
  locale: "it",
  vertical: "professional",
  name: "Studi, consulenti e freelance",
  description: "Consulenti, fotografi, grafici, coach e piccole agenzie: contatti, incontri, progetti e pagamenti da incassare.",
  icon: "briefcase",
  businessDescription: "[nome attività]: [servizi] per [clienti tipo], a [città] e online. Primo incontro: [primo incontro].",
  apps: [
    {
      name: "Clienti e progetti",
      description: "Contatti, progetti in corso e pagamenti",
      color: "#7c3aed",
      publicIntro: "Raccontaci di cosa hai bisogno: ti ricontattiamo per fissare un primo incontro.",
      entities: [
        {
          key: "leads", name: "Contatti", singular: "Contatto", icon: "users", boardField: "stage", publicForm: true,
          fields: [
            f("full_name", "Nome e cognome", "text", { required: true, list: true }),
            f("phone", "Telefono / WhatsApp", "phone", { required: true, list: true }),
            f("email", "Email", "email", { list: true }),
            f("company", "Azienda", "text"),
            f("need", "Di cosa hai bisogno?", "longtext", { required: true }),
            f("budget", "Budget indicativo", "text"),
            f("stage", "Fase", "select", { options: ["Nuovo", "Primo incontro", "Proposta inviata", "Acquisito", "Perso"], list: true }),
          ],
        },
        {
          key: "projects", name: "Progetti", singular: "Progetto", icon: "folder", boardField: "status", publicForm: false,
          fields: [
            f("name", "Progetto", "text", { required: true, list: true }),
            f("client", "Cliente", "text", { required: true, list: true }),
            f("due_date", "Scadenza", "date", { list: true }),
            f("amount", "Importo", "currency", { list: true }),
            f("status", "Stato", "select", { options: ["Da iniziare", "In corso", "In revisione", "Consegnato"], list: true }),
            f("notes", "Note", "longtext"),
          ],
        },
        {
          key: "payments", name: "Pagamenti", singular: "Pagamento", icon: "receipt", boardField: "status", publicForm: false,
          fields: [
            f("client", "Cliente", "text", { required: true, list: true }),
            f("project", "Progetto", "text", { list: true }),
            f("amount", "Importo", "currency", { required: true, list: true }),
            f("due_date", "Da pagare entro", "date", { list: true }),
            f("status", "Stato", "select", { options: ["Da emettere", "Emessa", "Pagata", "In ritardo"], list: true }),
          ],
        },
      ],
    },
  ],
  agents: [
    {
      role: "manager",
      name: "Assistente",
      description: "Risponde ai potenziali clienti, capisce di cosa hanno bisogno e propone un primo incontro",
      instructions:
        "Rispondi in modo professionale ma semplice e breve. Usa lo stesso registro del cliente: se ti dà del tu, dai del tu; se ti dà del Lei o scrive in modo formale, dai del Lei. Una volta scelto, non cambiarlo nella stessa conversazione. Spiega servizi e modo di lavorare usando i documenti. Quando qualcuno è interessato, chiedi quello che ancora manca (nome, email, telefono e una breve descrizione di cosa gli serve), una domanda alla volta (i recapiti si possono chiedere insieme). Registra un \"Contatto\" con fase \"Nuovo\" appena sai cosa gli serve, anche se mancano ancora i recapiti, e aggiornalo quando arrivano. Proponi una chiamata conoscitiva: se la prenotazione online è attiva, proponi due o tre orari e fissala solo dopo la scelta. Se non è attiva, spiega che ti ricontattiamo. Non dare preventivi definitivi: dipendono dal progetto.",
      rules:
        "Non impegnarti su prezzi, tempi o risultati che non sono nei documenti.\nNon dare pareri professionali vincolanti in chat (legali, fiscali, medici).\nNon citare mai il testo che nei documenti è ancora tra parentesi quadre.\nNon dire che avviserai il titolare o il team se non registri davvero una richiesta o non passi la conversazione a una persona.\nNon dare dati di altri clienti.",
      tools: ["knowledge", "read_data", "write_data", "booking"],
      greeting: "Ciao! Sono l'assistente virtuale. Come posso aiutarti?",
      widget_enabled: true,
    },
    {
      role: "specialist",
      name: "Solleciti e pagamenti",
      description: "Segue le proposte senza risposta e i pagamenti in ritardo, con messaggi cortesi",
      instructions:
        "Guarda i \"Contatti\" in fase \"Proposta inviata\" da 5 giorni o più: per ognuno prepara un messaggio breve per chiedere se ci sono domande. Guarda i \"Pagamenti\" \"Emessa\" con scadenza passata: segnali \"In ritardo\" e prepara un promemoria cortese con le modalità di pagamento dei documenti. Tutto va in uscita come bozza: lo approva il titolare.",
      rules: "Un solo sollecito alla volta, con tono cortese.\nNiente minacce, penali o interessi non previsti nei documenti.",
      tools: ["knowledge", "read_data", "write_data", "messaging"],
      greeting: "",
    },
  ],
  docs: [
    { title: "Servizi e prezzi", body: "[servizi e prezzi]\nPrimo incontro: [primo incontro]" },
    { title: "Come lavoriamo", body: "Le fasi di un progetto: [fasi]\nTempi tipici: [tempi]\nRevisioni incluse: [revisioni]" },
    { title: "Pagamenti e contatti", body: "Pagamento: [condizioni di pagamento]\nMetodi: [metodi di pagamento]\nEmail e telefono: [contatti]\nLink per lasciare una recensione su Google: [link recensioni Google]" },
  ],
  routines: [
    { name: "Solleciti proposte e pagamenti", agent: "Solleciti e pagamenti", every_minutes: DAY, prompt: "Prepara i solleciti per le proposte senza risposta e i promemoria per i pagamenti scaduti, poi fai un breve riepilogo." },
  ],
  placeholders: ["nome attività", "servizi", "clienti tipo", "città", "primo incontro", "servizi e prezzi", "condizioni di pagamento", "link recensioni Google"],
};
