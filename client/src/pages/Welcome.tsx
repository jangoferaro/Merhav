import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, Check, Loader2 } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { Logo } from "../components/Logo";
import { cn } from "../components/ui";

/**
 * The first minutes of a new owner: Noa says hello and tells what is about to change, then asks a few plain
 * questions, one per screen. Each answer is read; a vague one gets one simple follow-up. At the end the system
 * builds the profile, the team and the right template by itself: the owner never picks from a list.
 */
const QUESTIONS: { q: MessageKey; hint: MessageKey; optional?: boolean; phone?: boolean; site?: boolean }[] = [
  { q: "welcome.q.what", hint: "welcome.hint.what" },
  { q: "welcome.q.who", hint: "welcome.hint.who" },
  { q: "welcome.q.where", hint: "welcome.hint.where", optional: true },
  { q: "welcome.q.price", hint: "welcome.hint.price", optional: true },
  { q: "welcome.q.site", hint: "welcome.hint.site", optional: true, site: true },
  { q: "welcome.q.phone", hint: "welcome.hint.phone", optional: true, phone: true },
];

type Result = { site?: boolean; name: string; services: string[]; agents: number; team: boolean; template: string; phone: boolean; greeted: boolean; line: string; brand: boolean; code?: string };

export default function Welcome() {
  const { t, brand } = useI18n();
  const { me } = useAuth();
  const [, go] = useLocation();
  const [step, setStep] = useState(-2); // -2: your name; -1: hello; 0..n-1: questions; n: building / done
  const [answers, setAnswers] = useState<{ q: string; a: string }[]>([]);
  const [text, setText] = useState("");
  const [followup, setFollowup] = useState("");
  const [asked, setAsked] = useState(""); // the first answer when a follow-up is open
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  // The site they checked on the landing page, if they did: already filled in.
  const [website, setWebsite] = useState(() => {
    try {
      return localStorage.getItem("site-check-url") ?? "";
    } catch {
      return "";
    }
  });
  const input = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  // Asked first: Google often gives "Tal", and a Hebrew owner wants to read "טל".
  const [first, setFirst] = useState("");
  const [nameReady, setNameReady] = useState(false);
  const [editName, setEditName] = useState(false);
  useEffect(() => {
    api<{ guess: string }>("/api/onboarding/name")
      .then((r) => setFirst(r.guess))
      .catch(() => setFirst((me?.user?.name ?? "").split(" ")[0]))
      .finally(() => setNameReady(true));
  }, []);
  const saveName = async () => {
    if (!first.trim()) return;
    await api("/api/onboarding/name", { body: { name: first.trim() } }).catch(() => {});
    setStep(-1);
  };
  const isNoa = brand.key !== "aiuto";
  const noa = isNoa ? "/brand/beesness/bees/07.svg" : "/brand/aiuto/favicon.svg";

  // Each question starts at the top of the screen, and focusing the field doesn't scroll the page.
  useEffect(() => {
    window.scrollTo(0, 0);
    input.current?.focus({ preventScroll: true });
  }, [step, followup]);

  // Building runs on the server: the screen only asks how it's going. Leaving the page (another app, a locked
  // phone, a closed tab) doesn't stop it; coming back picks it up where it is.
  const [stage, setStage] = useState("");
  type Status = { status: "none" | "running" | "done" | "failed"; stage?: string; tell?: "wa" | "mail" | ""; result?: Result };
  const [tell, setTell] = useState<"wa" | "mail" | "">("");
  const show = (r: Status) => {
    if (r.status === "running") {
      setTell(r.tell ?? "");
      setStep(QUESTIONS.length);
      setBusy(true);
      setStage(r.stage ?? "");
      return false;
    }
    if (r.status === "done" && r.result) {
      setStep(QUESTIONS.length);
      setResult(r.result);
      setBusy(false);
      return true;
    }
    if (r.status === "failed") {
      setStep(QUESTIONS.length);
      setBusy(false);
      setError(t("welcome.failed"));
      return true;
    }
    return true;
  };
  // Waiting for the one message that verifies the owner's WhatsApp.
  const [verify, setVerify] = useState<{ phone: string; code: string; line: string } | null>(null);
  const [verified, setVerified] = useState(false);
  useEffect(() => {
    if (!verify) return;
    let stop = false;
    const look = async () => {
      if (stop || document.visibilityState === "hidden") return;
      const r = await api<{ verified: boolean }>("/api/onboarding/phone").catch(() => ({ verified: false }));
      if (r.verified && !stop) {
        stop = true;
        setVerified(true);
        setTimeout(() => {
          setVerify(null);
          finish(answers, verify.phone);
        }, 1500);
      }
    };
    const timer = setInterval(look, 2000);
    document.addEventListener("visibilitychange", look);
    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [verify]);
  const watching = useRef(false);
  // The screen is gone (also when this device was signed out: the sign-in page takes over): nobody is asking any more.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  const watch = async () => {
    if (watching.current) return;
    watching.current = true;
    try {
      // A dropped request while away is not a failure: the building goes on, so the screen asks again.
      for (let misses = 0; misses < 90 && here.current; ) {
        await new Promise((r) => setTimeout(r, 2000));
        if (!here.current) return;
        if (document.visibilityState === "hidden") continue;
        try {
          if (show(await api<Status>("/api/onboarding/finish"))) return;
        } catch {
          misses++;
        }
      }
    } finally {
      watching.current = false;
    }
  };
  // Back on the page (or a fresh load): where does the building stand?
  useEffect(() => {
    const look = () =>
      api<Status>("/api/onboarding/finish")
        .then((r) => {
          if (!show(r)) watch();
        })
        .catch(() => {});
    look();
    const onShow = () => document.visibilityState === "visible" && look();
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);

  const finish = async (all: { q: string; a: string }[], phone: string) => {
    setStep(QUESTIONS.length);
    setBusy(true);
    setError(null);
    setStage("");
    try {
      if (!show(await api<Status>("/api/onboarding/finish", { body: { answers: all.filter((x) => x.a.trim()), phone, website } }))) watch();
    } catch {
      // The request may have been cut off on the way back while the building started: ask, don't give up.
      watch();
    }
  };
  const retry = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!show(await api<Status>("/api/onboarding/finish/retry", { body: {} }))) watch();
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
    }
  };

  const next = async (skip = false) => {
    const cur = QUESTIONS[step];
    const q = t(cur.q);
    const a = skip ? "" : text.trim();
    if (!skip && !a) return;
    setError(null);
    // The phone is not a text to analyze: it becomes the owner's WhatsApp line, verified right here with one
    // ready-made message to Maya, so she can tell them when the business is ready.
    if (cur.phone) {
      if (skip || !a) return finish(answers, "");
      setBusy(true);
      try {
        const r = await api<{ verify: boolean; verified: boolean; code?: string; line?: string }>("/api/onboarding/phone", { body: { phone: a } });
        if (!r.verify || r.verified || !r.line) return finish(answers, a);
        setVerify({ phone: a, code: r.code ?? "", line: r.line });
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
      return;
    }
    // So is the website: it is read in the background after the questions.
    if (cur.site) {
      setWebsite(a);
      setText("");
      setStep(step + 1);
      return;
    }
    let full = a;
    if (!skip && !followup) {
      setBusy(true);
      try {
        const r = await api<{ clear: boolean; followup: string }>("/api/onboarding/check", { body: { question: q, answer: a, before: answers } });
        if (!r.clear && r.followup) {
          setAsked(a);
          setFollowup(r.followup);
          setText("");
          return;
        }
      } catch {
        /* the check is a help, never a wall */
      } finally {
        setBusy(false);
      }
    } else if (followup) {
      full = [asked, a].filter(Boolean).join(". ");
    }
    const all = [...answers, { q, a: full }];
    setAnswers(all);
    setFollowup("");
    setAsked("");
    setText("");
    setStep(step + 1);
  };

  const skipAll = async () => {
    await api("/api/onboarding/skip", { body: {} }).catch(() => {});
    go("/dashboard");
  };

  const shell = (children: React.ReactNode) => (
    <main className="flex min-h-dvh flex-col bg-[#F7F3EA] text-slate-900">
      <header className="flex items-center justify-between px-5 py-3 md:py-4">
        <Logo className="text-2xl" />
        {/* 7D.14-T5: also when the build failed, so the owner is never stuck on this page with only "retry". */}
        {(step < QUESTIONS.length || (!!error && !busy)) && (
          <button type="button" onClick={skipAll} className="text-sm text-slate-500 underline-offset-4 hover:underline">{t("welcome.later")}</button>
        )}
      </header>
      {/* Phones: from the top, so the question and the field stay above the keyboard and nothing jumps. */}
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-start px-5 pb-10 pt-2 md:justify-center md:pt-0">{children}</div>
    </main>
  );

  const Bubble = ({ children }: { children: React.ReactNode }) => (
    <div className="flex items-start gap-3">
      <img src={noa} alt="" aria-hidden className="size-14 shrink-0 rounded-full bg-white p-1.5 shadow-sm" />
      <div className="rounded-2xl rounded-ss-sm bg-white px-5 py-4 text-lg leading-relaxed shadow-sm">{children}</div>
    </div>
  );

  if (step === -2)
    return shell(
      <form className="space-y-6" onSubmit={(e) => { e.preventDefault(); saveName(); }}>
        <Bubble>
          {!nameReady ? (
            <Loader2 className="size-6 animate-spin text-[#213E32]" />
          ) : first && !editName ? (
            <>
              <p className="text-xl font-bold">{t(isNoa ? "welcome.nameHello" : "welcome.nameHelloTeam")}</p>
              <p className="mt-2 text-xl">{t("welcome.nameCheck", { name: first })}</p>
            </>
          ) : (
            <>
              <p className="text-xl font-bold">{t(isNoa ? "welcome.nameQ" : "welcome.nameQTeam")}</p>
              <p className="mt-1 text-base text-slate-500">{t("welcome.nameHint")}</p>
            </>
          )}
        </Bubble>
        {nameReady && first && !editName ? (
          <div className="flex gap-3">
            <button type="submit" className="flex-1 rounded-2xl bg-[#213E32] py-4 text-xl font-bold text-white shadow-lg">{t("welcome.nameYes")}</button>
            <button type="button" onClick={() => { setEditName(true); setFirst(""); }} className="rounded-2xl border-2 border-[#213E32]/20 bg-white px-6 py-4 text-lg font-semibold text-[#213E32]">{t("welcome.nameNo")}</button>
          </div>
        ) : nameReady ? (
          <>
            <input ref={input} value={first} onChange={(e) => setFirst(e.target.value)} autoFocus
              className="w-full rounded-2xl border-2 border-[#213E32]/20 bg-white px-5 py-4 text-center text-3xl font-bold outline-none focus:border-[#213E32]" />
            <button type="submit" disabled={!first.trim()} className="w-full rounded-2xl bg-[#213E32] py-4 text-xl font-bold text-white shadow-lg disabled:opacity-40">
              {t("welcome.nameOk")}
            </button>
          </>
        ) : null}
      </form>
    );

  if (step === -1)
    return shell(
      <div className="space-y-6">
        <Bubble>
          <p className="font-semibold">{t("welcome.hi", { name: first })}</p>
          <p className="mt-2">{t(isNoa ? "welcome.iam" : "welcome.iamTeam")}</p>
        </Bubble>
        <div className="rounded-2xl bg-[#213E32] p-6 text-white">
          <h1 className="text-2xl font-bold leading-snug md:text-3xl">{t("welcome.change")}</h1>
          <ul className="mt-5 space-y-3 text-[17px] leading-relaxed text-white/90">
            {(["welcome.will.1", "welcome.will.2", "welcome.will.3", "welcome.will.4"] as MessageKey[]).map((k) => (
              <li key={k} className="flex gap-3"><Check className="mt-1 size-5 shrink-0 text-[#F2B84B]" /> {t(k)}</li>
            ))}
          </ul>
        </div>
        <p className="text-center text-slate-600">{t("welcome.howLong")}</p>
        <button type="button" onClick={() => setStep(0)} className="w-full rounded-2xl bg-[#213E32] py-4 text-xl font-bold text-white shadow-lg transition hover:bg-[#2c5243]">
          {t("welcome.start")}
        </button>
      </div>
    );

  if (step >= QUESTIONS.length)
    return shell(
      busy ? (
        <div className="space-y-6 text-center">
          <Loader2 className="mx-auto size-12 animate-spin text-[#213E32]" />
          <p className="text-2xl font-bold">{t("welcome.building")}</p>
          <ul className="mx-auto max-w-xs space-y-2 text-start text-slate-700">
            {(["reading", "team", "brand"] as const).map((k, i) => {
              const at = ["reading", "team", "brand"].indexOf(stage);
              return (
                <li key={k} className={cn("flex items-center gap-2", i > at && "text-slate-400")}>
                  {i < at ? <Check className="size-4 shrink-0 text-green-700" /> : i === at ? <Loader2 className="size-4 shrink-0 animate-spin" /> : <span className="size-4 shrink-0" />}
                  {t(`welcome.stage.${k}` as MessageKey)}
                </li>
              );
            })}
          </ul>
          <p className="rounded-2xl bg-white/70 px-4 py-3 text-slate-600">{t(tell === "wa" ? "welcome.canLeaveWa" : tell === "mail" ? "welcome.canLeaveMail" : "welcome.canLeave")}</p>
        </div>
      ) : error ? (
        <div className="space-y-5 text-center">
          <p className="text-lg text-red-700">{error}</p>
          <button type="button" onClick={retry} className="rounded-2xl bg-[#213E32] px-8 py-3 font-bold text-white">{t("welcome.retry")}</button>
        </div>
      ) : (
        <div className="space-y-6">
          <Bubble>
            <p className="font-semibold">{t("welcome.ready", { name: result?.name ?? "" })}</p>
            <ul className="mt-3 space-y-2 text-base">
              {result?.services.length ? <li className="flex gap-2"><Check className="mt-1 size-4 shrink-0 text-green-700" /> {t("welcome.did.services", { list: result.services.slice(0, 4).join(", ") })}</li> : null}
              {result?.agents ? <li className="flex gap-2"><Check className="mt-1 size-4 shrink-0 text-green-700" /> {t("welcome.did.team", { n: result.agents })}</li> : null}
              {result?.template ? <li className="flex gap-2"><Check className="mt-1 size-4 shrink-0 text-green-700" /> {t("welcome.did.template", { name: result.template })}</li> : null}
              {result?.brand ? <li className="flex gap-2"><Check className="mt-1 size-4 shrink-0 text-green-700" /> {t("welcome.did.brand")}</li> : null}
              {result?.site ? <li className="flex gap-2"><Check className="mt-1 size-4 shrink-0 text-green-700" /> {t("welcome.did.site")}</li> : null}
              {result?.phone ? <li className="flex gap-2"><Check className="mt-1 size-4 shrink-0 text-green-700" /> {t("welcome.did.phone")}</li> : null}
            </ul>
          </Bubble>
          {result?.line && (
            <a href={`https://wa.me/${result.line}?text=${encodeURIComponent(`${t("welcome.waText")}${result.code ? ` 🔑${result.code}` : ""}`)}`} target="_blank" rel="noreferrer"
              className="flex w-full flex-col items-center gap-1 rounded-2xl bg-[#25D366] px-5 py-4 text-center text-white shadow-lg">
              <span className="text-xl font-bold">{t("welcome.waButton")}</span>
              <span className="text-sm text-white/90">{t(result.greeted ? "welcome.waSent" : "welcome.waTap")}</span>
            </a>
          )}
          <div className="rounded-2xl border border-[#213E32]/15 bg-white p-5">
            <p className="font-semibold">{t("welcome.nextTitle")}</p>
            <p className="mt-1 text-slate-600">{t("welcome.nextText")}</p>
          </div>
          <button type="button" onClick={() => go("/dashboard")} className="w-full rounded-2xl bg-[#213E32] py-4 text-xl font-bold text-white shadow-lg">
            {t("welcome.toDashboard")}
          </button>
        </div>
      )
    );

  if (verify)
    return shell(
      <div className="space-y-6">
        <Bubble>
          <p className="font-semibold">{t(verified ? "welcome.verify.done" : "welcome.verify.title")}</p>
          {!verified && <p className="mt-2 text-base">{t("welcome.verify.text")}</p>}
        </Bubble>
        {verified ? (
          <Check className="mx-auto size-12 text-green-700" />
        ) : (
          <>
            <a
              href={`https://wa.me/${verify.line}?text=${encodeURIComponent(`${t("welcome.waText")} 🔑${verify.code}`)}`}
              target="_blank"
              rel="noreferrer"
              className="flex w-full flex-col items-center gap-1 rounded-2xl bg-[#25D366] px-5 py-4 text-center text-white shadow-lg"
            >
              <span className="text-xl font-bold">{t("welcome.verify.button")}</span>
              <span className="text-sm text-white/90">{t("welcome.verify.buttonHint")}</span>
            </a>
            <p className="flex items-center justify-center gap-2 text-slate-600"><Loader2 className="size-4 animate-spin" /> {t("welcome.verify.waiting")}</p>
            <div className="flex justify-center gap-6 text-sm">
              <button type="button" className="text-slate-500 underline" onClick={() => { setVerify(null); setText(verify.phone); }}>{t("welcome.verify.change")}</button>
              <button type="button" className="text-slate-500 underline" onClick={() => { const ph = verify.phone; setVerify(null); finish(answers, ph); }}>{t("welcome.verify.later")}</button>
            </div>
          </>
        )}
      </div>
    );

  const cur = QUESTIONS[step];
  return shell(
    <form
      className="space-y-4 md:space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        next();
      }}
    >
      <div className="flex gap-1.5" aria-label={t("welcome.progress", { n: step + 1, of: QUESTIONS.length })}>
        {QUESTIONS.map((_, i) => <span key={i} className={cn("h-1.5 flex-1 rounded-full", i <= step ? "bg-[#213E32]" : "bg-[#213E32]/15")} />)}
      </div>
      <Bubble>
        <p className="text-xl font-bold">{followup || t(cur.q)}</p>
        {!followup && <p className="mt-1 text-base text-slate-500">{t(cur.hint)}</p>}
      </Bubble>
      {cur.site ? (
        <input ref={input} type="text" dir="ltr" inputMode="url" value={text} onChange={(e) => setText(e.target.value)} placeholder="www.example.co.il"
          className="w-full rounded-2xl border-2 border-[#213E32]/20 bg-white px-5 py-4 text-center text-xl outline-none focus:border-[#213E32]" />
      ) : cur.phone ? (
        <input ref={input} type="tel" dir="ltr" inputMode="tel" value={text} onChange={(e) => setText(e.target.value)} placeholder="050-1234567"
          className="w-full rounded-2xl border-2 border-[#213E32]/20 bg-white px-5 py-4 text-center text-2xl tracking-wide outline-none focus:border-[#213E32]" />
      ) : (
        <textarea ref={input} rows={3} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); next(); } }}
          className="w-full resize-none rounded-2xl border-2 border-[#213E32]/20 bg-white px-5 py-4 text-lg outline-none focus:border-[#213E32]" />
      )}
      {/* 7D.14-T5: a refused answer (e.g. a phone number the server can't read) says why; it used to do nothing. */}
      {error && <p role="alert" className="text-center text-base text-red-700">{error}</p>}
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy || !text.trim()} className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[#213E32] py-4 text-xl font-bold text-white disabled:opacity-40">
          {busy ? <Loader2 className="size-6 animate-spin" /> : <>{t("welcome.next")} <ArrowLeft className="size-5 ltr:rotate-180" /></>}
        </button>
        {cur.optional && (
          <button type="button" onClick={() => next(true)} disabled={busy} className="rounded-2xl px-5 py-4 text-slate-500 hover:bg-white">{t("welcome.skip")}</button>
        )}
      </div>
    </form>
  );
}
