import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Redirect, useLocation } from "wouter";
import { ArrowUp, Bot, Brain, CalendarClock, ChevronDown, ChevronLeft, Database, Globe, Headset, Images, LayoutGrid, MessagesSquare, Palette, Send } from "lucide-react";
import { isPiece, type Gallery, type Piece } from "@shared/gallery";
import type { MessageKey } from "@shared/i18n";
import { api, fmtDate } from "../lib/api";
import { useAuth } from "../lib/auth";
import { shelfName } from "../lib/gallery";
import { useI18n } from "../lib/i18n";
import { useNow } from "../lib/now";
import { bring } from "../lib/talk";
import { BriefCard } from "../components/BriefCard";
import { Chances } from "../components/Chances";
import { FirstSteps, type Onboarding } from "../components/FirstSteps";
import { MeetingCard } from "../components/MeetingCard";
import { Meters } from "../components/MetersCard";
import { useNowWords } from "../lib/nowWords";
import { PauseCard } from "../components/Pause";
import { BigTile, Covers } from "../components/Tiles";
import { Card, Spinner, cn } from "../components/ui";

type Overview = {
  counts: Record<"apps" | "records" | "agents" | "docs" | "conversations" | "outbox" | "needsHuman", number>;
  activity: { id: number; kind: string; summary: string; created_at: number }[];
  onboarding: Onboarding | null;
};

/**
 * Home: ask the team for something, what waits for the owner, the next step of someone who has just begun, and the
 * business at a glance: logo, site, everything that was made, and what goes up next. Numbers are for whoever asks for them.
 */
export default function Dashboard() {
  const { me } = useAuth();
  const { t } = useI18n();
  const { now } = useNow();
  const [data, setData] = useState<Overview | null>(null);
  const [g, setG] = useState<Gallery | null>(null);
  useEffect(() => {
    void api<Overview>("/api/overview").then(setData);
  }, []);
  // Something was just finished: it is seen here by itself.
  const over = now?.done.map((d) => d.id).join() ?? "";
  useEffect(() => void api<Gallery>("/api/gallery").then(setG, () => {}), [over]);

  if (!data) return <Spinner />;
  const isNew = data.counts.apps + data.counts.agents + data.counts.docs === 0;
  // A new owner who has not seen the first questions starts there, not on an empty page.
  if (isNew && data.onboarding && !data.onboarding.welcomed) return <Redirect to="/welcome" />;
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <h1 className="text-2xl font-bold text-slate-900">{t("dashboard.hello", { name: (me?.user?.name ?? "").split(" ")[0] })}</h1>
      <Chances />
      {/* Whoever has no customers here yet is not asked about customers who did not come back. */}
      <Ask fresh={!data.counts.conversations} />
      {!!now?.waiting.length && (
        <Part title={t("now.section.waiting")}>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {now.waiting.map((x) => (
              <li key={x.kind}>
                <Link href={x.href} className="flex h-full items-center gap-3 rounded-xl border border-orange/50 bg-white px-3 py-2.5 transition-[border-color,box-shadow] hover:border-orange hover:shadow-md">
                  <span className="grid h-7 min-w-7 shrink-0 place-items-center rounded-full bg-orange px-1.5 text-sm font-bold tabular-nums text-ink">{x.n}</span>
                  <span className="min-w-0 flex-1 font-medium text-slate-900">{t(`now.wait.${x.kind}`)}</span>
                  <ChevronLeft className="size-4 shrink-0 text-slate-400 ltr:rotate-180" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Part>
      )}
      {data.onboarding && <FirstSteps steps={data.onboarding} />}
      <Glance g={g} />
      <BriefCard />
      <Meters onlyNear />
      <MeetingCard />
      <Numbers data={data} />
      <PauseCard />
    </div>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h2 className="mb-2.5 text-lg font-bold text-slate-900">{title}</h2>
    {children}
  </section>
);

/** What the owner needs, in their own words: the office opens with them already said. */
function Ask({ fresh }: { fresh: boolean }) {
  const { t } = useI18n();
  const [, go] = useLocation();
  const [words, setWords] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const send = (w: string) => {
    if (!w.trim()) return void box.current?.focus();
    bring(w.trim());
    go("/office");
  };
  // The box grows with what is written in it.
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    b.style.height = "auto";
    b.style.height = `${Math.min(b.scrollHeight, 160)}px`;
  }, [words]);
  return (
    <form onSubmit={(e) => (e.preventDefault(), send(words))} className="rounded-2xl border border-slate-200 bg-white p-4 md:p-5">
      <label htmlFor="ask" className="mb-2.5 block text-lg font-bold text-slate-900">{t("home.ask")}</label>
      <div className="flex items-end gap-2 rounded-xl border border-slate-300 p-1.5 ps-3 focus-within:border-brand-500">
        <textarea
          id="ask"
          ref={box}
          rows={1}
          value={words}
          maxLength={4000}
          onChange={(e) => setWords(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send(words);
          }}
          placeholder={t("home.ask.example")}
          className="min-w-0 flex-1 resize-none self-center bg-transparent py-1.5 outline-none placeholder:text-slate-500"
        />
        <button type="submit" aria-label={t("home.ask.send")} title={t("home.ask.send")} className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-600 text-white transition-colors hover:bg-brand-700">
          <ArrowUp className="size-5" aria-hidden />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {(fresh ? (["home.ask.new.1", "home.ask.new.2", "home.ask.new.3"] as const) : (["home.ask.1", "home.ask.2", "home.ask.3"] as const)).map((k) => (
          <button key={k} type="button" onClick={() => send(t(k))} className="rounded-full border border-slate-200 px-3 py-1.5 text-start text-sm text-slate-700 transition-colors hover:border-brand-500 hover:text-brand-700">{t(k)}</button>
        ))}
      </div>
    </form>
  );
}

/** Four large tiles, always the same ones: the brand, the site, everything that was made, and what goes up next. */
function Glance({ g }: { g: Gallery | null }) {
  const { t, num } = useI18n();
  const { now, skew } = useNow();
  const w = useNowWords();
  const wait = <span className="block size-full animate-pulse bg-slate-200" />;
  const on = (s: Piece["shelf"]) => (g?.pieces ?? []).filter((p) => p.shelf === s);
  const brand = on("brand"), site = on("site"), all = g?.pieces ?? [];
  const seen = all.filter((p) => p.shelf === "posts" || p.shelf === "videos" || p.shelf === "pictures").sort((a, b) => b.at - a.at);
  const making = (...kinds: string[]) => !!now?.running.some((r) => kinds.includes(r.kind));
  const state = (s?: Piece["state"]) => (s === "waiting" || s === "making" ? { text: t(`gallery.state.${s}`), waits: s === "waiting" } : null);
  const next = now?.next.find((n) => n.kind === "post" || n.kind === "video"), see = next && new URLSearchParams(next.href.split("?")[1]).get("see"), piece = see ? all.find((p) => isPiece(p, see)) : undefined;
  const posts = on("posts").length + on("videos").length;
  return (
    <Part title={t("home.glance")}>
      <ul className="grid grid-cols-2 gap-2.5 md:gap-4 lg:grid-cols-4">
        <li>
          <BigTile name={shelfName("brand")} icon={Palette} to="/brand" first={g && !brand.length ? t("gallery.first.brand") : undefined} badge={making("brand", "logo") ? state("making") : null}>
            {g ? <Covers shelf="brand" pieces={brand} g={g} /> : wait}
          </BigTile>
        </li>
        <li>
          <BigTile
            name={shelfName("site")} icon={Globe} to="/site"
            side={site.some((p) => p.state === "online") ? t("gallery.state.online") : undefined}
            first={g && !site.length && !making("site") ? t("gallery.first.site") : undefined}
            badge={state(site[0]?.state) ?? (making("site", "siteChange") ? state("making") : null)}
          >
            {g ? <Covers shelf="site" pieces={site} g={g} /> : wait}
          </BigTile>
        </li>
        <li>
          <BigTile name={t("nav.gallery")} icon={Images} to="/gallery" side={all.length ? num(all.length) : undefined} first={g && !all.length ? t("gallery.first.pictures") : undefined} badge={seen.some((p) => p.state === "waiting") ? state("waiting") : null}>
            {g ? <Covers pieces={seen.length ? seen : all} g={g} /> : wait}
          </BigTile>
        </li>
        <li>
          <BigTile
            name={t("now.section.next")} icon={CalendarClock}
            to={next ? next.href : posts ? "/social" : "/studio#post"}
            side={next ? w.when(next.at, Date.now() - skew) : undefined}
            first={now && !next ? t(posts ? "home.next.first" : "gallery.first.posts") : undefined}
          >
            {!now || (next && !g) ? wait : piece ? <Covers pieces={[piece]} g={g!} /> : <span className="flex size-full items-center justify-center p-4 text-center font-medium text-slate-800"><span className="line-clamp-3">{next?.title}</span></span>}
          </BigTile>
        </li>
      </ul>
    </Part>
  );
}

/** How much there is of everything, what went on lately, and how much is left this month: folded until someone asks. */
function Numbers({ data }: { data: Overview }) {
  const { t, num } = useI18n();
  const [open, setOpen] = useState(false);
  const tiles = [
    { label: "dashboard.tile.conversations", value: data.counts.conversations, icon: MessagesSquare, href: "/inbox" },
    { label: "dashboard.needsHuman", value: data.counts.needsHuman ?? 0, icon: Headset, href: "/inbox" },
    { label: "dashboard.tile.outbox", value: data.counts.outbox, icon: Send, href: "/outbox" },
    { label: "dashboard.tile.agents", value: data.counts.agents, icon: Bot, href: "/agents" },
    { label: "dashboard.tile.docs", value: data.counts.docs, icon: Brain, href: "/brain" },
    { label: "dashboard.tile.apps", value: data.counts.apps, icon: LayoutGrid, href: "/apps" },
    { label: "dashboard.tile.records", value: data.counts.records, icon: Database, href: "/apps" },
  ] satisfies { label: MessageKey; value: number; icon: typeof Bot; href: string }[];
  return (
    <section>
      <button type="button" aria-expanded={open} aria-controls="numbers" onClick={() => setOpen(!open)} className="flex items-center gap-1.5 rounded-lg py-1 text-lg font-bold text-slate-900 hover:text-brand-700">
        {t("home.numbers")} <ChevronDown className={cn("size-5 text-slate-500 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div id="numbers" className="mt-3 space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
            {tiles.map((x) => (
              <Link key={x.label} href={x.href} className="rounded-xl border border-slate-200 bg-white p-3 transition-colors hover:border-brand-500">
                <x.icon className="size-5 text-brand-600" aria-hidden />
                <span className="mt-2 block text-2xl font-bold tabular-nums text-slate-900">{num(x.value)}</span>
                <span className="block text-sm text-slate-600">{t(x.label)}</span>
              </Link>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="p-5 lg:col-span-2">
              <h3 className="mb-2 font-semibold">{t("dashboard.activity")}</h3>
              {data.activity.length === 0 ? (
                <p className="text-slate-600">{t("dashboard.noActivity")}</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {data.activity.map((a) => (
                    <li key={a.id} className="flex items-start justify-between gap-4 py-2.5 text-sm">
                      <span className="min-w-0 text-slate-700">{a.summary}</span>
                      <span className="shrink-0 whitespace-nowrap text-slate-500">{fmtDate(a.created_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="p-5">
              <h3 className="mb-3 font-semibold">{t("meters.title")}</h3>
              <Meters />
              <Link href="/plan" className="mt-3 inline-block text-sm text-brand-600 underline">{t("dashboard.usage.more")}</Link>
            </Card>
          </div>
        </div>
      )}
    </section>
  );
}
