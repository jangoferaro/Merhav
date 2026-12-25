import { Link, Redirect } from "wouter";
import type { ReactNode } from "react";
import { useI18n } from "../lib/i18n";
import { Logo } from "../components/Logo";
import { TRIAL_DAYS } from "@shared/plans";

/*
 * Termini di servizio, informativa privacy e dichiarazione di accessibilità di AIGENTI.it (the Italian product).
 * DRAFTS for an Italian lawyer before launch ("bozza per l'avvocato"): the operator's legal details fill in
 * from OPERATOR below once the company exists. The copy lives here because these pages exist only in Italian.
 * On BEESNESS they redirect home: it has its own texts at /legal/*.
 */

const OPERATOR = {
  brand: "AIGENTI.it", // the service
  name: "I.T. PRACTICE LTD.", // the legal entity that operates the service (Israel)
  regNo: "513585513", // Israeli company number
  vat: "", // EU/Italian VAT identifier, if and when registered
  euRep: "", // GDPR art. 27 representative in the EU (to decide with the lawyer)
  address: "", // sede legale
  email: "", // contact e-mail on the aigenti.it domain
  privacyEmail: "", // e-mail for privacy requests
  accessibilityContact: "", // who handles accessibility reports
  court: "", // foro competente: the court of the operator's registered office
  updated: "7 dicembre 2026",
};
const contact = OPERATOR.email || "l'indirizzo email sarà pubblicato qui all'attivazione del dominio";
const privacyContact = OPERATOR.privacyEmail || contact;
const pending = (v: string, what: string) => v || `[${what}: da completare]`;

export const LEGAL_IT = [
  { href: "/note-legali/termini", label: "Termini di servizio" },
  { href: "/privacy-policy", label: "Privacy" },
  { href: "/accessibilita", label: "Accessibilità" },
] as const;

function Page({ title, updated = OPERATOR.updated, children }: { title: string; updated?: string; children: ReactNode }) {
  const { brand } = useI18n();
  if (brand.key !== "aiuto") return <Redirect to="/" />;
  return (
    <div className="min-h-full bg-[#fefaf3] text-nero">
      <header className="border-b border-nero/10">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <Link href="/" aria-label="AIGENTI.it, pagina iniziale">
            <Logo className="text-2xl" />
          </Link>
          <nav aria-label="Note legali" className="flex flex-wrap gap-4 text-sm font-medium">
            {LEGAL_IT.map((l) => (
              <Link key={l.href} href={l.href} className="hover:underline">{l.label}</Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-6 py-10">
        <p role="note" className="mb-6 rounded-lg bg-sole/50 px-4 py-2 text-sm font-bold">Bozza per l'avvocato: testo da verificare prima del lancio.</p>
        <h1 className="mb-2 text-4xl font-extrabold">{title}</h1>
        <p className="mb-8 text-sm text-nero/75">Ultimo aggiornamento: {updated}</p>
        <div className="space-y-5 leading-relaxed [&_h2]:mt-8 [&_h2]:text-2xl [&_h2]:font-bold [&_li]:ms-5 [&_li]:list-disc [&_ul]:space-y-1.5">{children}</div>
      </main>
    </div>
  );
}

function Operator() {
  return (
    <p>
      {OPERATOR.brand} è un servizio di {OPERATOR.name}, società di diritto israeliano (n. di registrazione {OPERATOR.regNo}), {pending(OPERATOR.address, "sede legale")}. Identificativo IVA: {pending(OPERATOR.vat, "identificativo IVA")}. Contatti: {contact}.
    </p>
  );
}

export function TermsIt() {
  return (
    <Page title="Termini di servizio">
      <p>
        Questi termini regolano l'uso di {OPERATOR.brand} (il "Servizio"): una piattaforma che mette a disposizione delle attività un team di assistenti di intelligenza artificiale per rispondere ai clienti, raccogliere richieste e prenotazioni, preparare messaggi e creare contenuti per i social.
      </p>
      <h2>1. Chi fornisce il Servizio</h2>
      <Operator />
      <h2>2. A chi è rivolto</h2>
      <p>
        Il Servizio è rivolto ad attività professionali e imprenditoriali, anche individuali. Chi si registra dichiara di avere almeno 18 anni e di agire per conto dell'attività. Trattandosi di un servizio tra professionisti, non si applicano le norme del Codice del Consumo riservate ai consumatori.
      </p>
      <h2>3. Cosa fa il Servizio, e cosa no</h2>
      <ul>
        <li>Gli assistenti preparano risposte, bozze di messaggi, contenuti, appuntamenti e schede sulla base delle informazioni inserite dall'attività.</li>
        <li>I contenuti generati con l'intelligenza artificiale possono contenere errori. L'attività li controlla prima di usarli, in particolare prezzi, promesse e indicazioni professionali.</li>
        <li>I messaggi ai clienti restano in bozza finché l'attività non li approva, salvo che l'attività scelga espressamente l'invio automatico.</li>
        <li>Il Servizio non fornisce consulenza legale, medica, fiscale o finanziaria.</li>
      </ul>
      <h2>4. Obblighi dell'attività</h2>
      <ul>
        <li>Inserire informazioni corrette e tenerle aggiornate.</li>
        <li>Inviare comunicazioni promozionali solo a chi ha dato il consenso, come richiedono il GDPR e l'art. 130 del Codice Privacy.</li>
        <li>Informare i propri clienti che stanno parlando con un assistente di intelligenza artificiale, come richiede l'AI Act (il Servizio lo indica nella chat).</li>
        <li>Non usare il Servizio per contenuti offensivi, ingannevoli, illeciti o che violano diritti di terzi.</li>
        <li>Custodire le credenziali di accesso e gestire chi, nel proprio team, ha accesso all'account.</li>
      </ul>
      <h2>5. Prova gratuita, prezzi e disdetta</h2>
      <p>
        Ogni nuovo account ha una prova gratuita di {TRIAL_DAYS} giorni, senza carta di credito. Al termine si può continuare con un piano a pagamento, ai prezzi indicati al momento dell'adesione, più IVA. L'abbonamento si può disdire in qualsiasi momento; la disdetta ha effetto alla fine del periodo già pagato.
      </p>
      <p>
        Il pagamento online, quando è attivo, è gestito da Paddle.com Market Limited, che vende il Servizio come rivenditore autorizzato (merchant of record): incassa il pagamento, calcola l'IVA, emette la fattura e gestisce i rimborsi, secondo le condizioni di acquisto che Paddle mostra al momento del pagamento. Se cambi piano durante il mese, paghi solo la differenza per i giorni che restano. Se passi a un piano meno caro, la differenza resta a tuo credito per gli addebiti successivi. Se un addebito mensile non va a buon fine e non viene regolarizzato entro 7 giorni, l'abbonamento termina e l'attività passa al piano gratuito.
      </p>
      <p>
        È possibile anche acquistare, con un pagamento unico al prezzo indicato sul sito più IVA, i file del sito costruito per l'attività e proseguire senza piano. Il pagamento riguarda la preparazione e la consegna dei file: pagina, immagini e caratteri, utilizzabili su qualsiasi hosting. Chi resta con il piano Business per un anno continuativo li riceve senza pagamento. Chat, agenda, modifiche e assistenza sono comprese solo nel piano.
      </p>
      <h2>6. Limiti mensili</h2>
      <p>
        Ogni piano comprende ogni mese un numero di risposte ai clienti, di richieste al team, di immagini e video e, dove previsto, di minuti di risposta telefonica, come indicato nella pagina del piano. Quando un limite è raggiunto, le richieste dei clienti non vanno perse: passano all'attività, che le gestisce direttamente, e al telefono l'assistente invita a scrivere su WhatsApp.
      </p>
      <h2>7. Dati personali</h2>
      <p>
        Per i dati dei clienti dell'attività, {OPERATOR.name} agisce come responsabile del trattamento per conto dell'attività, ai sensi dell'art. 28 GDPR, secondo l'accordo sul trattamento dei dati che fa parte di questi termini. Per il resto si applica l'<Link href="/privacy-policy">informativa privacy</Link>.
      </p>
      <h2>8. Proprietà intellettuale</h2>
      <p>
        I contenuti caricati dall'attività, e quelli creati per lei con il Servizio, appartengono all'attività. I file del sito consegnati all'attività, codice della pagina compreso, sono suoi da usare e modificare; i caratteri seguono la licenza allegata. La piattaforma, il software e il marchio appartengono a {OPERATOR.name}.
      </p>
      <h2>9. Responsabilità</h2>
      <p>
        Il Servizio è fornito nello stato in cui si trova. Nei limiti consentiti dalla legge, e salvo i casi di dolo o colpa grave (art. 1229 c.c.), la responsabilità di {OPERATOR.name} è limitata a quanto pagato per il Servizio nei tre mesi precedenti l'evento.
      </p>
      <h2>10. Modifiche</h2>
      <p>Eventuali modifiche a questi termini sono comunicate via email con almeno 30 giorni di anticipo. Chi non le accetta può disdire prima che entrino in vigore.</p>
      <h2>11. Legge applicabile e foro</h2>
      <p>Si applica la legge italiana. Per ogni controversia è competente in via esclusiva il Foro di {pending(OPERATOR.court, "foro competente, da definire con l'avvocato")}.</p>
      <h2>12. Contatti</h2>
      <p>{contact}</p>
    </Page>
  );
}

export function PrivacyIt() {
  return (
    <Page title="Informativa privacy" updated="25 dicembre 2026">
      <p>
        Questa informativa spiega quali dati personali tratta {OPERATOR.name}, perché, per quanto tempo e quali sono i tuoi diritti, ai sensi degli artt. 13 e 14 del Regolamento (UE) 2016/679 (GDPR) e del Codice Privacy (D.Lgs. 196/2003).
      </p>
      <h2>1. Titolare del trattamento</h2>
      <Operator />
      <p>
        {OPERATOR.name} ha sede in Israele, Paese che la Commissione europea riconosce come adeguato per la protezione dei dati personali (decisione 2011/61/UE). Rappresentante nell'Unione europea (art. 27 GDPR): {pending(OPERATOR.euRep, "rappresentante UE")}.
      </p>
      <p>Per le richieste sulla privacy: {privacyContact}.</p>
      <h2>2. Due ruoli diversi</h2>
      <ul>
        <li><strong>Per i titolari delle attività e gli utenti dell'account</strong>, {OPERATOR.name} è titolare del trattamento.</li>
        <li>
          <strong>Per i clienti delle attività</strong> (chi scrive nella chat, prenota o lascia i propri dati in un modulo), il titolare è l'attività. {OPERATOR.name} tratta i dati per suo conto e secondo le sue istruzioni, come responsabile del trattamento (art. 28 GDPR). L'informativa dell'attività è collegata in ogni modulo e nella chat.
        </li>
      </ul>
      <h2>3. Quali dati</h2>
      <ul>
        <li>Dati dell'account: nome, email, password cifrata, dati dell'attività. Chi entra con Google: nome, email e identificativo dell'account Google, che ci invia Google con il tuo consenso. Non riceviamo la tua password Google.</li>
        <li>Contenuti inseriti dall'attività: profilo, documenti, immagini, schede.</li>
        <li>Conversazioni, richieste e prenotazioni dei clienti dell'attività.</li>
        <li>Dati tecnici: indirizzo IP, tipo di browser, registri degli errori.</li>
        <li>Alla registrazione: da dove sei arrivato (un annuncio, una ricerca o un altro sito). Lo registriamo una sola volta, senza cookie e senza seguirti.</li>
        <li>Solo con il componente aggiuntivo delle chiamate per conto del titolare: i dati personali che il titolare sceglie di salvare (per esempio nome, codice fiscale, data di nascita, indirizzo, tessera sanitaria, targa) e la trascrizione delle chiamate.</li>
      </ul>
      <p>
        <strong>Chiamate per conto del titolare.</strong> L'assistente telefona solo su richiesta esplicita del titolare e all'inizio di ogni chiamata dice di essere un'assistente virtuale, un'intelligenza artificiale, che chiama per conto del titolare e che la chiamata viene trascritta. I dati personali del titolare sono conservati cifrati, li inserisce solo il titolare dalle Impostazioni, e durante la chiamata ne viene comunicato solo quello che l'interlocutore chiede e che il titolare ha autorizzato per quella chiamata. Nelle trascrizioni e nei riepiloghi sono oscurati. Il titolare li cancella con un clic, e vengono cancellati anche con la chiusura dell'account. Non li comunichiamo a nessun altro e non li usiamo per altri scopi. L'audio delle chiamate non viene registrato né conservato.
      </p>
      <h2>4. Finalità e basi giuridiche</h2>
      <ul>
        <li>Fornire il Servizio, gestire l'account e i pagamenti: esecuzione del contratto (art. 6.1.b GDPR).</li>
        <li>Obblighi fiscali e contabili: obbligo di legge (art. 6.1.c).</li>
        <li>Sicurezza del sistema e prevenzione degli abusi: legittimo interesse (art. 6.1.f).</li>
        <li>Comunicazioni sulle novità del Servizio: legittimo interesse verso i clienti (art. 130, comma 4, Codice Privacy), con opposizione possibile in ogni momento.</li>
      </ul>
      <p>Non vendiamo dati personali e non usiamo i contenuti delle attività per addestrare modelli di intelligenza artificiale.</p>
      <h2>5. Fornitori (sub-responsabili)</h2>
      <ul>
        <li>Anthropic PBC (Stati Uniti): elaborazione con intelligenza artificiale di conversazioni e contenuti.</li>
        <li>OpenAI (Stati Uniti): creazione di immagini. Riceve la descrizione testuale dell'immagine, senza dati dei clienti; le foto caricate dal titolare solo se ha dato il consenso esplicito a crearne immagini nuove per la pagina della sua attività.</li>
        <li>Railway (server nell'Unione europea, Paesi Bassi): hosting del server e dei dati, con backup.</li>
        <li>Google (Stati Uniti), se scegli di entrare con Google: verifica della tua identità (nome ed email).</li>
        <li>Google (Stati Uniti), solo se l'attività collega il proprio Google Calendar o Gmail: sincronizzazione degli appuntamenti e, se scelto, lettura delle email e preparazione di bozze. Le email non vengono mai inviate dal Servizio.</li>
        <li>Per le risposte vocali e le telefonate, quando vengono attivate: OpenAI (Stati Uniti) per la trascrizione dei messaggi vocali e delle chiamate, ElevenLabs (Stati Uniti) per la sintesi vocale delle risposte, Twilio (Stati Uniti) per la telefonia e WhatsApp. Di norma l'audio delle chiamate non viene registrato né conservato. Se il titolare attiva "La tua voce", la sua registrazione viene inviata a ElevenLabs per creare una copia della sua voce, solo con il suo consenso esplicito; non la conserviamo sui nostri server e il titolare può eliminare la voce in qualsiasi momento, anche presso ElevenLabs.</li>
        <li>Per le riunioni video con la direttrice, quando il titolare le attiva: durante la riunione Tavus (Stati Uniti) riceve la voce del titolare e, se la lascia accesa, l'immagine della sua fotocamera, per generare in tempo reale le risposte. La riunione viene trascritta: la trascrizione resta tra le conversazioni dell'attività, come le altre chat con il team, e serve a preparare il riepilogo. L'audio e il video non vengono registrati né conservati da noi.</li>
        <li>Per il gemello digitale, quando il titolare lo attiva: il video di addestramento del titolare viene inviato a Tavus (Stati Uniti) per creare il suo avatar, solo con il suo consenso esplicito. Il file viene cancellato dai nostri server al termine della preparazione, e il titolare può eliminare l'avatar in qualsiasi momento, anche presso Tavus.</li>
        <li>Quando viene attivato: il servizio di invio email.</li>
        <li>Paddle.com Market Limited (Regno Unito), quando paghi online: riceve i dati che inserisci nella pagina di pagamento (email, indirizzo di fatturazione, partita IVA e dati della carta) come titolare autonomo, per incassare, emettere la fattura e rispettare gli obblighi fiscali. Noi non vediamo i dati completi della carta: riceviamo solo le ultime 4 cifre e lo stato dell'abbonamento.</li>
      </ul>
      <p>
        I trasferimenti verso gli Stati Uniti avvengono sulla base del Data Privacy Framework UE-USA, se il fornitore vi aderisce, o delle Clausole contrattuali standard approvate dalla Commissione europea (art. 46 GDPR).
      </p>
      <h2>6. Per quanto tempo</h2>
      <p>
        I dati dell'account e dell'attività restano finché l'account è attivo e sono cancellati su richiesta o entro 90 giorni dalla chiusura, salvo gli obblighi di legge (per esempio i documenti fiscali, conservati 10 anni). Se elimini l'attività da Impostazioni, i suoi dati vengono cancellati subito; le copie di backup giornaliere si rinnovano e spariscono entro 7 giorni.
      </p>
      <h2>7. Sicurezza</h2>
      <p>I dati sono conservati su un server protetto, con backup giornalieri. Le password sono cifrate e le connessioni avvengono in HTTPS.</p>
      <h2>8. Cookie</h2>
      <p>Usiamo solo cookie tecnici: quello di sessione, necessario per restare collegati, e, se entri con Google, uno di sicurezza che dura 10 minuti. Non usiamo cookie di profilazione né strumenti di analisi di terze parti. Nella pagina di pagamento la finestra di Paddle può usare i propri cookie, necessari per il pagamento e per prevenire le frodi. I caratteri del sito sono ospitati sui nostri server.</p>
      <h2>9. I tuoi diritti</h2>
      <p>
        Puoi chiedere l'accesso, la rettifica, la cancellazione, la limitazione e la portabilità dei tuoi dati e opporti al trattamento (artt. 15–22 GDPR), scrivendo a {privacyContact}. Il titolare di un'attività può anche cancellare da solo l'attività e l'account, in Impostazioni → "Elimina l'attività e l'account". Se sei cliente di un'attività, scrivi prima all'attività: la aiuteremo a rispondere. Hai anche il diritto di proporre reclamo al Garante per la protezione dei dati personali (garanteprivacy.it).
      </p>
    </Page>
  );
}

export function AccessibilityIt() {
  return (
    <Page title="Dichiarazione di accessibilità">
      <p>
        {OPERATOR.name} vuole che il Servizio sia utilizzabile da tutti, comprese le persone con disabilità, come previsto dall'European Accessibility Act (Direttiva (UE) 2019/882, recepita con il D.Lgs. 82/2022) e dalla Legge 4/2004 (Legge Stanca).
      </p>
      <h2>Stato di conformità</h2>
      <p>
        Il sito e l'applicazione sono parzialmente conformi alla norma EN 301 549 e alle Linee guida WCAG 2.1 di livello AA. Le parti non ancora conformi sono elencate qui sotto.
      </p>
      <h2>Cosa abbiamo fatto</h2>
      <ul>
        <li>Navigazione completa da tastiera, con il punto di attenzione sempre visibile.</li>
        <li>Struttura dei titoli corretta e lingua della pagina indicata.</li>
        <li>Contrasto dei colori di almeno 4,5:1 per i testi e per i pulsanti.</li>
        <li>Testo alternativo per le immagini ed etichette per tutti i campi dei moduli.</li>
        <li>Animazioni disattivate per chi ha scelto "riduci movimento" sul proprio dispositivo.</li>
        <li>Testo ingrandibile fino al 200% e compatibilità con i lettori di schermo più diffusi.</li>
      </ul>
      <h2>Limiti noti</h2>
      <ul>
        <li>Le immagini e i video creati dalle attività nello studio non hanno sempre una descrizione testuale completa.</li>
        <li>L'ufficio virtuale si aggiorna in tempo reale: stiamo migliorando gli annunci per i lettori di schermo.</li>
      </ul>
      <h2>Segnalazioni</h2>
      <p>
        Hai trovato un problema di accessibilità o non riesci a usare una parte del Servizio? Scrivici a {OPERATOR.accessibilityContact || contact}: rispondiamo entro 14 giorni e, quando possibile, ti forniamo il contenuto in un formato accessibile.
      </p>
      <h2>Autorità di vigilanza</h2>
      <p>
        Se la risposta non è soddisfacente, puoi rivolgerti all'Agenzia per l'Italia Digitale (AgID), autorità di vigilanza per l'accessibilità dei servizi (agid.gov.it).
      </p>
      <p>Questa dichiarazione è stata redatta il {OPERATOR.updated} sulla base di una verifica interna con strumenti automatici e controlli manuali.</p>
    </Page>
  );
}
