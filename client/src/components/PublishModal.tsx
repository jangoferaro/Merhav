import { useEffect, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { ConnectLabel, connectCls, MUSE, MuseMark, useMuse } from "./Muse";
import { Button, ErrorText, Input, Label, Modal, Textarea, buttonCls, cn } from "./ui";

type Social = { meta: { connected: boolean; igUsername: string; pageName: string }; google: { connected: boolean; location: { title: string } | null } };
type Target = "instagram" | "facebook" | "google";

/** Publish a studio piece to Instagram / Facebook / Google Business Profile, now or at a set time. */
export function PublishModal({ media, onClose }: { media: { id: string; caption: string; kind: string } | null; onClose: () => void }) {
  const { t } = useI18n();
  const [social, setSocial] = useState<Social | null>(null);
  const [caption, setCaption] = useState("");
  const [targets, setTargets] = useState<Target[]>([]);
  const [when, setWhen] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [given, setGiven] = useState(false);
  const { muse } = useMuse();
  useEffect(() => {
    if (!media) return;
    setCaption(media.caption);
    setDone(null);
    setGiven(false);
    setError(null);
    api<Social>("/api/social").then((s) => {
      setSocial(s);
      setTargets([...(s.meta.igUsername ? ["instagram" as const] : []), ...(s.meta.connected ? ["facebook" as const] : [])]);
    });
  }, [media]);
  if (!media) return null;
  const options: { key: Target; label: string; ok: boolean }[] = [
    { key: "instagram", label: social?.meta.igUsername ? `Instagram @${social.meta.igUsername}` : "Instagram", ok: !!social?.meta.igUsername },
    { key: "facebook", label: social?.meta.pageName ? `Facebook · ${social.meta.pageName}` : "Facebook", ok: !!social?.meta.connected },
    { key: "google", label: social?.google.location ? `Google · ${social.google.location.title}` : "Google", ok: !!social?.google.location && media.kind !== "video" },
  ];
  const none = social && !options.some((o) => o.ok);
  const give = async () => {
    setBusy(true);
    setError(null);
    await api("/api/muse/hand-over", { body: { mediaId: media.id, caption, at: when ? new Date(when).getTime() : undefined } }).then(() => setGiven(true), (e: Error) => setError(e.message));
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} title={t("publish.title")}>
      <div className="space-y-4 p-5">
        {given ? (
          <>
            <p className="text-lg font-medium text-slate-900" role="status">{t("muse.given")}</p>
            <a href={MUSE} target="_blank" rel="noopener noreferrer" className={buttonCls("primary", "w-full")}><MuseMark className="rounded bg-white p-0.5" /> {t("muse.openIt")}</a>
          </>
        ) : !muse || !social ? null : none && !muse.on ? (
          <p className="text-sm text-slate-600">
            {t("publish.connectFirst")} <Link href="/settings#links" className="font-medium text-brand-600 underline">{t("social.connectNow")}</Link>
          </p>
        ) : (
          <>
            {!none && <div className="space-y-2">
              {options.map((o) => (
                <label key={o.key} className={`flex items-center gap-2 text-sm ${o.ok ? "" : "text-slate-400"}`}>
                  <input
                    type="checkbox"
                    className="size-4 accent-brand-600"
                    disabled={!o.ok}
                    checked={targets.includes(o.key)}
                    onChange={(e) => setTargets(e.target.checked ? [...targets, o.key] : targets.filter((x) => x !== o.key))}
                  />
                  {o.label}
                </label>
              ))}
            </div>}
            <div>
              <Label>{t("studio.caption")}</Label>
              <Textarea rows={5} value={caption} maxLength={2200} onChange={(e) => setCaption(e.target.value)} />
            </div>
            <div>
              <Label hint={t("publish.whenHint")}>{t("publish.when")}</Label>
              <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} dir="ltr" />
            </div>
            <ErrorText error={error} />
            {done && <p className="text-sm text-emerald-700">{done}</p>}
            {muse.on && !done && (muse.state === "connected" ? (
              <button type="button" disabled={busy} onClick={give} className={cn(connectCls, "w-full")}><MuseMark /> {t("muse.give")}</button>
            ) : (
              <Link href="/settings#muse" className={cn(connectCls, "w-full")}><ConnectLabel /></Link>
            ))}
            {!none && <Button
              className="w-full"
              loading={busy}
              disabled={!targets.length || !!done}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  const p = await api<{ status: string; results: Record<string, { ok: boolean; error?: string }> }>("/api/social/publish", {
                    body: { mediaId: media.id, caption, targets, at: when ? new Date(when).getTime() : undefined },
                  });
                  if (p.status === "scheduled") setDone(t("publish.scheduled"));
                  else if (p.status === "published") setDone(t("publish.published"));
                  else setError(Object.entries(p.results).filter(([, r]) => !r.ok).map(([k, r]) => `${k}: ${r.error}`).join(" · "));
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {when ? t("publish.schedule") : t("publish.now")}
            </Button>}
          </>
        )}
      </div>
    </Modal>
  );
}
