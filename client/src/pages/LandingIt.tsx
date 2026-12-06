import { Link } from "wouter";
import { BellRing, CalendarCheck, CheckCircle2, Globe2, MessageCircle, ShieldCheck, Star, ThumbsUp } from "lucide-react";
import { Logo } from "../components/Logo";
import { LanguageSelect } from "../components/LanguageSelect";
import { useI18n } from "../lib/i18n";

/*
 * Landing page for the Italian market (AIUTO.it), written for the owner of a B&B or agriturismo.
 * The copy lives here, not in the dictionaries: this page exists only in Italian.
 * No invented numbers or testimonials: every claim describes what the product does.
 */

const RESULTS = [
  {
    icon: CalendarCheck,
    title: "Più prenotazioni dirette",
    text: "Chi ti scrive alle 23 per chiedere disponibilità riceve una risposta subito, non domattina. La richiesta arriva a te con date, ospiti e contatti: rispondi con un clic e l'ospite prenota da te, senza la commissione del portale.",
  },
  {
    icon: BellRing,
    title: "Meno no-show",
    text: "Il giorno prima dell'arrivo ogni ospite riceve il promemoria con orario di check-in, indicazioni, parcheggio e tassa di soggiorno, e ti dice a che ora arriva. Caparra e condizioni di cancellazione sono chiare fin dalla conferma.",
  },
  {
    icon: Star,
    title: "Più recensioni",
    text: "Dopo la partenza ogni ospite riceve un grazie personale con il link per lasciare una recensione su Google. A tutti, senza incentivi, come prevede la nuova legge italiana sulle recensioni. E le risposte alle recensioni te le prepara l'assistente.",
  },
] as const;

const STEPS = [
  { title: "Scegli il modello", text: "B&B o agriturismo: richieste di prenotazione, soggiorni, recensioni e un team di assistenti già pronti." },
  { title: "Inserisci le tue informazioni", text: "Orari di check-in, prezzi, caparra, regole della casa, consigli sulla zona. Sono domande semplici: bastano 10 minuti." },
  { title: "Accendi i canali", text: "Una riga di codice per la chat sul tuo sito, il modulo di richiesta pubblico e, quando vuoi, WhatsApp ed email." },
] as const;

const POINTS = [
  { icon: ThumbsUp, title: "Decidi sempre tu", text: "L'assistente non conferma prenotazioni e non promette prezzi. Ogni messaggio agli ospiti ti aspetta come bozza: lo approvi, lo modifichi o lo scarti." },
  { icon: Globe2, title: "Parla la lingua dell'ospite", text: "Italiano, inglese, tedesco, francese, spagnolo: l'assistente risponde nella lingua in cui gli scrivono." },
  { icon: MessageCircle, title: "Sito, WhatsApp, email", text: "Le domande arrivano da dove vogliono gli ospiti. Tu le trovi tutte in un posto solo, con lo storico di ogni ospite." },
  { icon: ShieldCheck, title: "Pensato per le regole italiane", text: "La chat dice chiaramente che è un assistente AI, come chiede l'AI Act. Le richieste di recensione seguono la legge italiana: a tutti gli ospiti veri, senza incentivi." },
] as const;

const FAQ = [
  { q: "Devo saper usare il computer?", a: "No. Se sai usare WhatsApp sai usare AIUTO.it. Il modello ti fa le domande giuste e il resto lo prepara l'assistente." },
  { q: "Sostituisce Booking.com o il mio channel manager?", a: "No, lavora accanto. Ti aiuta a convertire in prenotazioni dirette chi ti trova già, sul sito, su Google o su WhatsApp, e a curare gli ospiti prima e dopo il soggiorno." },
  { q: "E se l'assistente non sa rispondere?", a: "Lo dice all'ospite, registra la richiesta e avvisa te. Non inventa: risponde solo con le informazioni che gli hai dato." },
  { q: "Serve la carta di credito per provare?", a: "No. Crei l'account, scegli il modello e provi tutto con i tuoi dati." },
] as const;

export default function LandingIt() {
  const { brand } = useI18n();
  return (
    <div className="min-h-full bg-white text-slate-800">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo className="text-2xl" />
        <nav className="flex items-center gap-2">
          <LanguageSelect className="me-2" />
          <Link href="/login" className="rounded-lg px-4 py-2 font-medium text-slate-600 hover:bg-slate-100">Accedi</Link>
          <Link href="/register" className="rounded-lg bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700">Prova gratis</Link>
        </nav>
      </header>

      <section className="mx-auto max-w-4xl px-6 pb-16 pt-12 text-center">
        <p className="mb-4 inline-block rounded-full bg-brand-50 px-4 py-1 text-sm font-semibold text-brand-700">Per B&B e agriturismi</p>
        <h1 className="text-4xl font-extrabold leading-tight text-slate-900 md:text-6xl">
          Più prenotazioni dirette.
          <br />
          Meno no-show. Più recensioni.
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-600">
          {brand.name} è l'assistente che risponde ai tuoi ospiti 24 ore su 24, raccoglie le richieste dal sito e da WhatsApp e ti prepara conferme, promemoria e richieste di recensione. Tu controlli e approvi con un clic.
        </p>
        <div className="mt-8 flex flex-col items-center gap-3">
          <Link href="/register" className="rounded-xl bg-brand-600 px-7 py-3.5 text-lg font-semibold text-white shadow-lg shadow-brand-600/20 hover:bg-brand-700">
            Inizia gratis
          </Link>
          <p className="text-sm text-slate-500">Pronto in 10 minuti · Senza carta di credito</p>
        </div>
      </section>

      <section className="bg-slate-50 py-16">
        <div className="mx-auto grid max-w-6xl gap-5 px-6 md:grid-cols-3">
          {RESULTS.map((r) => (
            <div key={r.title} className="rounded-2xl border border-slate-200 bg-white p-7">
              <r.icon className="mb-4 size-8 text-brand-600" />
              <h2 className="text-xl font-bold text-slate-900">{r.title}</h2>
              <p className="mt-3 leading-relaxed text-slate-600">{r.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-20">
        <h2 className="text-center text-3xl font-extrabold text-slate-900">Come funziona</h2>
        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-2xl border border-slate-200 p-6">
              <span className="flex size-9 items-center justify-center rounded-full bg-brand-600 font-bold text-white">{i + 1}</span>
              <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
              <p className="mt-2 text-slate-600">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-slate-50 py-20">
        <div className="mx-auto grid max-w-5xl gap-x-10 gap-y-8 px-6 md:grid-cols-2">
          {POINTS.map((p) => (
            <div key={p.title} className="flex gap-4">
              <p.icon className="mt-1 size-6 shrink-0 text-brand-600" />
              <div>
                <h3 className="text-lg font-bold">{p.title}</h3>
                <p className="mt-1 text-slate-600">{p.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-6 py-20">
        <h2 className="text-center text-3xl font-extrabold text-slate-900">Domande frequenti</h2>
        <div className="mt-8 divide-y divide-slate-200 border-y border-slate-200">
          {FAQ.map((f) => (
            <details key={f.q} className="group py-4">
              <summary className="cursor-pointer list-none font-semibold text-slate-900">{f.q}</summary>
              <p className="mt-2 text-slate-600">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="px-6 pb-20">
        <div className="mx-auto max-w-4xl rounded-3xl bg-brand-600 px-8 py-12 text-center text-white">
          <h2 className="text-3xl font-extrabold">{brand.tagline}</h2>
          <ul className="mx-auto mt-5 flex max-w-xl flex-col gap-2 text-start text-brand-50 md:items-center">
            <li className="flex items-center gap-2"><CheckCircle2 className="size-5" /> Risposte agli ospiti in pochi secondi, anche di notte</li>
            <li className="flex items-center gap-2"><CheckCircle2 className="size-5" /> Promemoria pre-arrivo e richieste di recensione pronte</li>
            <li className="flex items-center gap-2"><CheckCircle2 className="size-5" /> Nessun messaggio parte senza il tuo ok</li>
          </ul>
          <Link href="/register" className="mt-8 inline-block rounded-xl bg-white px-7 py-3.5 text-lg font-semibold text-brand-700 hover:bg-brand-50">
            Inizia gratis
          </Link>
        </div>
      </section>

      <footer className="border-t border-slate-100 py-6 text-center text-sm text-slate-400">
        © {new Date().getFullYear()} <span dir="ltr">{brand.name}</span>
      </footer>
    </div>
  );
}
