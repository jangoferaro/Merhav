import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Camera, Check, Clapperboard, Download, Film, Pencil, Play, RefreshCw, Trash2, Upload } from "lucide-react";
import { api } from "../lib/api";
import { confirmDialog } from "../lib/dialogs";
import { useI18n } from "../lib/i18n";
import { useGoingUp } from "../lib/now";
import { giveUp, sendVideo, tryAgain, useTakes, VIDEOS, type Take } from "../lib/takes";
import { mmss } from "./Prompter";
import { TakeVideo, type Player } from "./TakeVideo";
import { Button, Card, ErrorText, Input, Label, Textarea, buttonCls, cn } from "./ui";

type Highlight = { start: number; end: number; title: string; why: string };
type Clip = { id: string; title: string; status: "working" | "done" | "failed"; media_id: string; error: string };
type Line = { start: number; end: number; text: string };
type Video = {
  id: string; name: string; duration: number; status: "uploaded" | "transcribing" | "check" | "ready" | "failed"; error: string; highlights: Highlight[]; clips: Clip[];
  /** A take from the teleprompter: its title. */
  auto: string | null;
  flip: boolean;
  /** Its words are approved. */
  checked: boolean;
  /** What is said in it, while it waits for the owner's approval. */
  lines?: Line[];
};

/** From a phone video to Reels: it goes up by itself, the owner approves what is said in it, and only then something is made of it. */
export function VideoClips({ onClipDone }: { onClipDone: () => void }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(true);
  const [videos, setVideos] = useState<Video[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [opts, setOpts] = useState({ captions: true, cleanup: true, format: "vertical" as "vertical" | "square" | "original" });
  /** Approved already, and open once more to correct it. */
  const [open, setOpen] = useState<Video | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const doneSeen = useRef(new Set<string>());
  const takes = useTakes();

  const load = () =>
    api<{ ready: boolean; videos: Video[] }>(VIDEOS).then((d) => {
      setReady(d.ready);
      setVideos(d.videos);
      // A clip that just finished appears in the gallery.
      const done = d.videos.flatMap((v) => v.clips).filter((c) => c.status === "done");
      if (done.some((c) => !doneSeen.current.has(c.id))) {
        if (doneSeen.current.size) onClipDone();
        done.forEach((c) => doneSeen.current.add(c.id));
      }
    }, () => {});
  useEffect(() => {
    void load();
  }, []);
  useGoingUp(VIDEOS, load);
  // While something is being worked on, check every few seconds.
  const busy = videos.some((v) => v.status === "uploaded" || v.status === "transcribing" || v.clips.some((c) => c.status === "working"));
  useEffect(() => {
    if (!busy) return;
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [busy]);

  const make = async (v: Video, h: Highlight | null) => {
    setError(null);
    try {
      await api(`${VIDEOS}/${v.id}/clips`, { method: "POST", body: { start: h?.start ?? 0, end: h?.end ?? v.duration, title: h?.title ?? "", ...opts } });
      void load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!ready) return null;
  return (
    <Card className="space-y-4 p-5">
      <div className="space-y-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold"><Clapperboard className="size-4 text-brand-600" aria-hidden /> {t("video.title")}</h2>
          <p className="mt-1 text-sm text-slate-600">{t("video.subtitle")}</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button className="py-3" onClick={() => input.current?.click()}><Upload className="size-4" aria-hidden /> {t("video.upload")}</Button>
          <Link href="/studio/record" className={buttonCls("secondary", "py-3")}><Camera className="size-4" aria-hidden /> {t("rec.open")}</Link>
        </div>
        <input ref={input} type="file" accept="video/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void sendVideo(f, f.name); e.target.value = ""; }} />
      </div>
      {takes.map((x) => <OnTheWay key={x.id} take={x} />)}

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

      {videos.map((v) => {
        const checking = v.status === "check" ? v : open?.id === v.id ? open : null;
        return (
          <div key={v.id} className={cn("space-y-3 rounded-xl border p-4", v.status === "check" ? "border-orange/50 bg-orange/5" : "border-slate-200")} data-video={v.status}>
            <div className="flex items-center justify-between gap-3">
              <p className="flex min-w-0 items-center gap-2 font-medium"><Film className="size-4 shrink-0 text-slate-500" aria-hidden /> <span className="truncate" dir="auto">{v.auto || v.name}</span> <span className="text-xs font-normal text-slate-500">{mmss(v.duration)}</span></p>
              <button aria-label={t("video.delete")} title={t("video.delete")} className="text-slate-400 hover:text-red-600" onClick={async () => (await confirmDialog(t("gallery.del.take"), { danger: true, confirmLabel: t("common.delete") })) && api(`${VIDEOS}/${v.id}`, { method: "DELETE" }).then(load, (e: Error) => setError(e.message))}><Trash2 className="size-4" /></button>
            </div>
            {(v.status === "uploaded" || v.status === "transcribing") && <p className="text-sm text-slate-600">{t(v.checked ? "video.picking" : "video.transcribing")}</p>}
            {v.status === "failed" && <p className="text-sm text-red-600">{t("video.failed")}</p>}
            {checking && <Words key={v.id} v={checking} onDone={() => (setOpen(null), void load())} />}
            {v.status === "ready" && !checking && (
              <>
                {(v.auto === null || v.highlights.length > 0) && <p className="text-sm font-medium text-slate-700">{t("video.highlights")}</p>}
                {v.auto === null && v.highlights.length === 0 && <p className="text-sm text-slate-500">{t("video.none")}</p>}
                <div className="grid gap-2 sm:grid-cols-2">
                  {[...v.highlights, null].map((h, i) => {
                    // The "whole video" card also shows a take turned into a Reel as a whole (titled from its script).
                    const clip = v.clips.find((c) => (h ? c.title === h.title : !v.highlights.some((x) => x.title === c.title)));
                    return (
                      <div key={i} className={cn("flex flex-col justify-between gap-2 rounded-lg p-3", h ? "bg-brand-50" : "bg-slate-50")}>
                        <div>
                          <p className="font-semibold">{h ? h.title : t("video.whole")}</p>
                          <p className="text-xs text-slate-500">{h ? `${mmss(h.start)}–${mmss(h.end)} · ${h.why}` : mmss(v.duration)}</p>
                        </div>
                        {clip?.status === "working" ? (
                          <p className="text-sm text-slate-600">{t("video.making")}</p>
                        ) : clip?.status === "done" ? (
                          <Link href={`/gallery?see=media:${clip.media_id}`} className="self-start rounded-md text-sm font-medium text-emerald-800 underline underline-offset-2">{t("video.done")}</Link>
                        ) : (
                          <Button variant={h ? "primary" : "secondary"} className="self-start" onClick={() => make(v, h)}>{t("video.make")}</Button>
                        )}
                        {clip?.status === "failed" && <p className="text-xs text-red-600">{t("video.clipFailed")}</p>}
                      </div>
                    );
                  })}
                </div>
                <button type="button" className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-brand-700 underline underline-offset-2" onClick={() => api<Video>(`${VIDEOS}/${v.id}`).then(setOpen, (e: Error) => setError(e.message))}><Pencil className="size-3.5" aria-hidden /> {t("video.check.again")}</button>
              </>
            )}
          </div>
        );
      })}
    </Card>
  );
}

/** Not there yet. Nobody has to wait for it here, and it says so. */
function OnTheWay({ take: x }: { take: Take }) {
  const { t } = useI18n(), pct = Math.floor(x.part * 100), failed = x.state === "failed";
  const save = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(x.blob);
    a.download = x.name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  };
  return (
    <div className={cn("space-y-2.5 rounded-xl border p-4", failed ? "border-red-200 bg-red-50" : "border-brand-100 bg-brand-50")} data-take={x.state}>
      <div className="flex items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 font-medium"><Upload className="size-4 shrink-0 text-brand-600" aria-hidden /> <span className="truncate" dir="auto">{x.auto || x.name}</span></p>
        {!failed && <span className="text-sm font-semibold tabular-nums">{pct}%</span>}
      </div>
      {!failed && <div className="h-1.5 overflow-hidden rounded-full bg-white" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={x.name}><div className="h-full rounded-full bg-brand-600 transition-[width]" style={{ width: `${pct}%` }} /></div>}
      <p className="text-sm text-slate-700">{failed ? `${t("take.failed")} ${x.why}` : t(x.state === "waits" ? "take.waits" : x.state === "line" ? "take.line" : "take.up")}</p>
      {!failed && x.kept && <p className="text-sm text-slate-600">{t("take.kept")}</p>}
      <div className="flex flex-wrap gap-2">
        {failed ? (
          <>
            <Button onClick={() => tryAgain(x.id)}><RefreshCw className="size-4" aria-hidden /> {t("take.again")}</Button>
            <Button variant="secondary" onClick={save}><Download className="size-4" aria-hidden /> {t("take.save")}</Button>
          </>
        ) : (
          <Link href="/dashboard" className={buttonCls("secondary")}>{t("take.home")}</Link>
        )}
        <Button variant="ghost" onClick={async () => (await confirmDialog(t("take.dropAsk"), { danger: true, confirmLabel: t("take.drop") })) && giveUp(x.id)}>{t("take.drop")}</Button>
      </div>
    </div>
  );
}

/** What they changed and did not approve yet stays on this device, also when the page is left in the middle. */
const kept = (id: string) => {
  const key = `words:${id}`;
  return {
    get: () => {
      try {
        return JSON.parse(localStorage.getItem(key) ?? "null") as { lines: string[]; title: string } | null;
      } catch {
        return null;
      }
    },
    set: (x: { lines: string[]; title: string } | null) => {
      try {
        if (x) localStorage.setItem(key, JSON.stringify(x));
        else localStorage.removeItem(key);
      } catch {
        /* private mode */
      }
    },
  };
};

/** The words of a video, for the owner to read against what they hear, correct and approve. Until then nothing is made of it. */
function Words({ v, onDone }: { v: Video; onDone: () => void }) {
  const { t } = useI18n();
  const said = v.lines ?? [], draft = kept(v.id);
  const [x, setX] = useState(() => {
    const d = draft.get();
    return d && d.lines.length === said.length ? d : { lines: said.map((l) => l.text), title: v.auto ?? "" };
  });
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [deaf, setDeaf] = useState(false);
  const player = useRef<Player>(null);
  const change = (next: typeof x) => (setX(next), draft.set(next));
  const approve = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`${VIDEOS}/${v.id}/words`, { body: { lines: x.lines, ...(v.auto !== null && { title: x.title }) } });
      draft.set(null);
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-semibold text-slate-900">{t("video.check.title")}</h3>
        <p className="mt-1 text-sm text-slate-700">{t(said.length ? "video.check.text" : "video.check.none")}</p>
      </div>
      <div className={cn("grid gap-4", !deaf && "sm:grid-cols-[minmax(0,13rem)_1fr]")}>
        {!deaf && <TakeVideo ref={player} src={`${VIDEOS}/${v.id}/file`} flip={v.flip} className="mx-auto aspect-[9/16] max-h-72 rounded-xl sm:max-h-none sm:w-full" onBroken={() => setDeaf(true)} />}
        <div className="min-w-0 space-y-3">
          {v.auto !== null && (
            <div>
              <Label>{t("rec.hook")}</Label>
              <Input value={x.title} maxLength={80} onChange={(e) => change({ ...x, title: e.target.value })} />
            </div>
          )}
          {said.length > 0 && (
            <ol className="max-h-[60dvh] space-y-2 overflow-y-auto">
              {said.map((l, i) => (
                <li key={i} className="flex items-start gap-2">
                  {!deaf && <button type="button" onClick={() => player.current?.from(Math.max(0, l.start - 0.15), l.end + 0.25)} aria-label={`${t("video.check.hear")} (${mmss(l.start)})`} title={t("video.check.hear")} className="mt-1.5 flex shrink-0 items-center gap-1 rounded-md bg-white px-2 py-1 text-xs tabular-nums text-slate-600 ring-1 ring-slate-200"><Play className="size-3 fill-current" aria-hidden /> {mmss(l.start)}</button>}
                  <Textarea rows={Math.max(1, Math.ceil(x.lines[i].length / 34))} aria-label={t("video.check.line", { at: mmss(l.start) })} value={x.lines[i]} onChange={(e) => change({ ...x, lines: x.lines.map((w, k) => (k === i ? e.target.value.replace(/\n/g, " ") : w)) })} className="min-w-0 flex-1 resize-none" />
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
      <ErrorText error={error} />
      <Button className="w-full py-3" onClick={approve} loading={busy}><Check className="size-4" aria-hidden /> {t(v.auto !== null && v.duration <= 180 ? "video.check.reel" : "video.check.moments")}</Button>
    </div>
  );
}
