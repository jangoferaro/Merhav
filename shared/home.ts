import type { Locale } from "./locale";
import { TRIAL_DAYS } from "./plans";

/** Our own home page as a search result and as a link in a chat. Every claim is one the page itself makes. */
export const HOME: Record<Locale, { title: string; description: string }> = {
  he: {
    title: "BEESNESS.ai · צוות סוכני AI לעסקים קטנים בישראל",
    description: `צוות סוכני AI שעונה לכל פנייה באתר, בוואטסאפ ובמייל, קובע תורים, מכין פוסטים ובונה דף לעסק. לעסקים קטנים ולעצמאים. ${TRIAL_DAYS} יום ניסיון, בלי כרטיס אשראי.`,
  },
  it: {
    title: "AIGENTI.it · Il team di assistenti AI per la tua attività",
    description: `Risponde ai clienti 24 ore su 24, raccoglie richieste e prenotazioni, prepara promemoria e post per i social. Tu approvi. ${TRIAL_DAYS} giorni di prova, senza carta di credito.`,
  },
};
