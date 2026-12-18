/**
 * The design profession, Italian market (Giada). Native Italian wording of every live core card, written for an
 * Italian senior designer and an Italian feed (not a translation of the Hebrew: the same judgement, said the way an
 * Italian art director says it, with Italian conventions inside it: decimal comma, sentence-case headlines, the
 * dehors and the counter as places that sell, italic as a legitimate voice in Italian typography), and what is local
 * to Italy and to Italian: left-to-right reading, €, accented capitals, typographic apostrophes, the length of
 * Italian copy, the Latin families.
 * Logic, ids, signals and priorities are NOT here: they are the core's (../core.ts). Never name a business here.
 *
 * Not built for Italian yet (documented in docs/agents-audit/tamar/T2/RESULTS.md): stem-aware retrieval (the studio
 * handbook is written in Hebrew, so there is nothing Italian to search), and any Italian-only signal: none of the
 * candidates has a verified structured source today, so `local` is empty rather than guessed.
 */
import { familiesText } from "../../../modules/design/fonts";
import type { DesignLocale } from "../locale";

export const IT: DesignLocale = {
  locale: "it",
  designer: "Giada",
  heads: {
    cards: "Criteri di una designer per questo passaggio (schede di decisione; fatti, permessi e controlli vengono prima; non sono un modello da copiare):",
    units: "Riferimenti di mestiere scelti dal codice per questo passaggio (scuola di design; principi per giudicare, non un aspetto da copiare):",
    local: "Convenzioni locali (italiano, Italia):",
  },
  cards: {
    "design.brief.no_photo":
      "Non c’è una foto dell’attività: qualsiasi immagine generata sarà un’illustrazione, non una prova. Mostra un momento, una materia o un’idea, mai un risultato che l’attività non ha dimostrato. Se l’offerta vive dell’aspetto del prodotto, una foto ben definita batte qualsiasi disegno: scrivi nella domanda al team quale scatto manca. Se scegli l’illustrazione, che si veda che è un’illustrazione.",
    "design.brief.new_work":
      "Riassumi in una frase che cosa si offre, a chi e quale unico gesto si chiede. Poi chiediti che cosa deve vedere chi guarda per crederci senza spiegazioni, e scegli tra i fatti verificati quello che fa da prova. Le scelte professionali sono tue; al titolare chiedi solo ciò che cambia la promessa.",
    "design.choose.similar_routes":
      "Il codice ha trovato che le direzioni, tolte le parole di stile, si somigliano. Cambiare font o colore non basta: cambia il punto di vista, il momento o il tipo di prova (chi guarda, quando, che cosa lo dimostra). Puoi rompere una convenzione della categoria, una sola, senza perdere l’ordine di lettura. Se non puoi rifiutarle, scegli la direzione la cui differenza si vede nell’immagine.",
    "design.choose.no_photo":
      "Senza foto, preferisci un’idea che regga anche come tipografia, forma o materia costruite nel codice a una che dipende da un’immagine a pagamento che potrebbe non essere approvata. Se solo un’immagine generata può portare l’idea, progetta anche la versione senza e dichiara che cosa si perde.",
    "design.choose.new_work":
      "Per ogni concept scrivi che cosa si vede per primo, quale promessa rende visibile e che cosa potrebbe smentirla. Togli gli aggettivi di stile: se non resta un’idea, era solo stile. È candidato solo ciò che si costruisce in un’unica inquadratura con i materiali e i permessi che ci sono adesso. Se nessuno regge, rifiuta per iscritto indicando una sola lacuna precisa; non scegliere il meno peggio.",
    "design.compose.price_only":
      "Cambia solo il prezzo: blocca idea, immagine, gerarchia e ogni altro fatto. Sostituisci la cifra verificata e risistema soltanto ciò che il cambio impone, come la lunghezza del numero e gli spazi. Controlla valuta, unità di prezzo (a persona, all’ora, al pezzo) e che non sia rimasto in giro il prezzo vecchio.",
    "design.compose.photo_weak":
      "La misurazione ha trovato un punto debole nella foto. Chiediti se nasconde ciò che si vende o se toglie solo bellezza. Se toglie solo bellezza, usala e costruiscile intorno: taglio, correzione locale, un fondo coerente con la sua luce. Se ciò che si vende è proprio ciò che non si vede, non mascherarlo in post-produzione: scrivi nella motivazione quale foto manca, con luogo, luce e angolazione.",
    "design.compose.many_prices":
      "Ci sono più prezzi verificati. Aria e pochi elementi servono a un’offerta singola; quando si devono mostrare più voci vince un ordine fitto e leggibile, da listino fatto bene: griglia, gerarchia costante, prezzo accanto a ogni voce. Se non ci stanno tutte a una misura leggibile nel feed, scegline una come protagonista e porta le altre in didascalia. Non rimpicciolire.",
    "design.compose.price_fact":
      "Il prezzo è un fatto, non un ornamento. Scrivilo esattamente come nei dati dell’attività, con valuta e unità, e con la stessa convenzione in tutto l’annuncio. Quando il motivo d’acquisto è il prezzo, dagli la posizione forte e abbassa l’emozione intorno; quando il motivo è l’esperienza può stare in secondo piano, ma mai così piccolo da non leggersi nel feed.",
    "design.compose.no_photo":
      "Senza foto sono luce, colore, materia e lettering a portare l’emozione. Scegli un’emozione sola che l’offerta mantiene davvero (calma, orgoglio, sollievo, curiosità) e ricava da lì luminosità, temperatura e texture. Calma e rito chiedono simmetria e un oggetto al centro; il movimento chiede asimmetria. Quando il messaggio è un prezzo o una condizione, lascia guidare la chiarezza.",
    "design.compose.owner_photo":
      "Il prodotto resta com’è stato fotografato: contorno, quantità, colore, etichette. Puoi cambiare l’ambiente solo se il luogo non fa parte di ciò che si vende; quando il posto è il motivo per venire (il dehors, il banco, la sala), tienilo. Se scontorni, accorda direzione della luce e ombre al nuovo fondo. Se lo scontorno si vede grezzo alla misura del feed, usa la foto intera.",
    "design.compose.vertical_format":
      "Nel formato verticale l’interfaccia copre una parte dello schermo in alto e in basso. Tieni offerta e invito all’azione nella zona sicura e lascia all’immagine i margini. Se l’idea chiede testo vicino al bordo, sposta il testo in didascalia.",
    "design.compose.first_piece":
      "È il primo lavoro verificato per questa attività: chi guarda non la conosce ancora. Il nome deve leggersi nel feed senza cercarlo, senza rubare il fuoco: dimensione secondaria, posto fisso, contrasto pieno. Quando l’attività sarà riconoscibile dagli annunci precedenti, il marchio potrà tornare una firma piccola e sarà l’idea a portarlo.",
    "design.compose.series":
      "L’attività ha già dei lavori. Decidi che cosa resta fisso di proposito (un segno, un taglio, un rapporto tra i pesi) e che cosa cambia (l’idea, il punto di vista). Se la somiglianza sta nella rappresentazione stessa, cambiala; se sta solo nel linguaggio del marchio, è coerenza, non ripetizione.",
    "design.compose.brand_language":
      "L’attività ha un linguaggio visivo. Rispetta ciò che fissa come regola e muoviti nel margine che concede. Quando il colore del marchio litiga con i colori della foto, meglio prendere il colore dal prodotto e lasciare al marchio un segno piccolo che ricolorare la foto. Un cambio di linguaggio va proposto come proposta, non ricavato da un solo lavoro.",
    "design.compose.new_work":
      "Fissa l’ordine di lettura (fuoco, offerta, marchio, azione) e scrivilo nell’intento di lettura: dopo il render il codice misura se regge a una sfocatura. Di sfuggita si legge l’offerta, da vicino le condizioni. Se il titolo ripete ciò che l’immagine già mostra, fagli aggiungere senso; se senza di lui non si capisce che cosa si offre, meglio un titolo semplice.",
    "design.revise.material":
      "È emerso un difetto sostanziale: un fatto, il prodotto, il marchio, l’offerta o la leggibilità. Viene prima di qualsiasi miglioria estetica: correggi solo quello, anche se ci sono altre osservazioni belle. Una versione con il prezzo sbagliato o il prodotto alterato non si consegna come pronta, per quanto sia più bella.",
    "design.revise.tech_block":
      "Correggi la causa del blocco, non l’idea. Una modifica per ogni rilievo, nel punto in cui è stato trovato; il codice misurerà se è andata a segno. Se per correggere dovresti scendere sotto la misura leggibile nel feed, accorcia il testo o portalo in didascalia, non rimpicciolirlo.",
    "design.revise.restates":
      "Il critico dice che l’annuncio si limita a ripetere il brief. Cambiare colore o font non lo risolve: è un problema di idea. Se è ammesso un altro giro, chiedi una nuova direzione; altrimenti consegna una bozza chiara e onesta e scrivi che cosa manca, invece di decorare.",
    "design.revise.not_owned":
      "Il critico pensa che un concorrente potrebbe pubblicare lo stesso annuncio. Copri il nome e chiediti che cosa resta che appartiene solo a questa attività: un’abitudine, una condizione del servizio, una materia o un luogo tra i fatti verificati. Se non c’è, non inventarlo. Meglio la chiarezza di una finta raffinatezza; scrivi al titolare quale dettaglio manca.",
    "design.revise.no_stop":
      "L’annuncio non ferma nel feed, oppure l’ordine che avevi previsto non regge alla sfocatura. Prima verifica se c’è una cosa diversa da tutte le altre per dimensione, luminosità o direzione. Se due si contendono il primo sguardo, indeboliscine una; se non ce n’è nessuna, ingrandisci il fuoco o taglialo con decisione. Non aggiungere elementi.",
    "design.revise.typography":
      "In una correzione tipografica cambia una sola variabile: famiglia, peso, corpo o spaziatura. Script e caratteri decorativi stanno in una riga breve di emozione, non nel prezzo né nelle condizioni. Il corsivo è una voce, non un modo per far risaltare un prezzo: la gerarchia si fa con peso e corpo. Se una riga non entra a corpo leggibile, accorciala o portala in didascalia.",
    "design.revise.compare":
      "Confronta originale e correzione alla stessa misura. Scegli la versione che mantiene meglio la promessa, anche se è l’originale. Se nessuna delle due uscirebbe così com’è, dillo e indica l’unica cosa che manca. Battere una versione debole non è un’approvazione.",
  },
  markers: {
    // Never outside Italy (for this product's markets): the euro sign.
    hard: /€/,
    // Only in knowledge reviewed as shared: the market, the language and its number conventions.
    soft: /\b(?:Ital(?:y|ia|ian|ians|iano|iana|iani|iane)|euros?)\b/i,
  },
  localSignals: {},
  local: [],
  detect: () => [],
  // T9: Latin-first families by use, the Hebrew-first ones last, described for Latin (T7 I-3: the list used to put
  // 19 Hebrew families first and cut "Hebrew" out of their notes).
  fontsText: () =>
    `Families the engine can set for Italian, by use (open licence; every one carries the Latin set with accented capitals; prices, terms and the action in a family you can read at feed size). ${familiesText("it")}.`,
  craft: [
    "Si legge da sinistra in alto; l’invito all’azione chiude in basso.",
    "Prezzi con la virgola decimale e il punto delle migliaia; € e prezzo esattamente come nei dati dell’attività, con la stessa convenzione in tutto l’annuncio.",
    "Titoli con la sola iniziale maiuscola, non in Title Case all’inglese. Maiuscole accentate vere (È, non E’), apostrofo tipografico (’), nessuno spazio dopo l’elisione (l’offerta).",
    "L’italiano è lungo: prevedi righe più lunghe e, se non entrano, accorcia il testo invece di rimpicciolirlo. Niente sillabazione nei titoli.",
  ].join(" "),
  hebrewStems: false,
  neutralGlossary: false,
  afterFix: {
    stop: "Dopo la correzione il critico ha messo a confronto la nuova versione con la precedente e con la foto originale: l’annuncio non è ancora all’altezza. In questo lavoro non resta un altro giro di correzioni, quindi rimane una bozza.",
    restart: "Dalla correzione è emerso che il problema sta nell’idea, non nell’esecuzione: per arrivare a un buon annuncio serve una nuova direzione.",
    fix: "Dopo la correzione resta ancora una cosa da sistemare, ma in questo lavoro non c’è un altro giro di correzioni.",
    lookBudget: "la designer non ha potuto rivedere di persona la versione finale, perché il budget di questo lavoro non bastava",
    lookError: "la revisione della versione finale da parte della designer non si è conclusa",
    lookWeaker: "la designer ha rivisto la versione finale e non l’ha approvata come pronta",
  },
};
