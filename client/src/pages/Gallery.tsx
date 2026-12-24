import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowRight, Images, Pencil, Play, Plus, Search, Upload } from "lucide-react";
import { SHELVES, isPiece, type Gallery, type Piece, type Shelf, type What } from "@shared/gallery";
import type { MessageKey } from "@shared/i18n";
import type { NowKind, NowRun } from "@shared/now";
import { api, fileToBase64, sendEach } from "../lib/api";
import { notify } from "../lib/dialogs";
import { markOf, placeFor, rowsOf, shelfName, whatName } from "../lib/gallery";
import { useI18n } from "../lib/i18n";
import { useGoingUp, useNow } from "../lib/now";
import { visit } from "../lib/place";
import { GalleryViewer } from "../components/GalleryViewer";
import { useNowWords } from "../lib/nowWords";
import { BigTile, Covers, Face, ICON, colorsOf } from "../components/Tiles";
import { Button, ErrorText, Input, Spinner, buttonCls, cn } from "../components/ui";

/** Where each kind is made. Pictures are chosen from the phone or the computer right here. */
const MADE: Record<Shelf, string> = { brand: "/brand", site: "/site", posts: "/studio#post", videos: "/studio#video", pictures: "", articles: "/blog", apps: "/apps", docs: "/brain" };
/** What is being made this moment stands with its kind already (the site is there by itself). */
const MAKING: Partial<Record<NowKind, Shelf>> = { image: "pictures", post: "posts", posts: "posts", video: "videos", moments: "videos", clips: "videos", music: "videos", twin: "videos", logo: "brand", brand: "brand", article: "articles", app: "apps" };
/** Read more than looked at. */
const READ: Shelf[] = ["articles", "apps", "docs"];
const UPLOADS = "/api/studio/uploads";
/** From this many pieces on, looking for one by its words is quicker than scrolling. */
const MANY = 24;
/** And from this many of one kind on, it is worth telling posts from stories. */
const SORTED = 9;

/**
 * Everything made for the business in one place. Eight categories, always the same ones in the same places, each with its
 * latest pictures and how many there are; inside one there is nothing but that kind, and one button to make another.
 * (The user, 24 Dec 2026: "categories inside the assets, because everything must, must, must be simple to operate".)
 */
export default function GalleryPage() {
  const { t } = useI18n();
  const { now } = useNow();
  const [g, setG] = useState<Gallery | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [words, setWords] = useState("");
  const [only, setOnly] = useState<What | null>(null);
  const [, go] = useLocation();
  const q = new URLSearchParams(useSearch()), kind = SHELVES.find((s) => s === q.get("kind")), see = q.get("see") ?? "";
  const files = useRef<HTMLInputElement>(null);
  const [box, width] = useWidth();

  const load = () => api<Gallery>("/api/gallery").then((x) => (setG(x), setError(null)), (e: Error) => setError(e.message));
  const up = useGoingUp(UPLOADS, load), sending = up ? t("gallery.uploading", { n: Math.min(up.n + 1, up.of), all: up.of }) : "";
  useEffect(() => void load(), []);
  // Something was just finished, here or anywhere else: it takes its place by itself.
  const over = now?.done.map((d) => d.id).join() ?? null, was = useRef(over);
  useEffect(() => {
    if (was.current !== null && over !== was.current) void load();
    was.current = over;
  }, [over]);
  // A category opens from its top.
  useEffect(() => {
    setOnly(null);
    setWords("");
    document.querySelector("main")?.scrollTo(0, 0);
  }, [kind]);

  const address = (x: { kind?: Shelf; see?: string }) => {
    const s = new URLSearchParams({ ...(x.kind && { kind: x.kind }), ...(x.see && { see: x.see }) }).toString();
    return `/gallery${s ? `?${s}` : ""}`;
  };
  /** Opened from here: the phone's own "back" closes it, and so does the cross. */
  const opened = useRef(false);
  const open = (id: string) => (opened.current = true, go(address({ kind, see: id })));
  const close = () => (opened.current ? window.history.back() : go(address({ kind }), { replace: true }), (opened.current = false));

  const said = words.trim().toLowerCase();
  const all = g?.pieces ?? [];
  const list = useMemo(
    () => all.filter((p) => (!kind || p.shelf === kind) && (!only || p.what === only) && (!said || [p.title, p.text, p.asked, whatName(p.what), shelfName(p.shelf)].some((s) => s.toLowerCase().includes(said)))),
    [g, kind, only, said]
  );
  /** What was added last, of what is looked at. */
  const latest = useMemo(() => all.filter((p) => p.shelf === "posts" || p.shelf === "videos" || p.shelf === "pictures").sort((a, b) => b.at - a.at).slice(0, 24), [g]);
  const piece = see ? all.find((p) => isPiece(p, see)) : undefined;
  useEffect(() => {
    if (!g || !see || piece) return;
    // A piece that was made a moment ago may not be in what was read before; one that is not there after reading again is gone.
    let left = false;
    void api<Gallery>("/api/gallery").then((x) => {
      if (left) return;
      setG(x);
      if (x.pieces.some((p) => isPiece(p, see))) return;
      notify(t("gallery.gone"));
      go(address({ kind }), { replace: true });
    }, () => {});
    return () => void (left = true);
  }, [!g, see, !piece]);

  const upload = async (chosen: File[]) => {
    if (!chosen.length) return;
    const here = visit();
    try {
      await sendEach(chosen, UPLOADS, async (f) => api(UPLOADS, { body: { filename: f.name, base64: await fileToBase64(f) } }));
      // Whoever has gone on to another page stays there.
      if (kind !== "pictures" && visit() === here) go(address({ kind: "pictures" }));
    } catch (e) {
      if (visit() === here) notify((e as Error).message);
    }
  };
  const pick = () => files.current?.click();

  if (!g) return error ? <div className="mx-auto max-w-6xl p-4 md:p-6"><ErrorText error={error} /></div> : <Spinner />;
  const making = (s?: Shelf) => (now?.running ?? []).filter((r) => (s ? MAKING[r.kind] === s : !!MAKING[r.kind] && !READ.includes(MAKING[r.kind]!)));
  const on = (s: Shelf) => all.filter((p) => p.shelf === s);
  const phone = width < PHONE, sorts = kind && on(kind).length >= SORTED ? [...new Set(on(kind).map((p) => p.what))] : [];
  const find = (kind ? on(kind).length : all.length) > MANY && (
    <label className={cn("relative block w-full md:w-72", kind && "mb-5")}>
      <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
      <Input type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder={t("gallery.search")} aria-label={t("gallery.search")} className="ps-9" />
    </label>
  );
  const adding = (s: Shelf) => {
    const I = s === "pictures" ? Upload : s === "brand" || s === "site" ? Pencil : Plus, inside = <><I className="size-4" aria-hidden /> {t(`gallery.new.${s}` as MessageKey)}</>;
    return MADE[s] ? <Link href={MADE[s]} className={buttonCls("primary", "shrink-0")}>{inside}</Link> : <Button className="shrink-0" loading={!!sending} onClick={pick}>{sending || inside}</Button>;
  };
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <input ref={files} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => (void upload([...(e.target.files ?? [])].slice(0, 20)), (e.target.value = ""))} />
      <div ref={box}>
        {kind ? (
          <>
            <Head title={shelfName(kind)} up={address({})} side={adding(kind)} />
            {sorts.length > 1 && (
              <div role="group" aria-label={shelfName(kind)} className="mb-5 flex flex-wrap gap-1.5">
                {[null, ...sorts].map((w) => (
                  <button key={w ?? "all"} type="button" aria-pressed={only === w} onClick={() => setOnly(w)} className={cn("rounded-full border px-3 py-1.5 text-sm font-medium transition-colors", only === w ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-brand-500")}>
                    {w ? t(`gallery.whats.${w}` as MessageKey) : t("gallery.all")}
                  </button>
                ))}
              </div>
            )}
            {find}
            {kind === "brand" && <Brand g={g} />}
            {list.length || (making(kind).length && !said && !only) ? (
              <Many pieces={list} making={said || only ? [] : making(kind)} width={width} onOpen={open} />
            ) : said ? (
              <p className="py-10 text-center text-slate-500">{t("gallery.none")}</p>
            ) : (
              <Nothing shelf={kind} onPick={pick} />
            )}
          </>
        ) : (
          <>
            <Head title={t("gallery.title")} sub={t(all.length ? "gallery.subtitle" : "gallery.start")} side={<Button variant="secondary" className="shrink-0" loading={!!sending} onClick={pick}>{!sending && <Upload className="size-4" aria-hidden />} {sending || t("gallery.new.pictures")}</Button>} />
            <ul className="grid grid-cols-2 gap-2.5 md:gap-4 lg:grid-cols-4">
              {SHELVES.map((s) => <li key={s}><Category shelf={s} pieces={on(s)} making={making(s).length > 0} g={g} href={address({ kind: s })} onPick={pick} /></li>)}
            </ul>
            {width > 0 && (latest.length > 0 || making().length > 0) && (
              <section className="mt-8">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
                  <h2 className="text-lg font-bold text-slate-900">{t("gallery.latest")}</h2>
                  {find}
                </div>
                {!said ? <Many pieces={latest} making={making()} width={width} onOpen={open} rows={phone ? 3 : 2} /> : list.length ? <Many pieces={list} making={[]} width={width} onOpen={open} /> : <p className="py-10 text-center text-slate-500">{t("gallery.none")}</p>}
              </section>
            )}
          </>
        )}
      </div>
      {piece && <GalleryViewer piece={piece} list={[kind || said ? list : latest, [piece]].find((l) => l.some((p) => p.id === piece.id))!} onSee={(id) => go(address({ kind, see: id }), { replace: true })} onClose={close} onChange={load} />}
    </div>
  );
}

function Head({ title, sub, up, side }: { title: string; sub?: string; up?: string; side: ReactNode }) {
  const { t } = useI18n();
  return (
    <header className="mb-5">
      {/* On a phone the way back stands at the top of every page already. */}
      {up && <Link href={up} className="mb-1 hidden items-center gap-1 text-sm font-medium text-brand-600 hover:underline md:inline-flex"><ArrowRight className="size-4 ltr:rotate-180" aria-hidden /> {t("gallery.title")}</Link>}
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 text-2xl font-bold text-slate-900">{title}</h1>
        {side}
      </div>
      {sub && <p className="mt-1 text-slate-600">{sub}</p>}
    </header>
  );
}

/** One category: its latest pictures, its name and how many there are; with nothing in it yet, the way to the first one. */
function Category({ shelf, pieces, making, g, href, onPick }: { shelf: Shelf; pieces: Piece[]; making: boolean; g: Gallery; href: string; onPick: () => void }) {
  const { t, num } = useI18n();
  const waits = pieces.some((p) => p.state === "waiting"), busy = making || pieces.some((p) => p.state === "making"), none = !pieces.length && !busy;
  return (
    <BigTile
      name={shelfName(shelf)}
      side={pieces.length ? num(pieces.length) : undefined}
      icon={ICON[shelf]}
      first={none ? t(`gallery.first.${shelf}` as MessageKey) : undefined}
      badge={waits || busy ? { text: t(waits ? "gallery.state.waiting" : "gallery.state.making"), waits } : null}
      to={none ? MADE[shelf] : href}
      onPress={none && !MADE[shelf] ? onPick : undefined}
    >
      {pieces.length > 0 && <Covers shelf={shelf} pieces={pieces} g={g} />}
    </BigTile>
  );
}

/** An empty category that was opened by its address: what it is for, and the way to the first one. */
function Nothing({ shelf, onPick }: { shelf: Shelf; onPick: () => void }) {
  const { t } = useI18n();
  const I = ICON[shelf], inside = <><Plus className="size-4" aria-hidden /> {t(`gallery.first.${shelf}` as MessageKey)}</>;
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-slate-300 py-14">
      <I className="size-12 text-brand-600" strokeWidth={1.2} aria-hidden />
      {MADE[shelf] ? <Link href={MADE[shelf]} className={buttonCls("secondary")}>{inside}</Link> : <Button variant="secondary" onClick={onPick}>{inside}</Button>}
    </div>
  );
}

/** How wide the page is, kept up to date. */
function useWidth() {
  const [el, set] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!el) return;
    setWidth(el.clientWidth);
    const o = new ResizeObserver(() => setWidth(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, [el]);
  return [set, width] as const;
}
const PHONE = 600;
const ratioOf = (p: Piece) => placeFor(p.shots[0]?.ratio ?? 1.5);

/** All of one kind, or all that was found: what is looked at in rows (or in the first few of them), what is read under it. */
function Many({ pieces, making, width, onOpen, rows }: { pieces: Piece[]; making: NowRun[]; width: number; onOpen: (id: string) => void; rows?: number }) {
  const phone = width < PHONE, gap = phone ? 10 : 14, high = phone ? 170 : 230;
  const seen = pieces.filter((p) => !READ.includes(p.shelf)), read = pieces.filter((p) => READ.includes(p.shelf)), looked = making.filter((r) => !READ.includes(MAKING[r.kind]!));
  return (
    <div className="space-y-6">
      {width > 0 && (seen.length > 0 || looked.length > 0) && (
        <div className="flex flex-col" style={{ gap: gap + 6 }}>
          {looked.length > 0 && <div className="flex flex-wrap" style={{ gap }}>{looked.map((r) => <Making key={r.id} run={r} high={high * 0.7} />)}</div>}
          {rowsOf(seen.map(ratioOf), width, high, gap).slice(0, rows).map((r) => (
            <div key={seen[r.from].id} className="flex" style={{ gap }}>
              {seen.slice(r.from, r.to).map((p) => <Tile key={p.id} p={p} high={r.height} onOpen={onOpen} />)}
            </div>
          ))}
        </div>
      )}
      {(read.length > 0 || making.length > looked.length) && <Texts pieces={read} making={making.filter((r) => !looked.includes(r))} onOpen={onOpen} />}
    </div>
  );
}

const TONE = { wait: "bg-orange text-ink", live: "bg-white/95 text-brand-700", plain: "bg-white/95 text-slate-700" };
function Tile({ p, high, onOpen }: { p: Piece; high: number; onOpen: (id: string) => void }) {
  const { t, from } = useI18n();
  const mark = markOf(p), shot = p.shots[0], name = p.title || whatName(p.what), narrow = high * ratioOf(p) < 130;
  return (
    <button type="button" onClick={() => onOpen(p.id)} className="group shrink-0 snap-start text-start" style={{ width: high * ratioOf(p) }}>
      <span className={cn("relative block overflow-hidden rounded-lg ring-1 ring-black/5 transition-shadow group-hover:shadow-md group-focus-visible:shadow-md", p.what === "logo-light" ? "bg-brand-700" : p.what === "logo" ? "bg-white" : "bg-slate-100")} style={{ height: high }}>
        <Face p={p} />
        {shot?.video && <span className="absolute inset-0 m-auto grid size-10 place-items-center rounded-full bg-ink/70 text-white"><Play className="size-5 translate-x-px fill-current" aria-hidden /></span>}
        {p.shots.length > 1 && <span className="absolute bottom-1.5 end-1.5 flex items-center gap-1 rounded-full bg-ink/70 px-2 py-0.5 text-xs font-medium text-white"><Images className="size-3" aria-hidden /> {p.shots.length}</span>}
        {mark && <span className={cn("absolute start-1.5 top-1.5 max-w-[calc(100%-0.75rem)] truncate rounded-full px-2 py-0.5 text-xs font-medium shadow-sm", TONE[mark.tone])}>{narrow && mark.tone === "wait" ? t("gallery.mark.wait") : mark.text}</span>}
      </span>
      <span className="mt-1.5 block truncate text-sm font-medium text-slate-800">{name}</span>
      {(p.title || p.at > 0) && <span className="block truncate text-xs text-slate-500">{[p.title && whatName(p.what), p.at && from(p.at)].filter(Boolean).join(" · ")}</span>}
    </button>
  );
}

/** On its shelf while it is being made. */
function Making({ run, high }: { run: NowRun; high: number }) {
  const w = useNowWords();
  return (
    <Link href={run.href.startsWith("/gallery") ? "/office" : run.href} className="flex shrink-0 snap-start flex-col justify-between rounded-lg border border-dashed border-orange bg-white p-3" style={{ width: high, height: high }}>
      <span className="now-dot size-2.5 rounded-full bg-orange" aria-hidden />
      <span className="min-w-0">
        <span className="line-clamp-3 block text-sm font-medium text-slate-900">{w.run(run)}</span>
        <span className="mt-0.5 line-clamp-2 block text-xs text-slate-500">{w.step(run) || run.title}</span>
      </span>
    </Link>
  );
}

/** Articles, forms and documents: their names are what they are known by. */
function Texts({ pieces, making, onOpen }: { pieces: Piece[]; making: NowRun[]; onOpen: (id: string) => void }) {
  const { from } = useI18n();
  const w = useNowWords();
  const card = "flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-2.5 text-start transition-colors hover:border-brand-500";
  return (
    <div className="grid gap-2 md:grid-cols-2 md:gap-3 lg:grid-cols-3">
      {making.map((r) => (
        <div key={r.id} className={cn(card, "border-dashed border-orange hover:border-orange")}>
          <span className="grid size-14 shrink-0 place-items-center"><span className="now-dot size-2.5 rounded-full bg-orange" aria-hidden /></span>
          <span className="min-w-0"><span className="block truncate font-medium text-slate-900">{w.run(r)}</span><span className="block truncate text-sm text-slate-500">{w.step(r) || r.title}</span></span>
        </div>
      ))}
      {pieces.map((p) => {
        const mark = markOf(p);
        const inside = (
          <>
            <span className="block size-14 shrink-0 overflow-hidden rounded-lg"><Face p={p} /></span>
            <span className="min-w-0">
              <span className="line-clamp-2 block font-medium leading-snug text-slate-900">{p.title || whatName(p.what)}</span>
              <span className="mt-0.5 block truncate text-sm text-slate-500">{[whatName(p.what), from(p.at), mark?.text].filter(Boolean).join(" · ")}</span>
            </span>
          </>
        );
        return p.shelf === "articles" ? <button key={p.id} type="button" onClick={() => onOpen(p.id)} className={card}>{inside}</button> : <Link key={p.id} href={p.edit} className={card}>{inside}</Link>;
      })}
    </div>
  );
}

/** What the brand is made of: its colours and its letters. */
function Brand({ g }: { g: Gallery }) {
  const { t } = useI18n();
  if (!g.brand) return null;
  return (
    <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
      <span role="img" aria-label={t("gallery.brand.colors")} className="flex gap-1.5">
        {colorsOf(g).map((c) => <span key={c} className="size-8 rounded-lg ring-1 ring-black/10 md:size-9" style={{ background: c }} />)}
      </span>
      <span>{t("gallery.brand.fonts", { names: g.brand.fonts.join(", ") })}</span>
    </div>
  );
}
