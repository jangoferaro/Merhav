import { useEffect, useState } from "react";
import { Check, Video } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, PageHeader, Spinner, cn } from "../components/ui";

type Status = { active: boolean; connected: boolean; chosen: string; ready: boolean; left: number; ceo: string };
type Face = { id: string; name: string; preview: string; image: string };

/** "Noa" from "נועה · מנכ"לית". */
export const firstName = (agentName: string) => agentName.split("·")[0].trim();

/**
 * A meeting with the CEO (the video add-on): the owner picks how she looks once, then starts a short
 * face-to-face meeting. The room is shown full-screen; closing it ends the minutes and sends a summary.
 */
export default function Meeting() {
  const { t } = useI18n();
  const [s, setS] = useState<Status | null>(null);
  const [faces, setFaces] = useState<Face[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [call, setCall] = useState<{ id: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Status>("/api/meeting").then((d) => {
      setS(d);
      if (d.active && d.connected) api<{ faces: Face[] }>("/api/meeting/faces").then((f) => setFaces(f.faces)).catch(() => setFaces([]));
    });
  }, []);
  useEffect(() => {
    if (!call) return;
    const bye = () => navigator.sendBeacon?.(`/api/meeting/${call.id}/end`);
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, [call]);

  if (!s) return <Spinner />;
  const name = firstName(s.ceo);
  const choose = async (id: string) => {
    setError(null);
    try {
      setS(await api<Status>("/api/meeting/face", { method: "PUT", body: { id } }));
      setPicking(false);
    } catch (e) {
      setError((e as Error).message);
    }
  };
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
    if (call) void api(`/api/meeting/${call.id}/end`, { method: "POST", body: {} }).catch(() => null);
    setCall(null);
    setDone(true);
    api<Status>("/api/meeting").then(setS);
  };
  const chosen = faces?.find((f) => f.id === s.chosen);
  const showGallery = s.active && s.connected && (picking || !s.chosen);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={t("meeting.heading", { name })} subtitle={t("meeting.lead")} />
      {!s.active && (
        <Card className="p-5 text-sm text-slate-600">
          {t("meeting.locked", { name })} <a href="/plan" className="text-brand-600 underline">{t("plan.title")}</a>
        </Card>
      )}
      {s.active && !s.connected && <Card className="p-5 text-sm text-amber-700">{t("meeting.notConnected")}</Card>}

      {showGallery && (
        <Card className="space-y-3 p-5">
          <h2 className="font-semibold">{t("meeting.chooseFace", { name })}</h2>
          <p className="text-sm text-slate-500">{t("meeting.chooseHint")}</p>
          {faces === null ? (
            <Spinner />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {faces.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => choose(f.id)}
                  aria-pressed={f.id === s.chosen}
                  className={cn("group relative overflow-hidden rounded-xl border-2 bg-slate-100 text-start", f.id === s.chosen ? "border-brand-600" : "border-transparent hover:border-slate-300")}
                >
                  {f.preview ? (
                    <video src={f.preview} poster={f.image || undefined} muted loop playsInline preload="none" className="aspect-[3/4] w-full object-cover" onMouseEnter={(e) => void e.currentTarget.play().catch(() => null)} onMouseLeave={(e) => e.currentTarget.pause()} />
                  ) : (
                    <img src={f.image} alt="" className="aspect-[3/4] w-full object-cover" />
                  )}
                  {f.id === s.chosen && <Check className="absolute end-2 top-2 size-5 rounded-full bg-brand-600 p-0.5 text-white" />}
                </button>
              ))}
            </div>
          )}
        </Card>
      )}

      {s.active && s.connected && s.chosen && !picking && (
        <Card className="flex flex-wrap items-center gap-4 p-5">
          {chosen?.image && <img src={chosen.image} alt="" className="size-16 rounded-full object-cover" />}
          <div className="min-w-0 flex-1">
            <p className="text-sm text-slate-600">{s.left > 0 ? t("meeting.left", { n: s.left }) : t("meeting.noMinutes")}</p>
            <button type="button" onClick={() => setPicking(true)} className="text-xs text-brand-600 underline">
              {t("meeting.change")}
            </button>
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
          <iframe title={t("meeting.heading", { name })} src={call.url} allow="camera; microphone; autoplay; fullscreen" className="w-full flex-1 rounded-xl border-0 bg-black" />
          <button type="button" onClick={end} className="mx-auto mt-3 rounded-full bg-white px-6 py-2.5 text-sm font-medium text-slate-900">
            {t("meeting.end")}
          </button>
        </div>
      )}
    </div>
  );
}
