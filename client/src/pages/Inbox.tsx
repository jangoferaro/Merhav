import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Globe, Headset, Mail, MessageCircle, ArrowUp, Phone } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { confirmDialog } from "../lib/dialogs";
import { useI18n } from "../lib/i18n";
import { Markdown } from "../components/Chat";
import { Badge, Button, Card, ErrorText, PageHeader, Spinner, cn } from "../components/ui";

type Mode = "ai" | "human" | "closed";
type Item = { id: string; channel: string; external_id: string; title: string; mode: Mode; agent_name: string | null; updated_at: number; preview: string; waiting: boolean };
type Detail = {
  id: string;
  channel: string;
  external_id: string;
  title: string;
  mode: Mode;
  handoff_summary: string;
  thread: { from: "customer" | "ai" | "team"; text: string; at: number }[];
};

const CHANNEL_ICON: Record<string, typeof Globe> = { widget: Globe, whatsapp: MessageCircle, email: Mail, phone: Phone };

export default function Inbox({ id }: { id?: string }) {
  const { t, date } = useI18n();
  const [, nav] = useLocation();
  const [filter, setFilter] = useState<"human" | "all">("human");
  const [items, setItems] = useState<Item[] | null>(null);
  const load = () => api<Item[]>(`/api/inbox?filter=${filter}`).then(setItems);
  useEffect(() => {
    load();
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [filter]);

  return (
    <div className="flex h-full flex-col">
      <div className="px-6 pt-6">
        <PageHeader
          title={t("inbox.title")}
          subtitle={t("inbox.subtitle")}
          actions={
            <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm" role="group">
              {(["human", "all"] as const).map((f) => (
                <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)} className={cn("rounded-md px-3 py-1", filter === f && "bg-slate-100 font-medium")}>
                  {f === "human" ? t("inbox.filterTeam") : t("inbox.filterAll")}
                </button>
              ))}
            </div>
          }
        />
      </div>
      <div className="flex min-h-0 flex-1 gap-4 px-6 pb-6">
        {/* On a phone: the list, or one conversation (never both squeezed side by side). */}
        <Card className={cn("w-full shrink-0 overflow-y-auto md:max-w-sm", id && "hidden md:block")}>
          {!items ? (
            <Spinner />
          ) : items.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-500">{filter === "human" ? t("inbox.empty") : t("inbox.emptyAll")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {items.map((c) => {
                const Icon = CHANNEL_ICON[c.channel] ?? Globe;
                return (
                  <li key={c.id}>
                    <Link href={`/inbox/${c.id}`} className={cn("block px-4 py-3 hover:bg-slate-50", c.id === id && "bg-brand-50")}>
                      <div className="flex items-center gap-2 text-sm">
                        <Icon className="size-4 shrink-0 text-slate-400" aria-hidden />
                        <span className="flex-1 truncate font-medium">{c.title || c.external_id}</span>
                        {c.waiting && <span className="size-2 rounded-full bg-amber-500" title={t("inbox.waiting")} />}
                      </div>
                      <div className="mt-1 truncate text-xs text-slate-500">{c.preview}</div>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                        <Badge color={c.mode === "human" ? "amber" : c.mode === "closed" ? "slate" : "brand"}>{t(`inbox.mode.${c.mode}` as MessageKey)}</Badge>
                        {date(c.updated_at)}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <div className={cn("min-w-0 flex-1", !id && "hidden md:block")}>
          {id ? <Conversation key={id} id={id} onChanged={load} onGone={() => nav("/inbox")} /> : (
            <Card className="flex h-full items-center justify-center p-6 text-slate-400">
              <div className="text-center"><Headset className="mx-auto mb-2 size-8" aria-hidden />{t("inbox.select")}</div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function Conversation({ id, onChanged, onGone }: { id: string; onChanged: () => void; onGone: () => void }) {
  const { t, date } = useI18n();
  const [c, setC] = useState<Detail | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const load = () => api<Detail>(`/api/inbox/${id}`).then(setC).catch(onGone);
  useEffect(() => {
    load();
    const timer = setInterval(load, 8000);
    return () => clearInterval(timer);
  }, [id]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [c?.thread.length]);
  if (!c) return <Spinner />;

  const setMode = async (mode: Mode) => {
    await api(`/api/inbox/${id}/mode`, { body: { mode } });
    await load();
    onChanged();
  };
  const send = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ delivered: "sent" | "queued" | "stored" }>(`/api/inbox/${id}/reply`, { body: { text } });
      setText("");
      setNote(t(`inbox.delivered.${r.delivered}` as MessageKey));
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{c.title || c.external_id}</div>
          <div dir="ltr" className="truncate text-start text-xs text-slate-400">{c.external_id}</div>
        </div>
        <Badge color={c.mode === "human" ? "amber" : c.mode === "closed" ? "slate" : "brand"}>{t(`inbox.mode.${c.mode}` as MessageKey)}</Badge>
        {c.mode !== "human" && <Button variant="secondary" onClick={() => setMode("human")}>{t("inbox.takeOver")}</Button>}
        {c.mode !== "ai" && <Button variant="secondary" onClick={() => setMode("ai")}>{t("inbox.backToAi")}</Button>}
        {c.mode !== "closed" && <Button variant="ghost" onClick={() => setMode("closed")}>{t("inbox.close")}</Button>}
        <Button
          variant="ghost"
          className="text-red-600"
          onClick={async () => {
            if (!(await confirmDialog(t("inbox.forgetConfirm"), { danger: true, confirmLabel: t("inbox.forget") }))) return;
            try {
              await api(`/api/inbox/${id}/forget`, { body: {} });
              onChanged();
              onGone();
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          {t("inbox.forget")}
        </Button>
      </div>
      {c.mode === "human" && c.handoff_summary && (
        <div className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-sm text-amber-900">
          <span className="font-medium">{t("inbox.summary")}: </span>
          <span className="whitespace-pre-wrap">{c.handoff_summary}</span>
        </div>
      )}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {c.thread.map((m, i) => (
          <div key={i} className={cn("flex", m.from === "customer" ? "justify-start" : "justify-end")}>
            <div
              className={cn(
                "max-w-[80%] rounded-2xl px-4 py-2 text-[15px]",
                m.from === "customer" && "border border-slate-200 bg-white",
                m.from === "ai" && "bg-brand-50 text-slate-800",
                m.from === "team" && "bg-emerald-600 text-white"
              )}
            >
              <div className={cn("mb-0.5 text-[11px]", m.from === "team" ? "text-emerald-100" : "text-slate-400")}>
                {t(`inbox.from.${m.from}` as MessageKey)} · {date(m.at)}
              </div>
              {m.from === "ai" ? <Markdown text={m.text} /> : <div className="whitespace-pre-wrap">{m.text}</div>}
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="border-t border-slate-100 p-3">
        {note && <p className="mb-2 text-xs text-emerald-700">{note}</p>}
        <ErrorText error={error} />
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            placeholder={t("inbox.replyPlaceholder")}
            className="flex-1 resize-none rounded-lg border border-slate-200 px-3 py-2 text-[15px] outline-none focus:border-brand-500"
          />
          <Button type="submit" loading={busy} disabled={!text.trim()} aria-label={t("inbox.send")}>
            <ArrowUp className="size-4" /> {t("inbox.send")}
          </Button>
        </form>
      </div>
    </Card>
  );
}
