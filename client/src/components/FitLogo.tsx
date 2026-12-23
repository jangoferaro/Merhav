import { useLayoutEffect, useRef } from "react";

/**
 * A logo set in letters is one line, as long as the business's name. Where its place is narrower than that line it is
 * drawn smaller, whole: it is never cut, and never pushes the page sideways. (`html` comes from logoHtml.) `start`: it
 * keeps to the beginning of the line, as in the head of a page; otherwise it stands in the middle.
 */
export function FitLogo({ html, start = false }: { html: string; start?: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const place = box.current!, line = place.firstElementChild as HTMLElement;
    const fit = () => {
      const k = place.clientWidth / line.offsetWidth;
      line.style.transform = k < 1 ? `scale(${k})` : "";
    };
    fit();
    // Its own letters come later than the page, and are wider or narrower than those that stood in for them.
    const seen = new ResizeObserver(fit);
    seen.observe(place);
    seen.observe(line);
    return () => seen.disconnect();
  }, [html]);
  return (
    <span ref={box} className={start ? "flex w-full min-w-0 justify-start" : "flex w-full min-w-0 justify-center"}>
      <span className={start ? "block w-max flex-none origin-left rtl:origin-right" : "block w-max flex-none"} dangerouslySetInnerHTML={{ __html: html }} />
    </span>
  );
}
