import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { AppWindow, Clapperboard, FileText, Globe, Image as Picture, Images, Newspaper, Palette, Play, Plus, type LucideIcon } from "lucide-react";
import type { Gallery, Piece, Shelf } from "@shared/gallery";
import { whatName } from "../lib/gallery";
import { cn } from "./ui";

export const ICON: Record<Shelf, LucideIcon> = { brand: Palette, site: Globe, posts: Picture, videos: Clapperboard, pictures: Images, articles: Newspaper, apps: AppWindow, docs: FileText };

/**
 * A large tile: a picture of what is there, its name, and a number or a word beside it. The categories of the gallery and
 * the business at a glance on the home page are the same tiles, so whoever knows one screen knows the other.
 */
export function BigTile({ name, side, icon: I, first, badge, to, onPress, children }: {
  name: string;
  side?: ReactNode;
  icon: LucideIcon;
  /** Set when there is nothing there yet: the way to the first one stands where its picture will be. */
  first?: string;
  /** What waits for the owner, or is being made. */
  badge?: { text: string; waits: boolean } | null;
  to: string;
  /** In place of going anywhere: what the press does right here. */
  onPress?: () => void;
  children?: ReactNode;
}) {
  const cls = cn("group block w-full overflow-hidden rounded-2xl border bg-white text-start transition-[border-color,box-shadow]", first ? "border-dashed border-slate-300 hover:border-brand-500" : "border-slate-200 hover:border-brand-500 hover:shadow-md");
  const inside = (
    <>
      <span className={cn("relative block aspect-[2/1] w-full overflow-hidden md:aspect-[8/5]", !first && "bg-brand-50")}>
        {first ? (
          <span className="flex size-full flex-col items-center justify-end gap-2 px-2 pb-1 text-center text-brand-600 md:justify-center md:pb-0">
            <I className="size-8 md:size-10" strokeWidth={1.3} aria-hidden />
            <span className="flex items-center gap-1 text-sm font-medium leading-tight md:text-[15px]"><Plus className="size-3.5 shrink-0" strokeWidth={2.5} aria-hidden /> {first}</span>
          </span>
        ) : (
          children
        )}
        {badge && (
          <span className={cn("absolute start-2 top-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 truncate rounded-full px-2 py-0.5 text-xs font-medium shadow-sm", badge.waits ? "bg-orange text-ink" : "bg-white text-slate-800")}>
            {!badge.waits && <span className="now-dot size-2 rounded-full bg-orange" aria-hidden />} {badge.text}
          </span>
        )}
      </span>
      {/* On a narrow screen a long word beside the name goes under it: the name is always read whole. */}
      <span className={cn("flex flex-wrap items-baseline justify-between gap-x-2 px-3 py-2 md:px-4 md:py-3", first && "justify-center")}>
        <span className="max-w-full truncate font-bold text-slate-900">{name}</span>
        {side !== undefined && <span className="shrink-0 text-sm tabular-nums text-slate-500">{side}</span>}
      </span>
    </>
  );
  return onPress ? <button type="button" onClick={onPress} className={cls}>{inside}</button> : <Link href={to} className={cls}>{inside}</Link>;
}

/** The colours of a business, each once, the dark ones first. */
export const colorsOf = (g: Gallery) => {
  const p = g.brand!.palette;
  return [...new Set([p.ink, p.primary, p.secondary, p.accent, p.paper])];
};

/** The face of a tile: the logo over the business's colours, up to three pictures, or the names of what is read. */
export function Covers({ shelf, pieces, g }: { shelf?: Shelf; pieces: Piece[]; g: Gallery }) {
  if (shelf === "brand")
    return (
      <span className="flex size-full flex-col bg-white">
        <span className="min-h-0 flex-1"><Face p={pieces[0]} /></span>
        {g.brand && <span className="flex h-2.5 shrink-0" aria-hidden>{colorsOf(g).map((c) => <span key={c} className="flex-1" style={{ background: c }} />)}</span>}
      </span>
    );
  const seen = pieces.filter((p) => p.shots[0]).slice(0, shelf === "site" ? 1 : 3);
  if (!seen.length)
    return (
      <span className="flex size-full flex-col justify-end gap-1.5 px-3 pt-4 md:px-5">
        {pieces.slice(0, 2).map((p, i) => <span key={p.id} className={cn("block truncate rounded-t-md bg-white px-2.5 pt-2 text-xs font-medium text-slate-700 shadow-sm md:text-sm", i ? "h-9 md:h-11" : "h-9 rounded-b-md md:h-10")}>{p.title || whatName(p.what)}</span>)}
      </span>
    );
  return (
    <span className={cn("grid size-full gap-0.5 bg-white", seen.length === 2 && "grid-cols-2", seen.length === 3 && "grid-cols-[2fr_1fr] grid-rows-2")}>
      {seen.map((p, i) => (
        <span key={p.id} className={cn("relative block min-h-0 min-w-0 overflow-hidden bg-slate-100", !i && seen.length === 3 && "row-span-2")}>
          <Face p={p} />
          {!i && p.shots[0].video && <span className="absolute inset-0 m-auto grid size-9 place-items-center rounded-full bg-ink/70 text-white"><Play className="size-4 translate-x-px fill-current" aria-hidden /></span>}
        </span>
      ))}
    </span>
  );
}

/** The small copy; when there is none (or it cannot be read), what the piece is. */
export function Face({ p }: { p: Piece }) {
  const [broken, setBroken] = useState(false);
  /** The brand's files are drawn when they are first looked at, and a small copy is made then too. */
  const [here, setHere] = useState(false);
  const shot = p.shots[0], I = ICON[p.shelf];
  if (!shot || broken)
    return (
      <span className="grid size-full place-items-center bg-brand-50 p-3 text-center text-brand-600">
        <I className="size-8" strokeWidth={1.5} aria-hidden />
      </span>
    );
  const whole = p.what === "logo" || p.what === "logo-light" || p.what === "mark" || p.what === "cutout";
  return (
    <span className={cn("block size-full", !here && "animate-pulse bg-slate-200")}>
      <img ref={(e) => void (e?.complete && e.naturalWidth && !here && setHere(true))} src={shot.small || shot.full} alt="" loading="lazy" decoding="async" draggable={false} onLoad={() => setHere(true)} onError={() => setBroken(true)} className={cn("size-full transition-opacity duration-200", !here && "opacity-0", whole ? "object-contain p-2" : "object-cover")} />
    </span>
  );
}
