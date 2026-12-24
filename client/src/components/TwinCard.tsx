import { useEffect, useState } from "react";
import { safeLink } from "../../../shared/profile";
import { confirmDialog } from "../lib/dialogs";
import { UserRound } from "lucide-react";
import { api, sendFile } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useGoingUp } from "../lib/now";
import { useWork } from "../lib/work";
import { Meanwhile } from "./AtWork";
import { Badge, Button, Card, ErrorText, Input, Label, Textarea } from "./ui";

type Status = {
  active: boolean;
  ready: boolean;
  replica: { status: string; error: string; since: number } | null;
  left: number;
  quota: number;
  videos: { id: string; script: string; status: string; url: string; created_at: number }[];
};

const TRAINING = "/api/twin/training?consent=1";

/** The digital twin: record once, then get videos of yourself saying any script. */
export function TwinCard() {
  const { t, date } = useI18n();
  const [s, setS] = useState<Status | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [topic, setTopic] = useState("");
  const [script, setScript] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Status>("/api/twin").then(setS).catch(() => null);
  const up = useGoingUp(TRAINING, load);
  const idea = useWork<{ script: string }>("/api/twin/suggest", (r) => setScript(r.script), { late: true });
  useEffect(() => {
    load();
  }, []);
  // While something is being prepared, look again every half minute.
  useEffect(() => {
    if (!s || !(s.replica?.status === "training" || s.videos.some((v) => v.status === "generating"))) return;
    const id = setTimeout(load, 30_000);
    return () => clearTimeout(id);
  }, [s]);
  if (!s) return null;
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
  const head = (
    <div>
      <h2 className="flex items-center gap-2 font-semibold"><UserRound className="size-4 text-brand-600" /> {t("twin.title")}</h2>
      <p className="mt-1 text-sm text-slate-500">{t("twin.hint")}</p>
    </div>
  );
  if (!s.active)
    return (
      <Card className="space-y-2 p-5">
        {head}
        <p className="text-sm text-slate-600">{t("twin.locked")} <a href="/plan" className="text-brand-600 underline">{t("plan.title")}</a></p>
      </Card>
    );
  const r = s.replica;
  return (
    <Card className="space-y-4 p-5">
      {head}
      {!s.ready && <p className="text-sm text-amber-700">{t("twin.notReady")}</p>}
      {s.ready && (!r || r.status === "error") && (
        <div className="space-y-3">
          {r?.status === "error" && <p className="text-sm text-red-700">{t("twin.failed", { error: r.error || "—" })}</p>}
          <p className="text-sm text-slate-600">{t("twin.howTo")}</p>
          <p dir="ltr" className="rounded-xl bg-slate-50 p-3 text-sm text-slate-800">{t("twin.consentStatement")}</p>
          <input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 size-4 accent-brand-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            {t("twin.consentLabel")}
          </label>
          <Button
            disabled={!file || !consent || !!up}
            loading={!!up}
            onClick={() => (setError(null), void sendFile<Status>(TRAINING, file!, file!.name).then((x) => (setS(x), setFile(null)), (e: Error) => setError(e.message)))}
          >
            {up ? t("video.uploading", { pct: up.pct }) : t("twin.upload")}
          </Button>
          <Meanwhile on={!!up} file />
        </div>
      )}
      {r?.status === "training" && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{t("twin.training")}</p>}
      {r?.status === "ready" && (
        <div className="space-y-3">
          <p className="text-sm text-emerald-700">{t("twin.readyLine", { n: s.left })}</p>
          <div>
            <Label>{t("twin.topic")}</Label>
            <div className="flex gap-2">
              <Input value={topic} onChange={(e) => setTopic(e.target.value)} />
              <Button variant="secondary" loading={idea.busy} onClick={() => idea.start({ topic })}>
                {t("twin.suggest")}
              </Button>
            </div>
            <ErrorText error={idea.error} />
            <Meanwhile on={idea.busy} className="mt-2" />
          </div>
          <div>
            <Label>{t("twin.script")}</Label>
            <Textarea rows={4} value={script} onChange={(e) => setScript(e.target.value)} maxLength={1500} />
          </div>
          <Button disabled={script.trim().length < 10 || s.left <= 0} loading={busy === "make"} onClick={() => run("make", async () => (setS(await api<Status>("/api/twin/videos", { method: "POST", body: { script } })), setScript("")))}>
            {t("twin.make")}
          </Button>
          <p className="text-xs text-slate-500">{t("twin.aiNote")}</p>
        </div>
      )}
      {s.videos.length > 0 && (
        <ul className="divide-y text-sm">
          {s.videos.map((v) => (
            <li key={v.id} className="flex items-start justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="line-clamp-2 text-slate-700">{v.script}</p>
                <p className="mt-0.5 text-xs text-slate-500">{date(v.created_at)}</p>
              </div>
              {v.status === "ready" && v.url ? (
                <a href={safeLink(v.url)} target="_blank" rel="noreferrer" className="shrink-0 text-brand-600 underline">{t("twin.download")}</a>
              ) : (
                <Badge>{t(`twin.status.${v.status === "ready" ? "ready" : v.status === "error" ? "error" : "generating"}`)}</Badge>
              )}
            </li>
          ))}
        </ul>
      )}
      {r && r.status !== "training" && (
        <button type="button" className="text-xs text-slate-500 underline" onClick={async () => (await confirmDialog(t("twin.deleteConfirm"), { danger: true })) && run("delete", async () => setS(await api<Status>("/api/twin", { method: "DELETE" })))}>
          {t("twin.delete")}
        </button>
      )}
      <ErrorText error={error} />
    </Card>
  );
}
