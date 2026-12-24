import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  AppWindow, BookOpen, Brain, CalendarClock, Check, ChevronDown, Clapperboard, FileText, Globe, Image, Languages, Megaphone, MessageCircle, Music, Palette, Phone, Repeat, Rocket, Send, Sparkles, Store, Users, WifiOff, X,
  type LucideIcon,
} from "lucide-react";
import { doing } from "@shared/doing";
import { fmtWhen, hasKey, type MessageKey } from "@shared/i18n";
import type { NowDone, NowKind, NowNext, NowRun } from "@shared/now";
import { useI18n } from "../lib/i18n";
import { useNow } from "../lib/now";
import { AgentBee } from "./Bee";
import { cn } from "./ui";

const ICON: Record<NowKind, LucideIcon> = {
  talk: MessageCircle, brain: Brain, customer: MessageCircle, routine: Repeat, site: Globe, siteChange: Globe, logo: Palette, brand: Palette, image: Image, post: Image, video: Clapperboard, clips: Clapperboard,
  twin: Clapperboard, music: Music, copy: FileText, article: BookOpen, app: AppWindow, team: Users, launch: Rocket, import: Globe, setup: Sparkles, starter: Sparkles, google: Store, check: Globe, languages: Languages,
  profile: Store, brief: FileText, publish: Megaphone, broadcast: Send, call: Phone,
};
/** How long what is ready stands at the top, from the moment this person first sees it. */
const NEWS = 3 * 60e3;
const first = (name: string) => name.split(" · ")[0];
const path = (href: string) => href.split(/[?#]/)[0];

/** What this device has already told: how each piece ended, and since when it says so. */
const told = (() => {
  const KEY = "now.told";
  let all: Record<string, number> = {};
  try {
    all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>;
  } catch {
    /* private mode: only for as long as the page is open */
  }
  const keep = (id: string, at: number) => {
    all = Object.fromEntries([...Object.entries(all).filter(([k]) => k !== id), [id, at] as const].slice(-60));
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      /* as above */
    }
  };
  return {
    fresh(id: string) {
      if (!(id in all)) keep(id, Date.now());
      return Date.now() - all[id] < NEWS;
    },
    enough: (id: string) => keep(id, 0),
  };
})();

/** The words for what is on the board, for the bar and for whoever else shows it (the home page, the office). */
export function useNowWords() {
  const { t, locale } = useI18n();
  const say = (kind: string, how: "run" | "done" | "fail", who = "") => t(`now.${how}.${kind}` as MessageKey, { who: who ? first(who) : t("now.team") });
  // "Your request" to whoever asked; "a request" to everyone else in the business.
  const about = (r: { kind: NowKind; mine: boolean }, how: "run" | "done" | "fail", who = "") =>
    (r.kind === "talk" || r.kind === "brain") && !r.mine ? say("request", how, r.kind === "brain" ? t("nav.brain") : who) : say(r.kind, how, who);
  return {
    run: (r: NowRun) => about(r, "run", r.who?.name),
    end: (d: NowDone) => about(d, d.ok ? "done" : "fail", d.who),
    /** What exactly happens in it this moment. */
    step: (r: NowRun) => {
      const busy = r.workers.filter((w) => w.state === "working");
      if (busy.length > 1) return busy.map((w) => first(w.name)).join(", ");
      if (busy[0]) return `${first(busy[0].name)}: ${busy[0].tool ? t(doing(busy[0].tool)) : busy[0].task || t("doing.work")}`;
      return r.tool ? t(doing(r.tool)) : hasKey(r.stage) ? t(r.stage) : "";
    },
    channel: (r: NowRun) => (r.channel && r.channel !== "web" && hasKey(`channel.${r.channel}`) ? t(`channel.${r.channel}` as MessageKey) : ""),
    for: (ms: number) => {
      const min = Math.floor(ms / 60e3);
      return min < 1 ? t("now.for.moment") : min < 60 ? t("now.for.min", { n: min }) : t("now.for.hours", { h: Math.floor(min / 60), m: String(min % 60).padStart(2, "0") });
    },
    ago: (at: number, clock: number) => {
      const min = Math.floor((clock - at) / 60e3);
      return min < 1 ? t("now.ago.moment") : min < 60 ? t("now.ago.min", { n: min }) : fmtWhen(locale, at, clock);
    },
    when: (at: number, clock: number) => fmtWhen(locale, at, clock),
    next: (n: NowNext) => t(`now.next.${n.kind}` as MessageKey),
    where: (n: NowNext) => n.where.map((w) => (hasKey(`now.where.${w}`) ? t(`now.where.${w}` as MessageKey) : w)).join(", "),
  };
}

type Head = { id: string; tone: "run" | "done" | "fail" | "lost" | "calm"; icon: ReactNode; text: string; more: string; href: string; news?: boolean };

/**
 * The small bar at the top of every page: what is happening now and how, what waits for the owner, and what goes up next
 * and when. It is always there, also when nothing goes on, and stays as it is from page to page (lib/now.ts holds what
 * it shows). Pressed, it opens the whole picture.
 */
export function NowBar() {
  const { t } = useI18n();
  const [loc] = useLocation();
  const { now, skew, lost } = useNow();
  const w = useNowWords();
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  const bar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 15_000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => setOpen(false), [loc]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      bar.current?.focus();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  const clock = Date.now() - skew;
  const face = (r: NowRun) => (r.who ? <AgentBee agent={r.who} working className="size-6" /> : <Pic of={ICON[r.kind]} live />);
  const head = (): Head => {
    if (lost) return { id: "lost", tone: "lost", icon: <Pic of={WifiOff} />, text: t("now.lost"), more: "", href: "" };
    if (!now) return { id: "", tone: "calm", icon: null, text: "", more: "", href: "" };
    const running = (r: NowRun, more: number): Head =>
      ({ id: r.id, tone: "run", icon: face(r), text: w.run(r), more: [w.step(r), w.channel(r), w.for(clock - r.since), more ? t("now.more", { n: more }) : ""].filter(Boolean).join(" · "), href: r.href });
    // The business's own work first; a customer's talk with the team is no news while something was just made.
    const own = now.running.filter((r) => r.kind !== "customer"), all = now.running;
    if (own[0]) return running(own[0], all.length - 1);
    const news = now.done.find((d) => path(d.href) !== loc && clock - d.at < (d.kind === "site" || d.kind === "siteChange" || d.kind === "publish" ? 24 : 2) * 3600e3 && told.fresh(d.id));
    if (news) return { id: news.id, tone: news.ok ? "done" : "fail", icon: <Pic of={news.ok ? Check : X} />, text: w.end(news), more: [news.title, w.ago(news.at, clock)].filter(Boolean).join(" · "), href: news.href, news: true };
    if (all[0]) return running(all[0], all.length - 1);
    const wait = now.waiting[0], next = now.next[0];
    if (wait) return { id: wait.kind, tone: "calm", icon: <Pic of={MessageCircle} />, text: t(`now.wait.${wait.kind}`), more: wait.n > 1 ? String(wait.n) : "", href: wait.href };
    if (next) return { id: "next", tone: "calm", icon: <Pic of={CalendarClock} />, text: `${w.next(next)} ${w.when(next.at, clock)}`, more: next.title, href: next.href };
    return { id: "quiet", tone: "calm", icon: <Pic of={now.team ? Users : Sparkles} />, text: t(now.team ? "now.quiet" : "now.quietNew"), more: "", href: now.team ? "/office" : "" };
  };
  const h = head();
  const waiting = now?.waiting.reduce((n, x) => n + x.n, 0) ?? 0;
  const next = now?.next[0];
  const link = h.href && path(h.href) !== loc ? h.href : "";
  const chip = "hidden shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-sm md:inline-flex";

  return (
    <div className="relative z-30" data-now={h.tone}>
      <div
        className={cn(
          "relative flex min-h-12 items-center gap-2 border-b pe-2 ps-3 md:min-h-11 md:ps-4",
          h.tone === "run" ? "border-brand-100 bg-brand-50" : h.tone === "done" ? "border-emerald-200 bg-emerald-50" : h.tone === "fail" ? "border-red-200 bg-red-50" : h.tone === "lost" ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-white"
        )}
      >
        <button ref={bar} type="button" aria-expanded={open} aria-controls="now-panel" onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch py-1.5 text-start">
          <span className="grid size-7 shrink-0 place-items-center">{h.icon}</span>
          <span className="min-w-0 flex-1 md:flex md:items-baseline md:gap-2.5">
            <span className="block truncate text-sm font-medium text-slate-900 md:shrink-0">{h.text}</span>
            {h.more && <span className="block truncate text-xs text-slate-600 md:text-sm">{h.more}</span>}
          </span>
        </button>
        {link && (
          <Link href={link} onClick={() => h.news && told.enough(h.id)} className="shrink-0 rounded-lg px-2 py-1.5 text-sm font-medium text-brand-700 underline underline-offset-2">
            {t(h.id === "people" || h.id === "question" ? "now.answer" : h.id === "quiet" ? "now.ask" : "now.open")}
          </Link>
        )}
        {h.news && (
          <button type="button" aria-label={t("now.hide")} title={t("now.hide")} onClick={() => (told.enough(h.id), tick((n) => n + 1))} className="grid size-8 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-white">
            <X className="size-4" />
          </button>
        )}
        {waiting > 0 && !(h.tone === "calm" && now?.waiting.length === 1) && (
          <button type="button" onClick={() => setOpen(!open)} className={cn(chip, "border-orange/40 bg-orange/10 font-medium text-slate-900")}>
            {t("now.chip.waiting")} <b className="tabular-nums">{waiting}</b>
          </button>
        )}
        {next && h.id !== "next" && (
          <button type="button" onClick={() => setOpen(!open)} className={cn(chip, "border-slate-200 bg-white text-slate-700 max-lg:md:hidden")}>
            <CalendarClock className="size-4 text-slate-500" /> {w.next(next)} {w.when(next.at, clock)}
          </button>
        )}
        <button type="button" onClick={() => setOpen(!open)} tabIndex={-1} aria-hidden className="flex shrink-0 items-center gap-1 rounded-lg p-1.5 text-slate-500">
          {waiting > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-orange px-1.5 text-xs font-bold tabular-nums text-ink md:hidden">{waiting}</span>}
          <ChevronDown className={cn("size-5 transition-transform", open && "rotate-180")} />
        </button>
        {h.tone === "run" && <span className="now-line" aria-hidden />}
      </div>
      {/* Heard once by a screen reader: what is ready, and what is not. */}
      <p role="status" className="sr-only">{h.news ? h.text : ""}</p>
      {open && now && (
        <>
          <div className="fixed inset-0 -z-10" onClick={() => setOpen(false)} />
          <section id="now-panel" aria-label={t("now.title")} className="now-panel absolute inset-x-0 top-full max-h-[70vh] overflow-y-auto border-b border-slate-200 bg-white shadow-xl">
            <div className="mx-auto grid max-w-6xl gap-x-8 gap-y-6 p-4 md:grid-cols-2 md:p-6 lg:grid-cols-[5fr_4fr_4fr]">
              <Part title={t("now.section.running")}>
                {now.running.length === 0 && <Nothing text={t("now.none.running")} action={now.team ? { href: "/office", text: t("now.ask") } : undefined} />}
                {now.running.map((r) => (
                  <Row key={r.id} href={r.href} icon={face(r)} title={w.run(r)} side={w.for(clock - r.since)} lines={[r.title && `"${r.title}"`, [w.step(r), w.channel(r)].filter(Boolean).join(" · "), r.kind === "site" ? t("now.long.site") : ""]} />
                ))}
              </Part>
              <Part title={t("now.section.waiting")}>
                {now.waiting.length === 0 && <Nothing text={t("now.none.waiting")} />}
                {now.waiting.map((x) => (
                  <Row key={x.kind} href={x.href} title={t(`now.wait.${x.kind}`)} side={<span className="grid h-6 min-w-6 place-items-center rounded-full bg-orange px-1.5 text-xs font-bold tabular-nums text-ink">{x.n}</span>} />
                ))}
              </Part>
              <div className="space-y-6 md:col-span-2 lg:col-span-1">
                <Part title={t("now.section.next")}>
                  {now.next.length === 0 && <Nothing text={t("now.none.next")} action={{ href: "/social", text: t("now.schedule") }} />}
                  {now.next.map((n, i) => (
                    <Row key={i} href={n.href} title={w.next(n)} side={w.when(n.at, clock)} lines={[n.title, w.where(n)]} />
                  ))}
                </Part>
                {now.done.length > 0 && (
                  <Part title={t("now.section.done")}>
                    {now.done.map((d) => (
                      <Row key={d.id} href={d.href} icon={<Pic of={d.ok ? Check : X} tone={d.ok ? "text-emerald-700" : "text-red-700"} />} title={w.end(d)} side={w.ago(d.at, clock)} lines={[d.title]} />
                    ))}
                  </Part>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

const Pic = ({ of: Icon, live, tone = "text-slate-500" }: { of: LucideIcon; live?: boolean; tone?: string }) => <Icon aria-hidden className={cn("size-5", live ? "text-brand-600" : tone)} />;

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h2 className="mb-1 text-sm font-bold text-slate-900">{title}</h2>
      <div className="divide-y divide-slate-100">{children}</div>
    </div>
  );
}
function Nothing({ text, action }: { text: string; action?: { href: string; text: string } }) {
  return (
    <p className="py-2 text-sm text-slate-600">
      {text} {action && <Link href={action.href} className="font-medium text-brand-700 underline underline-offset-2">{action.text}</Link>}
    </p>
  );
}
function Row({ href, icon, title, lines = [], side }: { href: string; icon?: ReactNode; title: string; lines?: string[]; side?: ReactNode }) {
  return (
    <Link href={href} className="-mx-2 flex items-start gap-3 rounded-lg px-2 py-2.5 hover:bg-slate-50">
      {icon && <span className="grid size-7 shrink-0 place-items-center">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-slate-900">{title}</span>
        {lines.filter(Boolean).map((l, i) => <span key={i} className="line-clamp-2 text-sm text-slate-600">{l}</span>)}
      </span>
      {side && <span className="shrink-0 pt-0.5 text-xs tabular-nums text-slate-600">{side}</span>}
    </Link>
  );
}
