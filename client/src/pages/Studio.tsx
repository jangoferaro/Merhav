import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Ban, Check, Clapperboard, Copy, Download, Images, Loader2, Music, Pencil, Send, Share2, Smartphone, Square, Video, VolumeX, Wand2, type LucideIcon } from "lucide-react";
import type { Gallery } from "@shared/gallery";
import type { MessageKey } from "@shared/i18n";
import type { Format, Parts, Picture } from "@shared/studio";
import { PhotoPick, photosIn } from "../components/PhotoPick";
import { EMPTY, PieceEditor, type Edited, type Layout } from "../components/PieceEditor";
import { PublishModal } from "../components/PublishModal";
import { Face } from "../components/Tiles";
import { TwinCard } from "../components/TwinCard";
import { VideoClips } from "../components/VideoClips";
import { Button, Card, ErrorText, Input, Label, PageHeader, Spinner, buttonCls, cn, inputCls } from "../components/ui";
import { api } from "../lib/api";
import { useCopy } from "../lib/copy";
import { notify } from "../lib/dialogs";
import { canShare, share, smallOf, whatName } from "../lib/gallery";
import { useI18n } from "../lib/i18n";
import { useNow } from "../lib/now";
import { useHash } from "../lib/place";

/** What is made here. The address names it (/studio#story), so a button anywhere can lead right to it. */
const MAKES: { key: Format | "video"; icon: LucideIcon }[] = [
  { key: "post", icon: Square },
  { key: "story", icon: Smartphone },
  { key: "reel", icon: Clapperboard },
  { key: "video", icon: Video },
];
const PICTURES: { key: Picture; icon: LucideIcon }[] = [
  { key: "new", icon: Wand2 },
  { key: "mine", icon: Images },
  { key: "none", icon: Ban },
];
/** For whoever does not know what to write about. */
const STARTS = ["tip", "service", "question", "us"] as const;
const STEPS: Record<Picture, string[]> = { new: ["words", "picture", "page"], mine: ["words", "page"], none: ["words", "page"] };

type Made = { id: string; kind: "image" | "video"; title: string; caption: string; meta: { format?: Format; layout?: Layout; parts?: Parts; music?: string }; created_at: number };
type Room = { used: number; limit: number; imageGen: boolean; branded: boolean };
/** What is being asked for: it stays when another format is chosen. */
type Draft = { topic: string; picture?: Picture; photoIds: string[]; wish: string };
const BLANK: Draft = { topic: "", photoIds: [], wish: "" };
/** What was asked for last on this device: whoever leaves the page and comes back sees the same steps. */
let latest: { format: Format; picture: Picture } | null = null;

/**
 * The studio: what to make, what it is about, one press. One thing at a time: the question, the team at work, or the
 * piece that came out of it, with everything that can be done with it.
 */
export default function Studio() {
  const { t } = useI18n();
  const hash = useHash(), kind = MAKES.find((m) => m.key === hash)?.key ?? "post";
  const [, go] = useLocation();
  const opened = new URLSearchParams(useSearch()).get("piece");
  const [room, setRoom] = useState<Room | null>(null);
  const [g, setG] = useState<Gallery | null>(null);
  const [piece, setPiece] = useState<Made | null>(null);
  const [without, setWithout] = useState(false);
  /** Asked for here and not answered yet. */
  const [asking, setAsking] = useState<{ format: Format; picture: Picture } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState(BLANK);

  const load = () => Promise.all([api<Room>("/api/studio").then(setRoom), api<Gallery>("/api/gallery").then(setG)]);
  useEffect(() => void load(), []);
  // Opened from the gallery, to correct it.
  useEffect(() => {
    if (opened) api<Made>(`/api/studio/piece/${opened}`).then((m) => (setPiece(m), setWithout(false)), (e: Error) => notify(e.message));
  }, [opened]);

  /** Being made for this person, also when they asked for it before they left the page and came back. */
  const { now } = useNow(), run = now?.running.find((r) => r.mine && r.stage.startsWith("studio.stage."));
  const was = useRef<typeof run>(undefined);
  useEffect(() => {
    const over = was.current;
    was.current = run;
    if (!over || run || asking) return;
    // It ended while nobody here waited for the answer.
    const end = now?.done.find((d) => d.id === over.id), id = end?.ok ? end.href.split("media:")[1] : "";
    void load();
    if (id && !piece) void api<Made>(`/api/studio/piece/${id}`).then((m) => (setPiece(m), setWithout(latest?.picture === "new" && !m.meta.parts?.photoIds.length)), () => {});
    if (end && !end.ok) setError(t(`now.fail.${over.kind}` as MessageKey));
  }, [run]);

  if (!room || !g) return <Spinner />;
  const photos = photosIn(g.pieces), last = g.pieces.filter((p) => (p.shelf === "posts" || p.shelf === "videos") && p.shots[0]).slice(0, 6);
  const fresh = () => {
    setPiece(null);
    setError(null);
    if (opened) go("/studio" + window.location.hash, { replace: true });
  };
  const left = room.limit - room.used, full = left <= 0;

  const make = async (ask: { format: Format; topic: string; picture: Picture; photoIds: string[]; wish: string }) => {
    latest = { format: ask.format, picture: ask.picture };
    setAsking(ask);
    setError(null);
    try {
      const made = await api<{ piece: Made; without: boolean }>("/api/studio/make", { body: ask });
      setPiece(made.piece);
      setWithout(made.without);
      setDraft(BLANK);
      void load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAsking(null);
    }
  };
  const compose = async (format: Format, { parts: { photoIds, color, accent, ...copy }, layout }: Edited, replaces?: string) => {
    setPiece(await api<Made>("/api/studio/create", { body: { format, layout, photoIds, copy, replaces, ...(!room.branded && { color, accent }) } }));
    setWithout(false);
    void load();
  };

  const working = asking ?? (run && !piece ? latest ?? { format: run.kind === "clips" ? ("reel" as const) : ("post" as const), picture: "none" as const } : null);
  return (
    <div className="mx-auto max-w-4xl p-6">
      <PageHeader title={t("studio.title")} subtitle={t("studio.subtitle")} />
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">
        {MAKES.map(({ key, icon: I }) => {
          const on = kind === key && !piece;
          return (
            <Link key={key} href={`/studio#${key}`} onClick={() => (setPiece(null), setError(null))} aria-current={on || undefined} className={cn("flex items-center gap-2.5 rounded-xl border p-3 transition-colors md:block md:p-4", on ? "border-brand-600 bg-brand-50" : "border-slate-200 bg-white hover:border-brand-500")}>
              <I className="size-5 shrink-0 text-brand-600 md:size-6" strokeWidth={1.6} aria-hidden />
              <span className="block font-medium leading-tight text-slate-900 md:mt-2.5">{t(`studio.make.${key}` as MessageKey)}</span>
              <span className="mt-0.5 hidden text-sm leading-snug text-slate-600 md:block">{t(`studio.make.${key}.text` as MessageKey)}</span>
            </Link>
          );
        })}
      </div>

      {piece ? (
        <Result key={piece.id} piece={piece} without={without} photos={photos} branded={room.branded} onChange={(e) => compose(piece.meta.format ?? "post", e, piece.id)} onMusic={(m) => (setPiece(m), void load())} onAdded={load} onAnother={fresh} />
      ) : kind === "video" ? (
        <div className="space-y-4">
          <VideoClips onClipDone={load} />
          <TwinCard />
        </div>
      ) : working ? (
        <Working format={working.format} picture={working.picture} stage={run?.stage ?? ""} />
      ) : (
        <Ask key={kind} format={kind} draft={draft} onDraft={(x) => setDraft((d) => ({ ...d, ...x }))} photos={photos} room={room} full={full} left={left} error={error} onMake={make} onSelf={(e) => compose(kind, e)} onAdded={load} />
      )}

      {last.length > 0 && (
        <section className="mt-8">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="font-semibold text-slate-900">{t("studio.last")}</h2>
            <Link href="/gallery" className="text-sm font-medium text-brand-600 underline underline-offset-2">{t("studio.all")}</Link>
          </div>
          <div className="grid grid-cols-3 gap-2 md:grid-cols-6 md:gap-3">
            {last.map((p) => (
              <Link key={p.id} href={`/gallery?see=${encodeURIComponent(p.id)}`} aria-label={p.title || whatName(p.what)} className="group block overflow-hidden rounded-lg border border-slate-200 bg-white transition-colors hover:border-brand-500">
                <span className="block aspect-[4/5]"><Face p={p} /></span>
              </Link>
            ))}
          </div>
        </section>
      )}
      <p className="mt-6 text-sm text-slate-600">{t("studio.else")} <Link href="/office" className="font-medium text-brand-600 underline underline-offset-2">{t("studio.else.ask")}</Link></p>
    </div>
  );
}

/** What it is about and which picture: that is all the team needs. */
function Ask({ format, draft, onDraft, photos, room, full, left, error, onMake, onSelf, onAdded }: {
  format: Format;
  draft: Draft;
  onDraft: (x: Partial<Draft>) => void;
  photos: ReturnType<typeof photosIn>;
  room: Room;
  full: boolean;
  left: number;
  error: string | null;
  onMake: (ask: { format: Format; topic: string; picture: Picture; photoIds: string[]; wish: string }) => void;
  onSelf: (e: Edited) => Promise<void>;
  onAdded: () => Promise<unknown>;
}) {
  const { t, num } = useI18n();
  const { topic, photoIds, wish } = draft;
  const can = PICTURES.filter((p) => p.key !== "new" || room.imageGen);
  const picture = draft.picture ?? (room.imageGen ? "new" : photos.length ? "mine" : "none");
  const [self, setSelf] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);
  const [missing, setMissing] = useState<"studio.needTopic" | "studio.needPhoto" | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  if (self)
    return (
      <Card className="p-5 md:p-6">
        <PieceEditor
          format={format} start={{ ...EMPTY, photoIds, scenes: format === "reel" ? [{ headline: "", sub: "" }] : [] }} layout={photoIds.length ? "photo" : "bold"} photos={photos} branded={room.branded} busy={busy} error={wrong} save={t(`studio.go.${format}` as MessageKey)} onAdded={onAdded}
          onCancel={() => setSelf(false)}
          onSave={async (e) => {
            setBusy(true);
            setWrong(null);
            await onSelf(e).catch((x: Error) => setWrong(x.message));
            setBusy(false);
          }}
        />
      </Card>
    );
  const most = format === "reel" ? 5 : 1;
  /** Pressed with something still missing: the page says what, instead of a button that does not answer. */
  const go = () => {
    const lacks = topic.trim().length < 2 ? "studio.needTopic" : picture === "mine" && !photoIds.length ? "studio.needPhoto" : null;
    setMissing(lacks);
    if (lacks === "studio.needTopic") box.current?.focus();
    if (!lacks) onMake({ format, topic: topic.trim(), picture, photoIds: picture === "mine" ? photoIds.slice(-most) : [], wish: picture === "new" ? wish.trim() : "" });
  };
  return (
    <Card className="space-y-5 p-5 md:p-6">
      <div>
        <Label>{t("studio.topic")}</Label>
        <textarea ref={box} rows={3} value={topic} onChange={(e) => (setMissing(null), onDraft({ topic: e.target.value }))} placeholder={t("studio.topicPh")} maxLength={2000} className={inputCls} />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="me-1 text-sm text-slate-500">{t("studio.starts")}</span>
          {STARTS.map((s) => (
            <button key={s} type="button" onClick={() => (onDraft({ topic: t(`studio.start.${s}.text` as MessageKey) }), box.current?.focus())} className="rounded-full border border-slate-200 px-3 py-1 text-sm text-slate-700 transition-colors hover:border-brand-500 hover:bg-brand-50">{t(`studio.start.${s}` as MessageKey)}</button>
          ))}
        </div>
      </div>
      <div role="group" aria-label={t("studio.picture")}>
        <p className="mb-1.5 text-sm font-medium text-slate-700">{t("studio.picture")}</p>
        <div className={cn("grid gap-2", can.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
          {can.map(({ key, icon: I }) => (
            <button key={key} type="button" aria-pressed={picture === key} onClick={() => onDraft({ picture: key })} className={cn("flex flex-col items-center gap-1.5 rounded-lg border px-2 py-3 text-center text-sm font-medium leading-tight transition-colors", picture === key ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200 text-slate-700 hover:border-brand-500")}>
              <I className="size-5" strokeWidth={1.6} aria-hidden /> {t(`studio.picture.${key}` as MessageKey)}
            </button>
          ))}
        </div>
        {picture === "new" && (
          <div className="mt-3">
            <p className="mb-1.5 text-sm text-slate-600">{t("studio.picture.new.text")}</p>
            <Input value={wish} onChange={(e) => onDraft({ wish: e.target.value })} maxLength={600} aria-label={t("studio.wish")} placeholder={t("studio.wish")} />
          </div>
        )}
        {picture === "mine" && (
          <div className="mt-3">
            {most > 1 && <p className="mb-1.5 text-sm text-slate-600">{t("studio.picks")}</p>}
            <PhotoPick photos={photos} chosen={photoIds.slice(-most)} most={most} onChange={(ids) => (setMissing(null), onDraft({ photoIds: ids }))} onAdded={onAdded} />
          </div>
        )}
      </div>
      <ErrorText error={missing ? t(missing) : error} />
      <div>
        <Button className="w-full py-3 text-base" disabled={full} onClick={go}>{t(`studio.go.${format}` as MessageKey)}</Button>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
          <button type="button" onClick={() => setSelf(true)} className="flex items-center gap-1.5 font-medium text-brand-600 underline underline-offset-2"><Pencil className="size-3.5" aria-hidden /> {t("studio.self")}</button>
          {full ? (
            <span className="text-red-700">{t("studio.full")} <Link href="/plan" className="font-medium underline underline-offset-2">{t("studio.more")}</Link></span>
          ) : left <= 10 ? (
            <span className="text-slate-500">{t(left === 1 ? "studio.leftOne" : "studio.left", { n: num(left) })}</span>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

/** The team at it: what is done, what is being done, what comes next. */
function Working({ format, picture, stage }: { format: Format; picture: Picture; stage: string }) {
  const { t } = useI18n();
  const last = format === "reel" ? "film" : "page", at = stage.replace("studio.stage.", "") || "words";
  const steps = STEPS[at === "picture" ? "new" : picture].map((s) => (s === "page" ? last : s)), here = Math.max(0, steps.indexOf(at));
  return (
    <Card className="p-6 md:p-8">
      <ol className="mx-auto max-w-sm space-y-4" aria-live="polite">
        {steps.map((s, i) => (
          <li key={s} className={cn("flex items-center gap-3 text-lg", i > here && "text-slate-400", i === here && "font-bold text-slate-900", i < here && "text-slate-600")}>
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", i < here ? "bg-emerald-50 text-emerald-700" : i === here ? "bg-brand-50 text-brand-600" : "border border-slate-200")}>
              {i < here ? <Check className="size-4" strokeWidth={2.5} aria-hidden /> : i === here ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            </span>
            {t(`studio.stage.${s}` as MessageKey)}
          </li>
        ))}
      </ol>
      <p className="mx-auto mt-6 max-w-sm text-sm text-slate-600">{t("studio.leave")}</p>
    </Card>
  );
}

/** What came out, as large as there is room for, and what can be done with it. */
function Result({ piece: p, without, photos, branded, onChange, onMusic, onAdded, onAnother }: {
  piece: Made;
  without: boolean;
  photos: ReturnType<typeof photosIn>;
  branded: boolean;
  onChange: (e: Edited) => Promise<void>;
  onMusic: (m: Made) => void;
  onAdded: () => Promise<unknown>;
  onAnother: () => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { copied, copy } = useCopy();
  const [sharing] = useState(canShare);
  const file = `/api/studio/media/${p.id}/file`, format = p.meta.format ?? "post", tall = format !== "post";
  const during = async (what: string, work: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    await work().catch((e: Error) => setError(e.message));
    setBusy("");
  };
  const music = (none: boolean) => during(none ? "none" : "music", async () => onMusic(await api<Made>(`/api/studio/media/${p.id}/music`, { body: { none } })));
  return (
    <Card className="grid gap-6 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:p-6">
      <div className="md:sticky md:top-4 md:self-start">
        {p.kind === "video" ? (
          <video src={file} poster={smallOf(p.id)} controls playsInline className="mx-auto max-h-[62dvh] rounded-lg bg-black" style={{ aspectRatio: "9 / 16" }} />
        ) : (
          <img src={file} alt={p.title} className={cn("mx-auto rounded-lg border border-slate-100", tall ? "max-h-[62dvh]" : "w-full")} style={{ aspectRatio: tall ? "9 / 16" : "4 / 5" }} />
        )}
      </div>
      <div className="min-w-0">
        {editing && p.meta.parts ? (
          <PieceEditor format={format} start={p.meta.parts} layout={p.meta.layout ?? "photo"} photos={photos} branded={branded} busy={busy === "save"} error={error} save={t("studio.update")} onSave={(e) => during("save", () => onChange(e))} onCancel={() => setEditing(false)} onAdded={onAdded} />
        ) : (
          <div className="space-y-4">
            <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900"><Check className="size-5 text-emerald-600" strokeWidth={2.5} aria-hidden /> {t(`studio.ready.${format}` as MessageKey)}</h2>
            {without && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{t("studio.noPicture")}</p>}
            <div className="grid grid-cols-2 gap-2">
              <Button onClick={() => setPublishing(true)}><Send className="size-4" aria-hidden /> {t("publish.button")}</Button>
              {sharing ? (
                <Button variant="secondary" onClick={() => share(file, p.title, p.caption).catch((e: Error) => e.name !== "AbortError" && notify(t("common.error", { status: 0 })))}><Share2 className="size-4" aria-hidden /> {t("gallery.share")}</Button>
              ) : (
                <a href={`${file}?download=1`} className={buttonCls("secondary")}><Download className="size-4" aria-hidden /> {t("studio.download")}</a>
              )}
              {p.meta.parts && <Button variant="secondary" className="col-span-2" onClick={() => setEditing(true)}><Pencil className="size-4" aria-hidden /> {t("studio.change")}</Button>}
              {sharing && <a href={`${file}?download=1`} className={buttonCls("secondary", "col-span-2")}><Download className="size-4" aria-hidden /> {t("studio.download")}</a>}
            </div>
            {p.kind === "video" && format === "reel" && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" onClick={() => music(false)} loading={busy === "music"} disabled={!!busy}><Music className="size-4" aria-hidden /> {t(p.meta.music ? "studio.musicOther" : "studio.musicAdd")}</Button>
                {p.meta.music && <Button variant="ghost" onClick={() => music(true)} loading={busy === "none"} disabled={!!busy}><VolumeX className="size-4" aria-hidden /> {t("studio.musicNone")}</Button>}
              </div>
            )}
            <ErrorText error={error} />
            {p.caption && (
              <section>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium text-slate-700">{t("studio.caption")}</h3>
                  <button type="button" onClick={() => copy(p.caption)} className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-brand-600 hover:bg-brand-50">{copied === p.caption ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {t(copied === p.caption ? "common.copied" : "studio.copyCaption")}</button>
                </div>
                <p dir="auto" className="whitespace-pre-line text-[15px] leading-relaxed text-slate-800 [overflow-wrap:anywhere]">{p.caption}</p>
              </section>
            )}
            {p.meta.music && <p className="text-xs text-slate-500">{t("studio.musicNote")}</p>}
            <button type="button" onClick={onAnother} className="text-sm font-medium text-brand-600 underline underline-offset-2">{t("studio.another")}</button>
          </div>
        )}
      </div>
      <PublishModal media={publishing ? { id: p.id, caption: p.caption, kind: p.kind } : null} onClose={() => setPublishing(false)} />
    </Card>
  );
}
