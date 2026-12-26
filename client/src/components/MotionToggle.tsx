import { Pause, Play } from "lucide-react";
import { useMotion } from "../lib/motion";
import { useI18n } from "../lib/i18n";

/** Stop / start the page's animations (WCAG 2.2.2). Small, in the corner, out of the way. */
export function MotionToggle() {
  const { t } = useI18n();
  const [on, setOn] = useMotion();
  return (
    <button
      type="button"
      onClick={() => setOn(!on)}
      aria-pressed={!on}
      className="fixed bottom-4 start-4 z-50 flex items-center gap-1.5 rounded-full bg-ink/80 p-2.5 text-xs font-medium text-cream shadow-md backdrop-blur transition hover:bg-ink md:px-3 md:py-1.5"
    >
      {on ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
      {/* On a phone only the sign: the words covered the buttons it passed over. */}
      <span className="max-md:sr-only">{on ? t("motion.stop") : t("motion.start")}</span>
    </button>
  );
}
