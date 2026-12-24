import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { Chat, type ChatMessage } from "../components/Chat";
import { Spinner } from "../components/ui";
import { useI18n } from "../lib/i18n";
import { isLocale } from "@shared/locale";

/** The page shown inside the website widget iframe (/w/:token). */
export default function WidgetChat({ token }: { token: string }) {
  const { t, brand, setLocale } = useI18n();
  const [info, setInfo] = useState<{ name: string; business: string; greeting: string; locale?: string; ai_disclosure?: string; privacy_url?: string; branding?: boolean } | null>(null);
  const [initial, setInitial] = useState<ChatMessage[] | null>(null);
  const [mode, setMode] = useState<"ai" | "human" | "closed">("ai");
  const loadHistory = () =>
    api<{ messages: ChatMessage[]; mode?: "ai" | "human" | "closed" }>(`/api/public/agents/${token}/history?visitor=${visitor}`)
      .then((r) => {
        setMode(r.mode ?? "ai");
        // Only replace the thread when something new arrived (a reply from the team).
        setInitial((cur) => (cur && cur.length === r.messages.length ? cur : r.messages));
      })
      .catch(() => setInitial((cur) => cur ?? []));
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
    api<{ name: string; business: string; greeting: string; locale?: string }>(`/api/public/agents/${token}`)
      .then((d) => {
        // The widget speaks the language of the business that owns it.
        if (isLocale(d.locale)) setLocale(d.locale);
        setInfo(d);
      })
      .catch(() => setMissing(true));
    loadHistory();
  }, [token, visitor]);
  // While a person from the team handles the conversation, their replies arrive by polling.
  useEffect(() => {
    if (mode !== "human") return;
    const id = setInterval(loadHistory, 5000);
    return () => clearInterval(id);
  }, [mode, token, visitor]);
  if (missing) return <div className="p-6 text-center text-slate-500">{t("widget.unavailable")}</div>;
  if (!info || !initial) return <Spinner />;
  return (
    <main className="flex h-full flex-col bg-slate-50">
      <header className="bg-brand-600 px-4 py-3 text-white">
        <h1 className="text-base font-semibold">{info.business}</h1>
        <div className="text-xs">{info.name}</div>
      </header>
      {mode === "human" ? (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-[11px] text-amber-800">{t("widget.withTeam")}</div>
      ) : (
        info.ai_disclosure && <div className="border-b border-slate-200 bg-white px-4 py-1.5 text-[11px] text-slate-500">{info.ai_disclosure}</div>
      )}
      <div className="min-h-0 flex-1">
        <Chat
          endpoint={`/api/public/agents/${token}/chat`}
          extraBody={{ visitor }}
          allowPhoto
          onTurnEnd={loadHistory}
          initial={initial}
          showTools={false}
          placeholder={t("common.writeMessage")}
          emptyState={info.greeting ? <div className="max-w-[85%] self-end rounded-2xl ltr:self-start border border-slate-200 bg-white px-4 py-2.5 text-start">{info.greeting}</div> : null}
        />
      </div>
      <div className="pb-1 text-center text-[10px] text-slate-400">
        {info.branding !== false && t("common.poweredBy", { brand: brand.name })}
        {info.privacy_url && (
          <>
            {" · "}
            <a href={info.privacy_url} target="_blank" rel="noopener" className="underline">{t("privacy.link")}</a>
          </>
        )}
      </div>
    </main>
  );
}
