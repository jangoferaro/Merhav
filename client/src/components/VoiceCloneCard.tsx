import { useEffect, useRef, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Mic } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useWork } from "../lib/work";
import { Meanwhile } from "./AtWork";
import { Button, Card, ErrorText } from "./ui";

type Status = { active: boolean; ready: boolean; has: boolean; since: number };

const toBase64 = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] ?? "");
    r.onerror = () => no(r.error);
    r.readAsDataURL(b);
  });

/** The owner's own voice: record a minute (or upload), agree, and the assistant speaks in it. */
export function VoiceCloneCard() {
  const { t } = useI18n();
  const { me } = useAuth();
  const [s, setS] = useState<Status | null>(null);
  const [clip, setClip] = useState<Blob | null>(null);
  const [secs, setSecs] = useState(0);
  const [recording, setRecording] = useState(false);
  const [consent, setConsent] = useState(false);
  const [redo, setRedo] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sample, setSample] = useState("");
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<number>(0);
  const making = useWork<Status>("/api/voice-clone", (r) => (setS(r), setClip(null), setConsent(false), setRedo(false)));
  useEffect(() => {
    api<Status>("/api/voice-clone").then(setS);
    return () => window.clearInterval(timer.current);
  }, []);
  if (!s) return null;
  const business = me?.workspace?.name ?? "";
  const head = (
    <div>
      <h2 className="flex items-center gap-2 font-semibold"><Mic className="size-4 text-brand-600" /> {t("voiceClone.title")}</h2>
      <p className="mt-1 text-sm text-slate-500">{t("voiceClone.hint")}</p>
    </div>
  );
  if (!s.active)
    return (
      <Card className="space-y-2 p-5">
        {head}
        <p className="text-sm text-slate-600">{t("voiceClone.locked")} <a href="/plan" className="text-brand-600 underline">{t("plan.title")}</a></p>
      </Card>
    );
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const start = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const parts: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((x) => x.stop());
        setClip(new Blob(parts, { type: r.mimeType || "audio/webm" }));
      };
      rec.current = r;
      r.start();
      setSecs(0);
      setRecording(true);
      timer.current = window.setInterval(() => setSecs((x) => x + 1), 1000);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const stop = () => {
    rec.current?.stop();
    window.clearInterval(timer.current);
    setRecording(false);
  };
  const listen = () =>
    run("listen", async () => {
      const res = await fetch("/api/voice-clone/preview", { method: "POST", credentials: "same-origin" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({ error: res.statusText }))).error);
      setSample(URL.createObjectURL(await res.blob()));
    });
  const showForm = !s.has || redo;
  return (
    <Card className="space-y-4 p-5">
      {head}
      {!s.ready && <p className="text-sm text-amber-700">{t("voiceClone.notReady")}</p>}
      {s.has && !redo && (
        <div className="space-y-3">
          <p className="text-sm text-emerald-700">{t("voiceClone.has")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" loading={busy === "listen"} onClick={listen}>{t("voiceClone.listen")}</Button>
            <Button variant="ghost" onClick={() => setRedo(true)}>{t("voiceClone.redo")}</Button>
            <Button
              variant="ghost"
              loading={busy === "delete"}
              onClick={async () => (await confirmDialog(t("voiceClone.deleteConfirm"), { danger: true })) && run("delete", async () => setS(await api<Status>("/api/voice-clone", { method: "DELETE" })))}
            >
              {t("voiceClone.delete")}
            </Button>
          </div>
          {sample && <audio src={sample} controls autoPlay className="w-full" />}
        </div>
      )}
      {showForm && s.ready && (
        <div className="space-y-3">
          <p className="text-sm text-slate-600">{t("voiceClone.steps")}</p>
          <p className="rounded-xl bg-slate-50 p-3 text-sm leading-relaxed text-slate-800">{t("voiceClone.script", { business: business || "…" })}</p>
          <div className="flex flex-wrap items-center gap-3">
            {!recording ? (
              <Button variant="secondary" onClick={start}>{t("voiceClone.record")}</Button>
            ) : (
              <Button variant="secondary" onClick={stop}>{t("voiceClone.stop")}</Button>
            )}
            {recording && <span className="text-sm text-red-600">{t("voiceClone.recording", { s: secs })}</span>}
            <label className="cursor-pointer text-sm text-brand-600 underline">
              {t("voiceClone.upload")}
              <input type="file" accept="audio/*" className="hidden" onChange={(e) => e.target.files?.[0] && setClip(e.target.files[0])} />
            </label>
          </div>
          {clip && !recording && <audio src={URL.createObjectURL(clip)} controls className="w-full" />}
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 size-4 accent-brand-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            {t("voiceClone.consentLabel")}
          </label>
          <Button
            disabled={!clip || !consent || recording}
            loading={making.busy}
            onClick={() => (setError(null), making.start(async () => ({ audio: await toBase64(clip!), mime: clip!.type || "audio/mpeg", consent: true })))}
          >
            {t("voiceClone.create")}
          </Button>
          <Meanwhile on={making.busy} />
        </div>
      )}
      <ErrorText error={error ?? making.error} />
    </Card>
  );
}
