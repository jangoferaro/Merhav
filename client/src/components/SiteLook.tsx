import { useRef } from "react";
import { Check, ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { FARS, LOOKS, type Far, type Look, type Wish } from "@shared/siteLook";
import { useI18n } from "../lib/i18n";
import { cn } from "./ui";

/** A whole page of this kind, made for a business that does not exist, and the steps whose first screen can be seen (server/modules/atelier/examples.ts). */
export type SiteExample = { look: Look; url: string; steps: Far[] };

/**
 * Which kind of site, and how far its idea may go, before the page is built. The kinds are seen and not described: each
 * card is the first screen of a real page as it stands on a phone, and when the slider moves, every one of them moves
 * with it, so "how far" is something one sees too. Whoever chooses "classic" does not want to be surprised: no slider.
 */
export function SiteLook({ wish, examples, later, onChoose }: { wish: Wish; examples: SiteExample[]; /** There is a page already: this is for the next one. */ later: boolean; onChoose: (wish: Wish) => void }) {
  const { t, info } = useI18n(), rtl = info.dir === "rtl";
  const row = useRef<HTMLDivElement>(null);
  const seen = new Map(examples.map((e) => [e.look, e]));
  const go = (way: 1 | -1) => row.current?.scrollBy({ left: way * (rtl ? -1 : 1) * row.current.clientWidth * 0.7, behavior: "smooth" });
  const pick = (look: Look | "") => <input type="radio" name="site-look" className="sr-only" checked={wish.look === look} onChange={() => onChoose({ ...wish, look })} />;
  const words = (look: Look | "any", on: boolean) => (
    <span className="block">
      <span className={cn("block text-sm", on ? "font-semibold text-brand-700" : "font-medium")}>{t(`sitePage.look.${look}`)}</span>
      <span className="block text-sm text-slate-600">{t(`sitePage.lookSays.${look}`)}</span>
    </span>
  );
  const box = (on: boolean) => cn("relative flex cursor-pointer items-start gap-3 rounded-xl border p-3 focus-within:ring-2 focus-within:ring-brand-500", on ? "border-brand-500 bg-brand-50" : "border-slate-200 hover:bg-slate-50");
  const dot = (on: boolean) => <span className={cn("mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border", on ? "border-brand-600 bg-brand-600 text-white" : "border-slate-300 bg-white")}>{on && <Check className="size-3.5" aria-hidden />}</span>;
  return (
    <div className="space-y-6">
      {/* min-w-0: a fieldset is otherwise as wide as everything in it, and the row of pictures would push the whole screen aside. */}
      <fieldset className="min-w-0">
        <legend className="font-medium">{t("sitePage.look")}</legend>
        <div className="flex items-end justify-between gap-4">
          <p className="text-sm text-slate-600">{later ? t("sitePage.lookLater") : seen.size > 0 && t("sitePage.lookHint")}</p>
          {seen.size > 0 && (
            // For a mouse, where the row is wider than the screen; a finger moves the row itself, and the arrow keys move from kind to kind.
            <div className="hidden shrink-0 gap-1 sm:flex xl:hidden" aria-hidden>
              {([-1, 1] as const).map((way) => (
                <button key={way} type="button" tabIndex={-1} onClick={() => go(way)} className="grid size-9 place-items-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50">
                  {(way === 1) === rtl ? <ChevronLeft className="size-5" /> : <ChevronRight className="size-5" />}
                </button>
              ))}
            </div>
          )}
        </div>
        {seen.size > 0 ? (
          <div ref={row} className="-mx-5 mt-3 flex snap-x scroll-px-5 gap-4 overflow-x-auto px-5 pb-3 pt-1 xl:grid xl:grid-cols-6 xl:gap-3 xl:overflow-visible">
            {LOOKS.map((look) => {
              const on = wish.look === look, e = seen.get(look), at = e?.steps.includes(wish.far) ? wish.far : e?.steps[0];
              return (
                <div key={look} className="w-[60%] max-w-52 shrink-0 snap-start sm:w-44 xl:w-auto">
                  <label className="group relative block cursor-pointer">
                    {pick(look)}
                    <span className={cn("relative block aspect-[390/844] overflow-hidden rounded-2xl bg-slate-100 outline-offset-2 transition-shadow group-focus-within:outline-2 group-focus-within:outline-brand-500", on ? "ring-4 ring-brand-600" : "ring-1 ring-slate-300 group-hover:ring-2 group-hover:ring-slate-400")}>
                      {/* All the steps lie on each other, so that the slider goes from one to the next without a gap. */}
                      {e?.steps.map((n) => <img key={n} src={`${e.url}/step-${n}.webp`} alt="" width={480} height={1039} loading="lazy" className={cn("absolute inset-0 size-full object-cover transition-opacity duration-300", n === at ? "opacity-100" : "opacity-0")} />)}
                      {on && <span className="absolute end-2 top-2 grid size-7 place-items-center rounded-full bg-brand-600 text-white shadow"><Check className="size-4" aria-hidden /></span>}
                    </span>
                    <span className="mt-2 block">{words(look, on)}</span>
                  </label>
                  {e && <a href={e.url} target="_blank" rel="noreferrer" aria-label={`${t("sitePage.lookOpen")}: ${t(`sitePage.look.${look}`)}`} className="mt-1 inline-flex items-center gap-1 py-1 text-sm text-brand-700 underline">{t("sitePage.lookOpen")} <ExternalLink className="size-3.5" aria-hidden /></a>}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {LOOKS.map((look) => <label key={look} className={box(wish.look === look)}>{pick(look)}{dot(wish.look === look)}{words(look, wish.look === look)}</label>)}
          </div>
        )}
        <label className={cn(box(!wish.look), "mt-3")}>{pick("")}{dot(!wish.look)}{words("any", !wish.look)}</label>
      </fieldset>
      {wish.look === "classic" ? <p className="text-sm text-slate-600">{t("sitePage.farClassic")}</p> : <HowFar far={wish.far} onChoose={(far) => onChoose({ ...wish, far })} />}
    </div>
  );
}

/** Four stops on a line. The names under it are pressed too; for a screen reader there is only the slider, which says them. */
function HowFar({ far, onChoose }: { far: Far; onChoose: (far: Far) => void }) {
  const { t } = useI18n();
  // A finger that only passes over the slider on its way down the page must not choose: when the browser takes the touch for scrolling, what was chosen before comes back.
  const before = useRef(far);
  return (
    <div>
      <label htmlFor="site-far" className="font-medium">{t("sitePage.far")}</label>
      <div className="relative mt-1">
        <div className="pointer-events-none absolute inset-x-[12.5%] top-1/2 h-1 -translate-y-1/2 rounded-full bg-slate-200" aria-hidden>
          <div className="h-full rounded-full bg-brand-600 transition-[width] duration-200" style={{ width: `${((far - 1) / 3) * 100}%` }} />
          {FARS.map((n) => <span key={n} className={cn("absolute top-1/2 -ms-1.5 size-3 -translate-y-1/2 rounded-full", n <= far ? "bg-brand-600" : "bg-slate-300")} style={{ insetInlineStart: `${((n - 1) / 3) * 100}%` }} />)}
        </div>
        <input id="site-far" type="range" min={1} max={4} step={1} value={far} aria-valuetext={`${t(`sitePage.far.${far}`)}. ${t(`sitePage.farSays.${far}`)}`} onChange={(e) => onChoose(Number(e.target.value) as Far)} onPointerDown={() => { before.current = far; }} onPointerCancel={() => onChoose(before.current)} className="steps relative" />
      </div>
      <div className="grid grid-cols-4" aria-hidden>
        {FARS.map((n) => <button key={n} type="button" tabIndex={-1} onClick={() => onChoose(n)} className={cn("px-1 pb-2 text-center text-sm leading-tight", n === far ? "font-semibold text-brand-700" : "text-slate-600")}>{t(`sitePage.far.${n}`)}</button>)}
      </div>
      <p className="mt-1 text-sm text-slate-700" aria-live="polite">{t(`sitePage.farSays.${far}`)}</p>
    </div>
  );
}
