/**
 * Design toolkit (DESIGN_TOOLKIT): the page's optional signature, one READY Hairline figure the owner agreed to
 * (shared/hairline.ts). Rendered only when the page content carries a figure, which the server sends only while the
 * toolkit is on, so a page without one renders exactly as before.
 *  - The engine (Hairline 0.5.1, MIT, (c) 2026 Lucas Marques) is loaded lazily in its own chunk, only on a page that
 *    has a figure; its licence notice travels in the chunk and in ./hairline/LICENSE, and a credit line is shown.
 *  - Accessibility: the figure is an image with a localised accessible name; it answers the pointer and rests under
 *    prefers-reduced-motion (the library's own behaviour); nothing on the page depends on it.
 *  - Mobile: a fixed 5:4 box (no layout shift), no work while off screen (the library's shared frame loop).
 *  - Direction: the figure is not text and is never mirrored; the block follows the page's dir.
 */
import { useEffect, useRef } from "react";
import { HAIRLINE_INFO, type HairlineFigure } from "@shared/hairline";

export default function HairlineSignature({ figure, locale, paper, ink }: { figure: HairlineFigure; locale: string; paper: string; ink: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const label = HAIRLINE_INFO[figure]?.label[locale === "it" ? "it" : "he"] ?? "";
  useEffect(() => {
    let destroy: (() => void) | null = null;
    let gone = false;
    import("./hairline/engine.js")
      .then((engine) => {
        const mount = (engine as unknown as Record<string, (el: HTMLElement, o?: { label?: string; intensity?: number }) => { destroy: () => void }>)[figure];
        if (gone || !ref.current || typeof mount !== "function") return;
        destroy = mount(ref.current, { label, intensity: 0.5 }).destroy;
      })
      .catch(() => {
        /* the figure is decoration: the page stands without it */
      });
    return () => {
      gone = true;
      destroy?.();
    };
  }, [figure, label]);
  return (
    <section className="px-6 pb-16 md:px-10 md:pb-24" data-toolkit="hairline">
      <div className="mx-auto max-w-[520px]">
        <div ref={ref} className="aspect-[5/4] w-full" style={{ ["--hairline-plate" as string]: paper, ["--hairline-hi" as string]: ink }} />
        <p className="mt-3 text-center text-[12px] opacity-50">
          <a href="https://github.com/lucasmarkes/hairline" rel="noopener noreferrer license" target="_blank" className="underline-offset-2 hover:underline">
            Hairline
          </a>{" "}
          (MIT)
        </p>
      </div>
    </section>
  );
}
