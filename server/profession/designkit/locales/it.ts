/**
 * Design toolkit, Italian market. Native Italian wording of every live core card (written for an Italian art
 * director and copywriter, not translated from the Hebrew), in the impersonal register so it fits every role that
 * receives it, and what is local to Italian: left-to-right, €, the decimal comma, guillemets, accented capitals.
 * Logic, ids, signals and priorities are the core's (../core.ts). Never name a business here.
 *
 * Cards whose core refs start with "unslop:" adapt Unslop by Damir Sokolovsky (@heydamir), CC BY 4.0,
 * https://github.com/heydamir/unslop (references/signs.md, the copy pass). Unslop has no Italian section: the
 * Italian conventions and the Italian hype list below are the product's own. Changes: shortened, rewritten as
 * judgement cards with when-to-use and when-to-leave, joined with the product's truth rules. The credit travels with
 * every rendering (render.ts). Hallmark (MIT, (c) 2026 Hallmark contributors) is adapted in "hallmark:" cards.
 */
import type { KitLocale } from "../locale";

export const IT: KitLocale = {
  locale: "it",
  heads: {
    cards: "Cassetta degli attrezzi professionale (principi per il giudizio, non un modello; si possono combinare, inventare e superare, e contano i fatti dell’attività):",
    local: "Convenzioni dell’italiano:",
    checks: "Controllo della cassetta degli attrezzi (consigli, non blocchi; una scelta voluta e motivata non è un difetto):",
  },
  freedom: "Questi strumenti sono una cassetta degli attrezzi: non c’è obbligo di sceglierne uno, e si possono combinare, inventare o superare quando c’è una ragione professionale.",
  truth: "Prima di tutto la verità: non si inventano numeri, prezzi, recensioni, citazioni, loghi, orari o date. Ciò che non è nei dati dell’attività non entra, e colori, misure e caratteristiche del prodotto restano quelli reali.",
  cards: {
    "kit.still.one_idea":
      "Un’idea per schermata, grande: un titolo breve, una frase, al massimo un’azione. La pienezza viene dalla scala e dalla materia, non da altre parole (circa 80 parole per schermata al massimo). Quando derogare: un lavoro in cui la densità è il messaggio, come un menù o un listino, si costruisce apposta come elenco fitto con una gerarchia chiara.",
    "kit.still.real_thing":
      "Ci sono foto vere dell’attività: la cosa vera guida. La foto del titolare è la firma del lavoro, a una scala e con un trattamento che la rispettano, non uno sfondo per il testo. Quando no: se la foto è troppo debole per reggere l’idea, si usa come prova piccola, senza scartarla in silenzio.",
    "kit.still.no_photo":
      "Non c’è una foto dell’attività: tipografia, colore e materia reggono il lavoro. Niente illustrazioni che fingono di essere foto, niente immagini di repertorio generiche, niente campiture vuote “d’atmosfera”. Quando solo una foto può provare la promessa, si chiede al titolare una foto sola, spiegando in modo semplice che cosa fotografare.",
    "kit.still.surfaces":
      "Una superficie quieta e un solo colore d’accento, usato una o due volte. Niente sfumature viola‑blu o viola‑rosa, niente testo in gradiente, niente bagliori colorati, niente card dentro card ed emoji al posto delle icone. Quando sì: una sfumatura che fa parte di un marchio esistente e documentato, o la luce vera della foto.",
    "kit.still.price_set":
      "Quando il prezzo è l’offerta, può essere il protagonista: grande, con cifre normali, esattamente come nei dati dell’attività. Quando è solo un dettaglio, sta tranquillo accanto al servizio. In entrambi i casi: una sola convenzione per tutti i prezzi del lavoro, e mai un prezzo che non sia nel profilo.",
    "kit.site.anatomy_book":
      "L’attività accetta prenotazioni: l’azione della pagina è prenotare. Il pulsante di prenotazione compare già in alto e torna accanto ai servizi e ai prezzi, non solo in fondo. Le sezioni del settore: il luogo o il lavoro stesso, i servizi con il prezzo, come arrivare, orari e indirizzo. La chiusura: orari, indirizzo e di nuovo la prenotazione. Quando derogare: un luogo che vive dell’esperienza può bastare con una foto, i servizi e la prenotazione.",
    "kit.site.anatomy_visit":
      "Nessuna prenotazione online, ma indirizzo e orari: l’azione è venire. Gli orari di oggi e l’indirizzo si vedono subito, in alto o appena dopo. Le sezioni: che cosa c’è adesso, gli scaffali o il lavoro, come arrivare. La chiusura: informazioni per la visita e indirizzo. Ciò che non si sa (orari mancanti, eventi) resta uno spazio vuoto segnalato e non si inventa.",
    "kit.site.anatomy_contact":
      "Nessuna prenotazione e nessun indirizzo fisso: l’azione è contattare. Un solo contatto semplice (telefono o WhatsApp) in alto, e di nuovo dopo il lavoro. Il lavoro è la pagina: che cosa si fa, per chi e dove, solo dai fatti. La chiusura: i contatti. Nessun modulo lungo quando basta un numero di telefono.",
    "kit.site.hero":
      "La prima schermata: un titolo breve (fino a circa sette parole), una frase, una o due azioni, tutto visibile senza scorrere anche sul telefono. Il titolo dice qualcosa che solo questa attività può dire. Quando derogare: un’attività la cui storia è il prodotto può aprire con una breve lettera del titolare, ma anche allora l’azione si vede subito.",
    "kit.site.proof":
      "La prova nella forma del settore, non una fascia di numeri: un listino vero, foto di lavori veri, come funziona. Niente “centinaia di clienti soddisfatti”, niente stelle senza fonte, niente muro di loghi. Recensioni solo se le ha inserite il titolare. Quando rinunciare: senza prove la pagina è più corta, e va bene così.",
    "kit.site.photos_real":
      "La pagina ha foto vere dell’attività: restano e guidano. Il testo si scrive per accordarsi a ciò che mostrano, non il contrario. Non più di due terzi della pagina in foto; il resto lo reggono la tipografia e i fatti.",
    "kit.site.photos_none":
      "Non ci sono ancora foto dell’attività: la pagina si regge su parole e fatti, e il posto della foto resta uno spazio che il titolare riempirà, non un’immagine di repertorio che sembra una prova. Alla fine conviene chiedere al titolare l’unica foto che migliorerebbe di più la pagina.",
    "kit.copy.plain":
      "Dire che cosa fa la cosa, con le parole del titolare. Niente parole di hype né punti esclamativi, niente titolo di benvenuto (“Benvenuti!”) né frasi che potrebbero stare sul sito di qualsiasi concorrente in città. Ogni frase porta un fatto, un’abitudine, un luogo o un numero verificato. Quando derogare: una sola riga d’emozione è ammessa, se poggia su un dettaglio vero.",
    "kit.copy.actions":
      "Un’azione principale e al massimo una secondaria. Il testo del pulsante è l’azione stessa, da una a tre parole, senza punto finale. Quando due: quando il cliente sceglie davvero tra due strade (prenotare o chiedere), non per riempire la riga.",
    "kit.copy.numbers":
      "Numeri e prezzi: solo dai dati dell’attività, nello stesso formato in tutto il testo, e una variazione sempre con il suo riferimento (“5 € in meno del prezzo abituale”, non “-5!!”). Se un numero non è nel profilo non entra, anche se sembra plausibile.",
    "kit.critique.ai_signs":
      "Segni di un lavoro “fatto con l’AI”: sfumatura viola‑blu, bagliori colorati, macchie sfocate dietro il contenuto, scintille ✨, robot o cervelli luminosi, emoji come icone, etichette in maiuscolo spaziato, testo stampato dentro l’immagine. Ogni segno è un difetto, a meno che la designer non l’abbia dichiarato come scelta motivata.",
    "kit.critique.template_look":
      "La prova dello scambio: se al nome dell’attività si sostituisce quello di un concorrente e il lavoro funziona ancora, è un modello. Si cerca il dettaglio che appartiene solo a questa attività (prodotto, luogo, abitudine, prezzo) e si verifica che si veda. Una convenzione del settore (il menù di un ristorante) non è un modello.",
    "kit.critique.intent":
      "Si giudica rispetto all’intenzione originale: lo scopo, per chi, che cosa deve succedere dopo averlo visto. Un principio violato apposta e con una ragione scritta è una scelta; lo si segnala solo se danneggia lo scopo. Un principio violato senza ragione è un rilievo, con una correzione concreta.",
    "kit.admin.forms":
      "Moduli brevi: solo i campi che servono davvero, ognuno con un’etichetta chiara e il tipo giusto (telefono, email, data) perché sul telefono si apra la tastiera giusta. Si segna la minoranza: se quasi tutti i campi sono obbligatori si segnano i facoltativi, e viceversa. In un modulo pubblico per i clienti, il minor numero possibile di campi obbligatori.",
    "kit.admin.empty":
      "Ogni elenco vuoto dice che cosa comparirà e qual è il passo successivo (“Ancora nessuna richiesta. Le richieste dal modulo del sito arrivano qui”), non una schermata vuota. Gli stati sono le fasi vere del lavoro dell’attività, con le parole del titolare.",
    "kit.admin.direction":
      "L’ordine è logico, non fisico: si legge da sinistra, il primo campo è a sinistra e l’azione principale di una coppia di pulsanti viene per prima nell’ordine di lettura. Date, importi e orari in un solo formato per tutta la schermata.",
    "kit.figure.signature":
      "Un’illustrazione al tratto interattiva (Hairline) come firma della pagina, solo quando raffigura l’oggetto vero dell’attività (un telefono per un laboratorio di riparazioni, un lucchetto per un fabbro, un appendiabiti per una sartoria) e solo dopo il sì del titolare. Non sostituisce mai una foto vera e non entra quando nessuna figura è adatta. Le figure sono pronte, accessibili, si fermano quando si chiede meno movimento e portano con sé la loro licenza (MIT).",
  },
  localSignals: {
    it_market: { source: "the workspace's market is Italian (workspaces.locale = it, through workspaceLocale)", stages: ["still", "copy", "admin"] },
  },
  local: [
    {
      id: "it.still.italian_type",
      stage: "still",
      signal: "it_market",
      refs: ["product:it-typography"],
      pairs: ["sentence-case|display-caps"],
      domain: "product",
      priority: 70,
      text: "Tipografia italiana: titoli in maiuscolo solo all’iniziale (sentence case), non Title Case all’inglese. Maiuscole accentate vere (È, non E’). Apostrofo tipografico (’), virgolette basse «» o alte “” scelte una volta per tutto il lavoro. L’italiano è più lungo dell’inglese: si prevede lo spazio invece di ridurre il corpo. Il corsivo in italiano è una voce legittima, non un difetto, se usato per un registro e non per una parola isolata dentro un titolo tondo.",
    },
    {
      id: "it.copy.italian_copy",
      stage: "copy",
      signal: "it_market",
      refs: ["product:it-copy"],
      pairs: ["tu|lei"],
      domain: "product",
      priority: 70,
      text: "Italiano: un solo registro (tu o Lei) per tutto il testo, quello che usa il titolare. Prezzi come “12 €” o “12,50 €” con la virgola decimale, orari “9:00–13:00”. Parole di hype da evitare: rivoluzionario, straordinario, senza pensieri, a portata di clic, eccellenza, unico nel suo genere, esperienza indimenticabile, il top, a 360 gradi. Niente anglicismi quando esiste la parola italiana che il cliente usa davvero.",
    },
    {
      id: "it.admin.formats",
      stage: "admin",
      signal: "it_market",
      refs: ["product:it-formats"],
      pairs: [],
      domain: "product",
      priority: 70,
      text: "Schermata in italiano: date gg/mm/aaaa, importi in € con virgola decimale, orari nel formato delle 24 ore, una sola convenzione per schermata.",
    },
  ],
  markers: {
    hard: /€|\+39\b/,
    soft: /\b(?:Itali\w*|euro)\b/i,
  },
  hype: ["rivoluzionario", "rivoluzionaria", "straordinario", "straordinaria", "senza pensieri", "a portata di clic", "unico nel suo genere", "esperienza indimenticabile", "il top", "a 360 gradi", "non te ne pentirai", "soluzione perfetta"],
};
