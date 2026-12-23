import { useEffect, useState } from "react";
import { Download, Images, MessageCircle } from "lucide-react";
import { api } from "../lib/api";
import { useCopy } from "../lib/copy";
import { useI18n } from "../lib/i18n";
import { Button, ErrorText } from "./ui";

type Made = { slides: { id: string }[]; caption: string; title: string };
const fileUrl = (id: string, download = false) => `/api/studio/media/${id}/file${download ? "?download=1" : ""}`;

/** An article as an Instagram carousel: one tap makes it in the brand; the slides, the caption, and send it to WhatsApp. */
export function CarouselPanel({ postId }: { postId: string }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { copied, copy } = useCopy();
  // Sending is offered only where a WhatsApp line exists (there is nothing to connect otherwise).
  const [wa, setWa] = useState(false);
  useEffect(() => {
    api<{ whatsapp: boolean }>("/api/owner-line")
      .then((d) => setWa(!!d.whatsapp))
      .catch(() => setWa(false));
  }, []);
  const make = async () => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      setMade(await api<Made>(`/api/blog/${postId}/carousel`, { body: {} }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const send = async () => {
    if (!made) return;
    setError(null);
    try {
      const r = await api<{ sent: boolean }>("/api/carousel/send", { body: { ids: made.slides.map((s) => s.id), caption: made.caption } });
      setNote(t(r.sent ? "carousel.sent" : "carousel.noWa"));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  if (!made)
    return (
      <div className="space-y-2">
        <Button variant="secondary" onClick={make} loading={busy}>
          <Images className="size-4" /> {t("carousel.make")}
        </Button>
        {busy && <p className="text-sm text-slate-500">{t("carousel.making")}</p>}
        <ErrorText error={error} />
      </div>
    );
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 p-4">
      <p className="font-semibold">{t("carousel.ready")}</p>
      <div className="flex snap-x gap-3 overflow-x-auto pb-2">
        {made.slides.map((s, i) => (
          <a key={s.id} href={fileUrl(s.id, true)} className="relative shrink-0 snap-start" title={t("carousel.download")}>
            <img src={fileUrl(s.id)} alt={`${i + 1}/${made.slides.length}`} className="h-64 w-auto rounded-lg border border-slate-200" />
            <Download className="absolute bottom-2 end-2 size-6 rounded-full bg-white/90 p-1 text-slate-700" aria-hidden />
          </a>
        ))}
      </div>
      <p className="text-sm text-slate-600">{t("carousel.how")}</p>
      <div>
        <p className="mb-1 text-sm font-medium">{t("carousel.caption")}</p>
        <p className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm" dir="auto">{made.caption}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {wa && (
          <Button onClick={send}>
            <MessageCircle className="size-4" /> {t("carousel.send")}
          </Button>
        )}
        <Button variant="secondary" onClick={() => copy(made.caption)}>
          {copied !== null ? t("common.copied") : t("carousel.copy")}
        </Button>
      </div>
      {note && <p className="text-sm text-green-700">{note}</p>}
      <ErrorText error={error} />
    </div>
  );
}
