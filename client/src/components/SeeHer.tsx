import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowUp, Loader2 } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { api, ApiError } from "../lib/api";
import { motionOff } from "../lib/motion";

/**
 * The visitor pastes a link and watches her answer a customer of their own business, then writes to her as that
 * customer. No list of findings and no explanations: what they would get is what they see. The colours come from
 * the page around it (each market has its own brand).
 */
type Said = { from: "customer" | "her"; text: string };
type Seen = { id: string; name: string; about: string; url: string; said: Said[]; left: number };

export type SeeHerTheme = {
  /** The main button. */ button: string;
  /** The fields. */ input: string;
  /** Softer text. */ muted: string;
  /** The phone's top bar. */ bar: string;
  /** Her messages. */ her: string;
  /** The conversation's ground. */ ground: string;
  /** The dark screen before anything happened. */ night: string;
};

const rest = (ms: number) => new Promise((r) => setTimeout(r, motionOff() ? 0 : ms));

export function SeeHer({ theme, children }: { theme: SeeHerTheme; children: ReactNode }) {
  const { t } = useI18n();
  const [noSite, setNoSite] = useState(false);
  const [url, setUrl] = useState("");
  const [told, setTold] = useState({ name: "", what: "", hours: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [seen, setSeen] = useState<Seen | null>(null);
  const [said, setSaid] = useState<Said[]>([]);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [left, setLeft] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const phone = useRef<HTMLDivElement>(null);
  const talk = useRef<HTMLDivElement>(null);
  const round = useRef(0);
  useEffect(() => () => void (round.current = -1), []);
  // The last message is always in view, without moving the page itself.
  useEffect(() => {
    talk.current?.scrollTo({ top: talk.current.scrollHeight, behavior: motionOff() ? "auto" : "smooth" });
  }, [said, typing, failed]);

  async function look(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const mine = ++round.current;
    setBusy(true);
    setError(null);
    setSeen(null);
    setSaid([]);
    setFailed(null);
    setText("");
    if (window.matchMedia("(max-width: 767px)").matches) phone.current?.scrollIntoView({ block: "center", behavior: motionOff() ? "auto" : "smooth" });
    try {
      const r = await api<Seen>("/api/public/see-her", { body: noSite ? { told } : { url: url.trim() } });
      if (round.current !== mine) return;
      try {
        // Kept on their own device: filled in for them if they sign up.
        if (r.url) localStorage.setItem("site-check-url", r.url);
        else localStorage.setItem("see-her-told", told.what);
      } catch {
        /* private mode */
      }
      setSeen(r);
      setLeft(r.left);
      setBusy(false);
      // It happens in front of them, as it would: a message arrives, she writes, she answers.
      for (const s of r.said) {
        if (s.from === "her") {
          setTyping(true);
          await rest(1500);
        } else await rest(600);
        if (round.current !== mine) return;
        setTyping(false);
        setSaid((x) => [...x, s]);
      }
    } catch (err) {
      if (round.current !== mine) return;
      setError(err instanceof Error ? err.message : String(err));
      // Their site doesn't open to us: the two lines are already there, nothing to look for.
      if (err instanceof ApiError && err.status === 422) setNoSite(true);
    } finally {
      if (round.current === mine) setBusy(false);
    }
  }

  async function say(e: FormEvent) {
    e.preventDefault();
    const mine = round.current;
    const words = text.trim();
    if (!seen || !words || typing || left <= 0) return;
    setFailed(null);
    setText("");
    setSaid((x) => [...x, { from: "customer", text: words }]);
    setTyping(true);
    try {
      const r = await api<{ text: string; left: number }>(`/api/public/see-her/${seen.id}`, { body: { text: words } });
      if (round.current !== mine) return;
      setLeft(r.left);
      setSaid((x) => [...x, { from: "her", text: r.text }]);
    } catch (err) {
      if (round.current !== mine) return;
      // What they wrote goes back to the field, so nothing is lost.
      setSaid((x) => x.slice(0, -1));
      setText(words);
      setFailed(err instanceof Error ? err.message : String(err));
    } finally {
      if (round.current === mine) setTyping(false);
    }
  }

  const answered = said.some((s) => s.from === "her");
  const field = `w-full rounded-lg px-4 py-3.5 text-lg outline-none focus-visible:ring-2 ${theme.input}`;

  return (
    <div className="grid grid-cols-1 items-center gap-12 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <div>
        {children}
        <form onSubmit={look} className="mt-8 space-y-3">
          {noSite ? (
            <>
              <input aria-label={t("seeHer.name")} placeholder={t("seeHer.name")} value={told.name} onChange={(e) => setTold({ ...told, name: e.target.value })} minLength={2} maxLength={80} required className={field} />
              <textarea aria-label={t("seeHer.what")} placeholder={t("seeHer.what")} value={told.what} onChange={(e) => setTold({ ...told, what: e.target.value })} minLength={5} maxLength={600} rows={3} required className={`${field} resize-none`} />
              <input aria-label={t("seeHer.hours")} placeholder={t("seeHer.hours")} value={told.hours} onChange={(e) => setTold({ ...told, hours: e.target.value })} maxLength={200} className={field} />
            </>
          ) : (
            <input aria-label={t("seeHer.url")} type="text" inputMode="url" autoComplete="url" dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t("siteCheck.placeholder")} minLength={3} maxLength={300} required className={field} />
          )}
          <button type="submit" disabled={busy} className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-7 py-3.5 text-lg font-bold transition duration-200 disabled:opacity-70 sm:w-auto ${theme.button}`}>
            {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}
            {t("seeHer.go")}
          </button>
        </form>
        <button type="button" onClick={() => (setNoSite(!noSite), setError(null))} className="mt-4 py-1 text-start font-bold underline underline-offset-4">
          {t(noSite ? "seeHer.haveSite" : "seeHer.noSite")}
        </button>
        {error && (
          <p role="alert" className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-red-800">
            {error}
          </p>
        )}
      </div>

      <div ref={phone} className="mx-auto w-full max-w-[340px]">
        <div className="flex h-[560px] flex-col overflow-hidden rounded-[2.4rem] bg-ink p-2.5 shadow-xl">
          {!seen ? (
            <div className={`flex flex-1 flex-col items-center rounded-[1.9rem] px-6 pt-20 text-center ${theme.night}`} aria-live="polite">
              <p className="text-6xl font-bold tabular-nums" dir="ltr">22:40</p>
              <p className="mt-8 w-full rounded-2xl bg-white/12 px-4 py-4">{busy ? t(noSite ? "seeHer.readingTold" : "seeHer.reading") : t("seeHer.waiting")}</p>
              {busy && <Dots className="mt-6" />}
            </div>
          ) : (
            <div className={`flex min-h-0 flex-1 flex-col overflow-hidden rounded-[1.9rem] ${theme.ground}`}>
              <div className={`px-5 py-4 ${theme.bar}`}>
                <p className="truncate font-bold">{seen.name}</p>
                <p className="text-sm opacity-80">{t("seeHer.demo")}</p>
              </div>
              {/* The owner looks at it as the customer does: the customer's words on their own side, hers across. */}
              <div ref={talk} role="log" tabIndex={0} aria-label={t("seeHer.talk")} className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3.5 py-4">
                {said.map((s, i) => (
                  <p key={i} dir="auto" className={`now-in max-w-[84%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 leading-snug ${s.from === "her" ? `self-end ${theme.her}` : "self-start bg-white text-ink shadow-sm"}`}>
                    {s.text}
                  </p>
                ))}
                {typing && (
                  <p className={`self-end rounded-2xl px-4 py-3.5 ${theme.her}`}>
                    <span className="sr-only">{t("seeHer.writing")}</span>
                    <Dots />
                  </p>
                )}
                {failed && <p role="alert" className="text-center text-sm text-red-800">{failed}</p>}
              </div>
              {left > 0 ? (
                <form onSubmit={say} className="flex items-center gap-2 bg-white px-3 py-2.5">
                  <input aria-label={t("seeHer.say")} placeholder={t("seeHer.say")} value={text} onChange={(e) => setText(e.target.value)} maxLength={400} disabled={!answered} className="min-w-0 flex-1 bg-transparent px-2 py-2 text-ink outline-none placeholder:text-ink/60" />
                  <button type="submit" disabled={!text.trim() || typing} aria-label={t("seeHer.send")} className={`grid size-11 shrink-0 place-items-center rounded-full transition duration-200 disabled:opacity-40 ${theme.button}`}>
                    <ArrowUp className="size-5" aria-hidden />
                  </button>
                </form>
              ) : (
                <p className="bg-white px-4 py-4 text-center text-ink">{t("seeHer.done")}</p>
              )}
            </div>
          )}
        </div>
        {answered && (
          <div className="now-in mt-5 text-center">
            <Link href="/register" className={`inline-flex w-full items-center justify-center rounded-lg px-6 py-3.5 text-lg font-bold transition duration-200 ${theme.button}`}>
              {t("seeHer.mine")}
            </Link>
          </div>
        )}
        <p className={`mt-3 text-center text-sm ${theme.muted}`}>{t("seeHer.note")}</p>
      </div>
    </div>
  );
}

function Dots({ className = "" }: { className?: string }) {
  return (
    <span className={`flex items-center gap-1 ${className}`} aria-hidden>
      {[0, 1, 2].map((i) => (
        <span key={i} className="size-2 rounded-full bg-current" style={{ animation: "now-dots 1.2s infinite", animationDelay: `${i * 160}ms` }} />
      ))}
    </span>
  );
}
