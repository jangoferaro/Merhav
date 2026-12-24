import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useSearch } from "wouter";
import {
  AppWindow, BookOpen, Brain, CalendarClock, Check, ChevronDown, Clapperboard, FileText, Globe, Image, Languages, Loader2, Megaphone, MessageCircle, Mic, Music, Palette, Phone, Repeat, Rocket, Send, Sparkles, Store, Upload, Users, WifiOff, X,
  type LucideIcon,
} from "lucide-react";
import { doing } from "@shared/doing";
import { fmtWhen, hasKey, type MessageKey } from "@shared/i18n";
import type { NowDone, NowKind, NowNext, NowRun } from "@shared/now";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { drop, goesOn, inAir, NEWS, told, useNow, type Ask } from "../lib/now";
import { useHash } from "../lib/place";
import { AgentBee } from "./Bee";
import { isAt, isPersonal, visibleNav } from "./navItems";
import { cn } from "./ui";

const ICON: Record<NowKind, LucideIcon> = {
  talk: MessageCircle, brain: Brain, customer: MessageCircle, routine: Repeat, site: Globe, siteChange: Globe, logo: Palette, brand: Palette, image: Image, post: Image, posts: Image, video: Clapperboard, clips: Clapperboard,
  training: Clapperboard, twin: Clapperboard, music: Music, copy: FileText, article: BookOpen, app: AppWindow, team: Users, launch: Rocket, import: Globe, setup: Sparkles, starter: Sparkles, google: Store, check: Globe, languages: Languages,
  profile: Store, doc: FileText, voice: Mic, brief: FileText, publish: Megaphone, broadcast: Send, call: Phone, callback: Phone,
};
const first = (name: string) => name.split(" · ")[0];
const path = (href: string) => href.split(/[?#]/)[0];
/** A file's name or someone's words inside a sentence: they read in their own direction and leave the sentence in its. */
const apart = (s: string) => s && `\u2068${s}\u2069`;
const DAY = 24 * 3600e3;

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
    /** Why it did not work, for whoever asked. */
    why: (d: NowDone) => d.error || (d.cut ? t("now.cut") : ""),
    /** What this window itself has in the air. */
    ask: (a: Ask) => {
      const how = !a.ended ? "run" : a.ok ? "done" : "fail";
      return a.file ? `${t(`now.${how}.file`)}: ${apart(a.file.name)}` : t(`now.${how}.other`);
    },
    far: ({ file }: Ask) => (!file ? "" : file.part >= 1 ? t("now.file.arrived") : [file.of > 1 ? t("now.file.of", { n: file.n, all: file.of }) : "", `${Math.floor(file.part * 100)}%`].filter(Boolean).join(" · ")),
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

type Head = { id: string; tone: "run" | "done" | "fail" | "lost" | "calm"; icon: ReactNode; text: string; more: string; href: string; /** It is over, and this is enough of it. */ enough?: () => void };

/**
 * The small bar at the top of every page: what is happening now and how, what waits for the owner, and what goes up next
 * and when. It is always there, also when nothing goes on, and stays as it is from page to page (lib/now.ts holds what
 * it shows). Pressed, it opens the whole picture.
 */
export function NowBar() {
  const { t } = useI18n(), { me } = useAuth();
  const [loc] = useLocation(), search = useSearch(), hash = useHash();
  const board = useNow(), { now, skew, lost, asks } = board;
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
  const line = (...parts: string[]) => parts.filter(Boolean).join(" · ");
  const pageOf = (a: Ask) => {
    const n = visibleNav(me).find((x) => isAt(a.page, x.href));
    return n ? t(n.label) : "";
  };
  /** The very place it leads to is on the screen already. */
  const here = (href: string) => href === loc || href === loc + (search && `?${search}`) + (hash && `#${hash}`);
  // What is being done: what goes up from this device, the business's own work, and whatever else was pressed. The customers' talks with the team apart.
  const air = inAir(board), files = air.filter((a) => a.file), others = air.filter((a) => !a.file);
  const team = now?.running.filter((r) => r.kind !== "customer") ?? [], talks = now?.running.filter((r) => r.kind === "customer") ?? [];
  const work = files.length + team.length + others.length, going = files[0];
  // The last thing this person began (in the server's time, like all that is on its board).
  const last = [...air.map((a) => ({ at: a.since - skew, a, r: null })), ...team.filter((r) => r.mine).map((r) => ({ at: r.since, a: null, r }))].sort((a, b) => b.at - a.at)[0];
  // What is over and not told yet. All of them are looked at, so what is new to this device is new once and not one after the other.
  const over = asks.filter((a) => a.ended && !(a.ok && a.page === loc) && !goesOn(board, a) && Date.now() - a.ended < NEWS);
  // Of several files sent together the news waits until the last of them is there.
  const fresh = (now?.done ?? []).filter((d) => !files.some((a) => a.path === d.path) && told.fresh(d.id) && !here(d.href) && clock - d.at < (d.mine || d.kind === "site" || d.kind === "siteChange" || d.kind === "publish" ? DAY : DAY / 12));
  const head = (): Head => {
    if (lost) return { id: "lost", tone: "lost", icon: <Pic of={WifiOff} />, text: t("now.lost"), more: "", href: "" };
    const news = (d: NowDone): Head => {
      // Others of the same kind that came before it: told, and put away, with it.
      const same = d.ok ? fresh.filter((x) => x.ok && x.kind === d.kind && x.mine === d.mine && x.at <= d.at) : [d];
      return {
        id: d.id, tone: d.ok ? "done" : "fail", icon: <Pic of={d.ok ? Check : X} />, text: w.end(d), more: line(w.why(d), apart(d.title), same.length > 1 ? t("now.more", { n: same.length - 1 }) : "", w.ago(d.at, clock), work ? t("now.also", { n: work }) : ""),
        href: d.href, enough: () => same.forEach((x) => told.enough(x.id)),
      };
    };
    const running = (r: NowRun): Head => ({ id: r.id, tone: "run", icon: face(r), text: w.run(r), more: line(w.step(r), w.channel(r), w.for(clock - r.since), work + talks.length > 1 ? t("now.more", { n: work + talks.length - 1 }) : ""), href: r.href });
    const ask = (a: Ask): Head => ({
      id: `ask-${a.id}`, tone: !a.ended ? "run" : a.ok ? "done" : "fail", icon: <Pic of={a.ended ? (a.ok ? Check : X) : a.file ? Upload : Loader2} live={!a.ended} turn={!a.ended && !a.file} />, text: w.ask(a),
      more: a.ended ? line(a.error, pageOf(a)) : line(w.far(a), pageOf(a), a.file ? "" : w.for(Date.now() - a.since), work > 1 ? t("now.more", { n: work - 1 }) : ""), href: a.href, enough: a.ended ? () => drop(a.id) : undefined,
    });
    // What this person asked for and has come says so at once, also while something else is still being made. What they
    // began after it comes first: whoever has just pressed something sees that it is on its way.
    const began = last?.at ?? 0, ended = over.find((a) => a.ended - skew >= began), mine = fresh.find((d) => d.mine && d.at >= began);
    if (ended) return ask(ended);
    if (mine) return news(mine);
    if (last) return last.a ? ask(last.a) : running(last.r!);
    if (team[0]) return running(team[0]);
    if (!now) return { id: "", tone: "calm", icon: null, text: "", more: "", href: "" };
    // A customer's talk with the team is no news while something was just made.
    if (fresh[0]) return news(fresh[0]);
    if (talks[0]) return running(talks[0]);
    const wait = now.waiting[0], next = now.next[0];
    if (wait) return { id: wait.kind, tone: "calm", icon: <Pic of={MessageCircle} />, text: t(`now.wait.${wait.kind}`), more: wait.n > 1 ? String(wait.n) : "", href: wait.href };
    if (next) return { id: "next", tone: "calm", icon: <Pic of={CalendarClock} />, text: `${w.next(next)} ${w.when(next.at, clock)}`, more: next.title, href: next.href };
    const office = now.team > 0 && !isPersonal(me);
    return { id: "quiet", tone: "calm", icon: <Pic of={office ? Users : Sparkles} />, text: t(office ? "now.quiet" : "now.quietNew"), more: "", href: office ? "/office" : "" };
  };
  const h = head();
  const waiting = now?.waiting.reduce((n, x) => n + x.n, 0) ?? 0;
  const next = now?.next[0];
  const link = h.href && (h.enough ? !here(h.href) : path(h.href) !== loc) ? h.href : "";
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
          <Link href={link} onClick={h.enough} className="shrink-0 rounded-lg px-2 py-1.5 text-sm font-medium text-brand-700 underline underline-offset-2">
            {t(h.id === "people" || h.id === "question" ? "now.answer" : h.id === "quiet" ? "now.ask" : "now.open")}
          </Link>
        )}
        {h.enough && (
          <button type="button" aria-label={t("now.hide")} title={t("now.hide")} onClick={h.enough} className="grid size-8 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-white">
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
        {going && going.file!.part < 1 ? (
          <span className="absolute inset-x-0 -bottom-px h-0.5" aria-hidden><span className="block h-full rounded-full bg-brand-500 transition-[width]" style={{ width: `${going.file!.part * 100}%` }} /></span>
        ) : (
          (work > 0 || h.tone === "run") && <span className="now-line" aria-hidden />
        )}
      </div>
      {/* Heard once by a screen reader: what is ready, and what is not. */}
      <p role="status" className="sr-only">{h.enough ? h.text : ""}</p>
      {open && now && (
        <>
          <div className="fixed inset-0 -z-10" onClick={() => setOpen(false)} />
          <section id="now-panel" aria-label={t("now.title")} className="now-panel absolute inset-x-0 top-full max-h-[70vh] overflow-y-auto border-b border-slate-200 bg-white shadow-xl">
            <div className="mx-auto grid max-w-6xl gap-x-8 gap-y-6 p-4 md:grid-cols-2 md:p-6 lg:grid-cols-[5fr_4fr_4fr]">
              <Part title={t("now.section.running")}>
                {work + talks.length === 0 && <Nothing text={t("now.none.running")} action={now.team && !isPersonal(me) ? { href: "/office", text: t("now.ask") } : undefined} />}
                {files.map((a) => <Row key={a.id} href={a.href} icon={<Pic of={Upload} live />} title={w.ask(a)} side={w.far(a)} lines={[t("now.file.stay")]} />)}
                {[...team, ...talks].map((r) => (
                  <Row key={r.id} href={r.href} icon={face(r)} title={w.run(r)} side={w.for(clock - r.since)} lines={[r.title && `"${r.title}"`, line(w.step(r), w.channel(r)), r.kind === "site" ? t("now.long.site") : ""]} />
                ))}
                {others.map((a) => <Row key={a.id} href={a.href} icon={<Pic of={Loader2} live turn />} title={w.ask(a)} side={w.for(Date.now() - a.since)} lines={[pageOf(a)]} />)}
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
                {now.done.length + over.length > 0 && (
                  <Part title={t("now.section.done")}>
                    {over.map((a) => <Row key={a.id} href={a.href} icon={<Ended ok={a.ok} />} title={w.ask(a)} side={w.ago(a.ended, Date.now())} lines={[a.error, pageOf(a)]} />)}
                    {now.done.slice(0, 8).map((d) => <Row key={d.id} href={d.href} icon={<Ended ok={d.ok} />} title={w.end(d)} side={w.ago(d.at, clock)} lines={[d.title, w.why(d)]} />)}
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

const Pic = ({ of: Icon, live, turn, tone = "text-slate-500" }: { of: LucideIcon; live?: boolean; turn?: boolean; tone?: string }) => <Icon aria-hidden className={cn("size-5", live ? "text-brand-600" : tone, turn && "animate-spin")} />;
const Ended = ({ ok }: { ok: boolean }) => <Pic of={ok ? Check : X} tone={ok ? "text-emerald-700" : "text-red-700"} />;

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
