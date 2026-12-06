import { Link } from "wouter";
import { BellRing, CalendarCheck, CheckCircle2, Globe2, MessageCircle, ShieldCheck, Star, ThumbsUp } from "lucide-react";
import { Logo } from "../components/Logo";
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
    <div className="min-h-full bg-[#fefaf3] text-nero">
      {/* Header and hero share one colour field, so its top never depends on how tall the header is. */}
      <div className="relative overflow-hidden">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute -left-40 -top-10 size-[22rem] rounded-full bg-mandarino/40 blur-3xl md:-left-32 md:size-[34rem] md:bg-mandarino/55" />
          <div className="absolute -right-40 top-24 size-[20rem] rounded-full bg-sole/45 blur-3xl md:right-[-8rem] md:top-10 md:size-[28rem] md:bg-sole/60" />
          <div className="absolute -bottom-40 left-1/4 size-[20rem] rounded-full bg-salvia/30 blur-3xl md:left-1/3 md:size-[26rem] md:bg-salvia/35" />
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
            <p className="mb-5 inline-block rounded-full bg-[#fefaf3]/85 px-4 py-1 text-sm font-semibold text-nero">Per B&B e agriturismi</p>
            <h1 className="text-[2.75rem] font-extrabold leading-[1.05] text-nero md:text-7xl">
              Più clienti.
              <br />
              Più vendite.
            </h1>
            <p className="mt-5 text-xl font-semibold text-nero md:text-2xl">Il tuo team commerciale digitale.</p>
            <p className="mx-auto mt-4 max-w-2xl text-base text-nero/85 md:text-lg">
              {brand.name} risponde ai tuoi ospiti 24 ore su 24, raccoglie le richieste dal sito e da WhatsApp e ti prepara conferme, promemoria e richieste di recensione. Tu controlli e approvi con un clic.
            </p>
            <div className="mt-9 flex flex-col items-center gap-3">
              <Link href="/register" className="rounded-full bg-nero px-8 py-4 text-lg font-semibold text-crema shadow-lg shadow-nero/20 hover:bg-nero/90">
                Inizia a crescere
              </Link>
              <p className="text-sm text-nero/75">Pronto in 10 minuti · Senza carta di credito</p>
            </div>
          </div>
        </section>
      </div>

      <section className="py-16">
        <h2 className="mx-auto max-w-4xl px-6 text-center text-3xl font-extrabold md:text-4xl">Più prenotazioni dirette. Meno no-show. Più recensioni.</h2>
        <div className="mx-auto mt-10 grid max-w-6xl gap-5 px-6 md:grid-cols-3">
          {RESULTS.map((r, i) => (
            <div key={r.title} className={`rounded-3xl p-7 ${["bg-[#e3eee6]", "bg-[#fbe3d6]", "bg-[#f8ecc6]"][i]}`}>
              <r.icon className="mb-4 size-8 text-nero" />
              <h3 className="text-xl font-bold">{r.title}</h3>
              <p className="mt-3 leading-relaxed text-nero/80">{r.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-20">
        <h2 className="text-center text-3xl font-extrabold text-nero">Come funziona</h2>
        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-2xl border border-nero/10 p-6">
              <span className="flex size-9 items-center justify-center rounded-full bg-mandarino font-bold text-nero">{i + 1}</span>
              <h3 className="mt-4 text-lg font-bold">{s.title}</h3>
              <p className="mt-2 text-nero/80">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-crema/50 py-20">
        <div className="mx-auto grid max-w-5xl gap-x-10 gap-y-8 px-6 md:grid-cols-2">
          {POINTS.map((p) => (
            <div key={p.title} className="flex gap-4">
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
        <h2 className="text-center text-3xl font-extrabold text-nero">Domande frequenti</h2>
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
        <div className="mx-auto max-w-4xl rounded-3xl bg-mandarino px-8 py-12 text-center text-nero">
          <h2 className="text-3xl font-extrabold md:text-4xl">La crescita, semplificata.</h2>
          <ul className="mx-auto mt-6 flex max-w-xl flex-col gap-2 text-start font-medium md:items-center">
            <li className="flex items-center gap-2"><CheckCircle2 className="size-5 shrink-0" /> Risposte agli ospiti in pochi secondi, anche di notte</li>
            <li className="flex items-center gap-2"><CheckCircle2 className="size-5 shrink-0" /> Promemoria pre-arrivo e richieste di recensione pronte</li>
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
