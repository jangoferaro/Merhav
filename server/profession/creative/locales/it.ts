/**
 * The creative lead's Italian layer (Luca). Native wording, written for this product; not translated from the Hebrew.
 * No text from the books, no solved exercise, no case name. Sent only through ../cards.ts.
 */
import type { LocaleLayer } from "../../core";

export const IT: LocaleLayer = {
  locale: "it",
  cards: {
    C01: "Quasi sempre l'idea c'è già, nell'attività: in un gesto che il titolare ripete ogni giorno senza farci caso, in ciò che i clienti dicono entrando, nell'oggetto che sta sempre allo stesso posto. Prima di cercare la trovata brillante, guarda lì. Un'idea che starebbe bene a chiunque non ha ancora trovato casa.",
    C05: "Per esperienza, semplice e invitante batte quasi sempre l'ingegnoso. Se chi guarda capisce subito che cosa gli offri e che cosa può fare adesso, funziona. Non aggiungere arguzia per il gusto di farlo: a volte basta un'idea sola, detta dritta. Ciò che si vede deve indicare questa offerta, non una vicina.",
    C02: "Tieni separati ciò che il titolare ha detto (fatto), ciò che le persone fanno o provano davvero (insight) e ciò che immagini tu (ipotesi). Un insight spiega un comportamento e porta una tensione, un desiderio e un freno. Ripetere l'offerta con altre parole non è un insight. Puoi costruire su un'ipotesi, senza spacciarla per un dato o una recensione.",
    C07: "La promessa poggia su qualcosa che l'attività fa davvero. Non inventare recensioni, risultati, prezzi, offerte, frequenze o urgenze. Se manca un dettaglio che cambierebbe la scelta, chiedi al titolare solo quello.",
    C10: "Nel passaggio a chi scrive e a chi disegna: che cosa deve capire chi guarda, quali parole fanno parte dell'idea (se ce ne sono), che cosa deve vedersi e quali fatti non si toccano. Il resto è libero.",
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
    {
      id: "it.L2",
      stage: "new_concept",
      signal: "market_it",
      refs: ["team3 IT-L2"],
      pairs: [],
      domain: "culture",
      priority: 3,
      text: "Il posto, non la cartolina. Pensa l'idea in italiano, dalle abitudini e dal modo di parlare di questa città, non da un'idea nata altrove. Tricolore, mandolini e «mamma mia» sono cliché da turista. Non attribuire pregi o difetti a tutti gli abitanti di un luogo; il dialetto solo se lo parla davvero il titolare.",
    },
  ],
  markers: {
    // Never outside Italy (for this product's markets): the euro sign.
    hard: /€/,
    soft: /\b(?:Ital(?:y|ia|ian|ians|iano|iana|iani|iane)|euros?)\b/i,
  },
};
