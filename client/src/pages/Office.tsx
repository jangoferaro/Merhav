import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Check, Crown, MessageSquarePlus, Users, Volume2, VolumeX, X } from "lucide-react";
import { hasKey, type MessageKey } from "@shared/i18n";
import type { Piece } from "@shared/gallery";
import type { NowLine, NowRun } from "@shared/now";
import { api, type StreamEvent } from "../lib/api";
import { whatName } from "../lib/gallery";
import { useI18n } from "../lib/i18n";
import { useNow } from "../lib/now";
import { takeBrought, useTalk } from "../lib/talk";
import { Chat } from "../components/Chat";
import { useNowWords } from "../lib/nowWords";
import { AgentBee } from "../components/Bee";
import { shownRole } from "@shared/team/shown";
import { Button, Card, ErrorText, PageHeader, Spinner, cn } from "../components/ui";

type Member = { id: string; name: string; role: string; parent_id: string | null; department: string; avatar: string; description: string; widget_enabled: boolean };
type Chart = { available: boolean; installed: boolean; ceo: string | null; agents: Member[] };
type State = { status: "idle" | "working" | "done" | "failed"; note: string };

const DEPTS = ["marketing", "sales", "service", "operations"] as const;

/**
 * The owner talks to the CEO on one side and watches the whole team work on the other. Who is at work is read from the
 * board of the whole business (lib/now.ts): it does not matter who asked, on which screen or on WhatsApp, nor whether
 * this page was open when it began.
 */
export default function Office() {
  const { t, brand } = useI18n();
  const w = useNowWords();
  const { now, skew } = useNow(true);
  const [chart, setChart] = useState<Chart | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const talk = useTalk(chart?.ceo ? `/api/agents/${chart.ceo}/talk` : undefined);
  // Came from a piece in the gallery to ask for a change: the team is told which one, with the words.
  const [, go] = useLocation();
  const which = new URLSearchParams(useSearch()).get("about");
  const [about, setAbout] = useState<Piece | null>(null);
  useEffect(() => {
    let left = false;
    if (which) void api<Piece | null>(`/api/gallery/piece/${encodeURIComponent(which)}`).then((p) => !left && setAbout(p), () => {});
    else setAbout(null);
    return () => void (left = true);
  }, [which]);
  const answeredAbout = () => which && go("/office", { replace: true });
  // Read the CEO's answer aloud (the owner can talk with the microphone and listen back).
  const [voice, setVoice] = useState(() => localStorage.getItem("office.voice") === "1");
  const spoken = useRef("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const say = async (text: string) => {
    if (!text.trim()) return;
    const res = await fetch("/api/tts", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: text.slice(0, 2500) }) });
    if (!res.ok) return;
    audio.current?.pause();
    audio.current = new Audio(URL.createObjectURL(await res.blob()));
    audio.current.play().catch(() => {});
  };
  const load = () => api<Chart>("/api/aiteam").then(setChart);
  useEffect(() => {
    load();
  }, []);
  const setUp = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/api/aiteam/install", { method: "POST", body: {} });
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // Asked for something on the home page: whoever asks the team for work wants the team, also when it was not set up yet.
  const [first, setFirst] = useState(takeBrought);
  useEffect(() => {
    if (first && chart && !chart.installed && chart.available) void setUp();
  }, [chart]);

  const byId = useMemo(() => new Map((chart?.agents ?? []).map((a) => [a.id, a])), [chart]);
  const onTurnStart = useCallback(() => {
    talk.started();
    spoken.current = "";
    audio.current?.pause();
  }, [talk]);
  const onEvent = useCallback(
    (e: StreamEvent) => {
      // Only the final answer is read aloud: text before a tool call was a progress note.
      if (e.type === "tool" || e.type === "agent_start") spoken.current = "";
      if (e.type === "text") spoken.current += e.delta;
      if (e.type === "done" && voice) say(spoken.current);
      if (e.type === "done") answeredAbout();
    },
    [voice, which]
  );

  // Everyone's desk: first how the last talk here ended, over it whatever goes on in the business this moment.
  const states: Record<string, State> = {};
  const desk = (r: NowRun): string => (r.kind === "talk" ? w.step(r) || t("office.reading") : hasKey(`now.desk.${r.kind}`) ? t(`now.desk.${r.kind}` as MessageKey) : w.run(r));
  const seat = (r: NowRun) => {
    if (r.who) states[r.who.id] = r.ended ? { status: r.ok ? "done" : "failed", note: "" } : { status: "working", note: [desk(r), w.channel(r)].filter(Boolean).join(" · ") };
    // Whoever has two parts in the same work sits there with the one they are at. Whoever comes later waits for their turn.
    for (const x of r.workers) if (x.id && x.state !== "next" && !(x.state !== "working" && states[x.id]?.status === "working")) states[x.id] = { status: x.state, note: w.act(x) };
  };
  const running = now?.running ?? [], last = talk.run?.ended ? talk.run : null;
  if (last) seat(last);
  for (const r of [...running].reverse()) seat(r);
  const log = [...running, ...(last ? [last] : [])].flatMap((r) => (r.log ?? []).map((l, i) => ({ ...l, id: `${r.id}:${i}` }))).sort((a, b) => b.at - a.at).slice(0, 12);
  const told = (l: NowLine) => (l.what === "handed" ? `${t("office.handed", { from: short(l.from), to: short(l.to) })}: ${l.task}` : t(l.what === "done" ? "office.finished" : "office.notFinished", { name: short(l.from) }));

  if (!chart) return <Spinner />;
  if (!chart.installed) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <PageHeader title={t("office.title")} subtitle={t("office.subtitle")} />
        <Card className="space-y-4 p-6 text-center">
          <Users className="mx-auto size-10 text-brand-600" />
          <h2 className="text-xl font-bold">{t("aiteam.title")}</h2>
          <p className="text-slate-600">{t("aiteam.text")}</p>
          <ErrorText error={error} />
          {chart.available && (
            <Button loading={busy} onClick={setUp}>{busy ? t("aiteam.installing") : t("aiteam.install")}</Button>
          )}
        </Card>
      </div>
    );
  }

  const ceo = byId.get(chart.ceo!)!;
  const working = Object.values(states).filter((s) => s.status === "working").length;
  const clock = Date.now() - skew;
  const deptOf = (d: string) => {
    const head = chart.agents.find((a) => a.parent_id === ceo.id && a.department === d);
    return { head, members: head ? chart.agents.filter((a) => a.parent_id === head.id) : [] };
  };
  const loose = chart.agents.filter((a) => a.id !== ceo.id && a.parent_id !== ceo.id && !chart.agents.some((h) => h.parent_id === ceo.id && h.id === a.parent_id));

  return (
    <div className="mx-auto flex h-full max-w-[1500px] flex-col p-4 lg:p-6">
      <PageHeader
        title={t("office.title")}
        subtitle={t("office.subtitle")}
        actions={working > 0 ? <span className="flex items-center gap-2 rounded-full bg-orange/15 px-3 py-1 text-sm font-bold text-ink"><span className="size-2 animate-pulse rounded-full bg-orange" /> {t("office.working", { n: working })}</span> : undefined}
      />
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(340px,2fr)_3fr]">
        <Card className="flex min-h-[520px] flex-col overflow-hidden lg:min-h-0">
          <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
            <BeeAvatar agent={ceo} state={states[ceo.id]} big />
            <div className="min-w-0 flex-1">
              <p className="font-bold">{ceo.name}</p>
              <p className="truncate text-xs text-slate-500">{states[ceo.id]?.status === "working" ? states[ceo.id].note : shownRole(ceo.description)}</p>
            </div>
            {(talk.chat.initial.length > 0 || talk.run) && (
              <button type="button" title={t("common.newConversation")} aria-label={t("common.newConversation")} onClick={talk.fresh} className="grid size-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100">
                <MessageSquarePlus className="size-5" />
              </button>
            )}
            <button
              type="button"
              aria-pressed={voice}
              title={t("office.voice")}
              aria-label={t("office.voice")}
              onClick={() => {
                localStorage.setItem("office.voice", voice ? "0" : "1");
                if (voice) audio.current?.pause();
                setVoice(!voice);
              }}
              className={cn("grid size-9 shrink-0 place-items-center rounded-full", voice ? "bg-orange/15 text-ink" : "text-slate-500 hover:bg-slate-100")}
            >
              {voice ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
            </button>
          </div>
          <div className="min-h-0 flex-1">
            {talk.loading ? <Spinner /> : <Chat
              key={talk.round}
              {...talk.chat}
              first={first}
              onFirst={() => setFirst("")}
              onTurnEnd={talk.ended}
              endpoint={`/api/agents/${ceo.id}/chat`}
              placeholder={about ? t("gallery.about.what") : t("office.writeToCeo")}
              extraBody={about ? { about: about.id } : undefined}
              about={about && <About piece={about} onDrop={answeredAbout} />}
              emptyState={<p className="text-slate-500">{t("office.ceoEmpty")}</p>}
              suggestions={[t("office.s1"), t("office.s2"), t("office.s3")]}
              onEvent={onEvent}
              onTurnStart={onTurnStart}
              allowVoice
              allowPhoto
              showTools={false}
            />}
          </div>
        </Card>

        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
          <div className="grid gap-3 sm:grid-cols-2">
            {DEPTS.map((d) => {
              const { head, members } = deptOf(d);
              if (!head) return null;
              const active = [head, ...members].some((m) => states[m.id]?.status === "working");
              return (
                <Card key={d} className={cn("p-3 transition duration-200", active && "shadow-lg ring-2 ring-orange")}>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">{t(`dept.${d}` as MessageKey)}</p>
                    <span className="text-xs text-slate-400">{t("aiteam.members", { n: members.length + 1 })}</span>
                  </div>
                  <AgentChip agent={head} state={states[head.id]} head />
                  <div
                    className={cn(
                      "mt-2 grid gap-1.5",
                      // Italian job titles are longer: two columns only where each desk is wide enough.
                      brand.key === "aiuto" ? "grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]" : "grid-cols-1 xl:grid-cols-2"
                    )}
                  >
                    {members.map((m) => <AgentChip key={m.id} agent={m} state={states[m.id]} />)}
                  </div>
                </Card>
              );
            })}
          </div>
          {loose.length > 0 && (
            <Card className="p-3">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">{t("dept.other")}</p>
              <div className="grid gap-1.5 sm:grid-cols-2">{loose.map((m) => <AgentChip key={m.id} agent={m} state={states[m.id]} />)}</div>
            </Card>
          )}
          <Card className="p-4">
            <p className="mb-2 text-sm font-bold">{t("office.log")}</p>
            {log.length === 0 ? (
              <p className="text-sm text-slate-500">{t("office.logEmpty")}</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {log.map((l) => (
                  <li key={l.id} className="bees-in flex gap-2" style={{ animationDuration: ".25s" }}>
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", l.what === "handed" ? "bg-orange" : l.what === "done" ? "bg-emerald-500" : "bg-red-500")} />
                    <span className="line-clamp-2 min-w-0 flex-1 text-slate-700">{told(l)}</span>
                    <span className="shrink-0 text-xs text-slate-500">{w.ago(l.at, clock)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

const short = (name: string) => name.split(" · ")[0];

function BeeAvatar({ agent, state, big }: { agent: Member; state?: State; big?: boolean }) {
  const working = state?.status === "working";
  return (
    <span className={cn("relative grid shrink-0 place-items-center rounded-full bg-brand-50", big ? "size-12" : "size-9", working && "ring-2 ring-orange")}>
      <AgentBee agent={agent} working={working} className={big ? "size-10" : "size-7"} />
      {state?.status === "done" && <Check className="absolute -bottom-0.5 -end-0.5 size-3.5 rounded-full bg-emerald-500 p-0.5 text-white" />}
      {state?.status === "failed" && <X className="absolute -bottom-0.5 -end-0.5 size-3.5 rounded-full bg-red-500 p-0.5 text-white" />}
    </span>
  );
}

function AgentChip({ agent, state, head }: { agent: Member; state?: State; head?: boolean }) {
  const { t } = useI18n();
  const working = state?.status === "working";
  return (
    <Link
      href={`/agents/${agent.id}`}
      title={shownRole(agent.description)}
      className={cn(
        "flex items-center gap-2 rounded-xl px-2 py-1.5 transition duration-200",
        head ? "bg-brand-50" : "bg-slate-50 hover:bg-slate-100",
        working && "bg-orange/10 ring-1 ring-orange"
      )}
    >
      <BeeAvatar agent={agent} state={state} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-sm font-bold">
          {head && <Crown className="size-3 shrink-0 text-orange" />}
          {/* Up to three lines: some job titles are long ("Valutazione contatti"), and a name cut in the middle says nothing. */}
          <span className="line-clamp-3 leading-tight">{agent.name}</span>
        </span>
        <span className={cn("block truncate text-xs", working ? "font-medium text-ink" : "text-slate-400")}>
          {state ? (state.status === "done" ? t("office.done") : state.status === "failed" ? t("office.failed") : state.note) : t("office.idle")}
        </span>
      </span>
    </Link>
  );
}

/** The piece of the gallery that the next words are about. */
function About({ piece: p, onDrop }: { piece: Piece; onDrop: () => void }) {
  const { t } = useI18n();
  const shot = p.shots[0];
  return (
    <div className="mb-2 flex items-center gap-3 rounded-xl bg-brand-50 p-2">
      {shot && <img src={shot.small || shot.full} alt="" className="h-14 max-w-24 shrink-0 rounded-lg object-cover" style={{ aspectRatio: shot.ratio }} />}
      <Link href={`/gallery?see=${encodeURIComponent(p.id)}`} className="min-w-0 flex-1 text-sm">
        <span className="block text-slate-600">{t("gallery.about")}</span>
        <span className="block truncate font-medium text-slate-900">{[whatName(p.what), p.title].filter(Boolean).join(" · ")}</span>
      </Link>
      <button type="button" onClick={onDrop} aria-label={t("gallery.about.drop")} title={t("gallery.about.drop")} className="grid size-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-white"><X className="size-5" /></button>
    </div>
  );
}
