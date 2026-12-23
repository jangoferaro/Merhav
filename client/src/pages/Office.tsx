import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { Check, Crown, Users, Volume2, VolumeX, X } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { api, type StreamEvent } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Chat, toolLabel } from "../components/Chat";
import { AgentBee } from "../components/Bee";
import { shownRole } from "@shared/team/shown";
import { Button, Card, ErrorText, PageHeader, Spinner, cn } from "../components/ui";

type Member = { id: string; name: string; role: string; parent_id: string | null; department: string; avatar: string; description: string; widget_enabled: boolean };
type Chart = { available: boolean; installed: boolean; ceo: string | null; agents: Member[] };
type State = { status: "idle" | "working" | "done" | "failed"; note: string };
type LogLine = { id: number; text: string; kind: "start" | "done" | "fail" };

const DEPTS = ["marketing", "sales", "service", "operations"] as const;

/** The owner talks to the CEO on one side and watches the whole team work on the other. */
export default function Office() {
  const { t, brand } = useI18n();
  const [chart, setChart] = useState<Chart | null>(null);
  const [states, setStates] = useState<Record<string, State>>({});
  const [log, setLog] = useState<LogLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logId = useRef(0);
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

  const byId = useMemo(() => new Map((chart?.agents ?? []).map((a) => [a.id, a])), [chart]);
  const set = (id: string, s: State) => setStates((all) => ({ ...all, [id]: s }));
  const push = (text: string, kind: LogLine["kind"]) => setLog((l) => [{ id: ++logId.current, text, kind }, ...l].slice(0, 40));

  const onTurnStart = useCallback(() => {
    if (!chart?.ceo) return;
    setStates({ [chart.ceo]: { status: "working", note: t("office.reading") } });
    spoken.current = "";
    audio.current?.pause();
  }, [chart, t]);

  const onEvent = useCallback(
    (e: StreamEvent) => {
      const ceo = chart?.ceo;
      if (!ceo) return;
      const name = (id: string) => byId.get(id)?.name ?? "";
      // Only the final answer is read aloud: text before a tool call was a progress note.
      if (e.type === "tool" || e.type === "agent_start") spoken.current = "";
      if (e.type === "text") spoken.current += e.delta;
      if (e.type === "done" && voice) say(spoken.current);
      if (e.type === "tool" && !e.name.includes(" › ") && e.name !== "delegate_task") set(ceo, { status: "working", note: toolLabel(e.name) });
      else if (e.type === "text") set(ceo, { status: "working", note: t("office.writing") });
      else if (e.type === "agent_start") {
        set(e.agentId, { status: "working", note: e.task });
        push(`${t("office.handed", { from: name(e.parentId), to: e.name })}: ${e.task}`, "start");
      } else if (e.type === "agent_tool") set(e.agentId, { status: "working", note: toolLabel(e.tool) });
      else if (e.type === "agent_done") {
        set(e.agentId, { status: e.ok ? "done" : "failed", note: e.preview });
        push(t("office.finished", { name: name(e.agentId) }), e.ok ? "done" : "fail");
      } else if (e.type === "done") set(ceo, { status: "done", note: t("office.done") });
    },
    [chart, byId, t, voice]
  );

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
            <Button
              loading={busy}
              onClick={async () => {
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
              }}
            >
              {busy ? t("aiteam.installing") : t("aiteam.install")}
            </Button>
          )}
        </Card>
      </div>
    );
  }

  const ceo = byId.get(chart.ceo!)!;
  const working = Object.values(states).filter((s) => s.status === "working").length;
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
              className={cn("grid size-9 shrink-0 place-items-center rounded-full", voice ? "bg-orange/15 text-ink" : "text-slate-400 hover:bg-slate-100")}
            >
              {voice ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <Chat
              endpoint={`/api/agents/${ceo.id}/chat`}
              placeholder={t("office.writeToCeo")}
              emptyState={<p className="text-slate-500">{t("office.ceoEmpty")}</p>}
              suggestions={[t("office.s1"), t("office.s2"), t("office.s3")]}
              onEvent={onEvent}
              onTurnStart={onTurnStart}
              allowVoice
              allowPhoto
              showTools={false}
            />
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
                {log.slice(0, 12).map((l) => (
                  <li key={l.id} className="bees-in flex gap-2" style={{ animationDuration: ".25s" }}>
                    <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", l.kind === "start" ? "bg-orange" : l.kind === "done" ? "bg-emerald-500" : "bg-red-500")} />
                    <span className="line-clamp-2 text-slate-700">{l.text}</span>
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
