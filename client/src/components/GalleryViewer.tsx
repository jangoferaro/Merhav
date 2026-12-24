import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Check, ChevronLeft, ChevronRight, Copy, Download, ExternalLink, MessageCircle, Newspaper, Pencil, Play, Send, Share2, Trash2, X } from "lucide-react";
import type { Piece, Shot, Use } from "@shared/gallery";
import { api } from "../lib/api";
import { useCopy } from "../lib/copy";
import { confirmDialog, notify } from "../lib/dialogs";
import { deleteMedia, markOf, placeName, whatName } from "../lib/gallery";
import { useI18n } from "../lib/i18n";
import { PublishModal } from "./PublishModal";
import { Badge, buttonCls, cn } from "./ui";

/** Whether this device can hand a file on (to WhatsApp, Instagram, the phone's own photos). */
const canShare = () => typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [new File([""], "a.png", { type: "image/png" })] }) && window.matchMedia("(pointer: coarse)").matches;
async function share(shot: Shot, title: string, text: string) {
  const blob = await fetch(shot.full, { credentials: "same-origin" }).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))));
  const file = new File([blob], `${title.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 60) || "file"}.${blob.type.split("/")[1]?.replace("jpeg", "jpg") ?? "bin"}`, { type: blob.type });
  await navigator.share({ files: [file], ...(text && { text }) });
}

/** One piece, as large as the screen allows, with everything that can be done with it. Its address is its own, so it can be led to from anywhere. */
export function GalleryViewer({ piece: p, list, onSee, onClose, onChange }: { piece: Piece; list: Piece[]; onSee: (id: string) => void; onClose: () => void; onChange: () => Promise<unknown> }) {
  const { t, from, when, info } = useI18n();
  /** Which picture is looked at: of the piece itself, or (from there on) of its earlier versions. */
  const [at, setAt] = useState(0);
  const [publishing, setPublishing] = useState(false);
  const [busy, setBusy] = useState(false);
  const { copied, copy } = useCopy();
  const box = useRef<HTMLDivElement>(null);
  /** Something of its own stands over it: the keys are for that. */
  const over = useRef(false);
  over.current = publishing || busy;
  useEffect(() => setAt(0), [p.id]);

  const shots = [...p.shots, ...p.before], shot = shots[at] ?? shots[0], i = list.findIndex((x) => x.id === p.id);
  const step = (by: number) => {
    const next = list[i + by];
    if (next) onSee(next.id);
  };
  const name = p.title || whatName(p.what), mark = markOf(p), rtl = info.dir === "rtl";
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>("[data-close]")?.focus();
    return () => was?.focus?.();
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (over.current) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") step(rtl ? 1 : -1);
      else if (e.key === "ArrowRight") step(rtl ? -1 : 1);
      else if (e.key === "Tab" && box.current) {
        const all = [...box.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), video")], first = all[0], last = all.at(-1);
        if (e.shiftKey ? document.activeElement === first : document.activeElement === last) (e.preventDefault(), (e.shiftKey ? last : first)?.focus());
      } else return;
      if (e.key.startsWith("Arrow")) e.preventDefault();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const media = shots.map((s) => s.media).filter(Boolean), take = p.id.startsWith("take:") ? p.id.slice(5) : "";
  const remove = async () => {
    setBusy(true);
    const gone = take
      ? (await confirmDialog(t("gallery.del.take"), { danger: true, confirmLabel: t("common.delete") })) && (await api(`/api/studio/videos/${take}`, { method: "DELETE" }).then(() => true, (e: Error) => (notify(e.message), false)))
      : await deleteMedia(media);
    setBusy(false);
    if (!gone) return;
    await onChange();
    onClose();
    notify(t("gallery.deleted"));
  };
  const saveAll = () =>
    p.shots.forEach((s, n) =>
      window.setTimeout(() => {
        const a = document.createElement("a");
        a.href = s.file;
        a.download = "";
        document.body.append(a);
        a.click();
        a.remove();
      }, n * 400)
    );
  const used = (u: Use) =>
    u.where === "logo" || u.where === "site" ? t(`gallery.use.${u.where}`) : u.where === "article" ? t("gallery.use.article", { title: u.title }) : t(u.planned ? "gallery.use.planned" : "gallery.use.posted", { where: placeName(u), when: when(u.at) });

  const slides = p.shots.length > 1, canPublish = !!shot?.media && !slides && ["posts", "videos", "pictures"].includes(p.shelf);
  const toTeam = media.length > 0 && ["posts", "videos", "pictures"].includes(p.shelf);
  const waits = p.state === "waiting";
  const edit = p.shelf === "site" || p.shelf === "brand" || p.shelf === "articles" || (p.shelf === "pictures" && !media.length);
  const light = p.what === "logo" || p.what === "logo-dark" || p.what === "mark" || p.what === "cutout";
  const [sharing] = useState(canShare);
  const act = "w-full px-3";
  /** A finger drawn across the picture turns to the next one, the way a phone's own photos do. */
  const finger = useRef<{ x: number; y: number } | null>(null);
  const swiped = (e: React.TouchEvent) => {
    const from = finger.current, to = e.changedTouches[0];
    finger.current = null;
    if (!from || e.touches.length || shot?.video) return;
    const dx = to.clientX - from.x, dy = to.clientY - from.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const by = (dx < 0) === rtl ? -1 : 1;
    if (slides && shots[at + by] && at + by < p.shots.length) setAt(at + by);
    else step(by);
  };
  return (
    <div ref={box} role="dialog" aria-modal="true" aria-label={name} className="gallery-in fixed inset-0 z-40 overflow-y-auto bg-ink text-start md:flex md:overflow-hidden">
      {/* On a phone the picture takes the height it needs, so that what can be done with it is seen without looking for it. */}
      <div
        onTouchStart={(e) => void (finger.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null)}
        onTouchEnd={swiped}
        className="relative grid h-[var(--high)] min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center px-3 pb-6 pt-14 md:h-full md:flex-1 md:px-20 md:py-10"
        style={{ "--high": `min(64dvh, calc((100vw - 1.5rem) / ${shot?.ratio ?? 1.6} + 5rem))` } as React.CSSProperties}
      >
        <Look p={p} shot={shot} light={light} name={name} />
        {(["before", "after"] as const).map((side) => {
          const by = side === "before" ? -1 : 1, on = !!list[i + by], Arrow = side === "before" ? ChevronRight : ChevronLeft;
          // Beside the picture on a computer; over it on a phone, where a finger turns to the next one too.
          return (
            <button key={side} type="button" disabled={!on} onClick={() => step(by)} aria-label={t(side === "before" ? "gallery.prev" : "gallery.next")} className={cn("absolute top-2 grid size-10 place-items-center rounded-full text-white transition-colors enabled:hover:bg-white/15 disabled:opacity-25 md:top-1/2 md:size-12 md:-translate-y-1/2 md:disabled:hidden", list.length < 2 && "hidden", side === "before" ? "start-2 md:start-4" : "start-12 md:end-4 md:start-auto")}>
              <Arrow className="size-6 ltr:rotate-180" aria-hidden />
            </button>
          );
        })}
        <button type="button" data-close onClick={onClose} aria-label={t("common.close")} className="absolute end-2 top-2 grid size-10 place-items-center rounded-full text-white transition-colors hover:bg-white/15 md:end-5 md:top-5"><X className="size-6" /></button>
        {slides && at < p.shots.length && <p className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-ink/70 px-3 py-1 text-xs text-white">{t("gallery.slide", { n: at + 1, all: p.shots.length })}</p>}
      </div>
      <div className="min-h-[calc(100dvh-var(--high,64dvh))] space-y-5 rounded-t-2xl bg-white p-5 pb-8 md:h-full md:w-[360px] md:shrink-0 md:overflow-y-auto md:rounded-none md:p-6">
        <header>
          <h2 className="text-xl font-bold leading-snug text-slate-900 [overflow-wrap:anywhere]">{name}</h2>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500">
            {[p.title && whatName(p.what), p.at && from(p.at), p.ai && t("gallery.ai")].filter(Boolean).join(" · ")}
            {mark && p.state && <Badge color={waits ? "amber" : p.state === "online" ? "green" : "slate"}>{mark.text}</Badge>}
          </p>
        </header>

        {shots.length > 1 && (
          <div>
            {p.before.length > 0 && <h3 className="mb-2 text-sm font-medium text-slate-700">{t("gallery.before")}</h3>}
            <div className="flex flex-wrap gap-2">
              {shots.map((s, n) => (
                <button key={s.full} type="button" aria-pressed={n === at} onClick={() => setAt(n)} aria-label={slides ? t("gallery.slide", { n: n + 1, all: p.shots.length }) : n ? t("gallery.version", { n: shots.length - n }) : t("gallery.last")} className={cn("h-16 overflow-hidden rounded-md bg-slate-100 ring-offset-2 transition-shadow", n === at ? "ring-2 ring-brand-600" : "ring-1 ring-slate-200 hover:ring-brand-500")} style={{ width: 64 * Math.min(1.8, Math.max(0.56, s.ratio)) }}>
                  <img src={s.small || s.full} alt="" loading="lazy" className="size-full object-cover" />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          {waits && <Link href={p.edit} className={buttonCls("primary", cn(act, "col-span-2"))}>{t("gallery.approve")}</Link>}
          {canPublish && <button type="button" onClick={() => setPublishing(true)} className={buttonCls("primary", act)}><Send className="size-4" aria-hidden /> {t("publish.button")}</button>}
          {p.open && <a href={p.open} target="_blank" rel="noreferrer" className={buttonCls(p.what === "twin" || p.state === "online" ? "primary" : "secondary", act)}>{p.what === "twin" ? <Play className="size-4" aria-hidden /> : <ExternalLink className="size-4" aria-hidden />} {t(p.what === "twin" ? "gallery.watch" : "gallery.open")}</a>}
          {shot && p.shelf !== "site" && p.shelf !== "articles" && (
            slides ? <button type="button" onClick={saveAll} className={buttonCls("primary", cn(act, "col-span-2"))}><Download className="size-4" aria-hidden /> {t("gallery.downloadAll", { n: p.shots.length })}</button>
            : <a href={shot.file} download className={buttonCls(canPublish || waits ? "secondary" : "primary", act)}><Download className="size-4" aria-hidden /> {t("studio.download")}</a>
          )}
          {sharing && shot && p.shelf !== "articles" && p.shelf !== "site" && (
            <button type="button" onClick={() => share(shot, name, p.text).catch((e: Error) => e.name !== "AbortError" && notify(t("common.error", { status: 0 })))} className={buttonCls("secondary", act)}><Share2 className="size-4" aria-hidden /> {t("gallery.share")}</button>
          )}
          {edit && !waits && <Link href={p.edit} className={buttonCls("secondary", act)}><Pencil className="size-4" aria-hidden /> {t("gallery.edit")}</Link>}
          {toTeam && <Link href={`/office?about=${encodeURIComponent(p.id)}`} className={buttonCls("secondary", cn(act, "col-span-2"))}><MessageCircle className="size-4" aria-hidden /> {t("gallery.change")}</Link>}
        </div>

        {p.uses.length > 0 && (
          <section>
            <h3 className="mb-1.5 text-sm font-medium text-slate-700">{t("gallery.used")}</h3>
            <ul className="space-y-1 text-sm">{p.uses.map((u, n) => <li key={n}><Link href={u.href} className="text-brand-600 underline underline-offset-2">{used(u)}</Link></li>)}</ul>
          </section>
        )}
        {p.text && (
          <section>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-slate-700">{p.shelf === "articles" ? "" : t("gallery.text")}</h3>
              {p.shelf !== "articles" && (
                <button type="button" onClick={() => copy(p.text)} className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-brand-600 hover:bg-brand-50">
                  {copied === p.text ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {t("studio.copyCaption")}
                </button>
              )}
            </div>
            <p dir="auto" className="whitespace-pre-line text-[15px] leading-relaxed text-slate-800 [overflow-wrap:anywhere]">{p.text}</p>
          </section>
        )}
        {p.asked && (
          <section>
            <h3 className="mb-1.5 text-sm font-medium text-slate-700">{t("gallery.asked")}</h3>
            <p dir="auto" className="text-sm leading-relaxed text-slate-600 [overflow-wrap:anywhere]">{p.asked}</p>
          </section>
        )}
        {(media.length > 0 || take) && (
          <button type="button" onClick={remove} disabled={busy} className="flex items-center gap-1.5 rounded-lg text-sm font-medium text-red-600 hover:underline disabled:opacity-50"><Trash2 className="size-4" aria-hidden /> {t("common.delete")}</button>
        )}
      </div>
      {canPublish && <PublishModal media={publishing ? { id: shot.media, caption: p.text, kind: shot.video ? "video" : "image" } : null} onClose={() => (setPublishing(false), void onChange())} />}
    </div>
  );
}

/** The picture itself, whole. What is see-through stands on the ground it was made for. */
function Look({ p, shot, light, name }: { p: Piece; shot?: Shot; light: boolean; name: string }) {
  if (!shot)
    return (
      <div className="flex max-w-md flex-col items-center gap-4 p-6 text-center text-white">
        <Newspaper className="size-12 opacity-70" strokeWidth={1.2} aria-hidden />
        <p className="text-2xl font-bold leading-snug">{name}</p>
      </div>
    );
  if (shot.video) return <video key={shot.full} src={shot.full} poster={shot.small} controls playsInline className="max-h-full max-w-full rounded-lg bg-black" style={{ aspectRatio: shot.ratio, height: "100%" }} />;
  return <img key={shot.full} src={shot.full} alt={p.asked || p.title} className={cn("max-h-full max-w-full rounded-lg object-contain", light && "bg-white p-6")} style={{ aspectRatio: light ? undefined : shot.ratio }} />;
}
