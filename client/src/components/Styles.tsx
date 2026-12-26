import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, ArrowRight, Images, Palette, Pencil } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { STYLE, STYLES, isSign, type StyleKey, type StyleParts, type StyleWords } from "@shared/styles";
import { motionOff } from "../lib/motion";
import { useI18n } from "../lib/i18n";
import { Meanwhile } from "./AtWork";
import { PhotoPick, type photosIn } from "./PhotoPick";
import { Button, Card, ErrorText, Input, Label, cn, inputCls } from "./ui";
import type { Work } from "../lib/work";

/** In the order in which they are worth seeing: no two that look alike beside each other. */
const SHOWN: StyleKey[] = ["circle", "behind", "collage", "crayon", "cinema", "type", "magazine", "orbit", "wash", "chat", "list", "riso", "fold"];
export const styleNamed = (x: string | null) => STYLES.find((s) => s === x) ?? null;
const name = (k: StyleKey) => `style.${k}` as MessageKey;

/** A film that plays by itself while it is on the screen, without sound; a still where motion was switched off. */
function Playing({ k, className }: { k: StyleKey; className?: string }) {
  const { locale } = useI18n(), v = useRef<HTMLVideoElement>(null), at = `/styles/${locale === "it" ? "it" : "he"}/${k}`;
  useEffect(() => {
    const el = v.current;
    if (!el || motionOff()) return;
    const io = new IntersectionObserver(([e]) => void (e.isIntersecting ? el.play().catch(() => {}) : el.pause()), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, [at]);
  return <video ref={v} src={`${at}.mp4`} poster={`${at}.jpg`} muted loop playsInline preload="none" aria-hidden tabIndex={-1} className={cn("block aspect-[9/16] w-full bg-slate-100 object-cover", className)} />;
}

/** How far down the gallery they were when they opened a style: whoever comes back to look on finds the same place. */
let place = 0;
const page = () => document.querySelector("main");

/** Every style, moving: one is chosen by looking at it. */
export function StyleGallery({ left, error, onPlain }: { left: number; error: string | null; onPlain: () => void }) {
  const { t } = useI18n();
  useEffect(() => {
    if (place) page()?.scrollTo(0, place);
    place = 0;
  }, []);
  return (
    <section>
      <h2 className="text-xl font-bold text-slate-900">{t("style.title")}</h2>
      <p className="mt-1 max-w-xl text-[15px] leading-relaxed text-slate-700">{t(left > 0 ? "style.text" : "style.enough")}</p>
      <ErrorText error={error} />
      <ul className="mt-5 grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-4 md:gap-x-4">
        {SHOWN.map((k) => (
          <li key={k}>
            <Link href={`/studio?style=${k}#reel`} onClick={() => (place = page()?.scrollTop ?? 0)} className="group block rounded-xl outline-offset-4">
              <span className="block overflow-hidden rounded-xl ring-1 ring-slate-200 transition-shadow group-hover:ring-2 group-hover:ring-brand-600"><Playing k={k} /></span>
              <span className="mt-2.5 block font-semibold leading-tight text-slate-900">{t(name(k))}</span>
              <span className="mt-0.5 block text-sm leading-snug text-slate-600">{t(`style.${k}.text` as MessageKey)}</span>
              <span className="mt-1.5 flex items-center gap-1.5 text-sm text-slate-500"><Images className="size-3.5" strokeWidth={1.6} aria-hidden /> {t(k === "wash" ? "style.has.wash" : STYLE[k].pics[0] > 1 || STYLE[k].pics[1] > 1 ? "style.has.2" : STYLE[k].pics[0] ? "style.has.1" : "style.has.0")}</span>
            </Link>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onPlain} className="mt-7 text-sm font-medium text-brand-600 underline underline-offset-2">{t("style.none")}</button>
    </section>
  );
}

export function BackToStyles({ onClick }: { onClick?: () => void }) {
  const { t, info } = useI18n(), Back = info.dir === "rtl" ? ArrowRight : ArrowLeft;
  return <Link href="/studio#reel" onClick={onClick} className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600"><Back className="size-4" aria-hidden /> {t("style.back")}</Link>;
}

/** One style, chosen. What it is about may stay empty; pictures are asked for only where the film is made of them. */
export function StyleAsk({ style, topic, photoIds, photos, left, full, error, onTopic, onPhotos, onAdded, onMake }: {
  style: StyleKey; topic: string; photoIds: string[]; photos: ReturnType<typeof photosIn>; left: number; full: boolean; error: string | null;
  onTopic: (x: string) => void; onPhotos: (ids: string[]) => void; onAdded: () => Promise<unknown>; onMake: (photoIds: string[]) => void;
}) {
  const { t } = useI18n(), [least, most] = STYLE[style].pics, chosen = photoIds.slice(-most);
  const [missing, setMissing] = useState(false), top = useRef<HTMLDivElement>(null);
  useEffect(() => void top.current?.scrollIntoView({ block: "start" }), []);
  const go = () => (most && chosen.length < least ? setMissing(true) : onMake(most ? chosen : []));
  return (
    <div ref={top} className="scroll-mt-4">
    <Card className="grid gap-5 p-4 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-7 md:p-6">
      <Playing key={style} k={style} className="mx-auto max-h-[42dvh] w-auto rounded-xl md:max-h-none md:w-full" />
      <div className="min-w-0 space-y-5">
        <div>
          <BackToStyles />
          <h2 className="mt-2 text-xl font-bold text-slate-900">{t(name(style))}</h2>
          <p className="mt-0.5 text-[15px] leading-relaxed text-slate-700">{t(`style.${style}.text` as MessageKey)}</p>
        </div>
        {most > 0 && (
          <div role="group" aria-label={t("style.photos")}>
            <p className="mb-1.5 text-sm font-medium text-slate-700">{t(style === "wash" ? "style.photos.wash" : style === "behind" ? "style.photos.behind" : least ? "style.photos" : "style.photos.maybe")}</p>
            <PhotoPick photos={photos} chosen={chosen} most={most} onChange={(ids) => (setMissing(false), onPhotos(ids))} onAdded={onAdded} />
          </div>
        )}
        <div>
          <Label>{t("style.topic")}</Label>
          <textarea rows={topic.length > 110 ? 5 : 2} value={topic} onChange={(e) => onTopic(e.target.value)} placeholder={t("studio.topicPh")} aria-label={t("style.topic")} maxLength={2000} className={inputCls} />
        </div>
        <ErrorText error={missing ? t(least === 1 ? "style.needOne" : "style.needMore", { n: least }) : error} />
        <div>
          <Button className="w-full py-3 text-base" disabled={full || left <= 0} onClick={go}>{t("style.go")}</Button>
          {full ? (
            <p className="mt-3 text-sm text-red-700">{t("studio.full")} <Link href="/plan" className="font-medium underline underline-offset-2">{t("studio.more")}</Link></p>
          ) : left <= 0 && <p className="mt-3 text-sm text-slate-600">{t("style.enough")}</p>}
        </div>
      </div>
    </Card>
    </div>
  );
}

/** The film is there; its words can be put right line by line and its colours changed, as often as they like. */
export function StyleFix({ parts, work }: { parts: StyleParts; work: Work }) {
  const { t } = useI18n(), [words, setWords] = useState<StyleWords | null>(null), [what, setWhat] = useState<"words" | "colours">("words");
  const send = (as: "words" | "colours", w: StyleWords, look: number) => (setWhat(as), void work.start({ words: w, look }));
  const lines = Object.entries(STYLE[parts.key].fields).flatMap(([k, f]) => (isSign(f) || (parts.words[k] ?? "") === "" ? [] : [{ k, most: f.most }]));
  return (
    <div>
      {words ? (
        <div className="space-y-2.5 rounded-xl border border-slate-200 p-4">
          {lines.map(({ k, most }, n) => <Input key={k} dir="auto" value={words[k]} onChange={(e) => setWords({ ...words, [k]: e.target.value })} maxLength={Math.ceil(most * 1.4)} aria-label={t("style.line", { n: n + 1 })} />)}
          <div className="flex gap-2 pt-1">
            <Button loading={work.busy} onClick={() => send("words", words, parts.look)}>{t("style.save")}</Button>
            <Button variant="ghost" disabled={work.busy} onClick={() => (setWords(null), work.setError(null))}>{t("common.cancel")}</Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" disabled={work.busy} loading={work.busy && what === "words"} onClick={() => setWords(parts.words)}><Pencil className="size-4" aria-hidden /> {t("style.words")}</Button>
          <Button variant="secondary" disabled={work.busy} loading={work.busy && what === "colours"} onClick={() => send("colours", parts.words, parts.look + 1)}><Palette className="size-4" aria-hidden /> {t("style.colours")}</Button>
        </div>
      )}
      <Meanwhile on={work.busy} className="mt-2" />
      {!work.busy && <p className="mt-2 text-sm text-slate-500">{t("style.free")}</p>}
    </div>
  );
}
