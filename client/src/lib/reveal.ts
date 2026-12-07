import { useEffect } from "react";

/** Elements marked data-reveal fade and rise into view once, as the visitor scrolls (see index.css). */
export function useReveal(ready = true) {
  useEffect(() => {
    if (!ready) return;
    const els = document.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-visible), .sx-words:not(.is-visible), .sx-unveil:not(.is-visible), .sx-line:not(.is-visible), .sx-fade:not(.is-visible)");
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("is-visible");
            io.unobserve(e.target);
          }
        }),
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [ready]);
}
