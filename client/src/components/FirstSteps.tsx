import { Link } from "wouter";
import { CheckCircle2, ChevronLeft, Circle, FileText } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { useI18n } from "../lib/i18n";
import { Card, cn } from "./ui";

export type Onboarding = { welcomed: boolean; profile: boolean; brand: boolean; whatsapp: boolean; team: boolean; site: boolean; google: boolean; customers: boolean; drafts?: Partial<Record<"site" | "google" | "customers", string>> | null };

/** The new owner's to-do list: one line per step, done or not, each a link to the exact place to do it. */
const STEPS: { key: keyof Omit<Onboarding, "welcomed" | "drafts">; href: string }[] = [
  { key: "profile", href: "/business#profile" },
  { key: "brand", href: "/brand" },
  { key: "whatsapp", href: "/settings#whatsapp" },
  { key: "team", href: "/agents" },
  { key: "site", href: "/site" },
  { key: "google", href: "/settings#google" },
  { key: "customers", href: "/launch" },
];

export function FirstSteps({ steps }: { steps: Onboarding }) {
  const { t } = useI18n();
  const done = STEPS.filter((s) => steps[s.key]).length;
  if (done === STEPS.length) return null;
  const next = STEPS.find((s) => !steps[s.key])!.key;
  return (
    <Card className="mb-6 overflow-hidden p-0">
      <div className="border-b border-slate-100 p-5">
        <h2 className="text-lg font-bold">{t("steps.title")}</h2>
        <div className="mt-3 flex items-center gap-3">
          <div className="h-2 flex-1 rounded-full bg-slate-100">
            <div className="h-2 rounded-full bg-brand-600 transition-all" style={{ width: `${(done / STEPS.length) * 100}%` }} />
          </div>
          <span className="shrink-0 text-sm text-slate-500">{t("steps.done", { n: done, of: STEPS.length })}</span>
        </div>
      </div>
      <ol>
        {STEPS.map((s, i) => {
          const ok = steps[s.key];
          const isNext = s.key === next;
          return (
            <li key={s.key}>
              <Link href={s.href} className={cn("flex items-center gap-4 border-b border-slate-100 px-5 py-4 last:border-0 transition hover:bg-slate-50", isNext && "bg-brand-50")}>
                {ok ? <CheckCircle2 className="size-6 shrink-0 text-green-600" /> : <Circle className={cn("size-6 shrink-0", isNext ? "text-brand-600" : "text-slate-300")} />}
                <span className="min-w-0 flex-1">
                  <span className={cn("block font-semibold", ok && "text-slate-400 line-through")}>{i + 1}. {t(`steps.${s.key}` as MessageKey)}</span>
                  {!ok && <span className="block text-sm text-slate-600">{t(((s.key === "site" || s.key === "customers") && steps.drafts?.[s.key] === "done" ? `steps.${s.key}.draft` : `steps.${s.key}.text`) as MessageKey)}</span>}
                </span>
                {!ok && (
                  <span className={cn("shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold", isNext ? "bg-brand-600 text-white" : "text-brand-700")}>
                    {t("steps.go")} <ChevronLeft className="inline size-4 ltr:rotate-180" />
                  </span>
                )}
              </Link>
            </li>
          );
        })}
        {/* Prepared when they started from nothing: not a step to tick, but it has to be findable from here. */}
        {steps.drafts?.google === "done" && (
          <li>
            <Link href="/google-kit" className="flex items-center gap-4 px-5 py-4 transition hover:bg-slate-50">
              <FileText className="size-6 shrink-0 text-brand-600" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t("welcome.zero.google")}</span>
                <span className="block text-sm text-slate-600">{t("welcome.zero.googleText")}</span>
              </span>
              <ChevronLeft className="size-4 shrink-0 text-slate-400 ltr:rotate-180" />
            </Link>
          </li>
        )}
      </ol>
    </Card>
  );
}
