import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUp, Loader2, Wrench } from "lucide-react";
import { stream, type StreamEvent } from "../lib/api";
import { cn } from "./ui";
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

export function Markdown({ text }: { text: string }) {
  return (
    <div className="prose-chat break-words">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: (p) => <a {...p} target="_blank" rel="noreferrer" /> }}>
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
}) {
  const { t: tr } = useI18n();
  const [messages, setMessages] = useState<ChatMessage[]>(initial);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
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

  const send = async (text: string) => {
    const msg = text.trim();
    if (!msg || busy) return;
    setInput("");
    setBusy(true);
    onTurnStart?.(msg);
    setMessages((m) => [...m, { role: "user", text: msg, tools: [] }, { role: "assistant", text: "", tools: [] }]);
    const patchLast = (fn: (m: ChatMessage) => ChatMessage) =>
      setMessages((all) => [...all.slice(0, -1), fn(all[all.length - 1])]);
    try {
      await stream(endpoint, { message: msg, conversationId: convRef.current, ...extraBody }, (e: StreamEvent) => {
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
          <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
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
        <div className="flex items-end gap-2 rounded-xl border border-slate-200 bg-white p-1.5 focus-within:border-brand-500">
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
            className="max-h-40 flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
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
