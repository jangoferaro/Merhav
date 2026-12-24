import { useEffect, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, ErrorText, Input, Label, Modal, Textarea } from "./ui";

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
  useEffect(() => {
    if (!media) return;
    setCaption(media.caption);
    setDone(null);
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
  return (
    <Modal open onClose={onClose} title={t("publish.title")}>
      <div className="space-y-4 p-5">
        {none ? (
          <p className="text-sm text-slate-600">
            {t("publish.connectFirst")} <Link href="/settings#links" className="font-medium text-brand-600 underline">{t("social.connectNow")}</Link>
          </p>
        ) : (
          <>
            <div className="space-y-2">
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
            </div>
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
            <Button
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
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
