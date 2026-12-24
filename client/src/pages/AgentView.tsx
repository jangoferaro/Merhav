import { useEffect, useState } from "react";
import { safeLink } from "../../../shared/profile";
import { confirmDialog, notify } from "../lib/dialogs";
import { Link, useLocation } from "wouter";
import { ArrowRight, Check, Clock, Copy, MessageSquarePlus, Play, Trash2 } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { useTalk } from "../lib/talk";
import { useCopy } from "../lib/copy";
import { publicBase, useAuth } from "../lib/auth";
import { Chat, type ChatMessage } from "../components/Chat";
import { Badge, Button, Card, ErrorText, Input, Label, Modal, Select, Spinner, Textarea, cn } from "../components/ui";
import type { Agent } from "./Agents";
import { t as tr, useI18n } from "../lib/i18n";
import { hasKey } from "@shared/i18n";
import { shownRole } from "@shared/team/shown";
import { LEAD_CONFIRM, LeadPauseDialog } from "../components/LeadPauseDialog";
import { Meanwhile } from "../components/AtWork";
import { useHash } from "../lib/place";
import { useWork } from "../lib/work";

type Tool = { key: string; label: string; description: string };
type Conv = { id: string; channel: string; external_id: string; title: string; updated_at: number; messages: number };
type Routine = { id: string; agent_id: string; name: string; prompt: string; every_minutes: number; enabled: number; last_run_at: number | null; next_run_at: number };

/** Channel name in the UI language. */
const channelLabel = (c: string) => {
  const key = `channel.${c}`;
  return hasKey(key) ? tr(key) : c;
};

/** Tool names come from the server; show them in the UI language when the tool is known. */
const toolText = (key: string, part: "label" | "description", fallback: string) => {
  const k = `tool.${key}.${part}`;
  return hasKey(k) ? tr(k) : fallback;
};

export default function AgentView({ id }: { id: string }) {
  const { t } = useI18n();
  const { me } = useAuth();
  const [agent, setAgent] = useState<(Agent & { team_lead?: boolean }) | null>(null);
  // 7D.16-M4: the team lead is paused only after the owner read what stops and confirmed it.
  const [leadAsk, setLeadAsk] = useState(false);
  const [pauseErr, setPauseErr] = useState<string | null>(null);
  const [pausing, setPausing] = useState(false);
  // The address may lead right to the fixed tasks (from the bar at the top, when one of them is through).
  const hash = useHash();
  const [tab, setTab] = useState<"chat" | "settings" | "channels" | "routines" | "conversations">("chat");
  useEffect(() => void (hash === "routines" && setTab("routines")), [hash, id]);
  useEffect(() => {
    setAgent(null);
    api<Agent>(`/api/agents/${id}`).then(setAgent);
  }, [id]);
  if (!agent) return <Spinner />;
  // 7D.14-T5: the owner pauses or resumes this one agent (the API existed; the page had no button, so an
  // owner within the plan's limit could not pause anyone). Paused = kept, not answering, no tasks or routines.
  const togglePause = async () => {
    const pause = !agent.paused;
    if (pause && agent.team_lead) return setLeadAsk(true);
    if (pause && !(await confirmDialog(t("agent.pauseConfirm", { name: agent.name })))) return;
    setPauseErr(null);
    setPausing(true);
    try {
      await api(`/api/agents/${agent.id}/${pause ? "pause" : "resume"}`, { body: {} });
      setAgent(await api<Agent>(`/api/agents/${agent.id}`));
    } catch (e) {
      setPauseErr((e as Error).message);
    } finally {
      setPausing(false);
    }
  };
  const pauseLead = async () => {
    await api(`/api/agents/${agent.id}/pause`, { body: { confirm: LEAD_CONFIRM } });
    setLeadAsk(false);
    setAgent(await api<Agent>(`/api/agents/${agent.id}`));
  };
  const TABS = [
    ["chat", t("agent.tab.chat")],
    ["settings", t("agent.tab.settings")],
    ["channels", t("agent.tab.channels")],
    ["routines", t("agent.tab.routines")],
    ["conversations", t("agent.tab.conversations")],
  ] as const;
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 bg-white px-6 pt-4">
        {/* 7D.14-T5: wraps on a phone (the pause button was cut off at 360 px). */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Link href="/agents" className="text-slate-400 hover:text-slate-700"><ArrowRight className="size-5 ltr:rotate-180" /></Link>
          <h1 className="text-xl font-bold">{agent.name}</h1>
          {agent.role === "manager" ? <Badge color="brand">{t("agents.manager")}</Badge> : <Badge>{t("agents.specialist")}</Badge>}
          {!!agent.paused && <Badge color="amber">{t("agents.paused")}</Badge>}
          {me?.isOwner !== false && (
            <Button variant="secondary" className="ms-auto px-3 py-1.5 text-xs" loading={pausing} onClick={togglePause}>
              {agent.paused ? t("agent.resume") : t("agent.pause")}
            </Button>
          )}
        </div>
        {!!agent.paused && (
          <p className="mt-2 text-xs text-amber-800">
            {agent.paused === "plan" ? t("agent.pausedByPlan") : agent.team_lead ? t("agent.lead.pausedText", { name: agent.name.split(" · ")[0] }) : t("agent.pausedText")}
          </p>
        )}
        <ErrorText error={pauseErr} />
        <LeadPauseDialog lead={agent.team_lead ? agent : null} open={leadAsk} onCancel={() => setLeadAsk(false)} onConfirm={pauseLead} />
        <nav className="mt-3 flex gap-1 overflow-x-auto">
          {TABS.map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={cn("whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium", tab === k ? "border-brand-600 text-slate-900" : "border-transparent text-slate-500")}>
              {l}
            </button>
          ))}
        </nav>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "chat" && <TestChat agent={agent} />}
        {tab === "settings" && <Settings agent={agent} onSaved={setAgent} />}
        {tab === "channels" && <Channels agent={agent} onSaved={setAgent} />}
        {tab === "routines" && <Routines agent={agent} />}
        {tab === "conversations" && <Conversations agent={agent} />}
      </div>
    </div>
  );
}

function TestChat({ agent }: { agent: Agent }) {
  const { t } = useI18n();
  const talk = useTalk(`/api/agents/${agent.id}/talk`);
  return (
    <div className="flex h-full flex-col">
      <div className="flex justify-end border-b border-slate-100 bg-white px-4 py-2">
        <Button variant="ghost" onClick={talk.fresh}><MessageSquarePlus className="size-4" /> {t("common.newConversation")}</Button>
      </div>
      <div className="min-h-0 flex-1">
        {talk.loading ? <Spinner /> : (
          <Chat
            key={talk.round} {...talk.chat} onTurnStart={talk.started} onTurnEnd={talk.ended} endpoint={`/api/agents/${agent.id}/chat`} allowPhoto
            placeholder={t("agent.writeTo", { name: agent.name })} emptyState={<p className="text-slate-500">{agent.greeting || t("agent.testHint")}</p>}
          />
        )}
      </div>
    </div>
  );
}

function Settings({ agent, onSaved }: { agent: Agent; onSaved: (a: Agent) => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState(agent);
  const [tools, setTools] = useState<Tool[]>([]);
  const [managers, setManagers] = useState<Agent[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, nav] = useLocation();
  useEffect(() => {
    api<Tool[]>("/api/agents/tools").then(setTools);
    api<Agent[]>("/api/agents").then((all) => setManagers(all.filter((a) => a.role === "manager" && a.id !== agent.id)));
  }, [agent.id]);
  const set = <K extends keyof Agent>(k: K, v: Agent[K]) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6">
      <Card className="space-y-4 p-5">
        <div className="grid gap-4 md:grid-cols-2">
          <div><Label>{t("common.name")}</Label><Input value={form.name} onChange={(e) => set("name", e.target.value)} /></div>
          <div>
            <Label>{t("agent.role")}</Label>
            <Select value={form.role} onChange={(e) => set("role", e.target.value as Agent["role"])}>
              <option value="manager">{t("agent.roleManager")}</option>
              <option value="specialist">{t("agent.roleSpecialist")}</option>
            </Select>
          </div>
        </div>
        {form.role === "specialist" && (
          <div>
            <Label>{t("agent.parent")}</Label>
            <Select value={form.parent_id ?? ""} onChange={(e) => set("parent_id", e.target.value || null)}>
              <option value="">{t("common.none")}</option>
              {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </div>
        )}
        <div><Label hint={t("agent.descriptionHint")}>{t("agent.description")}</Label><Input value={shownRole(form.description)} onChange={(e) => set("description", e.target.value)} /></div>
        <div><Label hint={t("agent.instructionsHint")}>{t("agent.instructions")}</Label><Textarea rows={8} value={form.instructions} onChange={(e) => set("instructions", e.target.value)} /></div>
        <div><Label hint={t("agent.rulesHint")}>{t("agent.rules")}</Label><Textarea rows={4} value={form.rules} onChange={(e) => set("rules", e.target.value)} /></div>
      </Card>
      <Card className="p-5">
        <h2 className="mb-3 font-semibold">{t("agent.tools")}</h2>
        <div className="grid gap-2 md:grid-cols-2">
          {tools.map((tool) => (
            <label key={tool.key} className={cn("flex cursor-pointer gap-3 rounded-lg border p-3", form.tools.includes(tool.key) ? "border-brand-500 bg-brand-50" : "border-slate-200")}>
              <input
                type="checkbox"
                className="mt-1 accent-brand-600"
                checked={form.tools.includes(tool.key)}
                onChange={(e) => set("tools", e.target.checked ? [...form.tools, tool.key] : form.tools.filter((x) => x !== tool.key))}
              />
              <div>
                <div className="text-sm font-medium">{toolText(tool.key, "label", tool.label)}</div>
                <div className="text-xs text-slate-500">{toolText(tool.key, "description", tool.description)}</div>
              </div>
            </label>
          ))}
        </div>
      </Card>
      <PromptPreview agentId={agent.id} />
      <ErrorText error={error} />
      <div className="flex items-center gap-3">
        <Button
          loading={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              const saved = await api<Agent>(`/api/agents/${agent.id}`, { method: "PUT", body: form });
              onSaved(saved);
              setMsg(t("common.saved"));
              setTimeout(() => setMsg(null), 2000);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {t("common.save")}
        </Button>
        {msg && <span className="text-sm text-emerald-600">{msg}</span>}
        <div className="flex-1" />
        <Button
          variant="danger"
          onClick={async () => {
            if (!(await confirmDialog(t("agent.confirmDelete", { name: agent.name }), { danger: true }))) return;
            await api(`/api/agents/${agent.id}`, { method: "DELETE" });
            nav("/agents");
          }}
        >
          <Trash2 className="size-4" /> {t("common.delete")}
        </Button>
      </div>
    </div>
  );
}

function CopyBox({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  const { copied, copy } = useCopy();
  return (
    <div>
      <Label>{label}</Label>
      <div className="flex gap-2">
        <code dir="ltr" className="flex-1 overflow-x-auto whitespace-pre rounded-lg bg-slate-900 px-3 py-2 text-xs text-slate-100">{value}</code>
        <Button variant="secondary" onClick={() => copy(value)} aria-label={`${t("common.copy")}: ${label}`}>
          <Copy className="size-4" /> {copied !== null ? t("common.copied") : ""}
        </Button>
      </div>
    </div>
  );
}

function Channels({ agent, onSaved }: { agent: Agent; onSaved: (a: Agent) => void }) {
  const { me } = useAuth();
  const { t } = useI18n();
  const base = publicBase(me);
  const [greeting, setGreeting] = useState(agent.greeting);
  const [site, setSite] = useState<{ slug: string; enabled: boolean; customDomain: string } | null>(null);
  const [phone, setPhone] = useState<{ number: string } | null>(null);
  useEffect(() => {
    api<{ slug: string; enabled: boolean; customDomain: string }>("/api/site").then(setSite).catch(() => {});
    api<{ number: string }>("/api/phone").then(setPhone).catch(() => {});
  }, []);
  const save = async (patch: Partial<Agent>) => onSaved(await api<Agent>(`/api/agents/${agent.id}`, { method: "PUT", body: { ...agent, ...patch } }));
  const business = me?.workspace?.name ?? "";
  const waNumber = me?.workspace?.whatsapp_from ?? "";
  const siteUrl = site?.enabled ? (site.customDomain ? `https://${site.customDomain}` : `${base}/p/${site.slug}`) : "";
  const snippet = `<script src="${base}/widget.js" data-agent="${agent.public_token}" async></script>`;
  const emailHook = `${base}/hooks/email/${agent.public_token}?key=${(agent as { email_key?: string }).email_key ?? ""}`;
  // The owner never copies a technical string: the system writes the e-mail to whoever runs their site.
  const mailTech = (body: string) =>
    `mailto:?subject=${encodeURIComponent(t("agent.tech.mailSubject", { business }))}&body=${encodeURIComponent(body)}`;
  const ok = "flex items-center gap-1.5 text-sm font-medium text-emerald-700";
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6">
      <Card className="space-y-4 p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">{t("agent.ch.site.title")}</h2>
            <p className="text-sm text-slate-500">{t("agent.widget.text")}</p>
          </div>
          <Button variant={agent.widget_enabled ? "secondary" : "primary"} onClick={() => save({ widget_enabled: !agent.widget_enabled })}>
            {agent.widget_enabled ? t("common.disable") : t("common.enable")}
          </Button>
        </div>
        {agent.widget_enabled && (
          <>
            {siteUrl ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className={ok}><Check className="size-4" /> {t("agent.ch.site.on")}</span>
                <a href={siteUrl} target="_blank" rel="noreferrer"><Button variant="secondary">{t("agent.ch.site.view")}</Button></a>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm text-slate-600">{t("agent.ch.site.noSite")}</span>
                <Link href="/business"><Button variant="secondary">{t("agent.ch.site.make")}</Button></Link>
              </div>
            )}
            <div className="flex gap-2">
              <Input value={greeting} onChange={(e) => setGreeting(e.target.value)} placeholder={t("agent.widget.greeting")} />
              <Button variant="secondary" onClick={() => save({ greeting })}>{t("common.save")}</Button>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <a href={`/w/${agent.public_token}`} target="_blank" rel="noreferrer" className="text-brand-600 underline">{t("agent.ch.site.try")}</a>
              <a href={mailTech(t("agent.tech.mailSite", { snippet }))} className="text-brand-600 underline">{t("agent.ch.site.other")}</a>
            </div>
          </>
        )}
      </Card>
      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t("agent.ch.wa.title")}</h2>
        {waNumber ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className={ok}><Check className="size-4" /> {t("agent.ch.wa.on", { number: waNumber })}</span>
            <a href={`https://wa.me/${waNumber.replace(/\D/g, "")}`} target="_blank" rel="noreferrer"><Button variant="secondary">{t("agent.ch.wa.try")}</Button></a>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-600">{t("agent.ch.wa.off")}</p>
            <Link href="/settings#own-number"><Button variant="secondary">{t("agent.ch.wa.get")}</Button></Link>
          </div>
        )}
      </Card>
      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t("agent.phone.title")}</h2>
        {phone?.number ? (
          <span className={ok}><Check className="size-4" /> {t("agent.ch.phone.on", { number: phone.number })}</span>
        ) : (
          <p className="text-sm text-slate-600">{t("agent.ch.phone.off")}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={async () => {
              try {
                const r = await api<{ url: string }>("/api/voice/realtime/prepare", { body: {} });
                window.open(safeLink(r.url) || "about:blank", "_blank", "noopener");
              } catch (e) {
                notify((e as Error).message);
              }
            }}
          >
            {t("agent.phone.try")}
          </Button>
          {!phone?.number && <Link href="/settings"><Button variant="secondary">{t("agent.ch.phone.get")}</Button></Link>}
        </div>
      </Card>
      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t("agent.email.title")}</h2>
        <p className="text-sm text-slate-600">{t("agent.ch.email.text")}</p>
        <a href={mailTech(t("agent.tech.mailEmail", { url: emailHook }))}><Button variant="secondary">{t("agent.ch.sendTech")}</Button></a>
      </Card>
      {/* Platform admins only: business owners never see addresses, code or keys. */}
      {me?.user?.isAdmin && (
      <details className="rounded-2xl border border-slate-200 bg-white p-5">
        <summary className="cursor-pointer text-sm font-medium text-slate-600">{t("agent.tech.title")}</summary>
        <div className="mt-4 space-y-4">
          <p className="text-sm text-slate-500">{t("agent.tech.text")}</p>
          <CopyBox label={t("agent.tech.widget")} value={snippet} />
          <CopyBox label={t("agent.tech.whatsapp")} value={`${base}/hooks/whatsapp/${agent.public_token}`} />
          <CopyBox label={t("agent.tech.voice")} value={`${base}/hooks/voice/${agent.public_token}`} />
          <CopyBox label={t("agent.tech.email")} value={emailHook} />
          <p className="text-xs text-slate-400">{t("agent.secretNote")}</p>
        </div>
      </details>
      )}
    </div>
  );
}

function Routines({ agent }: { agent: Agent }) {
  const { t } = useI18n();
  const [list, setList] = useState<Routine[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", prompt: "", every_minutes: 1440 });
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Routine[]>("/api/routines").then((all) => setList(all.filter((r) => r.agent_id === agent.id)));
  useEffect(() => {
    load();
  }, [agent.id]);
  const every = (m: number) =>
    m === 60 ? t("agent.routines.everyHour")
    : m === 1440 ? t("agent.routines.everyDay")
    : m === 10080 ? t("agent.routines.everyWeek")
    : m % 1440 === 0 ? t("agent.routines.everyNDays", { n: m / 1440 })
    : m % 60 === 0 ? t("agent.routines.everyNHours", { n: m / 60 })
    : t("agent.routines.everyNMinutes", { n: m });
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <div className="flex items-center justify-between">
        <p className="text-slate-500">{t("agent.routines.intro")}</p>
        <Button onClick={() => setOpen(true)}><Clock className="size-4" /> {t("agent.routines.new")}</Button>
      </div>
      {list.map((r) => <RoutineCard key={r.id} r={r} every={every(r.every_minutes)} onChange={load} />)}
      <Modal open={open} onClose={() => setOpen(false)} title={t("agent.routines.new")}>
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api("/api/routines", { body: { ...form, agent_id: agent.id } });
            setOpen(false);
            setForm({ name: "", prompt: "", every_minutes: 1440 });
            load();
          } catch (err) { setError((err as Error).message); }
        }}>
          <div><Label>{t("common.name")}</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t("agent.routines.namePlaceholder")} required /></div>
          <div><Label>{t("agent.routines.what")}</Label><Textarea rows={4} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} placeholder={t("agent.routines.whatPlaceholder")} required /></div>
          <div>
            <Label>{t("agent.routines.frequency")}</Label>
            <Select value={form.every_minutes} onChange={(e) => setForm({ ...form, every_minutes: Number(e.target.value) })}>
              <option value={60}>{t("agent.routines.everyHour")}</option>
              <option value={360}>{t("agent.routines.every6h")}</option>
              <option value={1440}>{t("agent.routines.everyDay")}</option>
              <option value={10080}>{t("agent.routines.everyWeek")}</option>
            </Select>
          </div>
          <ErrorText error={error} />
          <Button type="submit">{t("common.create")}</Button>
        </form>
      </Modal>
    </div>
  );
}

/** One fixed task. "Run now" does it without waiting for its time; what came of it stands in it, also for whoever was on another page meanwhile. */
function RoutineCard({ r, every, onChange }: { r: Routine; every: string; onChange: () => void }) {
  const { t } = useI18n();
  const [result, setResult] = useState("");
  const { busy, error, start } = useWork<{ result: string }>(`/api/routines/${r.id}/run`, (x) => (setResult(x.result), onChange()), { late: true });
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <div className="font-semibold">{r.name} <span className="text-sm font-normal text-slate-500">· {every}</span></div>
          <p className="mt-1 text-sm text-slate-600">{r.prompt}</p>
          <p className="mt-1 text-xs text-slate-500">{t("agent.routines.next", { date: fmtDate(r.next_run_at) })}{r.last_run_at ? t("agent.routines.last", { date: fmtDate(r.last_run_at) }) : ""}</p>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" loading={busy} title={t("agent.routines.runNow")} aria-label={t("agent.routines.runNow")} onClick={() => (setResult(""), start())}>{!busy && <Play className="size-4" aria-hidden />}</Button>
          <Button variant="ghost" onClick={async () => { await api(`/api/routines/${r.id}`, { method: "PATCH", body: { enabled: !r.enabled } }); onChange(); }}>
            {r.enabled ? t("agent.routines.pause") : t("common.enable")}
          </Button>
          <Button variant="ghost" aria-label={t("common.delete")} onClick={async () => { if (await confirmDialog(t("common.confirmDelete"), { danger: true })) { await api(`/api/routines/${r.id}`, { method: "DELETE" }); onChange(); } }}><Trash2 className="size-4" aria-hidden /></Button>
        </div>
      </div>
      <Meanwhile on={busy} className="mt-2" />
      <ErrorText error={error} />
      {result && <div className="mt-3 whitespace-pre-wrap border-t border-slate-100 pt-3 text-sm"><p className="mb-1 font-semibold">{t("agent.routines.result")}</p>{result}</div>}
    </Card>
  );
}

function Conversations({ agent }: { agent: Agent }) {
  const { t } = useI18n();
  const [list, setList] = useState<Conv[]>([]);
  const [open, setOpen] = useState<{ id: string; messages: ChatMessage[] } | null>(null);
  useEffect(() => {
    api<Conv[]>(`/api/agents/${agent.id}/conversations`).then(setList);
  }, [agent.id]);
  return (
    <div className="mx-auto max-w-5xl p-6">
      {list.length === 0 ? <p className="text-center text-slate-400">{t("agent.conversations.empty")}</p> : (
        <Card className="divide-y divide-slate-100">
          {list.map((c) => (
            <button key={c.id} className="flex w-full items-center gap-3 px-4 py-3 text-start text-sm hover:bg-slate-50" onClick={async () => setOpen({ id: c.id, messages: (await api(`/api/conversations/${c.id}`)).messages })}>
              <Badge>{channelLabel(c.channel)}</Badge>
              <span className="flex-1 truncate">{c.title || t("common.conversation")}</span>
              {c.external_id && <span dir="ltr" className="text-xs text-slate-400">{c.external_id.slice(0, 24)}</span>}
              <span className="text-xs text-slate-400">{fmtDate(c.updated_at)}</span>
            </button>
          ))}
        </Card>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title={t("common.conversation")} wide>
        <div className="h-[60vh]">{open && <Chat endpoint={`/api/agents/${agent.id}/chat`} initial={open.messages} conversationId={open.id} />}</div>
      </Modal>
    </div>
  );
}

/** The exact instructions the agent receives, so the owner can check what it knows. */
function PromptPreview({ agentId }: { agentId: string }) {
  const { t } = useI18n();
  const [prompt, setPrompt] = useState<string | null>(null);
  return (
    <Card className="p-5">
      <details onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && !prompt && api<{ prompt: string }>(`/api/agents/${agentId}/prompt`).then((r) => setPrompt(r.prompt))}>
        <summary className="cursor-pointer font-semibold">{t("agent.prompt.title")}</summary>
        <p className="mt-1 text-sm text-slate-500">{t("agent.prompt.hint")}</p>
        {prompt && <pre dir="auto" className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{prompt}</pre>}
      </details>
    </Card>
  );
}
