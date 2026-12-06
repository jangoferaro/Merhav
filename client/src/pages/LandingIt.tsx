import { Link } from "wouter";
import type { CSSProperties } from "react";
import {
  BedDouble, BellRing, Briefcase, CheckCircle2, Dumbbell, Globe2, GraduationCap, MessageCircle, MessagesSquare,
  Scissors, ShieldCheck, ShoppingBag, Sparkles, Star, ThumbsUp, UtensilsCrossed, Wrench,
} from "lucide-react";
import { Logo } from "../components/Logo";
import { useI18n } from "../lib/i18n";
import { useReveal } from "../lib/reveal";

/*
 * Landing page for the Italian market (AIUTO.it), written for every small business owner:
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
    text: "Il giorno prima ogni cliente riceve il promemoria con orario, indirizzo e cosa portare, e ti conferma se c'è. Che sia una lezione, un allenamento, un taglio o un soggiorno.",
  },
  {
    icon: Star,
    title: "Più recensioni",
    text: "Dopo il servizio ogni cliente riceve un grazie personale con il link per lasciare una recensione su Google. A tutti, senza incentivi. E le risposte alle recensioni te le prepara l'assistente.",
  },
] as const;

const STEPS = [
  { title: "Racconta la tua attività", text: "Scegli un modello pronto o descrivi in poche righe cosa fai: AIUTO.it prepara clienti, richieste, appuntamenti e un team di assistenti." },
  { title: "Inserisci le tue informazioni", text: "Servizi, prezzi, orari, regole, domande frequenti. Sono domande semplici: bastano 10 minuti." },
  { title: "Accendi i canali", text: "Una riga di codice per la chat sul tuo sito, una pagina e un modulo pubblici e, quando vuoi, WhatsApp ed email." },
] as const;

const POINTS = [
  { icon: ThumbsUp, title: "Decidi sempre tu", text: "L'assistente non conferma appuntamenti e non promette prezzi da solo. Ogni messaggio ai clienti ti aspetta come bozza: lo approvi, lo modifichi o lo scarti." },
  { icon: MessageCircle, title: "Sito, WhatsApp, email", text: "Le domande arrivano da dove vogliono i clienti. Tu le trovi tutte in un posto solo, con lo storico di ogni cliente." },
  { icon: Sparkles, title: "Post e video per i social", text: "Scrivi l'argomento, AIUTO.it prepara testi, immagini e brevi video per Instagram, Facebook e TikTok. Tu scarichi e pubblichi." },
  { icon: Globe2, title: "Parla la lingua del cliente", text: "Italiano, inglese, tedesco, francese, spagnolo: l'assistente risponde nella lingua in cui gli scrivono." },
  { icon: ShieldCheck, title: "Pensato per le regole italiane", text: "La chat dice chiaramente che è un assistente AI, come chiede l'AI Act. Il consenso al marketing è separato e mai preselezionato, come chiede il GDPR." },
] as const;

const FAQ = [
  { q: "Va bene per la mia attività?", a: "Sì, se hai clienti che ti scrivono, prenotano o chiedono prezzi: lezioni private, palestre, saloni, B&B, ristoranti, artigiani, studi professionali, negozi. Scegli un modello o descrivi la tua attività con parole tue." },
  { q: "Devo saper usare il computer?", a: "No. Se sai usare WhatsApp sai usare AIUTO.it. Ti facciamo le domande giuste e il resto lo prepara l'assistente." },
  { q: "Devo cambiare i programmi che uso già?", a: "No, lavora accanto. Agenda, gestionale, Booking.com o il tuo channel manager restano dove sono. AIUTO.it risponde ai clienti, raccoglie le richieste e ti prepara i messaggi." },
  { q: "E se l'assistente non sa rispondere?", a: "Lo dice al cliente, registra la richiesta e avvisa te. Non inventa: risponde solo con le informazioni che gli hai dato." },
  { q: "Serve la carta di credito per provare?", a: "No. Crei l'account, scegli il modello e provi tutto con i tuoi dati." },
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
            <Link href="/login" className="whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium text-nero/80 hover:bg-nero/5 md:px-4 md:text-base">Accedi</Link>
            <Link href="/register" className="whitespace-nowrap rounded-full bg-nero px-4 py-2 text-sm font-semibold text-crema hover:bg-nero/90 md:px-5 md:text-base">Prova gratis</Link>
          </nav>
        </header>

        <section className="relative px-5 pb-16 pt-12 md:px-6 md:pb-20 md:pt-16">
          <div className="relative mx-auto max-w-4xl text-center">
            <p style={d(0)} className="aiuto-in mb-5 inline-block rounded-full bg-[#fefaf3]/85 px-4 py-1 text-sm font-semibold text-nero">Per ogni piccola attività</p>
            <h1 style={d(120)} className="aiuto-in text-[2.75rem] font-extrabold leading-[1.05] text-nero md:text-7xl">
              Più clienti.
              <br />
              Più{" "}
              <span className="relative inline-block">
                vendite.
                <span aria-hidden style={d(900)} className="aiuto-underline absolute inset-x-0 -bottom-1 h-2 rounded-full bg-mandarino md:h-3" />
              </span>
            </h1>
            <p style={d(260)} className="aiuto-in mt-5 text-xl font-semibold text-nero md:text-2xl">Il tuo team commerciale digitale.</p>
            <p style={d(380)} className="aiuto-in mx-auto mt-4 max-w-2xl text-base text-nero/85 md:text-lg">
              {brand.name} risponde ai tuoi clienti 24 ore su 24, raccoglie richieste e prenotazioni dal sito e da WhatsApp, ti prepara conferme, promemoria e richieste di recensione e crea i post per i social. Tu controlli e approvi con un clic.
            </p>
            <div style={d(500)} className="aiuto-in mt-9 flex flex-col items-center gap-3">
              <Link href="/register" className="rounded-full bg-nero px-8 py-4 text-lg font-semibold text-crema shadow-lg shadow-nero/20 hover:bg-nero/90">
                Inizia a crescere
              </Link>
              <p className="text-sm text-nero/75">Pronto in 10 minuti · Senza carta di credito</p>
            </div>
            <LiveDemo />
          </div>
        </section>
      </div>

      <section className="px-5 pt-4 md:px-6">
        <h2 data-reveal className="text-center text-sm font-semibold uppercase tracking-wider text-nero/70">Per chi lavora con i clienti, ogni giorno</h2>
        <ul className="mx-auto mt-5 flex max-w-4xl flex-wrap justify-center gap-2">
          {AUDIENCE.map((a, i) => (
            <li key={a.label} data-reveal style={d(i * 50)} className="flex items-center gap-2 rounded-full border border-nero/10 bg-white/70 px-4 py-2 text-sm font-medium">
              <a.icon className="size-4 text-salvia" /> {a.label}
            </li>
          ))}
        </ul>
        <p className="mt-4 text-center text-sm text-nero/70">Non vedi la tua? Va bene lo stesso: descrivi cosa fai e AIUTO.it si adatta.</p>
      </section>

      <section className="py-16">
        <h2 data-reveal className="mx-auto max-w-4xl px-6 text-center text-3xl font-extrabold md:text-4xl">Più richieste. Meno appuntamenti mancati. Più recensioni.</h2>
        <div className="mx-auto mt-10 grid max-w-6xl gap-5 px-6 md:grid-cols-3">
          {RESULTS.map((r, i) => (
            <div key={r.title} data-reveal style={d(i * 120)} className={`rounded-3xl p-7 ${["bg-[#e3eee6]", "bg-[#fbe3d6]", "bg-[#f8ecc6]"][i]}`}>
              <r.icon className="mb-4 size-8 text-nero" />
              <h3 className="text-xl font-bold">{r.title}</h3>
              <p className="mt-3 leading-relaxed text-nero/80">{r.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-20">
        <h2 data-reveal className="text-center text-3xl font-extrabold text-nero">Come funziona</h2>
        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} data-reveal style={d(i * 120)} className="rounded-2xl border border-nero/10 p-6">
              <span className="flex size-9 items-center justify-center rounded-full bg-mandarino font-bold text-nero">{i + 1}</span>
              <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
              <p className="mt-2 text-nero/80">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-crema/50 py-20">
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

      <footer className="border-t border-nero/10 py-6 text-center text-sm text-nero/70">
        © {new Date().getFullYear()} <span dir="ltr">{brand.name}</span>
      </footer>
    </div>
  );
}

/** Animation delay for staggered entrances. */
const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

/**
 * Illustration only (labelled as such): a customer message, the assistant's reply and the request
 * it records, appearing in sequence. Hidden on phones, where it would push the content down.
 */
function LiveDemo() {
  return (
    <figure aria-label="Illustrazione: un messaggio diventa una richiesta" className="mx-auto mt-14 hidden max-w-md text-start md:block">
      <div className="space-y-2.5">
        <div style={d(1300)} className="aiuto-in w-fit max-w-[85%] rounded-2xl rounded-bl-md bg-white px-4 py-2.5 text-sm shadow-sm shadow-nero/5">
          Ciao! Posso provare una lezione di kickboxing martedì sera?
        </div>
        {/* "Typing…" bubble: appears, then gives way to the reply. */}
        <div aria-hidden style={{ "--until": "3100ms" } as CSSProperties} className="aiuto-typing">
          <div style={d(2000)} className="aiuto-in ms-auto w-fit rounded-2xl rounded-br-md bg-nero px-4 py-3">
            <span className="aiuto-dots flex gap-1">
              <span className="size-1.5 rounded-full bg-crema" />
              <span className="size-1.5 rounded-full bg-crema" />
              <span className="size-1.5 rounded-full bg-crema" />
            </span>
          </div>
        </div>
        <div style={d(3200)} className="aiuto-in ms-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-nero px-4 py-2.5 text-sm text-crema">
          Certo! Martedì alle 19:00 o alle 20:00? Lasciami nome e telefono e te la fisso.
        </div>
        <div style={d(4300)} className="aiuto-in flex items-center gap-3 rounded-2xl border border-nero/10 bg-white/90 px-4 py-3 text-sm shadow-sm shadow-nero/5">
          <CheckCircle2 className="size-5 shrink-0 text-salvia" />
          <span className="flex-1">
            <span className="font-semibold">Nuova richiesta di prova</span>
            <span className="block text-nero/70">Luca B. · Kickboxing · martedì 19:00</span>
          </span>
          <span className="rounded-full bg-sole/40 px-2.5 py-1 text-xs font-semibold">Da approvare</span>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-nero/60">Illustrazione</figcaption>
    </figure>
  );
}
