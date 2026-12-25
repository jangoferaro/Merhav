import { Link } from "wouter";
import { useEffect, useState, type CSSProperties } from "react";
import {
  BarChart3, BedDouble, BellRing, Brain, Briefcase, CalendarDays, CheckCircle2, ClipboardList, Crown, FileText, Globe, HeartHandshake, LayoutGrid, Mic, Mail, Megaphone, Phone, TrendingUp, Dumbbell, Globe2, GraduationCap, MessageCircle, MessagesSquare,
  Scissors, ShieldCheck, ShoppingBag, Sparkles, Star, Sunrise, ThumbsUp, UtensilsCrossed, Wrench,
  UserRoundCheck, ScrollText, BookOpen, LockKeyhole, DatabaseBackup, DoorOpen,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "../components/Logo";
import { useI18n } from "../lib/i18n";
import { useReveal } from "../lib/reveal";
import { motionOff } from "../lib/motion";
import { MotionToggle } from "../components/MotionToggle";
import { LEGAL_IT } from "./LegalIt";
import { PRICES, SITE_PRICE, TRIAL_DAYS } from "@shared/plans";
import { HomePrices } from "../components/HomePrices";
import { SiteCheck } from "../components/SiteCheck";

/*
 * Landing page for the Italian market (AIGENTI.it), written for every small business owner:
 * from the private tutor to the kickboxing instructor to the agriturismo.
 * The copy lives here, not in the dictionaries: this page exists only in Italian.
 * No invented numbers or testimonials: every claim describes what the product does.
 */

const AUDIENCE = [
  { icon: GraduationCap, label: "Insegnanti e lezioni private" },
  { icon: Dumbbell, label: "Palestre, istruttori e personal trainer" },
  { icon: Scissors, label: "Parrucchieri, barbieri ed estetiste" },
  { icon: BedDouble, label: "B&B e agriturismi" },
  { icon: UtensilsCrossed, label: "Ristoranti e bar" },
  { icon: Wrench, label: "Artigiani e tecnici" },
  { icon: Briefcase, label: "Studi e professionisti" },
  { icon: ShoppingBag, label: "Negozi" },
] as const;

const RESULTS = [
  {
    icon: MessagesSquare,
    title: "Nessun cliente senza risposta",
    text: "Chi ti scrive alle 23 per chiedere un prezzo, un orario o una disponibilità riceve subito una risposta, non domattina. La richiesta arriva a te con tutti i dettagli: rispondi con un clic e il cliente non va dalla concorrenza.",
  },
  {
    icon: BellRing,
    title: "Meno appuntamenti mancati",
    text: "Gli appuntamenti finiscono nella tua agenda. Il giorno prima ogni cliente riceve il promemoria con giorno, ora e servizio, e per chi non ha ancora deciso il team prepara un messaggio di ricontatto, che approvi tu. Che sia una lezione, un allenamento, un taglio o un soggiorno.",
  },
  {
    icon: Star,
    title: "Più recensioni",
    text: "Con il modulo Recensioni, dopo il servizio ogni cliente riceve un grazie personale con il link per lasciare una recensione su Google. A tutti, senza incentivi. E con il profilo Google collegato, le risposte alle recensioni te le prepara l'assistente.",
  },
] as const;

const STEPS = [
  { title: "Racconta la tua attività", text: "Scegli un modello pronto o descrivi in poche righe cosa fai: AIGENTI.it prepara clienti, richieste, appuntamenti e un team di assistenti." },
  { title: "Scegli il team per il tuo settore", text: "Il team arriva già pronto per il tuo tipo di attività. Inserisci servizi, prezzi, orari e regole: sono domande semplici, bastano 10 minuti." },
  { title: "Collega e approva", text: "La chat sul tuo sito, la tua pagina e l'email (WhatsApp in arrivo). Da lì il team lavora, e tu approvi con un clic." },
] as const;

const POINTS = [
  { icon: ThumbsUp, title: "Decidi sempre tu", text: "L'assistente non promette prezzi o sconti che non hai deciso. I messaggi che il team scrive di sua iniziativa ti aspettano come bozza: li approvi, li modifichi o li scarti. Gli appuntamenti si confermano subito, oppure aspettano il tuo ok se lo scegli." },
  { icon: MessageCircle, title: "Sito ed email, presto WhatsApp", text: "Le domande arrivano da dove vogliono i clienti. Tu le trovi tutte in un posto solo, con lo storico di ogni cliente. Quando serve una persona, la conversazione passa a te con un riepilogo." },
  { icon: Sparkles, title: "Post, storie e video per i social", text: "Scrivi l'argomento, AIGENTI.it prepara testi, immagini create da zero e brevi video per Instagram, Facebook e TikTok. Tu scarichi e pubblichi." },
  { icon: ClipboardList, title: "Risponde solo con quello che sai tu", text: "L'assistente usa solo le informazioni che gli hai dato. Se non sa, non inventa: lo dice e registra la richiesta per te." },
  { icon: Globe2, title: "Parla la lingua del cliente", text: "Italiano, inglese, tedesco, francese, spagnolo: l'assistente risponde nella lingua in cui gli scrivono." },
  { icon: ShieldCheck, title: "Pensato per le regole italiane", text: "La chat dice chiaramente che è un assistente AI, come chiede l'AI Act. Il consenso al marketing è separato e mai preselezionato, come chiede il GDPR." },
] as const;

const MORE = [
  { icon: MessageCircle, title: "WhatsApp con il team", text: "Scrivi o manda un vocale a Chiara, la direttrice del team, dal tuo WhatsApp, come a un collaboratore. Lì ricevi anche gli avvisi e approvi a parole.", soon: true },
  { icon: Phone, title: "Risposta al telefono", text: "Quando non puoi rispondere, risponde l'assistente: dice che è un'AI, spiega prezzi e orari, fissa l'appuntamento o ti passa la chiamata.", soon: true },
  { icon: CalendarDays, title: "Agenda e Google Calendar", text: "Prenotazioni online collegate all'agenda. Con Google Calendar gli orari in cui sei occupato non vengono offerti ai clienti, e ogni appuntamento compare nel tuo calendario." },
  { icon: Sparkles, title: "Studio contenuti", text: "Post, storie, brevi video e immagini create da zero, con il testo pronto da copiare." },
  { icon: Globe, title: "Pagina, blog e Google", text: "La pagina della tua attività con la chat, anche con il tuo dominio, e articoli per il blog che ti fanno trovare su Google." },
  { icon: Brain, title: "Memoria", text: "Il team ricorda le tue preferenze e i clienti che tornano: niente domande ripetute, risposte più personali." },
  { icon: LayoutGrid, title: "App per la tua attività", text: "Clienti, richieste, abbonamenti o preventivi: descrivi cosa ti serve in una frase e l'app è pronta." },
  { icon: BarChart3, title: "Risultati", text: "Quante richieste, appuntamenti e recensioni sono arrivati, e cosa ha fatto il team." },
] as const;

/** A working day with the team: an illustration of features that exist, with no invented numbers. */
const DAY = [
  { time: "08:00", icon: Sunrise, title: "Il punto del mattino su WhatsApp", text: "Cosa è arrivato da ieri, cosa aspetta il tuo ok e un'idea per il post di oggi. Rispondi \"sì\" e il post è pronto.", soon: true },
  { time: "10:30", icon: Mic, title: "Una cliente manda un vocale", text: "Vuole prenotare per sabato. L'assistente capisce, propone gli orari liberi, fissa l'appuntamento e risponde per iscritto e a voce.", soon: true },
  { time: "13:00", icon: Phone, title: "Squilla il telefono mentre lavori", text: "Risponde l'assistente: spiega prezzi e orari, prende l'appuntamento e lo trovi nel tuo Google Calendar.", soon: true },
  { time: "16:00", icon: BellRing, title: "Un avviso, solo quando serve", text: "Un cliente aspetta una tua risposta da due ore. Al massimo due avvisi al giorno, mai di sera tardi o di notte." },
  { time: "20:00", icon: FileText, title: "Un articolo per il blog", text: "Il team l'ha scritto sulle domande che ti fanno i clienti. Lo leggi, lo approvi ed è online." },
] as const;

/** Safety and control: each card describes how the product behaves today. */
const CONTROL = [
  { icon: UserRoundCheck, title: "Decidi tu cosa parte da solo", text: "Chi ti scrive riceve subito una risposta, solo con le informazioni dell'attività. I messaggi che il team scrive di sua iniziativa e i promemoria aspettano te; gli appuntamenti si confermano subito o aspettano il tuo ok, come preferisci. Puoi lasciar partire da sole le cose, un tipo alla volta, solo quando sei pronto. E con un solo tasto fermi tutto e le risposte tornano a te." },
  { icon: ScrollText, title: "Le tue regole vengono prima", text: "Scrivi per ogni assistente cosa non deve fare o dire, e lo rispetta in ogni conversazione. Uno sconto che non hai deciso non viene offerto." },
  { icon: BookOpen, title: "Non inventa", text: "Le risposte vengono dal profilo e dai documenti dell'attività. Quando la risposta non c'è, la conversazione passa a te con un breve riepilogo." },
  { icon: Mail, title: "La tua email resta tua", text: "In Gmail il team riassume e prepara bozze. Non invia mai un'email al posto tuo." },
  { icon: ShieldCheck, title: "Trasparente con i clienti", text: "L'assistente si presenta come assistente AI. Il cliente che chiede una persona viene passato a te." },
  { icon: LockKeyhole, title: "Dati protetti", text: "I dati personali sono conservati cifrati, e nessuna attività vede i dati di un'altra." },
  { icon: DatabaseBackup, title: "Backup ogni giorno", text: "Ogni giorno salviamo una copia dei dati e la verifichiamo, perché niente vada perso." },
  { icon: DoorOpen, title: "Libero di andare", text: "Disdici quando vuoi. Se elimini l'account, i dati dell'attività vengono cancellati, tranne i documenti fiscali che la legge chiede di conservare." },
] as const;

const FAQ = [
  { q: "Va bene per la mia attività?", a: "Sì, se hai clienti che ti scrivono, prenotano o chiedono prezzi: lezioni private, palestre, saloni, B&B, ristoranti, artigiani, studi professionali, negozi. Scegli un modello o descrivi la tua attività con parole tue." },
  { q: "Devo saper usare il computer?", a: "No. Se sai usare WhatsApp sai usare AIGENTI.it. Ti facciamo le domande giuste e il resto lo prepara l'assistente." },
  { q: "Devo cambiare i programmi che uso già?", a: "No, lavora accanto. Agenda, gestionale, Booking.com o il tuo channel manager restano dove sono. AIGENTI.it risponde ai clienti, raccoglie le richieste e ti prepara i messaggi." },
  { q: "Manda messaggi senza il mio ok?", a: "Risponde subito a chi ti scrive, solo con le informazioni che gli hai dato, e ogni conversazione resta salvata per te. I messaggi che il team scrive di sua iniziativa e i promemoria ti aspettano come bozza: li approvi, li modifichi o li scarti. Solo se lo scegli tu, possono partire da soli." },
  { q: "E se l'assistente non sa rispondere?", a: "Lo dice al cliente, registra la richiesta e avvisa te. Non inventa: risponde solo con le informazioni che gli hai dato." },
  { q: "Posso parlare con il team a voce?", a: "Sì. Nell'ufficio dal vivo parli con il team e ti risponde anche a voce. I vocali su WhatsApp a Chiara, la direttrice del team, sono in arrivo." },
  { q: "Si collega alla mia agenda e alla mia email?", a: "Sì, con Google. L'agenda: gli orari occupati non vengono offerti ai clienti e ogni appuntamento finisce nel tuo calendario. Gmail, se vuoi: il team legge, riassume e prepara bozze di risposta, ma non invia mai email al posto tuo." },
  { q: "Quanto costa?", a: `Provi gratis per ${TRIAL_DAYS} giorni tutto quello che include il piano Pro, senza carta di credito. Poi scegli il piano: Starter a ${PRICES.it.starter}, Pro a ${PRICES.it.pro} o Business a ${PRICES.it.business} al mese, IVA esclusa. Oppure resti sul piano gratuito.` },
  { q: "Posso comprare solo il sito?", a: `Sì. Costruiamo il sito e, se ti piace, compri i file con un pagamento unico di ${SITE_PRICE.it} più IVA. Li metti su qualsiasi hosting e puoi andartene senza piano. La chat, l'agenda e le modifiche del team restano nel piano.` },
] as const;

export default function LandingIt() {
  const { brand } = useI18n();
  useReveal();
  return (
    <div className="min-h-full bg-[#fefaf3] text-nero">
      {/* Header and hero share one colour field, so its top never depends on how tall the header is. */}
      <div className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="aiuto-blob absolute -left-40 -top-10 size-[22rem] rounded-full bg-mandarino/40 blur-3xl md:-left-32 md:size-[34rem] md:bg-mandarino/55" />
          <div className="aiuto-blob absolute -right-40 top-24 size-[20rem] rounded-full bg-sole/45 blur-3xl md:right-[-8rem] md:top-10 md:size-[28rem] md:bg-sole/60" />
          <div className="aiuto-blob absolute -bottom-40 left-1/4 size-[20rem] rounded-full bg-salvia/30 blur-3xl md:left-1/3 md:size-[26rem] md:bg-salvia/35" />
          <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-[#fefaf3]" />
        </div>
        <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-4 md:px-6 md:py-5">
          <Logo className="text-2xl md:text-3xl" />
          <nav className="flex shrink-0 items-center gap-1 md:gap-2">
            <a href="#controllo" className="hidden whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium text-nero/80 hover:bg-nero/5 md:inline md:px-4 md:text-base">Controllo gratuito</a>
            <a href="#prices" className="hidden whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium text-nero/80 hover:bg-nero/5 md:inline md:px-4 md:text-base">Prezzi</a>
            <Link href="/login" className="whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium text-nero/80 hover:bg-nero/5 md:px-4 md:text-base">Accedi</Link>
            <Link href="/register" className="whitespace-nowrap rounded-full bg-nero px-4 py-2 text-sm font-semibold text-crema hover:bg-nero/90 md:px-5 md:text-base">Prova gratis</Link>
          </nav>
        </header>

        <section aria-labelledby="aiuto-hero-title" className="relative px-5 pb-16 pt-10 md:px-6 md:pb-20 md:pt-12">
          <div className="relative mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-center gap-10 md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] md:gap-8 lg:gap-14">
            <div className="text-center md:text-start">
              <p style={d(0)} className="aiuto-in mb-5 inline-block rounded-full bg-[#fefaf3]/85 px-4 py-1 text-sm font-semibold text-nero">Per ogni piccola attività</p>
              <h1 id="aiuto-hero-title" style={d(120)} className="aiuto-in text-[2.75rem] font-extrabold leading-[1.05] text-nero md:text-6xl lg:text-7xl">
                Più clienti.
                <br />
                Più{" "}
                <span className="relative inline-block">
                  vendite.
                  <span aria-hidden style={d(900)} className="aiuto-underline absolute inset-x-0 -bottom-1 h-2 rounded-full bg-mandarino md:h-3" />
                </span>
              </h1>
              <p style={d(260)} className="aiuto-in mt-5 text-xl font-semibold text-nero md:text-2xl">Il tuo team commerciale digitale.</p>
              <p style={d(380)} className="aiuto-in mx-auto mt-4 max-w-2xl text-base text-nero/85 md:mx-0 md:text-lg">
                {brand.name} risponde ai tuoi clienti 24 ore su 24, raccoglie richieste e prenotazioni dal sito e dall'email, ti prepara conferme, promemoria e richieste di recensione e crea i post per i social. Tu controlli e approvi con un clic.
              </p>
              <div style={d(500)} className="aiuto-in mt-9 flex flex-col items-center gap-3 md:items-start">
                <Link href="/register" className="aiuto-pulse rounded-full bg-nero px-8 py-4 text-lg font-semibold text-crema shadow-lg shadow-nero/20 hover:bg-nero/90">
                  Inizia a crescere
                </Link>
                <p className="text-sm text-nero/75">Pronto in 10 minuti · Senza carta di credito</p>
              </div>
            </div>
            {/* The demo column: request cards glide in from the right edge, above and below the demo, never over the text. */}
            <div style={d(700)} className="aiuto-in relative pb-6 md:pb-24 md:pt-16">
              <WorkInMotion />
              <div data-nosnippet><LiveDemo /></div>
              <WorkInMotionPhone />
            </div>
          </div>
        </section>
      </div>

      <main>
      <section id="controllo" aria-labelledby="aiuto-check-title" className="scroll-mt-6 px-6 pb-16 pt-4">
        <div className="mx-auto max-w-4xl rounded-3xl bg-white p-6 shadow-sm md:p-10">
          <h2 id="aiuto-check-title" data-reveal className="text-3xl font-extrabold text-nero md:text-4xl">Controllo gratuito della tua attività</h2>
          <p data-reveal className="mt-3 max-w-2xl text-lg text-nero/80">Scrivi l'indirizzo del tuo sito. In meno di un minuto vedi cosa abbiamo capito della tua attività e dove i clienti restano senza risposta.</p>
          <div className="mt-8">
            <SiteCheck theme={{ card: "bg-[#fefaf3]", button: "bg-nero text-crema hover:bg-nero/90", muted: "text-nero/75", gap: "text-mandarino", ok: "text-salvia", input: "bg-[#fefaf3] text-nero ring-1 ring-nero/15 focus-visible:ring-mandarino" }} />
          </div>
        </div>
      </section>

      <section className="pt-4">
        <h2 data-reveal className="px-5 text-center text-sm font-semibold uppercase tracking-wider text-nero/70">Per chi lavora con i clienti, ogni giorno</h2>
        <div data-reveal className="aiuto-marquee mt-5 overflow-hidden">
          <div className="aiuto-track flex w-max">
            {[0, 1].map((copy) => (
              <ul key={copy} aria-hidden={copy === 1 || undefined} data-dup={copy === 1 || undefined} className="flex shrink-0 gap-2 pe-2">
                {AUDIENCE.map((a) => (
                  <li key={a.label} className="flex items-center gap-2 whitespace-nowrap rounded-full border border-nero/10 bg-white/70 px-4 py-2 text-sm font-medium">
                    <a.icon className="size-4 text-salvia" /> {a.label}
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
        <p className="mt-4 px-5 text-center text-sm text-nero/70">Non vedi la tua? Va bene lo stesso: descrivi cosa fai e AIGENTI.it si adatta.</p>
      </section>

      <section className="py-16">
        <h2 data-reveal className="mx-auto max-w-4xl px-6 text-center text-3xl font-extrabold md:text-4xl">Più richieste. Meno appuntamenti mancati. Più recensioni.</h2>
        <div className="mx-auto mt-10 grid max-w-6xl gap-5 px-6 md:grid-cols-3">
          {RESULTS.map((r, i) => (
            <div key={r.title} data-reveal style={d(i * 120)}>
              <div className={`aiuto-lift h-full rounded-3xl p-7 ${["bg-[#e3eee6]", "bg-[#fbe3d6]", "bg-[#f8ecc6]"][i]}`}>
                <r.icon className="mb-4 size-8 text-nero" />
                <h3 className="text-xl font-bold">{r.title}</h3>
                <p className="mt-3 leading-relaxed text-nero/80">{r.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-crema/50 py-20">
        <div className="mx-auto max-w-5xl px-6">
          <h2 data-reveal className="text-center text-3xl font-extrabold text-nero md:text-4xl">31 assistenti, una direttrice. E tu li vedi lavorare.</h2>
          <p data-reveal className="mx-auto mt-4 max-w-2xl text-center text-nero/80">
            Chiara, la direttrice, guida 4 reparti: marketing, vendite, assistenza e amministrazione, ognuno con i suoi specialisti. Tu parli con Chiara, lei distribuisce il lavoro, e nell'ufficio dal vivo vedi chi sta facendo cosa. I messaggi che il team scrive di sua iniziativa aspettano il tuo ok. Il team completo lavora nella prova gratuita e nei piani Pro e Business; con Starter scegli 8 assistenti attivi.
          </p>
          <div data-reveal className="mt-12">
            <div data-nosnippet><TeamFlow /></div>
          </div>
        </div>
      </section>

      <section id="giornata" className="mx-auto max-w-3xl px-6 py-20">
        <h2 data-reveal className="text-center text-3xl font-extrabold text-nero md:text-4xl">Una giornata di lavoro con il team</h2>
        <ol className="relative mt-12 space-y-6 before:absolute before:inset-y-2 before:start-[2.1rem] before:w-0.5 before:bg-mandarino/30">
          {DAY.map((x, i) => (
            <li key={x.time} data-reveal style={d(i * 90)} className="relative flex gap-4">
              <span className="relative z-10 flex h-9 w-[4.25rem] shrink-0 items-center justify-center rounded-full bg-mandarino text-sm font-bold text-nero">{x.time}</span>
              <div className="aiuto-lift flex-1 rounded-2xl border border-nero/10 bg-white p-5">
                <h3 className="flex items-center gap-2 font-bold"><x.icon className="size-5 shrink-0 text-salvia" /> {x.title}{"soon" in x && x.soon && <span data-note className="ms-2 inline-block shrink-0 whitespace-nowrap rounded-full bg-sole/60 px-2 py-0.5 align-middle text-xs font-semibold text-nero">In arrivo</span>}</h3>
                <p className="mt-1.5 text-nero/80">{x.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-6 text-center text-xs text-nero/75">Illustrazione. Le voci segnate «In arrivo» non sono ancora attive.</p>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-20">
        <h2 data-reveal className="text-center text-3xl font-extrabold text-nero">Come funziona</h2>
        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} data-reveal style={d(i * 120)}>
              <div className="aiuto-lift h-full rounded-2xl border border-nero/10 bg-[#fefaf3] p-6">
                <span className="flex size-9 items-center justify-center rounded-full bg-mandarino font-bold text-nero">{i + 1}</span>
                <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
                <p className="mt-2 text-nero/80">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="py-20">
        <div className="mx-auto grid max-w-5xl gap-x-10 gap-y-8 px-6 md:grid-cols-2">
          {POINTS.map((p, i) => (
            <div key={p.title} data-reveal style={d((i % 2) * 120)} className="flex gap-4">
              <p.icon className="mt-1 size-6 shrink-0 text-salvia" />
              <div>
                <h3 className="text-lg font-bold">{p.title}</h3>
                <p className="mt-1 text-nero/80">{p.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="sicurezza" aria-labelledby="aiuto-safety-title" className="scroll-mt-6 px-6 py-20">
        <div className="mx-auto max-w-6xl">
          <p data-reveal className="text-center text-sm font-semibold uppercase tracking-wider text-nero/70">Sicurezza e controllo</p>
          <h2 id="aiuto-safety-title" data-reveal className="mt-2 text-center text-3xl font-extrabold text-nero md:text-4xl">Il team lavora. Decidi tu.</h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {CONTROL.map((c, i) => (
              <div key={c.title} data-reveal style={d((i % 4) * 90)}>
                <div className="aiuto-lift h-full rounded-2xl bg-white p-6">
                  <c.icon className="size-6 text-salvia" />
                  <h3 className="mt-3 font-bold">{c.title}</h3>
                  <p className="mt-1 text-sm text-nero/80">{c.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-crema/50 py-20">
        <div className="mx-auto max-w-5xl px-6">
          <h2 data-reveal className="text-center text-3xl font-extrabold text-nero">E tutto quello che serve intorno</h2>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {MORE.map((m, i) => (
              <div key={m.title} data-reveal style={d(i * 100)}>
                <div className="aiuto-lift h-full rounded-2xl bg-white p-6">
                  <m.icon className="size-6 text-salvia" />
                  <h3 className="mt-3 font-bold">{m.title}{"soon" in m && m.soon && <span data-note className="ms-2 inline-block shrink-0 whitespace-nowrap rounded-full bg-sole/60 px-2 py-0.5 align-middle text-xs font-semibold text-nero">In arrivo</span>}</h3>
                  <p className="mt-1 text-sm text-nero/80">{m.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <HomePrices locale="it" />

      <section className="mx-auto max-w-3xl px-6 py-20">
        <h2 data-reveal className="text-center text-3xl font-extrabold text-nero">Domande frequenti</h2>
        <div className="mt-8 divide-y divide-nero/10 border-y border-nero/10">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-4">
              <summary className="cursor-pointer list-none font-semibold text-nero">{f.q}</summary>
              <p className="mt-2 text-nero/80">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="px-6 pb-20">
        <div data-reveal className="mx-auto max-w-4xl rounded-3xl bg-mandarino px-8 py-12 text-center text-nero">
          <h2 className="text-3xl font-extrabold md:text-4xl">La crescita, semplificata.</h2>
          <ul className="mx-auto mt-6 flex max-w-xl flex-col gap-2 text-start font-medium md:items-center">
            <li className="flex items-center gap-2"><CheckCircle2 className="size-5 shrink-0" /> Risposte ai clienti in pochi secondi, anche di notte</li>
            <li className="flex items-center gap-2"><CheckCircle2 className="size-5 shrink-0" /> Promemoria e richieste di recensione già pronti</li>
            <li className="flex items-center gap-2"><CheckCircle2 className="size-5 shrink-0" /> Nessun messaggio parte senza il tuo ok</li>
          </ul>
          <Link href="/register" className="mt-8 inline-block rounded-full bg-nero px-8 py-4 text-lg font-semibold text-crema hover:bg-nero/90">
            Inizia a crescere
          </Link>
        </div>
      </section>
      </main>

      <MotionToggle />

      <footer className="border-t border-nero/10 px-6 pb-20 pt-6 text-sm text-nero/75">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <span><span dir="ltr">{brand.name}</span> è un servizio di I.T. PRACTICE LTD. · © {new Date().getFullYear()}</span>
          <nav aria-label="Note legali" className="flex flex-wrap gap-4">
            {LEGAL_IT.map((l) => (
              <Link key={l.href} href={l.href} className="underline-offset-2 hover:underline">{l.label}</Link>
            ))}
          </nav>
        </div>
      </footer>
    </div>
  );
}

/** Animation delay for staggered entrances. */
const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/** True once the visitor pressed "Ferma le animazioni" (html[data-motion="off"]); every loop below then stays still. */
function useReducedMotion() {
  const [off, setOff] = useState(motionOff);
  useEffect(() => {
    const mo = new MutationObserver(() => setOff(motionOff()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-motion"] });
    return () => mo.disconnect();
  }, []);
  return off;
}

type Channel = "WhatsApp" | "Sito" | "Email";
const CHANNEL_ICON: Record<Channel, LucideIcon> = { WhatsApp: MessageCircle, Sito: Globe, Email: Mail };

/** Illustrative conversations, one per kind of business. Names, dates and times are made up and shown as an illustration. */
const SCENES: { icon: LucideIcon; business: string; channel: Channel; ask: string; reply: string; card: string; detail: string }[] = [
  {
    icon: Dumbbell,
    business: "Palestra di kickboxing",
    channel: "Sito",
    ask: "Ciao! Posso provare una lezione di kickboxing martedì sera?",
    reply: "Certo! Martedì alle 19:00 o alle 20:00? Lasciami nome e telefono e te la fisso.",
    card: "Nuova richiesta di prova",
    detail: "Luca B. · Kickboxing · martedì 19:00",
  },
  {
    icon: Scissors,
    business: "Parrucchiere",
    channel: "Sito",
    ask: "Buongiorno, avete posto sabato mattina per taglio e piega?",
    reply: "Buongiorno! Sabato alle 9:30 o alle 11:00: quale preferisce? Mi lasci nome e telefono.",
    card: "Nuova prenotazione",
    detail: "Giulia R. · Taglio e piega · sabato 9:30",
  },
  {
    icon: BedDouble,
    business: "B&B",
    channel: "Email",
    ask: "Hello! Is a double room free from 12 to 14 May?",
    reply: "Thank you! I've passed your request for 12–14 May to the owner, who will confirm availability and price.",
    card: "Richiesta di disponibilità",
    detail: "Emma S. · Camera doppia · 12–14 maggio",
  },
  {
    icon: Wrench,
    business: "Idraulico",
    channel: "Sito",
    ask: "Buongiorno, ho una perdita sotto il lavello. Potete passare?",
    reply: "Mi dispiace! Mi lasci indirizzo e una foto della perdita: il tecnico la richiama per fissare l'intervento.",
    card: "Nuova richiesta di intervento",
    detail: "Marco T. · Perdita lavello · da fissare",
  },
];

/* Phase timeline of one scene, in ms: message, typing, reply, request card, approved, fade out, next. */
const AT = [300, 1200, 2500, 3700, 5300, 7000];
const LOOP = 7600;

/**
 * Illustration only (labelled as such): a customer writes, the assistant replies, the request waits for the
 * owner, the owner approves. It loops through four kinds of business. All scenes share one grid cell, so the
 * box keeps the height of the longest and nothing on the page jumps.
 */
function LiveDemo() {
  const reduced = useReducedMotion();
  const [scene, setScene] = useState(0);
  const [phase, setPhase] = useState(-1);
  useEffect(() => {
    if (reduced) {
      setPhase(4);
      return;
    }
    setPhase(-1);
    const timers = AT.map((ms, i) => window.setTimeout(() => setPhase(i), ms));
    timers.push(window.setTimeout(() => setScene((s) => (s + 1) % SCENES.length), LOOP));
    return () => timers.forEach(clearTimeout);
  }, [scene, reduced]);

  return (
    <figure aria-label="Illustrazione: un messaggio di un cliente diventa una richiesta da approvare" className="aiuto-demo relative z-10 mx-auto w-full max-w-sm text-start md:max-w-md">
      <div className="overflow-hidden rounded-3xl border border-nero/10 bg-[#fefaf3]/90 shadow-xl shadow-nero/10 backdrop-blur">
        <div className="grid grid-cols-[minmax(0,1fr)]">
          {SCENES.map((sc, i) => (
            <DemoScene key={sc.business} scene={sc} phase={i === scene ? phase : -1} />
          ))}
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-nero/75">Illustrazione</figcaption>
    </figure>
  );
}

function DemoScene({ scene, phase }: { scene: (typeof SCENES)[number]; phase: number }) {
  const on = (from: number, until = 5) => (phase >= from && phase < until ? "opacity-100 translate-y-0" : "pointer-events-none opacity-0 translate-y-2");
  const t = "transition duration-500 ease-out";
  const Ch = CHANNEL_ICON[scene.channel];
  const active = phase >= 0 && phase < 5;
  return (
    <div aria-hidden={!active} className={`[grid-area:1/1] ${t} ${active ? "opacity-100" : "opacity-0"}`}>
      <div className="flex items-center gap-2 border-b border-nero/10 bg-white/70 px-4 py-2.5 text-xs font-semibold md:text-sm">
        <span className="flex size-7 items-center justify-center rounded-full bg-mandarino/90 text-nero">
          <scene.icon className="size-4" />
        </span>
        <span className="flex-1 truncate">{scene.business}</span>
        <span className="flex items-center gap-1 rounded-full bg-nero/5 px-2 py-0.5 font-medium text-nero/75">
          <Ch className="size-3.5" /> <span className="hidden sm:inline">{scene.channel}</span>
        </span>
      </div>
      <div className="space-y-2.5 p-4 text-[13px] md:text-sm">
        <div className={`w-fit max-w-[88%] rounded-2xl rounded-bl-md bg-white px-3.5 py-2 shadow-sm shadow-nero/5 ${t} ${on(0)}`}>{scene.ask}</div>
        {/* Typing dots and the reply share a cell: the dots give way to the text. */}
        <div className="grid grid-cols-[minmax(0,1fr)] justify-items-end">
          <div className={`[grid-area:1/1] self-start rounded-2xl rounded-br-md bg-nero px-4 py-3 ${t} ${on(1, 2)}`}>
            <span className="aiuto-dots flex gap-1">
              <span className="size-1.5 rounded-full bg-crema" />
              <span className="size-1.5 rounded-full bg-crema" />
              <span className="size-1.5 rounded-full bg-crema" />
            </span>
          </div>
          <div className={`[grid-area:1/1] w-fit max-w-[88%] rounded-2xl rounded-br-md bg-nero px-3.5 py-2 text-crema ${t} ${on(2)}`}>{scene.reply}</div>
        </div>
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-nero/10 bg-white px-3.5 py-3 shadow-sm shadow-nero/5 ${t} ${on(3)}`}>
          <ClipboardList className="size-5 shrink-0 text-salvia" />
          <span className="min-w-[11rem] flex-1">
            <span className="block font-semibold">{scene.card}</span>
            <span className="block text-xs text-nero/70">{scene.detail}</span>
          </span>
          <span className="relative ms-auto shrink-0">
            {phase >= 4 ? (
              <span key="ok" className="aiuto-pop flex items-center gap-1 rounded-full bg-salvia/15 px-2.5 py-1 text-xs font-semibold text-nero">
                <CheckCircle2 className="size-3.5 text-salvia" /> Approvato
              </span>
            ) : (
              <span className="block rounded-full bg-sole/50 px-2.5 py-1 text-xs font-semibold">Da approvare</span>
            )}
            {phase === 4 && <span key="tap" aria-hidden className="aiuto-tap absolute inset-0 rounded-full bg-mandarino/40" />}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Requests that keep arriving: small cards glide in from the right edge, above and below the demo, then fade. md+; phones get WorkInMotionPhone. */
const DRIFT: { icon: LucideIcon; channel: Channel; text: string; lane: "top" | "bottom" }[] = [
  { icon: Globe, channel: "Sito", text: "Nuova richiesta di prova", lane: "top" },
  { icon: Globe, channel: "Sito", text: "Prenotazione per sabato", lane: "bottom" },
  { icon: Mail, channel: "Email", text: "Richiesta di recensione pronta", lane: "top" },
  { icon: Mail, channel: "Email", text: "Promemoria pronto per domani", lane: "bottom" },
];

function WorkInMotion() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden md:block">
      {DRIFT.map((c, i) => (
        <div
          key={c.text}
          style={{ "--d": `${1500 + i * 3000}ms`, "--dy": c.lane === "top" ? "-10px" : "10px" } as CSSProperties}
          className={`aiuto-glide absolute end-0 flex items-center gap-2 rounded-full border border-nero/10 bg-white/90 py-1.5 pe-3.5 ps-1.5 text-xs font-semibold shadow-md shadow-nero/10 ${c.lane === "top" ? "top-2" : "bottom-3"}`}
        >
          <span className="flex size-6 items-center justify-center rounded-full bg-sole/60">
            <c.icon className="size-3.5" />
          </span>
          <span className="text-nero/75">{c.channel}</span>
          <span>{c.text}</span>
        </div>
      ))}
    </div>
  );
}

/** Phones: the same requests, one at a time, gliding through a strip under the demo (never over it). */
function WorkInMotionPhone() {
  return (
    <div aria-hidden className="pointer-events-none relative mt-3 h-12 overflow-hidden md:hidden">
      {DRIFT.map((c, i) => (
        <div
          key={c.text}
          style={{ "--d": `${800 + i * 3000}ms` } as CSSProperties}
          className="aiuto-glide-phone absolute inset-x-0 top-1.5 mx-auto flex w-fit max-w-full items-center gap-2 rounded-full border border-nero/10 bg-white/90 py-1.5 pe-3.5 ps-1.5 text-xs font-semibold shadow-md shadow-nero/10"
        >
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-sole/60">
            <c.icon className="size-3.5" />
          </span>
          <span className="text-nero/75">{c.channel}</span>
          <span className="truncate">{c.text}</span>
        </div>
      ))}
    </div>
  );
}

/** Illustration of the AI team: the director and the four departments light up in turn, with what each just did. */
const TEAM: { icon: LucideIcon; name: string; role: string; doing: string }[] = [
  { icon: Crown, name: "Chiara · Direttrice", role: "Riceve le tue richieste e divide il lavoro", doing: "Compiti assegnati" },
  { icon: Megaphone, name: "Marketing", role: "Post, storie, campagne e recensioni", doing: "Post pronto da approvare" },
  { icon: TrendingUp, name: "Vendite", role: "Richieste, preventivi e follow-up", doing: "Richiesta registrata" },
  { icon: HeartHandshake, name: "Assistenza", role: "Risposte, promemoria e conferme", doing: "Risposta pronta da approvare" },
  { icon: ClipboardList, name: "Amministrazione", role: "Appuntamenti, scadenze e riepiloghi", doing: "Riepilogo della settimana pronto" },
];

function TeamFlow() {
  const reduced = useReducedMotion();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const id = window.setInterval(() => setStep((s) => (s + 1) % TEAM.length), 2500);
    return () => window.clearInterval(id);
  }, [reduced]);

  const card = (i: number) => {
    const m = TEAM[i];
    const active = i === step;
    return (
      <div
        className={`relative h-full rounded-2xl bg-white px-5 pb-5 pt-6 ring-2 transition duration-300 ${active ? "-translate-y-1 shadow-lg shadow-mandarino/20 ring-mandarino" : "shadow-sm ring-transparent"}`}
      >
        {active && (
          <span key={`pill-${step}`} className="aiuto-pop absolute -top-3.5 end-3 flex max-w-[calc(100%-1.5rem)] items-center gap-1.5 rounded-full bg-nero px-3 py-1 text-xs font-bold text-crema shadow-md">
            <span className="size-1.5 shrink-0 rounded-full bg-mandarino" /> <span className="truncate">{m.doing}</span>
          </span>
        )}
        <span className={`flex size-10 items-center justify-center rounded-full transition-colors duration-300 ${active ? "bg-mandarino" : "bg-crema"}`}>
          <m.icon className="size-5 text-nero" />
        </span>
        <p className="mt-3 font-bold">{m.name}</p>
        <p className="mt-1 text-sm text-nero/70">{m.role}</p>
      </div>
    );
  };
  /** A short vertical line; when it is its turn, a dot runs down it. */
  const stub = (lit: boolean, k: string) => (
    <span aria-hidden className="relative mx-auto block h-8 w-0.5 bg-mandarino/30">
      {lit && <span key={k} className="aiuto-travel absolute -start-1 top-0 size-2.5 rounded-full bg-mandarino" />}
    </span>
  );

  return (
    <figure aria-label="Illustrazione: la direttrice e i quattro reparti al lavoro" className="mx-auto max-w-4xl">
      <div className="mx-auto max-w-xs">{card(0)}</div>
      {stub(step === 0, `d-${step}`)}
      {/* The bus that links the director to the four departments (md+). */}
      <div aria-hidden className="mx-[calc(12.5%-6px)] hidden h-0.5 bg-mandarino/30 md:block" />
      <div className="grid gap-x-4 gap-y-0 sm:grid-cols-2 sm:gap-y-6 md:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="flex flex-col">
            <div className="sm:hidden md:block">{stub(step === i, `s-${step}`)}</div>
            <div className="flex-1">{card(i)}</div>
          </div>
        ))}
      </div>
      <figcaption className="mt-5 text-center text-xs text-nero/75">Illustrazione</figcaption>
    </figure>
  );
}
