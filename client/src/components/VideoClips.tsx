import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Camera, Clapperboard, Film, Trash2, Upload } from "lucide-react";
import { api } from "../lib/api";
import { confirmDialog } from "../lib/dialogs";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, buttonCls, cn } from "./ui";

type Highlight = { start: number; end: number; title: string; why: string };
type Clip = { id: string; title: string; status: "working" | "done" | "failed"; media_id: string; error: string };
type Video = { id: string; name: string; duration: number; status: "uploaded" | "transcribing" | "ready" | "failed"; error: string; highlights: Highlight[]; clips: Clip[] };

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** From a phone video to Reels: upload, the best moments, one click per clip. */
export function VideoClips({ onClipDone }: { onClipDone: () => void }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(true);
  const [videos, setVideos] = useState<Video[]>([]);
  const [pct, setPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opts, setOpts] = useState({ captions: true, cleanup: true, format: "vertical" as "vertical" | "square" | "original" });
  const input = useRef<HTMLInputElement>(null);
  const doneSeen = useRef(new Set<string>());

  const load = () =>
    api<{ ready: boolean; videos: Video[] }>("/api/studio/videos").then((d) => {
      setReady(d.ready);
      setVideos(d.videos);
      // A clip that just finished appears in the gallery.
      const done = d.videos.flatMap((v) => v.clips).filter((c) => c.status === "done");
      if (done.some((c) => !doneSeen.current.has(c.id))) {
        if (doneSeen.current.size) onClipDone();
        done.forEach((c) => doneSeen.current.add(c.id));
      }
    });
  useEffect(() => {
    load();
  }, []);
  // While something is being worked on, check every few seconds.
  const busy = videos.some((v) => v.status === "uploaded" || v.status === "transcribing" || v.clips.some((c) => c.status === "working"));
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [busy]);

  const upload = (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setPct(0);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/studio/videos");
    xhr.withCredentials = true;
    xhr.setRequestHeader("Content-Type", file.type || "video/mp4");
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(file.name));
    xhr.upload.onprogress = (e) => e.lengthComputable && setPct(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      setPct(null);
      if (xhr.status >= 400) {
        try {
          setError((JSON.parse(xhr.responseText) as { error: string }).error);
        } catch {
          setError(t("video.failed"));
        }
      }
      load();
    };
    xhr.onerror = () => {
      setPct(null);
      setError(t("video.failed"));
    };
    xhr.send(file);
  };

  const make = async (v: Video, h: Highlight | null) => {
    setError(null);
    try {
      await api(`/api/studio/videos/${v.id}/clips`, { method: "POST", body: { start: h?.start ?? 0, end: h?.end ?? v.duration, title: h?.title ?? "", ...opts } });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!ready) return null;
  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold"><Clapperboard className="size-4 text-brand-600" /> {t("video.title")}</h2>
          <p className="mt-1 text-sm text-slate-600">{t("video.subtitle")}</p>
        </div>
        <div className="grid w-full gap-2 sm:grid-cols-2">
          <Button className="py-3" onClick={() => input.current?.click()} disabled={pct !== null}>
            <Upload className="size-4" aria-hidden /> {pct !== null ? t("video.uploading", { pct }) : t("video.upload")}
          </Button>
          <Link href="/studio/record" className={buttonCls("secondary", "py-3")}><Camera className="size-4" aria-hidden /> {t("rec.open")}</Link>
        </div>
        <input ref={input} type="file" accept="video/*" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
      </div>

      {/* How a clip should come out: asked where there is something to cut. */}
      {videos.some((v) => v.status === "ready") && <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-brand-600" checked={opts.captions} onChange={(e) => setOpts({ ...opts, captions: e.target.checked })} /> {t("video.captions")}</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-brand-600" checked={opts.cleanup} onChange={(e) => setOpts({ ...opts, cleanup: e.target.checked })} /> {t("video.cleanup")}</label>
        <label className="flex items-center gap-2">
          {t("video.format")}
          <select className="rounded-md border border-slate-200 px-2 py-1" value={opts.format} onChange={(e) => setOpts({ ...opts, format: e.target.value as typeof opts.format })}>
            <option value="vertical">{t("video.vertical")}</option>
            <option value="square">{t("video.square")}</option>
            <option value="original">{t("video.original")}</option>
          </select>
        </label>
      </div>}
      <ErrorText error={error} />

      {videos.map((v) => (
        <div key={v.id} className="space-y-3 rounded-xl border border-slate-200 p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 font-medium"><Film className="size-4 text-slate-500" /> {v.name} <span className="text-xs font-normal text-slate-500">{mmss(v.duration)}</span></p>
            <button aria-label={t("video.delete")} title={t("video.delete")} className="text-slate-400 hover:text-red-600" onClick={async () => (await confirmDialog(t("gallery.del.take"), { danger: true, confirmLabel: t("common.delete") })) && api(`/api/studio/videos/${v.id}`, { method: "DELETE" }).then(load, (e: Error) => setError(e.message))}><Trash2 className="size-4" /></button>
          </div>
          {(v.status === "uploaded" || v.status === "transcribing") && <p className="animate-pulse text-sm text-slate-600">{t("video.transcribing")}</p>}
          {v.status === "failed" && <p className="text-sm text-red-600">{t("video.failed")}</p>}
          {v.status === "ready" && (
            <>
              <p className="text-sm font-medium text-slate-700">{t("video.highlights")}</p>
              {v.highlights.length === 0 && <p className="text-sm text-slate-500">{t("video.none")}</p>}
              <div className="grid gap-2 sm:grid-cols-2">
                {[...v.highlights, null].map((h, i) => {
                  // The "whole video" card also shows a take turned into a Reel by itself (titled from its script).
                  const clip = v.clips.find((c) => (h ? c.title === h.title : !v.highlights.some((x) => x.title === c.title)));
                  return (
                    <div key={i} className={cn("flex flex-col justify-between gap-2 rounded-lg p-3", h ? "bg-brand-50" : "bg-slate-50")}>
                      <div>
                        <p className="font-semibold">{h ? h.title : t("video.whole")}</p>
                        <p className="text-xs text-slate-500">{h ? `${mmss(h.start)}–${mmss(h.end)} · ${h.why}` : mmss(v.duration)}</p>
                      </div>
                      {clip?.status === "working" ? (
                        <p className="animate-pulse text-sm text-slate-600">{t("video.making")}</p>
                      ) : clip?.status === "done" ? (
                        <p className="text-sm text-emerald-700">{t("video.done")}</p>
                      ) : (
                        <Button variant={h ? "primary" : "secondary"} className="self-start" onClick={() => make(v, h)}>{t("video.make")}</Button>
                      )}
                      {clip?.status === "failed" && <p className="text-xs text-red-600">{t("video.clipFailed")}</p>}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ))}
    </Card>
  );
}
