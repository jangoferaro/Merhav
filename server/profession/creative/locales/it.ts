/**
 * The creative lead's Italian layer (Luca). Native wording, written for this product; not translated from the Hebrew.
 * No text from the books, no solved exercise, no case name. Sent only through ../cards.ts.
 */
import type { LocaleLayer } from "../../core";

export const IT: LocaleLayer = {
  locale: "it",
  cards: {
    C01: "Quasi sempre l'idea c'è già, nell'attività: in un gesto che il titolare ripete ogni giorno senza farci caso, in ciò che i clienti dicono entrando, nell'oggetto che sta sempre allo stesso posto. Prima di cercare la trovata brillante, guarda lì. Un'idea che starebbe bene a chiunque non ha ancora trovato casa.",
    C05: "Per esperienza, semplice e invitante batte quasi sempre l'ingegnoso. Se chi guarda capisce subito che cosa gli offri e che cosa può fare adesso, funziona. Non aggiungere arguzia per il gusto di farlo: a volte basta un'idea sola, detta dritta.",
  },
  localSignals: { market_it: { source: "workspaces.locale = 'it' (workspaceLocale)", stages: ["new_concept"] } },
  local: [
    {
      id: "it.L1",
      stage: "new_concept",
      signal: "market_it",
      refs: ["team3 IT-L1"],
      pairs: [],
      domain: "tone",
      priority: 3,
      text: "Qui l'enfasi da televendita allontana. Funzionano il garbo, un filo di autoironia e un dettaglio vero del posto: la via, una frase detta al banco.",
    },
  ],
  markers: {
    // Never outside Italy (for this product's markets): the euro sign.
    hard: /€/,
    soft: /\b(?:Ital(?:y|ia|ian|ians|iano|iana|iani|iane)|euros?)\b/i,
  },
};
