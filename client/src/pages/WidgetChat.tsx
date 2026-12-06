import { useEffect, useMemo, useState } from "react";
import { BRAND } from "@shared/brand";
import { api } from "../lib/api";
import { Chat, type ChatMessage } from "../components/Chat";
import { Spinner } from "../components/ui";

/** The page shown inside the website widget iframe (/w/:token). */
export default function WidgetChat({ token }: { token: string }) {
  const [info, setInfo] = useState<{ name: string; business: string; greeting: string } | null>(null);
  const [initial, setInitial] = useState<ChatMessage[] | null>(null);
  const [missing, setMissing] = useState(false);
  const visitor = useMemo(() => {
    const k = `visitor:${token}`;
    let v = localStorage.getItem(k);
    if (!v) {
      v = crypto.randomUUID();
      localStorage.setItem(k, v);
    }
    return v;
  }, [token]);
  useEffect(() => {
    api(`/api/public/agents/${token}`).then(setInfo).catch(() => setMissing(true));
    api<{ messages: ChatMessage[] }>(`/api/public/agents/${token}/history?visitor=${visitor}`).then((r) => setInitial(r.messages)).catch(() => setInitial([]));
  }, [token, visitor]);
  if (missing) return <div className="p-6 text-center text-slate-500">הצ'אט לא זמין</div>;
  if (!info || !initial) return <Spinner />;
  return (
    <div className="flex h-full flex-col bg-slate-50">
      <header className="bg-brand-600 px-4 py-3 text-white">
        <div className="font-semibold">{info.business}</div>
        <div className="text-xs opacity-80">{info.name}</div>
      </header>
      <div className="min-h-0 flex-1">
        <Chat
          endpoint={`/api/public/agents/${token}/chat`}
          extraBody={{ visitor }}
          initial={initial}
          showTools={false}
          placeholder="כתבו הודעה..."
          emptyState={info.greeting ? <div className="max-w-[85%] self-end rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-start">{info.greeting}</div> : null}
        />
      </div>
      <div className="pb-1 text-center text-[10px] text-slate-400">מופעל על ידי {BRAND.name}</div>
    </div>
  );
}
