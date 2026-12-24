import { useEffect, useState } from "react";
import { safeLink } from "../../../shared/profile";
import { Video } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, PageHeader, Spinner } from "../components/ui";

type Status = { active: boolean; connected: boolean; ready: boolean; left: number; ceo: string };

/** "Maya" from "מאיה · מנכ"לית". */
export const firstName = (agentName: string) => agentName.split("·")[0].trim();

/**
 * A meeting with the CEO (the video add-on): one face for everyone, chosen by the platform. The owner
 * starts a short face-to-face meeting. The room is shown full-screen; closing it ends the minutes and sends a summary.
 */
export default function Meeting() {
  const { t } = useI18n();
  const [s, setS] = useState<Status | null>(null);
  const [call, setCall] = useState<{ id: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Status>("/api/meeting").then(setS);
  }, []);
  useEffect(() => {
    if (!call) return;
    const bye = () => navigator.sendBeacon?.(`/api/meeting/${call.id}/end`);
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, [call]);

  if (!s) return <Spinner />;
  const name = firstName(s.ceo);
  const start = async () => {
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      setCall(await api<{ id: string; url: string }>("/api/meeting", { method: "POST", body: {} }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const end = () => {
    if (call) void api(`/api/meeting/${call.id}/end`, { method: "POST", body: {}, quiet: true }).catch(() => null);
    setCall(null);
    setDone(true);
    api<Status>("/api/meeting").then(setS);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6">
      <PageHeader title={t("meeting.heading", { name })} subtitle={t("meeting.lead")} />
      {!s.active && (
        <Card className="p-5 text-sm text-slate-600">
          {t("meeting.locked", { name })} <a href="/plan" className="text-brand-600 underline">{t("plan.title")}</a>
        </Card>
      )}
      {s.active && !s.connected && <Card className="p-5 text-sm text-amber-700">{t("meeting.notConnected")}</Card>}

      {s.active && s.connected && (
        <Card className="flex flex-wrap items-center gap-4 p-5">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-600">{s.left > 0 ? t("meeting.left", { n: s.left }) : t("meeting.noMinutes")}</p>
          </div>
          <Button onClick={start} loading={busy} disabled={!s.ready}>
            <Video className="size-4" /> {busy ? t("meeting.starting") : t("meeting.start")}
          </Button>
        </Card>
      )}
      {done && <p className="text-sm text-emerald-700">{t("meeting.done")}</p>}
      <ErrorText error={error} />

      {call && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3 md:p-8" role="dialog" aria-modal="true" aria-label={t("meeting.heading", { name })}>
          <iframe title={t("meeting.heading", { name })} src={safeLink(call.url)} allow="camera; microphone; autoplay; fullscreen" className="w-full flex-1 rounded-xl border-0 bg-black" />
          <button type="button" onClick={end} className="mx-auto mt-3 rounded-full bg-white px-6 py-2.5 text-sm font-medium text-slate-900">
            {t("meeting.end")}
          </button>
        </div>
      )}
    </div>
  );
}
