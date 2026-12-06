import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowRight, Clock, Copy, MessageSquarePlus, Play, Trash2 } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { publicBase, useAuth } from "../lib/auth";
import { Chat, type ChatMessage } from "../components/Chat";
import { Badge, Button, Card, ErrorText, Input, Label, Modal, Select, Spinner, Textarea, cn } from "../components/ui";
import type { Agent } from "./Agents";

type Tool = { key: string; label: string; description: string };
type Conv = { id: string; channel: string; external_id: string; title: string; updated_at: number; messages: number };
type Routine = { id: string; agent_id: string; name: string; prompt: string; every_minutes: number; enabled: number; last_run_at: number | null; next_run_at: number };

const CHANNELS: Record<string, string> = { web: "בדיקה", widget: "אתר", whatsapp: "וואטסאפ", email: "מייל", routine: "שגרה" };

export default function AgentView({ id }: { id: string }) {
  const [agent, setAgent] = useState<Agent | null>(null);
  const [tab, setTab] = useState<"chat" | "settings" | "channels" | "routines" | "conversations">("chat");
  useEffect(() => {
    setAgent(null);
    api<Agent>(`/api/agents/${id}`).then(setAgent);
  }, [id]);
  if (!agent) return <Spinner />;
  const TABS = [
    ["chat", "שיחת בדיקה"],
    ["settings", "הגדרות"],
    ["channels", "ערוצים"],
    ["routines", "שגרות"],
    ["conversations", "שיחות"],
  ] as const;
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 bg-white px-6 pt-4">
        <div className="flex items-center gap-3">
          <Link href="/agents" className="text-slate-400 hover:text-slate-700"><ArrowRight className="size-5" /></Link>
          <h1 className="text-xl font-bold">{agent.name}</h1>
          {agent.role === "manager" ? <Badge color="brand">מנהל</Badge> : <Badge>מומחה</Badge>}
        </div>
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
  const [key, setKey] = useState(0);
  return (
    <div className="flex h-full flex-col">
      <div className="flex justify-end border-b border-slate-100 bg-white px-4 py-2">
        <Button variant="ghost" onClick={() => setKey((k) => k + 1)}><MessageSquarePlus className="size-4" /> שיחה חדשה</Button>
      </div>
      <div className="min-h-0 flex-1">
        <Chat key={key} endpoint={`/api/agents/${agent.id}/chat`} placeholder={`כתבו ל${agent.name}...`} emptyState={<p className="text-slate-500">{agent.greeting || "דברו עם הסוכן כדי לבדוק אותו לפני שמפרסמים."}</p>} />
      </div>
    </div>
  );
}

function Settings({ agent, onSaved }: { agent: Agent; onSaved: (a: Agent) => void }) {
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
          <div><Label>שם</Label><Input value={form.name} onChange={(e) => set("name", e.target.value)} /></div>
          <div>
            <Label>תפקיד בצוות</Label>
            <Select value={form.role} onChange={(e) => set("role", e.target.value as Agent["role"])}>
              <option value="manager">מנהל (מדבר עם אנשים ומעביר משימות)</option>
              <option value="specialist">מומחה (מקבל משימות ממנהל)</option>
            </Select>
          </div>
        </div>
        {form.role === "specialist" && (
          <div>
            <Label>המנהל שלו</Label>
            <Select value={form.parent_id ?? ""} onChange={(e) => set("parent_id", e.target.value || null)}>
              <option value="">ללא</option>
              {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </div>
        )}
        <div><Label hint="משפט אחד">תיאור התפקיד</Label><Input value={form.description} onChange={(e) => set("description", e.target.value)} /></div>
        <div><Label hint="איך לעבוד, טון, שלבים">הנחיות</Label><Textarea rows={8} value={form.instructions} onChange={(e) => set("instructions", e.target.value)} /></div>
        <div><Label hint="מה אסור / חובה תמיד">כללים</Label><Textarea rows={4} value={form.rules} onChange={(e) => set("rules", e.target.value)} /></div>
      </Card>
      <Card className="p-5">
        <h2 className="mb-3 font-semibold">כלים</h2>
        <div className="grid gap-2 md:grid-cols-2">
          {tools.map((t) => (
            <label key={t.key} className={cn("flex cursor-pointer gap-3 rounded-lg border p-3", form.tools.includes(t.key) ? "border-brand-500 bg-brand-50" : "border-slate-200")}>
              <input
                type="checkbox"
                className="mt-1 accent-brand-600"
                checked={form.tools.includes(t.key)}
                onChange={(e) => set("tools", e.target.checked ? [...form.tools, t.key] : form.tools.filter((x) => x !== t.key))}
              />
              <div>
                <div className="text-sm font-medium">{t.label}</div>
                <div className="text-xs text-slate-500">{t.description}</div>
              </div>
            </label>
          ))}
        </div>
      </Card>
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
              setMsg("נשמר");
              setTimeout(() => setMsg(null), 2000);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          שמירה
        </Button>
        {msg && <span className="text-sm text-emerald-600">{msg}</span>}
        <div className="flex-1" />
        <Button
          variant="danger"
          onClick={async () => {
            if (!confirm(`למחוק את ${agent.name}?`)) return;
            await api(`/api/agents/${agent.id}`, { method: "DELETE" });
            nav("/agents");
          }}
        >
          <Trash2 className="size-4" /> מחיקה
        </Button>
      </div>
    </div>
  );
}

function CopyBox({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <Label>{label}</Label>
      <div className="flex gap-2">
        <code dir="ltr" className="flex-1 overflow-x-auto whitespace-pre rounded-lg bg-slate-900 px-3 py-2 text-xs text-slate-100">{value}</code>
        <Button
          variant="secondary"
          onClick={() => {
            navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          <Copy className="size-4" /> {copied ? "הועתק" : ""}
        </Button>
      </div>
    </div>
  );
}

function Channels({ agent, onSaved }: { agent: Agent; onSaved: (a: Agent) => void }) {
  const { me } = useAuth();
  const base = publicBase(me);
  const [greeting, setGreeting] = useState(agent.greeting);
  const save = async (patch: Partial<Agent>) => onSaved(await api<Agent>(`/api/agents/${agent.id}`, { method: "PUT", body: { ...agent, ...patch } }));
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6">
      <Card className="space-y-4 p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold">וידג'ט צ'אט לאתר</h2>
            <p className="text-sm text-slate-500">בועת צ'אט באתר שלכם, שבה לקוחות מדברים עם הסוכן</p>
          </div>
          <Button variant={agent.widget_enabled ? "secondary" : "primary"} onClick={() => save({ widget_enabled: !agent.widget_enabled })}>
            {agent.widget_enabled ? "כיבוי" : "הפעלה"}
          </Button>
        </div>
        {agent.widget_enabled && (
          <>
            <div className="flex gap-2">
              <Input value={greeting} onChange={(e) => setGreeting(e.target.value)} placeholder="הודעת פתיחה, למשל: היי! איך אפשר לעזור?" />
              <Button variant="secondary" onClick={() => save({ greeting })}>שמירה</Button>
            </div>
            <CopyBox label="הדביקו לפני </body> באתר" value={`<script src="${base}/widget.js" data-agent="${agent.public_token}" async></script>`} />
            <a href={`/w/${agent.public_token}`} target="_blank" rel="noreferrer" className="text-sm text-brand-600 underline">תצוגה מקדימה</a>
          </>
        )}
      </Card>
      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">וואטסאפ (דרך Twilio)</h2>
        <p className="text-sm text-slate-500">ב-Twilio, בהגדרות המספר / WhatsApp Sender, תחת "A message comes in", הדביקו את הכתובת (HTTP POST):</p>
        <CopyBox label="Webhook" value={`${base}/hooks/whatsapp/${agent.public_token}`} />
      </Card>
      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">מענה למיילים</h2>
        <p className="text-sm text-slate-500">
          שלחו מיילים נכנסים (מ-Zapier, Make או inbound parse של ספק המייל) כ-POST בפורמט JSON עם השדות from, subject ו-text. הסוכן מנסח תשובה, וזו נכנסת לדואר היוצא לאישור.
        </p>
        <CopyBox label="Webhook" value={`${base}/hooks/email/${agent.public_token}`} />
      </Card>
      <p className="text-xs text-slate-400">הכתובות מכילות מזהה סודי של הסוכן. אל תפרסמו אותן מחוץ להגדרות הספקים.</p>
    </div>
  );
}

function Routines({ agent }: { agent: Agent }) {
  const [list, setList] = useState<Routine[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", prompt: "", every_minutes: 1440 });
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const load = () => api<Routine[]>("/api/routines").then((all) => setList(all.filter((r) => r.agent_id === agent.id)));
  useEffect(() => {
    load();
  }, [agent.id]);
  const every = (m: number) => (m % 1440 === 0 ? `כל ${m / 1440 === 1 ? "יום" : `${m / 1440} ימים`}` : m % 60 === 0 ? `כל ${m / 60} שעות` : `כל ${m} דקות`);
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6">
      <div className="flex items-center justify-between">
        <p className="text-slate-500">משימות שהסוכן מבצע לבד, לפי לוח זמנים</p>
        <Button onClick={() => setOpen(true)}><Clock className="size-4" /> שגרה חדשה</Button>
      </div>
      {list.map((r) => (
        <Card key={r.id} className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold">{r.name} <span className="text-sm font-normal text-slate-400">· {every(r.every_minutes)}</span></div>
              <p className="mt-1 text-sm text-slate-600">{r.prompt}</p>
              <p className="mt-1 text-xs text-slate-400">ריצה הבאה: {fmtDate(r.next_run_at)}{r.last_run_at ? ` · אחרונה: ${fmtDate(r.last_run_at)}` : ""}</p>
            </div>
            <div className="flex shrink-0 gap-1">
              <Button variant="ghost" loading={running === r.id} title="הרצה עכשיו" onClick={async () => {
                setRunning(r.id);
                try { setResult((await api<{ result: string }>(`/api/routines/${r.id}/run`, { body: {} })).result); } finally { setRunning(null); load(); }
              }}><Play className="size-4" /></Button>
              <Button variant="ghost" onClick={async () => { await api(`/api/routines/${r.id}`, { method: "PATCH", body: { enabled: !r.enabled } }); load(); }}>
                {r.enabled ? "השהיה" : "הפעלה"}
              </Button>
              <Button variant="ghost" onClick={async () => { if (confirm("למחוק?")) { await api(`/api/routines/${r.id}`, { method: "DELETE" }); load(); } }}><Trash2 className="size-4" /></Button>
            </div>
          </div>
        </Card>
      ))}
      {result && <Card className="whitespace-pre-wrap p-4 text-sm"><div className="mb-1 font-semibold">תוצאת הריצה:</div>{result}</Card>}
      <Modal open={open} onClose={() => setOpen(false)} title="שגרה חדשה">
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api("/api/routines", { body: { ...form, agent_id: agent.id } });
            setOpen(false);
            setForm({ name: "", prompt: "", every_minutes: 1440 });
            load();
          } catch (err) { setError((err as Error).message); }
        }}>
          <div><Label>שם</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="דוח לידים יומי" required /></div>
          <div><Label>מה לעשות</Label><Textarea rows={4} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })} placeholder="עבור על הלידים שלא טופלו יותר מיומיים, הכן לכל אחד הודעת מעקב בוואטסאפ, וסכם." required /></div>
          <div>
            <Label>תדירות</Label>
            <Select value={form.every_minutes} onChange={(e) => setForm({ ...form, every_minutes: Number(e.target.value) })}>
              <option value={60}>כל שעה</option>
              <option value={360}>כל 6 שעות</option>
              <option value={1440}>כל יום</option>
              <option value={10080}>כל שבוע</option>
            </Select>
          </div>
          <ErrorText error={error} />
          <Button type="submit">יצירה</Button>
        </form>
      </Modal>
    </div>
  );
}

function Conversations({ agent }: { agent: Agent }) {
  const [list, setList] = useState<Conv[]>([]);
  const [open, setOpen] = useState<{ id: string; messages: ChatMessage[] } | null>(null);
  useEffect(() => {
    api<Conv[]>(`/api/agents/${agent.id}/conversations`).then(setList);
  }, [agent.id]);
  return (
    <div className="mx-auto max-w-5xl p-6">
      {list.length === 0 ? <p className="text-center text-slate-400">אין שיחות עדיין</p> : (
        <Card className="divide-y divide-slate-100">
          {list.map((c) => (
            <button key={c.id} className="flex w-full items-center gap-3 px-4 py-3 text-start text-sm hover:bg-slate-50" onClick={async () => setOpen({ id: c.id, messages: (await api(`/api/conversations/${c.id}`)).messages })}>
              <Badge>{CHANNELS[c.channel] ?? c.channel}</Badge>
              <span className="flex-1 truncate">{c.title || "שיחה"}</span>
              {c.external_id && <span dir="ltr" className="text-xs text-slate-400">{c.external_id.slice(0, 24)}</span>}
              <span className="text-xs text-slate-400">{fmtDate(c.updated_at)}</span>
            </button>
          ))}
        </Card>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title="שיחה" wide>
        <div className="h-[60vh]">{open && <Chat endpoint={`/api/agents/${agent.id}/chat`} initial={open.messages} conversationId={open.id} />}</div>
      </Modal>
    </div>
  );
}
