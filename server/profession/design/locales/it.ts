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
    cards: "Criteri di progettazione per questa fase (schede di decisione: guidano il giudizio, non sono un modello da copiare; prima vengono i fatti verificati, le autorizzazioni e i controlli):",
    units: "Riferimenti di design scelti dal codice per questa fase (principi per valutare le tue scelte, non uno stile da copiare):",
    local: "Convenzioni per l’Italia (lingua italiana):",
  },
  cards: {
    "design.brief.no_photo":
      "Non c’è una foto dell’attività: qualsiasi immagine generata sarà un’illustrazione, non una prova. Mostra un momento, una materia o un’idea, mai un risultato che l’attività non ha dimostrato. Se l’offerta vive dell’aspetto del prodotto, una foto ben definita batte qualsiasi disegno: scrivi nella domanda al team quale scatto manca. Se scegli l’illustrazione, che si veda che è un’illustrazione.",
    "design.brief.new_work":
      "Riassumi in una frase che cosa offre l’attività, a chi si rivolge e qual è l’unica azione che chiede al pubblico. Poi chiediti che cosa deve vedere chi guarda per crederci senza spiegazioni, e scegli tra i fatti verificati quello che fa da prova. Le scelte professionali sono tue; al titolare chiedi solo ciò che cambia la promessa.",
    "design.choose.similar_routes":
      "Il controllo ha rilevato che le proposte si somigliano una volta eliminati gli aggettivi di stile. Cambiare font o colore non basta: cambia il punto di vista, il momento o il tipo di prova (chi guarda, quando, che cosa lo dimostra). Puoi rompere una convenzione della categoria, una sola, senza perdere l’ordine di lettura. Se non puoi rifiutarle, scegli la direzione la cui differenza si vede nell’immagine.",
    "design.choose.no_photo":
      "Se manca una foto, cerca un’idea che funzioni anche con caratteri, forme e texture realizzabili con gli strumenti disponibili. Se solo un’immagine generata a pagamento può portare l’idea, prepara anche un’alternativa che ne faccia a meno e spiega che cosa si perde nel caso in cui il titolare non approvi la spesa.",
    "design.choose.new_work":
      "Per ogni concept scrivi che cosa si vede per primo, quale promessa rende visibile e che cosa potrebbe smentirla. Togli gli aggettivi di stile: se non resta un’idea, era solo stile. Considera solo le idee che puoi realizzare in una singola immagine con i materiali e le autorizzazioni disponibili. Se nessuno regge, rifiuta per iscritto indicando una sola lacuna precisa; non scegliere il meno peggio.",
    "design.compose.price_only":
      "Cambia solo il prezzo: blocca idea, immagine, gerarchia e ogni altro fatto. Sostituisci la cifra verificata e risistema soltanto ciò che il cambio impone, come la lunghezza del numero e gli spazi. Verifica la valuta e l’unità di prezzo (a persona, all’ora o al pezzo). Controlla che non compaia più il vecchio prezzo.",
    "design.compose.photo_weak":
      "La misurazione ha rilevato un limite nella foto. Impedisce di capire che cosa viene offerto? Se il problema è solo estetico, conserva la foto e valuta un ritaglio, un ritocco locale o uno sfondo coerente con la luce originale. Se manca proprio il dettaglio che rende credibile l’offerta, spiega nella motivazione quale scatto serve, dove farlo, con quale luce e da quale angolazione. Non ricostruire e non mascherare il dettaglio mancante.",
    "design.compose.many_prices":
      "Ci sono più prezzi verificati. Aria e pochi elementi servono a un’offerta singola; quando si devono mostrare più voci vince un ordine fitto e leggibile, da listino fatto bene: griglia, gerarchia costante, prezzo accanto a ogni voce. Se nel feed le voci diventano illeggibili, metti in evidenza la principale e sposta le altre in didascalia solo se il brief lo consente. I prezzi e le condizioni obbligatorie restano leggibili; se non è possibile, scrivilo nella motivazione. Non rimpicciolire.",
    "design.compose.price_fact":
      "Il prezzo è un fatto, non un ornamento: riportalo esattamente come nei dati dell’attività, con la valuta e l’unità di vendita, nello stesso formato in tutto l’annuncio. Se è il motivo principale per acquistare, mettilo in risalto e riduci gli elementi che gli fanno concorrenza. Se conta soprattutto l’esperienza, il prezzo può restare in secondo piano, ma deve comunque leggersi nel feed.",
    "design.compose.no_photo":
      "Senza foto sono luce, colore, materia e lettering a portare l’emozione. Scegli una sola emozione che l’offerta può suscitare davvero (calma, orgoglio, sollievo, curiosità) e ricava da lì luminosità, temperatura e texture. Calma e rito chiedono simmetria e un oggetto al centro; il movimento chiede asimmetria. Quando il messaggio è un prezzo o una condizione, lascia guidare la chiarezza.",
    "design.compose.owner_photo":
      "Il prodotto resta com’è stato fotografato: contorno, quantità, colore, etichette. Puoi cambiare l’ambiente solo se il luogo non fa parte di ciò che si vende; quando il posto è il motivo per venire (il dehors, il banco, la sala), tienilo. Se scontorni, accorda direzione della luce e ombre al nuovo fondo. Se nell’anteprima del feed si notano bordi irregolari, usa la foto intera.",
    "design.compose.vertical_format":
      "Nel formato verticale l’interfaccia del canale copre una parte dello schermo in alto e in basso. Mantieni l’offerta, le condizioni essenziali e l’invito all’azione nella zona sicura e lascia all’immagine i margini. Se il testo è troppo vicino al bordo, riposizionalo. Sposta in didascalia solo dettagli facoltativi.",
    "design.compose.first_piece":
      "È il primo annuncio di questa attività sottoposto a revisione nel sistema: non significa che il pubblico non la conosca. Fai in modo che il nome si legga al primo sguardo nel feed, senza rubare la scena all’offerta: dimensione secondaria, posizione fissa, contrasto netto. Nelle uscite successive valuta se il marchio resta riconoscibile anche come firma più discreta.",
    "design.compose.series":
      "L’attività ha già dei lavori. Decidi che cosa resta fisso di proposito (un segno, un taglio, un rapporto tra i pesi) e che cosa cambia (l’idea, il punto di vista). Se la somiglianza sta nella rappresentazione stessa, cambiala; se sta solo nel linguaggio del marchio, è coerenza, non ripetizione.",
    "design.compose.brand_language":
      "L’attività ha un linguaggio visivo. Rispetta ciò che fissa come regola e muoviti nel margine che concede. Quando il colore del marchio litiga con i colori della foto, meglio prendere il colore dal prodotto e lasciare al marchio un segno piccolo che ricolorare la foto. Se vuoi cambiare lo stile del marchio, proponilo al titolare. Un singolo lavoro non basta per stabilire una nuova regola.",
    "design.compose.new_work":
      "Indica l’ordine di lettura previsto (punto focale, offerta, marchio, azione) nel campo dedicato. Dopo il rendering, il sistema verifica se la gerarchia resta chiara anche sfocando l’immagine. Di sfuggita si legge l’offerta, da vicino le condizioni. Se il titolo ripete ciò che l’immagine già mostra, fagli aggiungere senso; se senza di lui non si capisce che cosa si offre, meglio un titolo semplice.",
    "design.revise.material":
      "È emerso un difetto sostanziale: un fatto, il prodotto, il marchio, l’offerta o la leggibilità. Dai la precedenza a quel difetto e rinvia i ritocchi estetici. Prima di proporre la versione corretta verifica di nuovo tutti i requisiti. Una versione con il prezzo sbagliato o il prodotto alterato non si consegna come pronta, per quanto sia più bella.",
    "design.revise.tech_block":
      "Correggi la causa del blocco, non l’idea. Una modifica per ogni rilievo, nel punto in cui è stato trovato; il codice misurerà se è andata a segno. Se il testo rischia di diventare illeggibile nel feed, accorcialo senza perdere informazioni essenziali e non rimpicciolirlo. Sposta in didascalia soltanto i dettagli facoltativi.",
    "design.revise.restates":
      "Il critico dice che l’annuncio si limita a ripetere il brief. Cambiare colore o font non lo risolve: è un problema di idea. Se è ammesso un altro giro, chiedi una nuova direzione; altrimenti consegna una bozza chiara e onesta e scrivi che cosa manca, invece di decorare.",
    "design.revise.not_owned":
      "Il critico pensa che un concorrente potrebbe pubblicare lo stesso annuncio. Copri il nome e chiediti che cosa resta che appartiene solo a questa attività: un’abitudine, una condizione del servizio, una materia o un luogo tra i fatti verificati. Se non c’è, non inventarlo. Meglio la chiarezza di una finta raffinatezza; scrivi al titolare quale dettaglio manca.",
    "design.revise.no_stop":
      "L’annuncio non attira l’attenzione nel feed, oppure la gerarchia prevista si perde quando l’immagine è sfocata. Individua l’elemento che spicca per dimensione, luminosità o direzione. Se due elementi competono per lo sguardo, riduci il peso visivo di uno dei due. Se nessuno emerge, ingrandisci il soggetto principale oppure scegli un’inquadratura più stretta. Non aggiungere elementi.",
    "design.revise.typography":
      "In una correzione tipografica cambia una sola variabile: famiglia, peso, corpo o spaziatura. Riserva i caratteri calligrafici o decorativi a una sola riga espressiva di poche parole. Per prezzi e condizioni scegli caratteri ben leggibili. Il corsivo è una voce, non un modo per far risaltare un prezzo: la gerarchia si fa con peso e corpo. Se una riga non entra a corpo leggibile, accorciala o portala in didascalia.",
    "design.revise.compare":
      "Confronta originale e correzione alla stessa dimensione. Scegli quella che comunica meglio la promessa verificata, anche se è l’originale. Poi valuta a parte se è pronta per la pubblicazione. Se nessuna è pronta, dillo e indica la correzione prioritaria, senza tacere gli altri impedimenti. Battere una versione debole non è un’approvazione, e preferire una delle due non equivale all’approvazione del titolare.",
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
    "Il testo si legge da sinistra a destra; la posizione dell’invito all’azione la decidono la gerarchia e la zona sicura, non un posto fisso.",
    "Importo, valuta e unità restano quelli verificati, esattamente come nei dati dell’attività e con la stessa convenzione in tutto l’annuncio; negli importi in euro virgola decimale e punto delle migliaia, e uno spazio non separabile prima del simbolo quando segue l’importo (1.250,00 €).",
    "Titoli con la sola iniziale maiuscola, non in Title Case all’inglese, rispettando nomi propri, sigle e grafie dei marchi. Maiuscole accentate vere (È, non E’), apostrofo tipografico (’), nessuno spazio dopo l’elisione (l’offerta).",
    "L’italiano è lungo: prevedi righe più lunghe e, se non entrano, accorcia il testo mantenendo fatti e condizioni essenziali, invece di rimpicciolirlo. Niente sillabazione nei titoli.",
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
