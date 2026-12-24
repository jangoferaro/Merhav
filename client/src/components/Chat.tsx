import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUp, Camera, Loader2, Mic, Square, Wrench, X } from "lucide-react";
import { api, stream, type StreamEvent } from "../lib/api";
import { cn } from "./ui";
import { notify } from "../lib/dialogs";
import { hasKey } from "@shared/i18n";
import { t, useI18n } from "../lib/i18n";

export type ChatMessage = { role: "user" | "assistant"; text: string; tools: string[] };
const NO_MESSAGES: ChatMessage[] = [];

/** What the agent is doing, from a tool name ("Specialist › tool" for delegated work). */
export const toolLabel = (name: string) => {
  const [who, tool] = name.includes(" › ") ? name.split(" › ") : ["", name];
  const key = `toolUse.${tool}`;
  return (who ? `${who}: ` : "") + (hasKey(key) ? t(key) : tool);
};

// A picture from another site would load by itself and could carry data out in its address (text
// steered by an e-mail or a customer): only our own pictures show; any other stays a plain link.
const ownImage = (src: string) => {
  try {
    return new URL(src, location.href).origin === location.origin;
  } catch {
    return false;
  }
};

export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-chat break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: (p) => <a {...p} target="_blank" rel="noreferrer" />,
          img: ({ src, alt }) => {
            const s = typeof src === "string" ? src : "";
            return ownImage(s) ? <img src={s} alt={alt ?? ""} loading="lazy" /> : <a href={s} target="_blank" rel="noreferrer">{alt || s}</a>;
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

export function Chat({
  endpoint,
  initial = NO_MESSAGES,
  conversationId,
  onConversation,
  onTurnEnd,
  extraBody = {},
  placeholder,
  suggestions = [],
  emptyState,
  accent,
  showTools = true,
  onEvent,
  onTurnStart,
  allowPhoto = false,
  allowVoice = false,
}: {
  endpoint: string;
  initial?: ChatMessage[];
  conversationId?: string;
  onConversation?: (id: string) => void;
  /** Called after every turn (the reply finished or failed). */
  onTurnEnd?: () => void;
  extraBody?: Record<string, unknown>;
  placeholder?: string;
  suggestions?: string[];
  emptyState?: React.ReactNode;
  accent?: string;
  showTools?: boolean;
  /** Every streamed event, for views that show the work as it happens. */
  onEvent?: (e: StreamEvent) => void;
  onTurnStart?: (message: string) => void;
  /** Customers can attach a photo (resized in the browser, sent with the message). */
  allowPhoto?: boolean;
  /** Speak instead of typing: the recording is transcribed into the input box (signed-in users). */
  allowVoice?: boolean;
}) {
  const { t: tr } = useI18n();
  const [messages, setMessages] = useState<ChatMessage[]>(initial);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ base64: string; preview: string } | null>(null);
  const [recording, setRecording] = useState<MediaRecorder | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  // A long answer (a page read on the web, work handed on to a colleague): after a while of silence it says so.
  const [slow, setSlow] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const convRef = useRef(conversationId);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages(initial);
  }, [initial]);
  useEffect(() => {
    convRef.current = conversationId;
  }, [conversationId]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, activity]);

  const heard = messages.at(-1)?.text.length ?? 0;
  useEffect(() => {
    setSlow(false);
    if (!busy) return;
    const id = setTimeout(() => setSlow(true), 20_000);
    return () => clearTimeout(id);
  }, [busy, activity, heard]);

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      setPhoto(await resizePhoto(file));
    } catch {
      notify(tr("siteEditor.badPhoto", { name: file.name }));
    }
  };
  const toggleRecording = async () => {
    if (recording) {
      recording.stop();
      return;
    }
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(media);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = async () => {
        media.getTracks().forEach((t) => t.stop());
        setRecording(null);
        setTranscribing(true);
        try {
          const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
          const base64 = await blobToBase64(blob);
          const r = await api<{ text: string }>("/api/transcribe", { body: { base64, mime: blob.type } });
          setInput((cur) => (cur ? `${cur} ${r.text}` : r.text));
        } catch (err) {
          setMessages((m) => [...m, { role: "assistant", text: `⚠️ ${(err as Error).message}`, tools: [] }]);
        } finally {
          setTranscribing(false);
        }
      };
      rec.start();
      setRecording(rec);
    } catch {
      notify(tr("chat.noMic"));
    }
  };

  const send = async (text: string) => {
    const msg = text.trim() || (photo ? "📷" : "");
    if (!msg || busy) return;
    const image = photo ? { base64: photo.base64 } : undefined;
    setPhoto(null);
    setInput("");
    setBusy(true);
    onTurnStart?.(msg);
    setMessages((m) => [...m, { role: "user", text: msg, tools: [] }, { role: "assistant", text: "", tools: [] }]);
    const patchLast = (fn: (m: ChatMessage) => ChatMessage) =>
      setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1])]);
    try {
      await stream(endpoint, { message: msg, conversationId: convRef.current, ...extraBody, ...(image ? { image } : {}) }, (e: StreamEvent) => {
        onEvent?.(e);
        if (e.type === "conversation") {
          convRef.current = e.id;
          onConversation?.(e.id);
        } else if (e.type === "text") {
          setActivity(null);
          patchLast((m) => ({ ...m, text: m.text + e.delta }));
        } else if (e.type === "tool") {
          setActivity(toolLabel(e.name));
          patchLast((m) => ({ ...m, tools: [...m.tools, e.name] }));
        } else if (e.type === "error") {
          patchLast((m) => ({ ...m, text: (m.text ? m.text + "\n\n" : "") + `⚠️ ${e.error}` }));
        }
      });
    } catch (err) {
      patchLast((m) => ({ ...m, text: `⚠️ ${(err as Error).message}` }));
    } finally {
      setBusy(false);
      setActivity(null);
      onTurnEnd?.();
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.length === 0 && (
          <div className="flex min-h-full flex-col items-center justify-center gap-4 text-center">
            {emptyState}
            {suggestions.length > 0 && (
              <div className="flex max-w-xl flex-wrap justify-center gap-2">
                {suggestions.map((s) => (
                  <button key={s} onClick={() => send(s)} className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 hover:border-brand-500 hover:text-brand-700">
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={cn("flex", m.role === "user" ? "justify-start ltr:justify-end" : "justify-end ltr:justify-start")}>
            <div
              className={cn(
                "max-w-[85%] rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed",
                m.role === "user" ? "bg-brand-600 text-white" : "border border-slate-200 bg-white text-slate-800"
              )}
              style={m.role === "user" && accent ? { background: accent } : undefined}
            >
              {showTools && m.tools.length > 0 && (
                <div className="mb-1.5 flex flex-wrap gap-1">
                  {[...new Set(m.tools)].map((t) => (
                    <span key={t} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">
                      <Wrench className="size-3" /> {toolLabel(t)}
                    </span>
                  ))}
                </div>
              )}
              {m.role === "user" ? <div className="whitespace-pre-wrap">{m.text}</div> : m.text ? <Markdown text={m.text} /> : busy && i === messages.length - 1 ? (
                <span className="inline-flex items-center gap-2 text-slate-400">
                  <Loader2 className="size-4 animate-spin" /> {activity ?? tr("common.thinking")}
                </span>
              ) : null}
            </div>
          </div>
        ))}
        {slow && <p role="status" className="flex justify-end text-xs text-slate-500 ltr:justify-start">{tr("chat.slow")}</p>}
        {busy && activity && messages[messages.length - 1]?.text && (
          <div className="flex justify-end text-xs text-slate-400 ltr:justify-start">
            <Loader2 className="me-1 size-3 animate-spin" /> {activity}
          </div>
        )}
        <div ref={endRef} />
      </div>
      <form
        className="border-t border-slate-200 bg-white p-3"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        {photo && (
          <div className="mb-2 flex items-center gap-2">
            <img src={photo.preview} alt="" className="size-14 rounded-lg object-cover" />
            <button type="button" onClick={() => setPhoto(null)} className="rounded-full p-1 text-slate-500 hover:bg-slate-100" aria-label={tr("common.delete")}><X className="size-4" /></button>
          </div>
        )}
        <div className="flex items-end gap-2 rounded-xl border border-slate-200 bg-white p-1.5 focus-within:border-brand-500">
          {allowPhoto && (
            <>
              <button type="button" onClick={() => fileRef.current?.click()} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label={tr("chat.attachPhoto")}><Camera className="size-4" /></button>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { pickPhoto(e.target.files?.[0]); e.target.value = ""; }} />
            </>
          )}
          {allowVoice && typeof MediaRecorder !== "undefined" && (
            <button
              type="button"
              onClick={toggleRecording}
              disabled={transcribing}
              className={cn("rounded-lg p-2 hover:bg-slate-100", recording ? "animate-pulse text-red-600" : "text-slate-500")}
              aria-label={recording ? tr("chat.stopRecording") : tr("chat.record")}
              title={transcribing ? tr("chat.transcribing") : undefined}
            >
              {transcribing ? <Loader2 className="size-4 animate-spin" /> : recording ? <Square className="size-4" /> : <Mic className="size-4" />}
            </button>
          )}
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            placeholder={placeholder ?? tr("common.writeMessage")}
            className="max-h-40 min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none"
          />
          <button
            type="submit"
            disabled={busy || (!input.trim() && !photo)}
            className="rounded-lg bg-brand-600 p-2 text-white disabled:opacity-40"
            style={accent ? { background: accent } : undefined}
            aria-label={tr("common.send")}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
          </button>
        </div>
      </form>
    </div>
  );
}

/** A photo scaled down to at most 1280 px and re-encoded as JPEG, so it travels small. */
async function resizePhoto(file: File): Promise<{ base64: string; preview: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const preview = canvas.toDataURL("image/jpeg", 0.82);
    return { base64: preview.split(",")[1], preview };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}
