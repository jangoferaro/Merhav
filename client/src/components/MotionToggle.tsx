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
      className="fixed bottom-4 start-4 z-50 flex items-center gap-1.5 rounded-full bg-ink/80 px-3 py-1.5 text-xs font-medium text-cream shadow-md backdrop-blur transition hover:bg-ink"
    >
      {on ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
      {on ? t("motion.stop") : t("motion.start")}
    </button>
  );
}
