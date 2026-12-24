import { useState } from "react";
import { Link } from "wouter";
import { CheckCircle2, ChevronDown, ChevronLeft, Circle, FileText } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { useI18n } from "../lib/i18n";
import { Card, buttonCls, cn } from "./ui";

export type Onboarding = { welcomed: boolean; profile: boolean; brand: boolean; whatsapp: boolean; team: boolean; site: boolean; google: boolean; customers: boolean; drafts?: Partial<Record<"site" | "google" | "customers", string>> | null };

const STEPS: { key: keyof Omit<Onboarding, "welcomed" | "drafts">; href: string }[] = [
  { key: "profile", href: "/business#profile" },
  { key: "brand", href: "/brand" },
  { key: "whatsapp", href: "/settings#whatsapp" },
  { key: "team", href: "/agents" },
  { key: "site", href: "/site" },
  { key: "google", href: "/settings#google" },
  { key: "customers", href: "/launch" },
];

/** What a new owner does next: one step with one button. All of them, done and not, for whoever wants to see the way. */
export function FirstSteps({ steps }: { steps: Onboarding }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const done = STEPS.filter((s) => steps[s.key]).length;
  if (done === STEPS.length) return null;
  const next = STEPS.find((s) => !steps[s.key])!;
  const text = (key: (typeof STEPS)[number]["key"]) => t(((key === "site" || key === "customers") && steps.drafts?.[key] === "done" ? `steps.${key}.draft` : `steps.${key}.text`) as MessageKey);
  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 p-4 md:p-5">
        <div className="min-w-0 flex-1 basis-64">
          <p className="flex items-center gap-3 text-sm text-slate-600">
            {t("steps.next")}
            <span role="img" aria-label={t("steps.done", { n: done, of: STEPS.length })} className="flex gap-1">
              {STEPS.map((s, i) => <span key={s.key} className={cn("h-1.5 w-5 rounded-full", i < done ? "bg-brand-600" : "bg-slate-200")} />)}
            </span>
          </p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">{t(`steps.${next.key}` as MessageKey)}</h2>
          <p className="text-slate-600">{text(next.key)}</p>
        </div>
        <Link href={next.href} className={buttonCls("primary", "max-sm:w-full")}>{t("steps.go")} <ChevronLeft className="size-4 ltr:rotate-180" aria-hidden /></Link>
      </div>
      <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="flex w-full items-center gap-1.5 border-t border-slate-100 px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50 md:px-5">
        {t("steps.all", { n: STEPS.length })} <ChevronDown className={cn("size-4 transition-transform", all && "rotate-180")} aria-hidden />
      </button>
      {all && (
        <ol className="divide-y divide-slate-100 border-t border-slate-100">
          {STEPS.map((s) => {
            const ok = steps[s.key];
            return (
              <li key={s.key}>
                <Link href={s.href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50 md:px-5">
                  {ok ? <CheckCircle2 className="size-5 shrink-0 text-emerald-600" aria-hidden /> : <Circle className="size-5 shrink-0 text-slate-400" aria-hidden />}
                  <span className="min-w-0 flex-1">
                    <span className={cn("block font-medium", ok ? "text-slate-500" : "text-slate-900")}>{t(`steps.${s.key}` as MessageKey)}</span>
                    {!ok && <span className="block text-sm text-slate-600">{text(s.key)}</span>}
                  </span>
                  <ChevronLeft className="size-4 shrink-0 text-slate-400 ltr:rotate-180" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ol>
      )}
      {/* Prepared when they started from nothing: not a step to tick, but it has to be findable from here. */}
      {steps.drafts?.google === "done" && (
        <Link href="/google-kit" className="flex items-center gap-3 border-t border-slate-100 px-4 py-3 transition-colors hover:bg-slate-50 md:px-5">
          <FileText className="size-5 shrink-0 text-brand-600" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-slate-900">{t("welcome.zero.google")}</span>
            <span className="block text-sm text-slate-600">{t("welcome.zero.googleText")}</span>
          </span>
          <ChevronLeft className="size-4 shrink-0 text-slate-400 ltr:rotate-180" aria-hidden />
        </Link>
      )}
    </Card>
  );
}
