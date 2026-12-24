import { useEffect, useRef, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Brain as BrainIcon, FileText, Plus, Trash2, Upload, MessageSquarePlus } from "lucide-react";
import { api, fileToBase64, fmtDate, sendEach } from "../lib/api";
import { useGoingUp } from "../lib/now";
import { Meanwhile } from "../components/AtWork";
import { Chat, type ChatMessage } from "../components/Chat";
import { Button, Card, ErrorText, Input, Label, Modal, Spinner, Textarea, cn } from "../components/ui";
import { useI18n } from "../lib/i18n";
import { useTalk } from "../lib/talk";

type Doc = { id: string; title: string; source: string; created_at: number; size: number; chunks: number };
type Conv = { id: string; title: string; updated_at: number };

export default function Brain() {
  const { t } = useI18n();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [convs, setConvs] = useState<Conv[]>([]);
  const talk = useTalk("/api/brain/talk");
  /** An older talk, opened from the list; without one the last talk stands here. */
  const [opened, setOpened] = useState<{ id: string; messages: ChatMessage[] } | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => {
    api<Doc[]>("/api/brain/docs").then(setDocs);
    api<Conv[]>("/api/brain/conversations").then(setConvs);
  };
  useEffect(load, []);
  const uploading = useGoingUp("/api/brain/upload", load);

  const openConv = async (id?: string) => {
    if (id) return setOpened({ id, messages: (await api<{ messages: ChatMessage[] }>(`/api/brain/conversations/${id}`)).messages });
    setOpened(null);
    talk.fresh();
  };

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = Array.from(files), big = list.find((f) => f.size > 20 * 1024 * 1024);
    if (fileRef.current) fileRef.current.value = "";
    if (big) return setError(t("brain.tooBig", { name: big.name }));
    setError(null);
    await sendEach(list, "/api/brain/upload", async (f) => api("/api/brain/upload", { body: { filename: f.name, base64: await fileToBase64(f) } })).catch((e: Error) => setError(e.message));
  };

  return (
    <div className="flex h-full flex-col lg:flex-row">
      <div className="flex min-h-[60vh] min-w-0 flex-1 flex-col lg:min-h-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3">
          <div className="min-w-0 flex-1 basis-44">
            <h1 className="text-lg font-bold">{t("brain.title")}</h1>
            <p className="text-sm text-slate-500">{t("brain.subtitle")}</p>
          </div>
          <Button variant="secondary" className="shrink-0 whitespace-nowrap" onClick={() => openConv(undefined)}>
            <MessageSquarePlus className="size-4" /> {t("common.newConversation")}
          </Button>
        </div>
        <div className="min-h-0 flex-1">
          {!opened && talk.loading ? <Spinner /> : <Chat
            key={opened?.id ?? `last${talk.round}`}
            {...(opened ? { initial: opened.messages, conversationId: opened.id } : { ...talk.chat, onTurnStart: talk.started, onTurnEnd: talk.ended })}
            endpoint="/api/brain/ask"
            onConversation={() => api<Conv[]>("/api/brain/conversations").then(setConvs)}
            placeholder={t("brain.placeholder")}
            suggestions={[t("brain.s1"), t("brain.s2"), t("brain.s3"), t("brain.s4")]}
            emptyState={
              <div className="text-slate-500">
                <BrainIcon className="mx-auto mb-2 size-10 text-brand-500" />
                {t("brain.empty")}
              </div>
            }
          />}
        </div>
      </div>
      <aside className="w-full shrink-0 space-y-5 overflow-y-auto border-s border-slate-200 bg-white p-4 lg:w-80">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-semibold">{t("brain.docs", { n: docs.length })}</h2>
            <div className="flex gap-1">
              <Button variant="ghost" className="px-2" onClick={() => setAdding(true)} title={t("brain.addText")}><Plus className="size-4" /></Button>
              <Button variant="ghost" className="px-2" loading={!!uploading} onClick={() => fileRef.current?.click()} title={t("brain.uploadFile")}><Upload className="size-4" /></Button>
              <input ref={fileRef} type="file" multiple hidden accept=".pdf,.txt,.md,.csv,.json,.html,.htm" onChange={(e) => upload(e.target.files)} />
            </div>
          </div>
          <ErrorText error={error} />
          <Meanwhile on={!!uploading} file className="mb-2" />
          {docs.length === 0 ? (
            <button onClick={() => fileRef.current?.click()} className="w-full rounded-xl border-2 border-dashed border-slate-200 p-5 text-sm text-slate-500 hover:border-brand-500">
              {t("brain.uploadHint")}
            </button>
          ) : (
            <ul className="space-y-1">
              {docs.map((d) => (
                <li key={d.id} className="group flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                  <FileText className="size-4 shrink-0 text-slate-400" />
                  <span className="flex-1 truncate" title={d.title}>{d.title}</span>
                  <button
                    className="text-slate-400 opacity-0 hover:text-red-600 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100"
                    onClick={async () => {
                      if (!(await confirmDialog(t("common.confirmDeleteNamed", { name: d.title }), { danger: true }))) return;
                      await api(`/api/brain/docs/${d.id}`, { method: "DELETE" });
                      load();
                    }}
                    aria-label={t("common.delete")}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {convs.length > 0 && (
          <div>
            <h2 className="mb-2 font-semibold">{t("brain.previous")}</h2>
            <ul className="space-y-0.5">
              {convs.map((c) => (
                <li key={c.id}>
                  <button onClick={() => openConv(c.id)} className={cn("w-full truncate rounded-lg px-2 py-1.5 text-start text-sm hover:bg-slate-50", c.id === (opened?.id ?? talk.id) && "bg-brand-50 text-brand-700")}>
                    {c.title || t("common.conversation")} <span className="text-xs text-slate-400">· {fmtDate(c.updated_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>
      <AddTextModal open={adding} onClose={() => setAdding(false)} onSaved={load} />
    </div>
  );
}

function AddTextModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal open={open} onClose={onClose} title={t("brain.add.title")} wide>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api("/api/brain/docs", { body: { title, content } });
            setTitle("");
            setContent("");
            onSaved();
            onClose();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div><Label>{t("brain.add.titleLabel")}</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("brain.add.titlePlaceholder")} required /></div>
        <div><Label>{t("brain.add.content")}</Label><Textarea rows={12} value={content} onChange={(e) => setContent(e.target.value)} required /></div>
        <ErrorText error={error} />
        <Button type="submit" loading={busy}>{t("common.save")}</Button>
      </form>
    </Modal>
  );
}
