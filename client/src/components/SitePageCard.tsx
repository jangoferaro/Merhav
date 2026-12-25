import { useEffect, useRef, useState } from "react";
import { Check, ExternalLink, Loader2, MapPin, Monitor, Plus, Smartphone, Wand2, X } from "lucide-react";
import { confirmDialog } from "../lib/dialogs";
import { api, sendEach } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useGoingUp, useNow, useSeen } from "../lib/now";
import type { Wish } from "@shared/siteLook";
import { Crew } from "./Crew";
import { shrink } from "./SiteEditor";
import { SiteLook, type SiteExample } from "./SiteLook";
import { Button, Card, ErrorText, Input, Textarea, cn } from "./ui";

const UPLOADS = "/api/studio/uploads";
type Kind = "me" | "place" | "work" | "product";
type Choice = "me" | "things" | "none";
type Picture = { name: string; url: string; w: number; h: number; mine: boolean; /** The owner is in it. */ face: boolean; /** Their own photos, to hold it against. */ beside: string[]; approved: boolean | null; note: string };
type Stage = "waiting" | "idea" | "pictures" | "building" | "looking" | "trying" | "eyes" | "again";
type Page = { id: string; version: number; status: "making" | "ready" | "live"; stage: Stage | ""; idea: string; ask: string; wrong: boolean; pictures: Picture[]; stale: boolean };
/** Where the owner pointed: how far down, where on the screen (0 to 1), and what lies there. */
type Spot = { screen: "phone" | "computer"; way: number; x: number; y: number; things: string[] };
type State = {
  on: true;
  url: string;
  canDraw: boolean;
  choice: Choice | "";
  consent: string;
  /** The kind of site they asked for, and how far its idea may go; the examples to choose from. */
  wish: Wish;
  /** What else they ask for on it, in their own words. */
  words: string;
  examples: SiteExample[];
  /** What they sell, by name: a product is called the same on the page and in the list of prices. */
  services: string[];
  photos: { id: string; kind: Kind; about: string; url: string }[];
  contact: boolean;
  left: { builds: number; changes: number; fixes: number };
  limits: { builds: number; changes: number; fixes: number };
  /** The designer's work for this month is used up: theirs, or everybody's; and the day there is some again. */
  waits: { why: "month" | "all" | "closed" | "trial"; until: number } | null;
  /** In a free month: until when it is online without a plan, and whether that day has passed. */
  month: { until: number; over: boolean } | null;
  live: Page | null;
  /** Being made, or made and not yet online. */
  page: Page | null;
  /** The last try did not come out well: a whole page, or a change to one that stands as it was. */
  failed: "" | "page" | "change";
  /** Tried as often as we do: now it is for us to look into, and there is nothing to press. */
  gaveUp: boolean;
  /** For those who pay, and this business does not yet. */
  locked: boolean;
  earlier: { id: string; version: number; updated: number }[];
  /** How they hear that it is ready, once they left the screen. */
  tell: "wa" | "mail" | "";
  tookDown?: boolean;
  /** A fault that came to the platform's people instead of the designer. */
  told?: boolean;
};

const KINDS: Kind[] = ["me", "place", "work", "product"];
const MOST_AT_ONCE = 20;
const CHOICES: Choice[] = ["me", "things", "none"];

/**
 * The page our designer builds for this business from an empty file (server/modules/atelier): the owner's photos and
 * their answer about pictures made with AI, the work while it goes on, a look at the result, a yes to every such
 * picture, and the page going online. Nothing at all where it is switched off.
 */
export function SitePageCard({ onLive }: { onLive?: (live: boolean) => void }) {
  const { t, locale, day } = useI18n(), { now } = useNow();
  const [s, setS] = useState<State | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  /** Typed, and not kept yet. */
  const [typed, setTyped] = useState<string | null>(null);

  useSeen("site", s?.page?.status === "ready" ? s.page.id : "");
  const top = useRef<HTMLDivElement>(null);
  const said = useRef<HTMLDivElement>(null);
  // An answer that comes under the edge of the screen is brought into sight.
  useEffect(() => {
    if (note || error) said.current?.scrollIntoView({ block: "nearest" });
  }, [note, error]);
  const told = useRef(false);
  // What is kept in passing, one after the other: what was typed when the field is left, what was chosen. No button waits for it, or the press that left the field would be lost; whatever is pressed next is sent after it.
  const passing = useRef<Promise<unknown>>(Promise.resolve());
  const quietly = (what: () => Promise<unknown>) => (passing.current = passing.current.then(what).catch((e) => setError((e as Error).message)));
  // The kind and the step that were chosen and are not kept yet. A slider that is played with is one choice, not twenty: it is sent a moment after the last move, and until it is kept no other answer puts the old one back.
  const wished = useRef<{ now?: Wish; sending?: Wish; wait?: ReturnType<typeof setTimeout> }>({});
  const keepWish = () => {
    const w = wished.current, wish = w.now;
    clearTimeout(w.wait);
    if (wish && w.sending !== wish) {
      w.sending = wish;
      quietly(() => api("/api/site/page/look", { method: "PUT", body: wish }).finally(() => void (w.now === wish && (w.now = undefined))));
    }
    return passing.current;
  };
  useEffect(() => () => void keepWish(), []);
  const wishFor = (wish: Wish) => {
    setError(null);
    setS((x) => x && { ...x, wish });
    clearTimeout(wished.current.wait);
    wished.current.now = wish;
    wished.current.wait = setTimeout(keepWish, 400);
  };
  const show = (r: State | { on: false }) => {
    setS(r.on ? { ...r, wish: wished.current.now ?? r.wish } : null);
    const live = r.on && !!r.live;
    if (live !== told.current) onLive?.((told.current = live));
  };
  useEffect(() => {
    api<State | { on: false }>("/api/site/page").then(show).catch(() => {});
  }, []);
  // Photos that were still on their way when the page was left.
  useGoingUp(UPLOADS, () => api<State | { on: false }>("/api/site/page").then(show).catch(() => {}));
  // While it is being made, look again every few seconds.
  const making = s?.page?.status === "making";
  useEffect(() => {
    if (!making) return;
    const id = setInterval(() => api<State | { on: false }>("/api/site/page").then(show).catch(() => {}), 5000);
    return () => clearInterval(id);
  }, [making]);
  if (!s) return null;

  const act = async (what: string, fn: () => Promise<State>) => {
    setBusy(what);
    setError(null);
    setNote(null);
    try {
      const r = await keepWish().then(fn);
      show(r);
      if (r.tookDown) setNote(t("sitePage.tookDown"));
      return r;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setBusy("");
    }
  };
  const upload = (kind: Kind, list: FileList | null) => {
    // Taken out at once: the list is emptied with the field it came from.
    const files = [...(list ?? [])].slice(0, MOST_AT_ONCE);
    if (!files.length) return;
    void act(`up-${kind}`, async () => {
      const there = await sendEach(files, UPLOADS, async (f) => {
        const m = await api<{ id: string }>(UPLOADS, { method: "POST", body: { filename: `${f.name.replace(/\.[^.]+$/, "")}.jpg`, base64: await shrink(f) } });
        return api<State>("/api/site/page/photos", { method: "POST", body: { id: m.id, kind } });
      }).catch((e: Error & { there?: State[] }) => {
        // Those that did go up are there to be seen.
        if (e.there?.length) show(e.there.at(-1)!);
        throw e;
      });
      return there.at(-1)!;
    });
  };
  const call = (p: State["photos"][number], about: string) => about.trim() !== p.about && quietly(() => api<State>("/api/site/page/photos", { method: "POST", body: { id: p.id, kind: p.kind, about: about.trim() } }).then(show));
  const keepWords = () => typed !== null && typed.trim() !== s.words && quietly(() => api<State>("/api/site/page/words", { method: "PUT", body: { words: typed } }).then((r) => (show(r), setTyped((x) => (x === typed ? null : x)))));
  const drop = async (id: string) => {
    const r = await act("drop", () => api<State>(`/api/site/page/photos/${id}`, { method: "DELETE" }));
    if (r && (r.live || r.page?.status === "ready")) setNote(t("sitePage.removeUsed"));
  };
  const choose = async (choice: Choice) => {
    // Their own likeness: they read what it means first, and say yes to exactly that.
    if (choice === "me" && s.choice !== "me") return setAsking(true);
    setAsking(false);
    if (choice === s.choice) return;
    if (s.choice === "me" && (s.live || s.page) && !(await confirmDialog(t("sitePage.withdrawConfirm")))) return;
    await act("choice", () => api<State>("/api/site/page/choice", { method: "PUT", body: { choice } }));
  };
  // What comes next stands at the top of the card, and the button that was pressed is gone: on a phone the owner would be left looking at something else.
  const up = (r: State | null) => {
    if (r && !r.told) setTimeout(() => top.current?.scrollIntoView({ block: "start" }), 60);
    return r;
  };
  const build = () => act("build", () => api<State>("/api/site/page/build", { method: "POST" })).then(up);
  const change = (id: string, ask: string) => act("change", () => api<State>("/api/site/page/change", { method: "POST", body: { id, ask } })).then(up);
  const wrong = (id: string, what: string, spot?: Spot) => act("wrong", () => api<State>("/api/site/page/wrong", { method: "POST", body: { id, what, spot } })).then(up);
  const publish = (id: string) => act("publish", () => api<State>("/api/site/page/publish", { method: "POST", body: { id } })).then(up);

  const chosen: Choice | "" = asking ? "me" : s.choice;
  /** What the owner gives: shown until there is a page, and again before a new one. */
  const material = (
    <div className="space-y-8">
      <SiteLook wish={s.wish} examples={s.examples} later={!!(s.live || s.page)} onChoose={wishFor} />
      <section>
        <label htmlFor="site-words" className="font-medium">{t("sitePage.words")}</label>
        <p className="text-sm text-slate-600">{t("sitePage.wordsHint")}</p>
        <Textarea id="site-words" rows={3} maxLength={2000} className="mt-2" placeholder={t("sitePage.wordsPh")} value={typed ?? s.words} onChange={(e) => setTyped(e.target.value)} onBlur={keepWords} />
      </section>
      <section className="space-y-2">
        <h3 className="font-medium">{t("sitePage.photos")}</h3>
        <p className="text-sm text-slate-600">{t("sitePage.photosHint")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {KINDS.map((k) => (
            <div key={k} className="rounded-xl border border-slate-200 p-3">
              <p className="text-sm font-medium">{t(`sitePage.kind.${k}`)}</p>
              <p className="text-xs text-slate-500">{t(`sitePage.kindHint.${k}`)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {s.photos.filter((p) => p.kind === k).map((p) => (
                  <span key={p.id} className={cn(k === "product" && "flex w-full items-center gap-4")}>
                    <span className="relative block shrink-0">
                      <img src={p.url} alt={p.about || t(`sitePage.kind.${k}`)} className="size-16 rounded-lg object-cover" />
                      <button type="button" aria-label={t("sitePage.removePhoto")} disabled={!!busy} onClick={() => drop(p.id)} className="absolute -end-2 -top-2 grid size-6 place-items-center rounded-full bg-slate-900 text-white">
                        <X className="size-3.5" aria-hidden />
                      </button>
                    </span>
                    {/* What it is, in their words: kept when they leave the field. */}
                    {k === "product" && <Input list="site-services" aria-label={t("sitePage.productHint")} placeholder={t("sitePage.productName")} defaultValue={p.about} maxLength={120} onBlur={(e) => call(p, e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />}
                  </span>
                ))}
                <label className={cn("grid size-16 cursor-pointer place-items-center rounded-lg border border-dashed border-slate-300 text-slate-500 focus-within:ring-2 focus-within:ring-brand-500 hover:bg-slate-50", busy && "pointer-events-none opacity-60")}>
                  {busy === `up-${k}` ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Plus className="size-5" aria-hidden />}
                  <span className="sr-only">{t("sitePage.addPhoto", { kind: t(`sitePage.kind.${k}`) })}</span>
                  <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { upload(k, e.target.files); e.target.value = ""; }} />
                </label>
              </div>
            </div>
          ))}
        </div>
        <datalist id="site-services">{s.services.map((x) => <option key={x} value={x} />)}</datalist>
        <p className="text-xs text-slate-500">{t("sitePage.people")}</p>
      </section>
      {s.canDraw && (
        <fieldset className="space-y-2">
          <legend className="font-medium">{t("sitePage.ai")}</legend>
          <p className="text-sm text-slate-600">{t("sitePage.aiHint")}</p>
          {CHOICES.map((c) => (
            <label key={c} className={cn("flex cursor-pointer items-start gap-3 rounded-xl border p-3", chosen === c ? "border-brand-500 bg-brand-50" : "border-slate-200")}>
              <input type="radio" name="site-ai" className="mt-1 size-4 shrink-0 accent-brand-600" checked={chosen === c} disabled={!!busy} onChange={() => choose(c)} />
              <span>
                <span className="block text-sm font-medium">{t(`sitePage.choice.${c}`)}</span>
                <span className="block text-sm text-slate-600">{t(`sitePage.choiceHint.${c}`)}</span>
                {c === "me" && chosen === "me" && !s.photos.some((p) => p.kind === "me") && <span className="mt-1 block text-sm font-medium text-amber-800">{t("sitePage.noFace")}</span>}
              </span>
            </label>
          ))}
          {asking && s.choice !== "me" && (
            <div className="space-y-3 rounded-xl bg-slate-50 p-4">
              <p className="text-sm text-slate-800">{s.consent}</p>
              <Button loading={busy === "choice"} disabled={!!busy} onClick={async () => { if (await act("choice", () => api<State>("/api/site/page/choice", { method: "PUT", body: { choice: "me" } }))) setAsking(false); }}>{t("sitePage.consentYes")}</Button>
            </div>
          )}
        </fieldset>
      )}
      {!s.contact && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {t("sitePage.contact")} <a href="/business" className="font-medium underline">{t("sitePage.contactGo")}</a>
        </p>
      )}
    </div>
  );
  const ready = s.contact && (!s.canDraw || (!!s.choice && !asking));

  const p = s.page, live = s.live, still = s.gaveUp || s.locked, over = !!s.month?.over;
  // Not theirs yet: what they would get, to look at. The kind they choose is kept for the day it is.
  const dream = s.locked && !live && !p && !s.photos.length && !s.choice && s.examples.length > 0;
  // What does not work can always be said: when the designer has nothing left for it this month, it comes to us.
  const fixes = s.locked ? 0 : 1;
  const wait = s.waits && !still && <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">{t(`sitePage.err.${s.waits.why}`, { date: day(s.waits.until) })}{s.waits.why === "trial" && <> <a href="/plan" className="text-brand-600 underline">{t("sitePage.plans")}</a></>}</p>;
  return (
    <Card className="space-y-5 p-5">
      <div ref={top} className="scroll-mt-44">
        <h2 className="flex items-center gap-2 font-semibold"><Wand2 className="size-4 text-brand-600" aria-hidden /> {t("sitePage.title")}</h2>
        {!live && !p && <p className="mt-1 text-sm text-slate-600">{t("sitePage.intro")}</p>}
      </div>
      {s.month && <p className={cn("rounded-xl p-4 text-sm", over ? "bg-amber-50 text-amber-900" : "bg-slate-50 text-slate-700")}>{t(over ? "sitePage.monthOver" : "sitePage.month", { date: day(s.month.until) })} <a href="/plan" className="font-medium underline">{t("sitePage.plans")}</a></p>}
      {s.locked && !over && <p className="text-sm text-slate-600">{t(live || p ? "sitePage.lockedLive" : "sitePage.locked")} {!dream && <a href="/plan" className="text-brand-600 underline">{t("sitePage.plans")}</a>}</p>}
      {(s.failed || s.gaveUp) && <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">{t(s.gaveUp ? "sitePage.err.fell" : s.failed === "change" && (live || p) ? "sitePage.failedChange" : "sitePage.failed")}</p>}

      {p?.status === "making" && (
        <section className="space-y-3 rounded-xl bg-slate-50 p-4" aria-live="polite">
          <p className="font-medium">{t(p.wrong ? "sitePage.makingFix" : p.ask ? "sitePage.makingChange" : "sitePage.making")}</p>
          <Crew people={[now?.running.find((r) => r.id === p.id)?.workers[0] ?? { id: "", name: "", avatar: "", state: "working", does: `sitePage.stage.${p.stage || "waiting"}`, tool: "", task: "" }]} />
          {p.idea && <p className="text-sm"><span className="text-slate-500">{t("sitePage.idea")}: </span>{p.idea}</p>}
          <p className="text-sm text-slate-500">{t("sitePage.canLeave")}{s.tell && ` ${t(`sitePage.hear.${s.tell}`)}`}</p>
        </section>
      )}
      {p?.status === "ready" && (
        <section className="space-y-5">
          <div>
            <p className="font-medium">{t("sitePage.ready")}</p>
            <p className="text-sm text-slate-600">{t(live ? "sitePage.readyNew" : "sitePage.readyHint")}</p>
            {p.idea && <p className="mt-2 text-sm"><span className="text-slate-500">{t("sitePage.idea")}: </span>{p.idea}</p>}
          </div>
          <Preview key={`${p.id}-preview`} page={p} left={fixes} busy={busy} onWrong={(what, spot) => wrong(p.id, what, spot)} />
          <Pictures key={`${p.id}-pictures`} page={p} busy={busy} onSay={(name, approved, why, passing) => {
            const say = () => api<State>("/api/site/page/pictures", { method: "POST", body: { id: p.id, name, approved, note: why } });
            void (passing ? quietly(() => say().then(show)) : act(Array.isArray(name) ? "pic-rest" : `pic-${name}`, say));
          }} />
          {wait || (!still && <Change key={p.id} page={p} left={s.left.changes} most={s.limits.changes} busy={busy} onAsk={(ask) => change(p.id, ask)} />)}
          {p.pictures.some((x) => x.approved !== true) && <p className="text-sm text-slate-600">{t("sitePage.waiting", { n: p.pictures.filter((x) => x.approved !== true).length })}</p>}
          {!over && <Button loading={busy === "publish"} disabled={!!busy || p.pictures.some((x) => x.approved !== true)} onClick={() => publish(p.id)}>{t("sitePage.publish")}</Button>}
        </section>
      )}

      {live && (
        <section className={cn("space-y-4", p && "border-t border-slate-200 pt-5")}>
          <div className={cn("flex flex-wrap items-center justify-between gap-3", over && "hidden")}>
            <p className="flex items-center gap-2 font-medium text-emerald-700"><Check className="size-4" aria-hidden /> {t("sitePage.live")}</p>
            <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-brand-700 underline">{t("sitePage.open")} <ExternalLink className="size-3.5" aria-hidden /></a>
          </div>
          {live.stale && !p && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              {t("sitePage.stale")} <Button variant="secondary" disabled={!!busy || !s.left.changes || still} loading={busy === "change"} onClick={() => change(live.id, "")}>{t("sitePage.staleGo")}</Button>
            </div>
          )}
          {!p && <Preview key={`${live.id}-preview`} page={live} left={fixes} busy={busy} onWrong={(what, spot) => wrong(live.id, what, spot)} />}
          {!p && (wait || (!still && <Change key={live.id} page={live} left={s.left.changes} most={s.limits.changes} busy={busy} onAsk={(ask) => change(live.id, ask)} />))}
          {!over && <Button variant="ghost" className="px-2 py-1 text-sm" disabled={!!busy} onClick={async () => { if (await confirmDialog(t("sitePage.standardConfirm"))) await act("standard", () => api<State>("/api/site/page/live", { method: "DELETE" })); }}>{t("sitePage.standard")}</Button>}
        </section>
      )}

      {dream && (
        <>
          <SiteLook wish={s.wish} examples={s.examples} later={false} onChoose={wishFor} />
          <a href="/plan" className="inline-flex items-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-brand-700">{t("sitePage.plans")}</a>
        </>
      )}
      {!live && !p && !(s.locked && !s.photos.length && !s.choice) && (
        <>
          {material}
          {wait || (!still && <Button loading={busy === "build"} disabled={!!busy || !ready || !s.left.builds} onClick={build}><Wand2 className="size-4" aria-hidden /> {t(s.failed ? "sitePage.again" : "sitePage.build")}</Button>)}
        </>
      )}
      {(live || (p && p.status !== "making")) && (
        <details className="rounded-xl border border-slate-200 p-4">
          <summary className="cursor-pointer text-sm font-medium">{t("sitePage.material")}</summary>
          <div className="mt-4 space-y-4">
            {material}
            {s.left.builds > 0 && !still && <Button variant="secondary" loading={busy === "build"} disabled={!!busy || !ready} onClick={build}>{t("sitePage.rebuild")}</Button>}
          </div>
        </details>
      )}
      {s.earlier.length > 0 && !making && (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-600">{t("sitePage.earlier")}</summary>
          <ul className="mt-2 space-y-1">
            {s.earlier.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3">
                <a href={`/api/site/page/${e.id}/preview`} target="_blank" rel="noreferrer" className="text-brand-700 underline">{t("sitePage.version", { n: e.version, date: new Date(e.updated).toLocaleDateString(locale === "it" ? "it-IT" : "he-IL") })}</a>
                <Button variant="ghost" className="px-2 py-1 text-xs" disabled={!!busy} onClick={() => publish(e.id)}>{t("sitePage.bring")}</Button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div ref={said} className="scroll-mb-6 scroll-mt-44 empty:hidden">
        {note && <p className="text-sm font-medium text-slate-800" role="status">{note}</p>}
        <ErrorText error={error} />
      </div>
    </Card>
  );
}

/** The page as a visitor sees it, small: a real phone's and a real computer's width, scrolled and pressed like the real one. Under it, "something does not work": what, and the place, pointed at on the page itself. */
function Preview({ page, left, busy, onWrong }: { page: Page; left: number; busy: string; onWrong: (what: string, spot?: Spot) => Promise<State | null> }) {
  const { t } = useI18n();
  const [on, setOn] = useState<"phone" | "computer">("phone");
  const box = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(0);
  useEffect(() => {
    if (!box.current) return;
    const o = new ResizeObserver(([e]) => setWide(e.contentRect.width));
    o.observe(box.current);
    return () => o.disconnect();
  }, []);
  const frame = useRef<HTMLIFrameElement>(null);
  const [open, setOpen] = useState(false);
  const [what, setWhat] = useState("");
  const [marking, setMarking] = useState(false);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [told, setTold] = useState(false);
  const clear = () => { setMarking(false); setSpot(null); };
  const send = async () => {
    // It came to us and not to the designer: the page stays as it is, so the answer stands where they wrote.
    if (!(await onWrong(what.trim(), spot ?? undefined))?.told) return;
    setTold(true);
    setOpen(false);
    setWhat("");
    clear();
  };
  // The page is locked away from the app: it is asked what lies there.
  const point = (x: number, y: number) => {
    const page = frame.current?.contentWindow, n = Math.random(), at: Spot = { screen: on, way: 0, x, y, things: [] };
    setMarking(false);
    const end = (s: Spot) => { removeEventListener("message", heard); clearTimeout(late); setSpot(s); };
    const heard = (e: MessageEvent) => {
      const a = e.source === page && e.data?.thisIsAt;
      if (a && a.n === n && typeof a.way === "number") end({ ...at, way: Math.min(1, Math.max(0, a.way)), things: (Array.isArray(a.things) ? a.things : []).slice(0, 6).map((x: unknown) => String(x).slice(0, 200)) });
    };
    // Without an answer nobody knows how far down it is, so nothing is marked.
    const late = setTimeout(() => { removeEventListener("message", heard); setMarking(true); }, 1500);
    addEventListener("message", heard);
    page?.postMessage({ whatIsAt: { n, x, y } }, "*");
  };
  const [w, h] = on === "phone" ? [390, 844] : [1440, 900];
  const k = Math.min(on === "phone" ? 0.8 : 1, (wide || w) / w), src = `/api/site/page/${page.id}/preview`;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {(["phone", "computer"] as const).map((x) => (
          <button key={x} type="button" aria-pressed={on === x} onClick={() => { if (x !== on) clear(); setOn(x); }} className={cn("inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm", on === x ? "border-brand-500 bg-brand-50 font-medium text-brand-800" : "border-slate-200 text-slate-600 hover:bg-slate-50")}>
            {x === "phone" ? <Smartphone className="size-4" aria-hidden /> : <Monitor className="size-4" aria-hidden />} {t(`sitePage.${x}`)}
          </button>
        ))}
        <a href={src} target="_blank" rel="noreferrer" className="ms-auto inline-flex items-center gap-1 text-sm text-brand-700 underline">{t("sitePage.openBig")} <ExternalLink className="size-3.5" aria-hidden /></a>
      </div>
      <div ref={box} dir="ltr">
        {wide > 0 && (
          <div className={cn("relative mx-auto overflow-hidden rounded-xl border bg-white", marking ? "border-brand-500 ring-2 ring-brand-500" : "border-slate-300")} style={{ width: Math.floor(w * k), height: Math.floor(h * k) }}>
            <iframe ref={frame} key={`${page.id}-${on}`} src={src} title={t("sitePage.preview")} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" style={{ width: w, height: h, border: 0, transform: `scale(${k})`, transformOrigin: "0 0" }} />
            {marking && (
              <button type="button" aria-label={t("sitePage.wrongTap")} className="absolute inset-0 cursor-crosshair bg-brand-500/10" onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect(), keys = e.detail === 0;
                point(keys ? 0.5 : Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), keys ? 0.5 : Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
              }} />
            )}
            {/* Marked: the page stands still under the pin, so that the pin stays where it was put. */}
            {spot && <div className="absolute inset-0"><MapPin className="absolute size-9 -translate-x-1/2 -translate-y-full fill-red-600 text-white drop-shadow" style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }} aria-hidden /></div>}
          </div>
        )}
      </div>
      {!open ? (
        left > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" disabled={!!busy} aria-expanded={false} onClick={() => (setTold(false), setOpen(true))}>{t("sitePage.wrong")}</Button>
            <p role="status" className="text-sm font-medium text-emerald-800">{told && t("sitePage.told")}</p>
          </div>
        )
      ) : (
        <form className="space-y-3 rounded-xl border border-slate-200 p-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <p className="text-sm text-slate-600">{t("sitePage.wrongHint")}</p>
          <div>
            <label htmlFor={`wrong-${page.id}`} className="mb-1 block font-medium">{t("sitePage.wrongWhat")}</label>
            <Textarea id={`wrong-${page.id}`} rows={2} maxLength={1500} value={what} placeholder={t("sitePage.wrongPh")} onChange={(e) => setWhat(e.target.value)} />
          </div>
          <div className="space-y-2" aria-live="polite">
            <p className="text-sm text-slate-600">{t(spot ? "sitePage.wrongMarked" : marking ? "sitePage.wrongTap" : "sitePage.wrongWhere")}</p>
            {!marking && <Button type="button" variant="secondary" disabled={!!busy} onClick={() => { setSpot(null); setMarking(!spot); box.current?.scrollIntoView({ block: "nearest" }); }}><MapPin className="size-4" aria-hidden /> {t(spot ? "sitePage.wrongAgain" : "sitePage.wrongMark")}</Button>}
          </div>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={busy === "wrong"} disabled={!!busy || what.trim().length < 3}>{t("sitePage.wrongGo")}</Button>
            <Button type="button" variant="ghost" disabled={!!busy} onClick={() => { setOpen(false); clear(); }}>{t("sitePage.wrongClose")}</Button>
          </div>
        </form>
      )}
    </div>
  );
}

/**
 * Every picture made with AI, and the owner's yes or no: only they know what the place really looks like. Those made
 * out of their own photos are asked about one by one, large, beside the photo; the rest are seen together, small, and
 * one yes is enough for all that are right.
 */
function Pictures({ page, busy, onSay }: { page: Page; busy: string; onSay: (name: string | string[], approved: boolean | null, note: string, /** Said when the field is left, on the way to another button. */ passing?: boolean) => void }) {
  const { t } = useI18n();
  const [why, setWhy] = useState<Record<string, string>>({});
  // A yes from before holds (an earlier version, an earlier visit): those wait folded, and only what is new is asked about.
  const [before] = useState(() => new Set(page.pictures.filter((x) => x.approved === true).map((x) => x.name)));
  if (!page.pictures.length) return null;
  const list = (some: Picture[]) => (
      <ul className="grid gap-4 sm:grid-cols-2">
        {some.map((x) => (
          <li key={x.name} className={cn("space-y-2 rounded-xl border p-3", x.approved === true ? "border-emerald-300" : x.approved === false ? "border-red-300" : "border-slate-200")}>
            <a href={x.url} target="_blank" rel="noreferrer" className="block rounded-lg bg-slate-200">
              <img src={x.url} alt={t("sitePage.picture", { n: page.pictures.indexOf(x) + 1 })} width={x.w} height={x.h} loading="lazy" className="mx-auto h-56 w-auto max-w-full object-contain" />
            </a>
            {x.beside.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500">{t("sitePage.beside")}</span>
                {x.beside.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt={t("sitePage.beside")} className="size-14 rounded-lg object-cover" /></a>)}
              </div>
            )}
            <p className="text-sm font-medium">{t(x.face ? "sitePage.askFace" : "sitePage.askThing")}</p>
            <div className="flex gap-2">
              <Button variant={x.approved === true ? "primary" : "secondary"} className="flex-1" aria-pressed={x.approved === true} disabled={!!busy} loading={busy === `pic-${x.name}`} onClick={() => onSay(x.name, x.approved === true ? null : true, "")}>{t(x.face ? "sitePage.yesFace" : "sitePage.yes")}</Button>
              <Button variant={x.approved === false ? "danger" : "secondary"} aria-pressed={x.approved === false} disabled={!!busy} onClick={() => onSay(x.name, x.approved === false ? null : false, why[x.name] ?? x.note)}>{t("sitePage.no")}</Button>
            </div>
            {x.approved === false && said(x)}
          </li>
        ))}
      </ul>
  );
  const said = (x: Picture) => (
    <div>
      <label htmlFor={`why-${x.name}`} className="mb-1 block text-sm">{t("sitePage.noWhy")}</label>
      <Textarea id={`why-${x.name}`} rows={2} maxLength={400} value={why[x.name] ?? x.note} onChange={(e) => setWhy({ ...why, [x.name]: e.target.value })} onBlur={() => (why[x.name] ?? x.note) !== x.note && onSay(x.name, false, why[x.name], true)} />
    </div>
  );
  const small = (some: Picture[]) => {
    const rest = some.filter((x) => x.approved === null).map((x) => x.name);
    return (
      <div className="space-y-3">
        <p className="text-sm font-medium">{t("sitePage.askThing")}</p>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {some.map((x, n) => (
            <li key={x.name} className={cn("space-y-2 rounded-xl border p-2", x.approved === true ? "border-emerald-300" : x.approved === false ? "col-span-2 border-red-300" : "border-slate-200")}>
              <a href={x.url} target="_blank" rel="noreferrer" className="block rounded-lg bg-slate-200">
                <img src={x.url} alt={t("sitePage.picture", { n: n + 1 })} width={x.w} height={x.h} loading="lazy" className="mx-auto h-36 w-auto max-w-full object-contain" />
              </a>
              <div className="flex gap-2">
                <Button variant={x.approved === true ? "primary" : "secondary"} className="flex-1 px-0" aria-pressed={x.approved === true} aria-label={`${t("sitePage.yes")}: ${t("sitePage.picture", { n: n + 1 })}`} disabled={!!busy} loading={busy === `pic-${x.name}`} onClick={() => onSay(x.name, x.approved === true ? null : true, "")}><Check className="size-4" aria-hidden /></Button>
                <Button variant={x.approved === false ? "danger" : "secondary"} className="flex-1 px-0" aria-pressed={x.approved === false} aria-label={`${t("sitePage.no")}: ${t("sitePage.picture", { n: n + 1 })}`} disabled={!!busy} onClick={() => onSay(x.name, x.approved === false ? null : false, why[x.name] ?? x.note)}><X className="size-4" aria-hidden /></Button>
              </div>
              {x.approved === false && said(x)}
            </li>
          ))}
        </ul>
        {rest.length > 1 && <Button variant="secondary" loading={busy === "pic-rest"} disabled={!!busy} onClick={() => onSay(rest, true, "")}>{t(rest.length === some.length ? "sitePage.yesAll" : "sitePage.yesRest")}</Button>}
      </div>
    );
  };
  const asked = page.pictures.filter((x) => !before.has(x.name)), held = page.pictures.filter((x) => before.has(x.name));
  const both = (some: Picture[]) => {
    const own = some.filter((x) => x.mine || x.face), things = some.filter((x) => !x.mine && !x.face);
    return <div className="space-y-5">{own.length > 0 && list(own)}{things.length > 0 && small(things)}</div>;
  };
  return (
    <section className="space-y-3">
      {asked.length > 0 && (
        <div>
          <h3 className="font-medium">{t("sitePage.check")}</h3>
          <p className="text-sm text-slate-600">{t("sitePage.checkHint")}</p>
        </div>
      )}
      {asked.length > 0 && both(asked)}
      {held.length > 0 && (
        <details className="rounded-xl border border-slate-200 p-4">
          <summary className="cursor-pointer text-sm font-medium">{t("sitePage.held", { n: held.length })}</summary>
          <div className="mt-4">{both(held)}</div>
        </details>
      )}
    </section>
  );
}

/** "What to change?", in the owner's own words. */
function Change({ page, left, most, busy, onAsk }: { page: Page; left: number; most: number; busy: string; onAsk: (ask: string) => void }) {
  const { t } = useI18n();
  const [ask, setAsk] = useState("");
  const refused = page.pictures.some((x) => x.approved === false);
  // Nothing to write in where nothing can be sent.
  if (!left) return <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-700">{t("sitePage.err.changes", { n: most })}</p>;
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); onAsk(ask); }}>
      <label htmlFor={`ask-${page.id}`} className="block font-medium">{t("sitePage.change")}</label>
      <Textarea id={`ask-${page.id}`} rows={3} maxLength={2000} value={ask} placeholder={t("sitePage.changePh")} onChange={(e) => setAsk(e.target.value)} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="secondary" loading={busy === "change"} disabled={!!busy || (!ask.trim() && !refused)}>{t(refused && !ask.trim() ? "sitePage.fix" : "sitePage.changeGo")}</Button>
        <span className="text-sm text-slate-500">{t("sitePage.left", { n: left })}</span>
      </div>
    </form>
  );
}
