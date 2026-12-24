import { useEffect, useMemo, useRef, useState } from "react";
import { timeline, wordAt } from "@shared/prompter";
import { useI18n } from "../lib/i18n";
import { cn } from "./ui";

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * The text close to the lens, and the time. While it is filmed the words light up one after the other, spread over
 * exactly the seconds that were chosen, and the line that is being said stays in the same place, so the eyes stay by the
 * camera. The stopwatch runs beside it, and turns orange when the time is over. Before that the text can be read and scrolled by hand.
 */
export function Prompter({ script, seconds, since }: { script: string; seconds: number; /** When the filming began (performance.now()), or 0. */ since: number }) {
  const { t, info } = useI18n();
  const { lines, starts } = useMemo(() => timeline(script, seconds), [script, seconds]);
  const [at, setAt] = useState(0), [word, setWord] = useState(-1);
  const box = useRef<HTMLDivElement>(null), rows = useRef<(HTMLParagraphElement | null)[]>([]);
  useEffect(() => {
    setAt(0);
    setWord(-1);
    if (!since) return;
    let frame = 0;
    const tick = () => {
      const s = (performance.now() - since) / 1000;
      setAt(Math.floor(s));
      setWord(wordAt(starts, s));
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [since, starts]);
  const line = since ? Math.max(0, lines.filter((l) => l.first <= word).length - 1) : 0;
  useEffect(() => {
    const el = rows.current[line];
    if (el && box.current) box.current.scrollTo({ top: el.offsetTop - box.current.clientHeight * 0.22, behavior: since && line ? "smooth" : "auto" });
  }, [line, since]);

  const over = at >= seconds;
  return (
    <div className="absolute inset-x-0 top-0 bg-black/60 pt-[env(safe-area-inset-top)]" data-word={word}>
      <div ref={box} className={cn("relative h-[34dvh] px-5 pt-4 [mask-image:linear-gradient(to_bottom,black_75%,transparent)]", since ? "overflow-hidden" : "overflow-y-auto")}>
        {lines.length ? (
          <div className="mx-auto max-w-3xl space-y-3 pb-[30dvh] text-center text-[1.65rem] font-semibold leading-snug md:text-[2.1rem]">
            {lines.map((l, n) => (
              <p key={n} ref={(el) => void (rows.current[n] = el)} className="text-balance">
                {l.words.map((w, i) => {
                  const k = l.first + i;
                  return <span key={i}><span className={cn("rounded-md px-1 transition-colors duration-100", since > 0 && (k === word ? "bg-orange text-ink" : k < word ? "text-white/45" : ""))} data-lit={since > 0 && k === word ? "" : undefined}>{w}</span> </span>;
                })}
              </p>
            ))}
          </div>
        ) : (
          <p className="pt-6 text-center text-lg text-white/80">{t("rec.noScript")}</p>
        )}
      </div>
      <div className="flex items-center gap-3 px-4 pb-2.5">
        <span dir={info.dir} className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/20" aria-hidden>
          <span className={cn("block h-full rounded-full transition-[width] duration-1000 ease-linear", over ? "bg-orange" : "bg-white")} style={{ width: `${since ? Math.min(100, (100 * (at + 1)) / seconds) : 0}%` }} />
        </span>
        <span role="timer" className={cn("rounded-full px-3 py-0.5 text-lg font-semibold tabular-nums", over ? "bg-orange text-ink" : "bg-white/15")}><bdi dir="ltr">{mmss(at)} / {mmss(seconds)}</bdi></span>
      </div>
    </div>
  );
}
