import { Check, Loader2 } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { Card, cn } from "./ui";

/** Beside a button that is at it: nobody has to wait here. `file`: something goes up from this device. */
export function Meanwhile({ on, file, className }: { on: boolean; file?: boolean; className?: string }) {
  const { t } = useI18n();
  return on ? <p role="status" className={cn("late text-sm text-slate-600", className)}>{t(file ? "now.file.stay" : "studio.leave")}</p> : null;
}

/** The team at it: what is done, what is being done, what comes next. Whoever asked is free to go on to another page. */
export function AtWork({ steps, at }: { steps: string[]; /** The one being done. */ at: number }) {
  const { t } = useI18n();
  return (
    <Card className="p-6 md:p-8">
      <ol className="mx-auto max-w-sm space-y-4" aria-live="polite">
        {steps.map((s, i) => (
          <li key={s} className={cn("flex items-center gap-3 text-lg", i > at && "text-slate-400", i === at && "font-bold text-slate-900", i < at && "text-slate-600")}>
            <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", i < at ? "bg-emerald-50 text-emerald-700" : i === at ? "bg-brand-50 text-brand-600" : "border border-slate-200")}>
              {i < at ? <Check className="size-4" strokeWidth={2.5} aria-hidden /> : i === at ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            </span>
            {s}
          </li>
        ))}
      </ol>
      <p className="mx-auto mt-6 max-w-sm text-sm text-slate-600">{t("studio.leave")}</p>
    </Card>
  );
}
