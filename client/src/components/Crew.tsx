import { useEffect, useState, type ReactNode } from "react";
import {
  AppWindow, BarChart3, BookOpen, Brush, CalendarDays, Check, ChevronRight, Clapperboard, Database, Eye, FileText, GalleryHorizontalEnd, Globe, Hammer, Headphones, Image, Images, Languages, LayoutTemplate, Lightbulb, ListChecks, Mail, Megaphone, MessageCircle,
  MousePointerClick, Music, Palette, PenLine, Phone, Rocket, Scissors, Search, Send, Sparkles, SpellCheck, Star, Store, Users, Video, Wallet, X,
  type LucideIcon,
} from "lucide-react";
import { doing } from "@shared/doing";
import type { NowWorker } from "@shared/now";
import { useI18n } from "../lib/i18n";
import { first, useNowWords } from "../lib/nowWords";
import { AgentBee } from "./Bee";
import { cn } from "./ui";

/** What they have in their hands: by the words that say what they do. */
const HANDS = new Map<string, LucideIcon>(
  ([
    [PenLine, "logo.stage.words logo.stage.telling now.step.article now.step.words poster.stage.words now.step.site now.step.document now.step.message now.step.reply now.step.script now.step.brief office.writing office.gathers doing.note toolUse.write_blog_post"],
    [SpellCheck, "now.step.edit"], [ListChecks, "now.step.facts now.step.sorts"], [Image, "now.step.picture sitePage.stage.pictures film.stage.pictures poster.stage.pictures doing.picture doing.post toolUse.create_social_content"], [Images, "doing.pieces"],
    [LayoutTemplate, "now.step.page now.step.layout"], [GalleryHorizontalEnd, "now.step.slides"], [Palette, "logo.stage.colours now.step.brand doing.design"], [Clapperboard, "now.step.film doing.video film.stage.building poster.stage.building film.stage.shooting"], [Scissors, "now.step.cut"], [Music, "now.step.music film.stage.music"],
    [Headphones, "now.step.spoken now.step.transcribe"], [Search, "logo.stage.search now.step.moments now.step.crawl sitePage.stage.search toolUse.web_search toolUse.search_knowledge"], [Eye, "now.step.reads now.step.look doing.eye sitePage.stage.looking sitePage.stage.eyes film.stage.looking poster.stage.looking film.stage.eyes poster.stage.eyes logo.stage.looking logo.stage.eyes logo.stage.signing"],
    [MousePointerClick, "logo.stage.trying now.step.check sitePage.stage.trying film.stage.trying poster.stage.trying"], [Lightbulb, "now.step.ideas logo.stage.waiting logo.stage.idea logo.stage.direction sitePage.stage.waiting sitePage.stage.idea film.stage.waiting poster.stage.waiting film.stage.idea poster.stage.idea"], [Hammer, "sitePage.stage.building"], [Brush, "logo.stage.drawing logo.stage.letters logo.stage.again logo.stage.finish sitePage.stage.again film.stage.again poster.stage.again"], [Languages, "now.step.translate"],
    [Store, "now.step.profile doing.google"], [Users, "now.step.team doing.colleague doing.customers"], [AppWindow, "now.step.app"], [FileText, "now.step.doc"], [BookOpen, "office.reading"], [Rocket, "now.step.plan doing.plan"], [Megaphone, "now.step.publish"], [Send, "now.step.sends"],
    [Globe, "doing.site"], [CalendarDays, "doing.diary toolUse.check_availability toolUse.book_appointment toolUse.find_booking toolUse.cancel_booking toolUse.reschedule_booking"], [Wallet, "doing.money"], [BarChart3, "doing.numbers doing.chances"], [MessageCircle, "doing.message toolUse.send_message"],
    [Mail, "doing.mail"], [Phone, "doing.call"], [Star, "doing.reviews"], [Video, "doing.meeting"], [Database, "toolUse.list_apps toolUse.query_records toolUse.create_record toolUse.update_record"],
  ] as [LucideIcon, string][]).flatMap(([icon, keys]) => keys.split(" ").map((k) => [k, icon] as const))
);
const handsOf = (w: NowWorker) => HANDS.get(w.does || (w.tool && doing(w.tool)));

/** Whoever is at it. Several at once are told one after the other. */
export function useTurn(people: NowWorker[]): NowWorker | undefined {
  const busy = people.filter((x) => x.state === "working"), many = busy.length > 1;
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!many) return;
    const id = setInterval(() => setTurn((n) => n + 1), 3500);
    return () => clearInterval(id);
  }, [many]);
  return busy[turn % (busy.length || 1)];
}

/** Someone of the team with what they have in their hands. All of them look alike: the small sign tells them apart. `or`: when nobody on this team does it. */
export function Face({ of: w, or, big }: { of: NowWorker; or?: ReactNode; big?: boolean }) {
  const Hands = handsOf(w) ?? Sparkles, at = w.state === "working";
  return (
    <span className={cn("relative grid shrink-0 place-items-center transition-opacity duration-500", big ? "size-12" : "size-8", w.state === "next" && "opacity-45")} aria-hidden>
      {w.id ? <AgentBee agent={w} working={at} className={big ? "size-10" : "size-7"} /> : (or ?? <Hands className={cn(big ? "size-6" : "size-5", "text-brand-600")} />)}
      {w.id && (
        <span key={w.does + w.tool} className={cn("now-hands absolute -bottom-0.5 -end-0.5 grid place-items-center rounded-full bg-white shadow-sm ring-1 ring-slate-200", big ? "size-6" : "size-[1.125rem]", at ? "text-brand-700" : "text-slate-500")}>
          <Hands className={cn(big ? "size-3.5" : "size-3", at && "now-hand")} strokeWidth={2.25} />
        </span>
      )}
    </span>
  );
}

/** "Hadas: writing the article", the name first. `same`: someone who is named beside it already. */
function Says({ of: w, strong, same }: { of: NowWorker; strong?: boolean; same?: boolean }) {
  const { act } = useNowWords();
  return <>{w.name && !same && <><b className={strong ? "font-bold" : "font-medium"}>{first(w.name)}</b>: </>}{act(w)}</>;
}

/**
 * From hand to hand, in one line: who has done their part, who is at it now and with what, who comes next. On a phone
 * only whoever is at it, whole, and the rest of what is known when there is room beside it; on a wide screen the others
 * as far as there is room.
 */
export function Chain({ people, on, more }: { people: NowWorker[]; on: NowWorker; more: string }) {
  const at = people.indexOf(on);
  /** Between someone and whoever stands before them: they come after, or are at it at the same time. */
  const after = (i: number) => (people[i].state === "working" && people[i - 1].state === "working" ? <span className="text-slate-400" aria-hidden>+</span> : <ChevronRight className="size-3.5 shrink-0 text-slate-400 rtl:rotate-180" aria-hidden />);
  /** The nearer to whoever is at it, the sooner there is room for them. */
  const far = (n: number) => (n === 1 ? "hidden @md:flex" : n === 2 ? "hidden @3xl:flex" : "hidden");
  return (
    <span className="@container flex min-w-0 items-center gap-x-2 text-[0.8125rem] leading-5 text-slate-600 max-md:h-5 max-md:flex-wrap max-md:overflow-hidden md:flex-1 md:text-sm">
      {people.map((p, i) =>
        p === on ? (
          <span key="on" className="flex min-w-0 max-w-full items-center gap-2 md:max-w-[75%] md:shrink-0">
            {i > 0 && <span className={far(1)}>{after(i)}</span>}
            <span key={p.id + p.does + p.tool} className="now-in min-w-0 truncate text-slate-900 md:rounded-full md:bg-white md:px-3 md:py-0.5 md:shadow-sm md:ring-1 md:ring-brand-100"><Says of={p} strong /></span>
          </span>
        ) : (
          <span key={i} className={cn("min-w-0 items-center gap-2", far(Math.abs(i - at)))}>
            {i > at ? after(i) : i > 0 && <span className={far(at - i + 1)}>{after(i)}</span>}
            <span className={cn("flex min-w-0 items-center gap-1", p.state === "next" ? "text-slate-500" : "text-slate-600")}>
              {p.state === "done" ? <Check className="size-3.5 shrink-0 text-emerald-700" strokeWidth={3} aria-hidden /> : p.state === "failed" ? <X className="size-3.5 shrink-0 text-red-700" strokeWidth={3} aria-hidden /> : null}
              {/* Of others who are at it at the same time only the name: what they do is told in their turn. */}
              <span className="truncate">{p.state === "working" && p.name ? first(p.name) : <Says of={p} same={!!p.id && p.id === on.id} />}</span>
            </span>
          </span>
        )
      )}
      {more && <span className="shrink-0 text-xs leading-5 text-slate-600 md:ms-auto md:ps-3 md:text-sm"><span className="md:hidden" aria-hidden>· </span>{more}</span>}
    </span>
  );
}

/** Along the lower edge: one part for each step, as far as they have come. Of one step, or none that is known, a line that runs. */
export function Steps({ people }: { people: NowWorker[] }) {
  if (people.length < 2) return <span className="now-line" aria-hidden />;
  return <span className="now-steps" aria-hidden>{people.map((p, i) => <i key={i} data-state={p.state} />)}</span>;
}

/** Everyone who is on it, one under the other: who they are, what they do, and how far it is. */
export function Crew({ people, big, className }: { people: NowWorker[]; big?: boolean; className?: string }) {
  const { t } = useI18n(), { act } = useNowWords();
  if (!people.length) return null;
  const state = { working: "now.state.working", next: "now.state.next", done: "office.done", failed: "office.failed" } as const;
  return (
    <span role="list" className={cn("block", big ? "space-y-5" : "mt-2 space-y-2", className)}>
      {people.map((p, i) => (
        <span role="listitem" key={i} className={cn("flex items-center", big ? "gap-4" : "gap-2.5 text-sm")}>
          <Face of={p} big={big} />
          <span className="min-w-0 flex-1">
            <span className={cn("block", big ? "text-lg leading-snug" : "leading-snug", p.state === "working" ? "font-bold text-slate-900" : p.state === "next" ? "text-slate-500" : "text-slate-700")}>{act(p)}</span>
            {p.name && <span className={cn("block truncate text-slate-600", big ? "text-sm" : "text-xs")}>{p.name}</span>}
          </span>
          <span className="shrink-0">
            {p.state === "done" ? <Check className="size-4 text-emerald-700" strokeWidth={3} aria-hidden /> : p.state === "failed" ? <X className="size-4 text-red-700" strokeWidth={3} aria-hidden /> : p.state === "working" ? <span className="now-dots" aria-hidden><i /><i /><i /></span> : null}
            <span className="sr-only">{t(state[p.state])}</span>
          </span>
        </span>
      ))}
    </span>
  );
}
