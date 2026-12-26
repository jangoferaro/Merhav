import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { Ban, Check, Clapperboard, Copy, Download, Images, Lightbulb, Music, Pencil, Send, Share2, Smartphone, Square, Video, VolumeX, Wand2, type LucideIcon } from "lucide-react";
import type { Gallery } from "@shared/gallery";
import type { MessageKey } from "@shared/i18n";
import type { NowRun } from "@shared/now";
import { FILM_PHOTOS, POSTER_PHOTOS, type FilmRoom, type Format, type Idea, type IdeaRoom, type Parts, type Picture, type PosterRoom } from "@shared/studio";
import type { StyleParts, StyleRoom } from "@shared/styles";
import { AtWork, Hands, Meanwhile } from "../components/AtWork";
import { PhotoPick, photosIn } from "../components/PhotoPick";
import { EMPTY, PieceEditor, type Edited, type Layout } from "../components/PieceEditor";
import { PublishModal } from "../components/PublishModal";
import { Face } from "../components/Tiles";
import { BackToStyles, StyleAsk, StyleFix, StyleGallery, styleNamed } from "../components/Styles";
import { TwinCard } from "../components/TwinCard";
import { VideoClips } from "../components/VideoClips";
import { Button, Card, ErrorText, Input, Label, PageHeader, Spinner, buttonCls, cn, inputCls } from "../components/ui";
import { takeAsk } from "../lib/talk";
import { api } from "../lib/api";
import { useCopy } from "../lib/copy";
import { notify } from "../lib/dialogs";
import { canShare, share, smallOf, whatName } from "../lib/gallery";
import { useI18n } from "../lib/i18n";
import { poke, useNow } from "../lib/now";
import { useHash } from "../lib/place";
import { useWork, type Work } from "../lib/work";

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

type Made = { id: string; kind: "image" | "video"; title: string; caption: string; meta: { format?: Format; layout?: Layout; parts?: Parts; music?: string; film?: string; poster?: string; style?: StyleParts }; created_at: number };
type Room = { used: number; limit: number; imageGen: boolean; branded: boolean; film: FilmRoom; poster: PosterRoom; ideas: IdeaRoom; styles: StyleRoom };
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
  const asked = new URLSearchParams(useSearch()), opened = asked.get("piece"), style = styleNamed(asked.get("style"));
  const [plain, setPlain] = useState(false);
  const [room, setRoom] = useState<Room | null>(null);
  const [g, setG] = useState<Gallery | null>(null);
  const [piece, setPiece] = useState<Made | null>(null);
  const [without, setWithout] = useState(false);
  const [draft, setDraft] = useState<Draft>(BLANK);
  useEffect(() => {
    const topic = takeAsk();
    if (topic) setDraft({ ...BLANK, topic });
  }, []);

  const load = () => Promise.all([api<Room>("/api/studio").then(setRoom), api<Gallery>("/api/gallery").then(setG)]);
  useEffect(() => void load(), []);
  // Opened from the gallery, to correct it.
  useEffect(() => {
    if (opened) api<Made>(`/api/studio/piece/${opened}`).then((m) => (setPiece(m), setWithout(false)), (e: Error) => notify(e.message));
  }, [opened]);

  /** Being made for this person, also when they asked for it before they left the page and came back. A piece they have open meanwhile, or a video, is not taken from under their hands. */
  const shown = !piece && kind !== "video";
  const work = useWork<{ piece: Made; without: boolean }>("/api/studio/make", (made) => {
    if (shown) {
      setPiece(made.piece);
      setWithout(made.without);
    }
    setDraft(BLANK);
    void load();
  }, { shown });

  /** A film in a style they chose by looking. */
  const styled = useWork<Made>("/api/studio/style", (made) => {
    if (shown) {
      setPiece(made);
      setWithout(false);
    }
    setDraft(BLANK);
    void load();
  }, { shown });

  /** Ideas for whoever has none; what was found while they were away is kept with the room. */
  const ideas = useWork<IdeaRoom>("/api/studio/ideas", (found) => setRoom((r) => r && { ...r, ideas: found }), { late: true, shown });

  /** Our director's film: it is made in the background, and stands on the board under its own name. */
  const filming = room?.film.now ?? null, board = useNow().now, onIt = filming ? board?.running.find((r) => r.id === filming.id) : undefined;
  const [asking, setAsking] = useState(false), [refused, setRefused] = useState<string | null>(null);
  // The idea shows as soon as there is one; and when the board says it is over, the film itself.
  useEffect(() => {
    if (!filming) return;
    api<Room>("/api/studio").then((r) => {
      setRoom(r);
      if (r.film.now || r.film.last?.id !== filming.id) return;
      void load();
      if (r.film.last.ok && kind === "reel" && !piece) api<Made>(`/api/studio/piece/${r.film.last.media}`).then((m) => (setPiece(m), setWithout(false), setDraft(BLANK)), (e: Error) => notify(e.message));
    }, () => {});
  }, [filming?.id, onIt?.workers[0]?.does, !!onIt]);

  /** The same for a post or a story our designer draws, or the change she makes of the piece that is open. */
  const drawing = room?.poster.now.find((p) => (piece ? p.of === piece.id : !p.of && p.format === kind)) ?? null, atIt = drawing ? board?.running.find((r) => r.id === drawing.id) : undefined;
  useEffect(() => {
    if (!drawing) return;
    api<Room>("/api/studio").then((r) => {
      setRoom(r);
      const last = r.poster.last.find((l) => l.id === drawing.id);
      if (!last) return;
      void load();
      if (last.ok) api<Made>(`/api/studio/piece/${last.media}`).then((m) => (setPiece(m), setWithout(false), !last.of && setDraft(BLANK)), (e: Error) => notify(e.message));
    }, () => {});
  }, [drawing?.id, atIt?.workers.find((w) => w.state === "working")?.does, !!atIt]);

  if (!room || !g) return <Spinner />;
  const photos = photosIn(g.pieces), last = g.pieces.filter((p) => (p.shelf === "posts" || p.shelf === "videos") && p.shots[0]).slice(0, 6);
  const fresh = () => {
    setPiece(null);
    work.setError(null);
    styled.setError(null);
    if (opened || style) go("/studio" + window.location.hash, { replace: true });
  };
  const left = room.limit - room.used, full = left <= 0;

  const make = (ask: { format: Format; topic: string; picture: Picture; photoIds: string[]; wish: string }) => {
    setRefused(null);
    if (ask.format !== "reel" && directs(room, ask.format)) {
      setAsking(true);
      return void api<PosterRoom>("/api/studio/poster", { body: { ...ask } })
        .then((poster) => (setRoom({ ...room, poster }), poke(0)), (e: Error) => setRefused(e.message))
        .finally(() => setAsking(false));
    }
    if (directs(room, ask.format)) {
      setAsking(true);
      return void api<FilmRoom>("/api/studio/film", { body: { topic: ask.topic, picture: ask.picture, photoIds: ask.photoIds, wish: ask.wish } })
        .then((film) => (setRoom({ ...room, film }), poke(0)), (e: Error) => setRefused(e.message))
        .finally(() => setAsking(false));
    }
    latest = { format: ask.format, picture: ask.picture };
    void work.start(ask);
  };
  const compose = async (format: Format, { parts: { photoIds, color, accent, ...copy }, layout }: Edited, replaces?: string) => {
    setPiece(await api<Made>("/api/studio/create", { body: { format, layout, photoIds, copy, replaces, ...(!room.branded && { color, accent }) } }));
    setWithout(false);
    void load();
  };

  const change = async (id: string, ask: string) => {
    const poster = await api<PosterRoom>(`/api/studio/poster/${id}/change`, { body: { ask } });
    setRoom({ ...room, poster });
    poke(0);
  };

  const undone = kind !== "video" && (kind === "reel" ? room.film.on && room.film.last && !room.film.last.ok && "film.failed" : room.poster.last.some((l) => l.format === kind && !l.ok && !l.of) && "poster.failed");
  const working = work.busy && (latest ?? { format: work.run?.kind === "clips" ? ("reel" as const) : ("post" as const), picture: "none" as const });
  return (
    <div className="mx-auto max-w-4xl p-6">
      <PageHeader title={t("studio.title")} subtitle={t("studio.subtitle")} />
      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-3">
        {MAKES.map(({ key, icon: I }) => {
          const on = kind === key && !piece;
          return (
            <Link key={key} href={`/studio#${key}`} onClick={() => (setPiece(null), setPlain(false), work.setError(null), styled.setError(null))} aria-current={on || undefined} className={cn("flex items-center gap-2.5 rounded-xl border p-3 transition-colors md:block md:p-4", on ? "border-brand-600 bg-brand-50" : "border-slate-200 bg-white hover:border-brand-500")}>
              <I className="size-5 shrink-0 text-brand-600 md:size-6" strokeWidth={1.6} aria-hidden />
              <span className="block font-medium leading-tight text-slate-900 md:mt-2.5">{t(`studio.make.${key}` as MessageKey)}</span>
              <span className="mt-0.5 hidden text-sm leading-snug text-slate-600 md:block">{t(`studio.make.${key}.text` as MessageKey)}</span>
            </Link>
          );
        })}
      </div>

      {piece ? (
        <Result key={piece.id} piece={piece} without={without} photos={photos} branded={room.branded} onChange={(e) => compose(piece.meta.format ?? "post", e, piece.id)} canChange={room.poster.open.includes(piece.id)} changing={drawing ? { run: atIt } : null} failed={room.poster.last.some((l) => l.of === piece.id && !l.ok)} onAsk={(ask) => change(piece.id, ask)} onMusic={(m) => (setPiece(m), void load())} onStyled={(m) => (setPiece(m), void load())} onAdded={load} onAnother={fresh} />
      ) : kind === "video" ? (
        <div className="space-y-4">
          <VideoClips onClipDone={load} />
          <TwinCard />
        </div>
      ) : kind === "reel" && filming ? (
        <AtWork run={onIt} first={["film.stage.waiting"]}>{filming.idea && <p dir="auto" className="mx-auto mt-6 max-w-sm font-medium text-slate-900">{t("film.idea", { idea: filming.idea })}</p>}</AtWork>
      ) : drawing ? (
        <AtWork run={atIt} first={["poster.stage.words", "poster.stage.building", "poster.stage.eyes", "poster.stage.again"]}>{drawing.idea && <p dir="auto" className="mx-auto mt-6 max-w-sm font-medium text-slate-900">{t("poster.idea", { idea: drawing.idea })}</p>}</AtWork>
      ) : working ? (
        <AtWork run={work.run} first={["now.step.words", ...(working.picture === "new" ? ["now.step.picture" as const] : []), working.format === "reel" ? "now.step.film" : "now.step.page"]} />
      ) : kind === "reel" && styled.busy ? (
        <AtWork run={styled.run} first={["now.step.script", "now.step.film"]} />
      ) : kind === "reel" && room.styles.on && style ? (
        <StyleAsk key={style} style={style} topic={draft.topic} photoIds={draft.photoIds} photos={photos} left={room.styles.left} full={full} error={styled.error} onTopic={(topic) => setDraft((d) => ({ ...d, topic }))} onPhotos={(photoIds) => setDraft((d) => ({ ...d, photoIds }))} onAdded={load} onMake={(photoIds) => void styled.start({ style, topic: draft.topic.trim(), photoIds })} />
      ) : kind === "reel" && room.styles.on && !plain ? (
        <StyleGallery left={room.styles.left} error={styled.error} onPlain={() => setPlain(true)} />
      ) : (
        <>
        {kind === "reel" && room.styles.on && <p className="mb-3"><BackToStyles onClick={() => setPlain(false)} /></p>}
        <Ask key={kind} format={kind} draft={draft} onDraft={(x) => setDraft((d) => ({ ...d, ...x }))} photos={photos} room={room} ideas={ideas} full={full} left={left} busy={asking} error={refused ?? work.error ?? (undone ? t(undone) : null)} onMake={make} onSelf={(e) => compose(kind, e)} onAdded={load} />
        </>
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

/** Whether this piece is made from nothing, by our director or our designer. */
const directs = (room: Room, format: Format) => ((r) => r.on && r.left > 0)(format === "reel" ? room.film : room.poster);

/** What it is about and which picture: that is all the team needs. */
function Ask({ format, draft, onDraft, photos, room, ideas, full, left, busy: asking, error, onMake, onSelf, onAdded }: {
  format: Format;
  draft: Draft;
  onDraft: (x: Partial<Draft>) => void;
  photos: ReturnType<typeof photosIn>;
  room: Room;
  ideas: Work;
  full: boolean;
  left: number;
  busy: boolean;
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
  const made = directs(room, format), most = made ? (format === "reel" ? FILM_PHOTOS : POSTER_PHOTOS) : format === "reel" ? 5 : 1;
  /** Pressed with something still missing: the page says what, instead of a button that does not answer. */
  const go = () => {
    const lacks = topic.trim().length < 2 ? "studio.needTopic" : picture === "mine" && !photoIds.length ? "studio.needPhoto" : null;
    setMissing(lacks);
    if (lacks === "studio.needTopic") box.current?.focus();
    if (!lacks) onMake({ format, topic: topic.trim(), picture, photoIds: picture === "mine" ? photoIds.slice(-most) : [], wish: picture === "new" ? wish.trim() : "" });
  };
  return (
    <Card className="space-y-5 p-5 md:p-6">
      {(format === "reel" ? room.film.on : room.poster.on) && <p className="text-[15px] leading-relaxed text-slate-700">{t(`${format === "reel" ? "film" : "poster"}.${made ? "text" : "used"}`)}</p>}
      <div>
        <Label>{t("studio.topic")}</Label>
        <textarea ref={box} rows={topic.length > 110 ? 6 : 3} value={topic} onChange={(e) => (setMissing(null), onDraft({ topic: e.target.value }))} placeholder={t("studio.topicPh")} maxLength={2000} className={cn(inputCls, "md:h-24")} />
        {room.ideas.on && (room.ideas.left > 0 || room.ideas.list.length > 0 || ideas.busy) ? (
          <Ideas room={room.ideas} work={ideas} topic={topic} onAsk={() => void ideas.start({ format })} onPick={(i) => (setMissing(null), onDraft({ topic: i.ask }))} />
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="me-1 text-sm text-slate-500">{t("studio.starts")}</span>
            {STARTS.map((s) => (
              <button key={s} type="button" onClick={() => (onDraft({ topic: t(`studio.start.${s}.text` as MessageKey) }), box.current?.focus())} className="rounded-full border border-slate-200 px-3 py-1 text-sm text-slate-700 transition-colors hover:border-brand-500 hover:bg-brand-50">{t(`studio.start.${s}` as MessageKey)}</button>
            ))}
          </div>
        )}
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
        <Button className="w-full py-3 text-base" disabled={full} loading={asking} onClick={go}>{t(`studio.go.${format}` as MessageKey)}</Button>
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

/** Three ideas out of the business itself. Choosing one only writes it into the box: nothing is made, and nothing is spent, until they press below. */
function Ideas({ room, work, topic, onAsk, onPick }: { room: IdeaRoom; work: Work; topic: string; onAsk: () => void; onPick: (i: Idea) => void }) {
  const { t } = useI18n();
  if (work.busy)
    return <div className="mt-3 rounded-xl border border-slate-200 px-4 py-6"><Hands run={work.run} first={["now.step.ideas"]} /></div>;
  const more = room.left > 0 && (
    <button type="button" onClick={onAsk} className={cn("flex items-center gap-1.5 text-sm font-medium transition-colors", room.list.length ? "text-brand-600 underline underline-offset-2" : "rounded-full border border-brand-600 px-4 py-1.5 text-brand-700 hover:bg-brand-50")}>
      <Lightbulb className="size-4" strokeWidth={1.6} aria-hidden /> {t(room.list.length ? "studio.ideas.more" : "studio.ideas.go")}
    </button>
  );
  if (!room.list.length)
    return (
      <div className="mt-2.5">
        <div className="flex flex-wrap items-center gap-2.5"><span className="text-sm text-slate-600">{t("studio.starts")}</span>{more}</div>
        <ErrorText error={work.error} />
      </div>
    );
  return (
    <div className="mt-3">
      <p className="mb-2 text-sm text-slate-600">{t("studio.ideas.pick")}</p>
      <div className="grid gap-2 md:grid-cols-3">
        {room.list.map((i) => {
          const on = topic === i.ask;
          return (
            <button key={i.ask} type="button" dir="auto" aria-pressed={on} onClick={() => onPick(i)} className={cn("flex flex-col rounded-xl border px-3.5 py-3 text-start transition-colors", on ? "border-brand-600 bg-brand-50" : "border-slate-200 hover:border-brand-500")}>
              <span className="font-medium leading-snug text-slate-900">{i.title}</span>
              {i.why && <span className="mt-0.5 text-sm leading-snug text-slate-600">{i.why}</span>}
            </button>
          );
        })}
      </div>
      <div className="mt-2.5">{more || <p className="text-sm text-slate-500">{t("studio.ideas.enough")}</p>}</div>
      <ErrorText error={work.error} />
    </div>
  );
}

/** What came out, as large as there is room for, and what can be done with it. */
function Result({ piece: p, without, photos, branded, canChange, changing, failed, onAsk, onChange, onMusic, onStyled, onAdded, onAnother }: {
  piece: Made;
  without: boolean;
  photos: ReturnType<typeof photosIn>;
  branded: boolean;
  /** Drawn by our designer, who can still change it; the change she is at; and that the last one came to nothing. */
  canChange: boolean;
  changing: { run?: NowRun } | null;
  failed: boolean;
  onAsk: (ask: string) => Promise<void>;
  onChange: (e: Edited) => Promise<void>;
  onMusic: (m: Made) => void;
  onStyled: (m: Made) => void;
  onAdded: () => Promise<unknown>;
  onAnother: () => void;
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [wish, setWish] = useState<string | null>(null);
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
  const music = useWork<Made>(`/api/studio/media/${p.id}/music`, onMusic), [none, setNone] = useState(false);
  const styling = useWork<Made>(`/api/studio/style/${p.id}`, onStyled);
  const change = (none: boolean) => (setNone(none), void music.start({ none }));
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
        {changing ? (
          <div className="py-4 md:py-10"><Hands run={changing.run} first={["poster.stage.building"]} /></div>
        ) : editing && p.meta.parts ? (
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
              {canChange && wish === null && <Button variant="secondary" className="col-span-2" onClick={() => setWish("")}><Pencil className="size-4" aria-hidden /> {t("poster.change")}</Button>}
              {sharing && <a href={`${file}?download=1`} className={buttonCls("secondary", "col-span-2")}><Download className="size-4" aria-hidden /> {t("studio.download")}</a>}
            </div>
            {canChange && wish !== null && (
              <div>
                <Label>{t("poster.change.what")}</Label>
                <textarea rows={3} autoFocus value={wish} onChange={(e) => setWish(e.target.value)} maxLength={1000} placeholder={t("poster.change.ph")} aria-label={t("poster.change.what")} className={inputCls} />
                <div className="mt-2 flex gap-2">
                  <Button loading={busy === "ask"} onClick={() => (wish.trim().length < 2 ? setError(t("poster.needAsk")) : during("ask", () => onAsk(wish.trim()).then(() => setWish(null))))}>{t("poster.change.go")}</Button>
                  <Button variant="ghost" onClick={() => (setWish(null), setError(null))}>{t("common.cancel")}</Button>
                </div>
              </div>
            )}
            {p.meta.style && <StyleFix parts={p.meta.style} work={styling} />}
            {p.kind === "video" && format === "reel" && !p.meta.film && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="ghost" onClick={() => change(false)} loading={music.busy && !none} disabled={music.busy}><Music className="size-4" aria-hidden /> {t(p.meta.music ? "studio.musicOther" : "studio.musicAdd")}</Button>
                {p.meta.music && <Button variant="ghost" onClick={() => change(true)} loading={music.busy && none} disabled={music.busy}><VolumeX className="size-4" aria-hidden /> {t("studio.musicNone")}</Button>}
                <Meanwhile on={music.busy} className="basis-full" />
              </div>
            )}
            <ErrorText error={styling.error ?? music.error ?? error ?? (failed ? t("poster.failed") : null)} />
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
            <button type="button" onClick={onAnother} className="text-sm font-medium text-brand-600 underline underline-offset-2">{t(p.meta.style ? "style.other" : "studio.another")}</button>
          </div>
        )}
      </div>
      <PublishModal media={publishing ? { id: p.id, caption: p.caption, kind: p.kind } : null} onClose={() => setPublishing(false)} />
    </Card>
  );
}
