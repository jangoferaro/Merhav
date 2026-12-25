/**
 * What it costs, on the home page: a visitor who has to sign up to hear a price leaves, and an AI assistant that is asked
 * for one reads it here (server/plainPages.tsx). Everything comes from the same table the plan page charges by.
 */
import { Check } from "lucide-react";
import type { CSSProperties } from "react";
import { Link } from "wouter";
import { besidePro, extrasOf, formatPrice } from "@shared/addons";
import type { MessageKey } from "@shared/i18n";
import { PLANS, PRICES, SITE_PRICE, TRIAL_DAYS, type PlanKey } from "@shared/plans";
import { useI18n } from "../lib/i18n";
import { cn } from "./ui";

const SHOWN = ["starter", "pro", "business"] as const;
type Look = { section: string; title: string; card: string; best: string; tag: string; tick: string; bestTick: string; button: string; bestButton: string; quiet: string };
export const HOME_PRICES: Record<"he" | "it", Look> = {
  he: {
    section: "bg-lavender px-6 py-20 md:py-28", title: "text-4xl font-bold md:text-5xl",
    card: "rounded-2xl bg-cream text-forest", best: "rounded-2xl bg-forest text-cream", tag: "rounded-md bg-orange px-2.5 py-1 text-sm font-bold text-ink",
    tick: "text-forest", bestTick: "text-orange", button: "rounded-lg border-2 border-forest px-5 py-3 font-bold transition duration-200 hover:bg-forest hover:text-cream", bestButton: "rounded-lg bg-orange px-5 py-3 font-bold text-ink transition duration-200 hover:-translate-y-0.5", quiet: "text-ink/75",
  },
  it: {
    section: "px-6 py-20", title: "text-center text-3xl font-extrabold text-nero md:text-4xl",
    card: "rounded-3xl bg-white text-nero shadow-sm ring-1 ring-nero/10", best: "rounded-3xl bg-nero text-crema", tag: "rounded-full bg-mandarino px-3 py-1 text-sm font-semibold text-nero",
    tick: "text-salvia", bestTick: "text-sole", button: "rounded-full border border-nero/30 px-5 py-3 font-semibold hover:bg-nero/5", bestButton: "rounded-full bg-mandarino px-5 py-3 font-semibold text-nero hover:bg-mandarino/90", quiet: "text-nero/75",
  },
};

export function HomePrices({ locale }: { locale: "he" | "it" }) {
  const { t, num } = useI18n(), s = HOME_PRICES[locale];
  // Telephone and WhatsApp work in Israel; in Italy they are on their way, so nothing that needs them is counted.
  const line = locale === "he", extras = extrasOf(locale, line), price = (k: PlanKey) => PRICES[locale][k];
  const full = besidePro(PRICES[locale], extras.sum);
  const has = (k: (typeof SHOWN)[number]) => {
    const l = PLANS[k], n = (x: "aiReplies" | "teamTasks" | "media") => `${num(l[x])} ${t(`plan.${x}` as MessageKey)}`;
    return [
      ...(k === "business" ? [t("plan.extras", { n: extras.keys.length })] : []),
      n("aiReplies"), n("teamTasks"), n("media"), t("plan.site"),
      ...(line && l.phoneMinutes ? [`${num(l.phoneMinutes)} ${t("plan.phoneMinutes")}`] : []),
      ...(l.customDomain ? [t("plan.feature.customDomain")] : []),
      ...(k === "business" ? [t("plan.giftSite")] : []),
    ];
  };
  return (
    <section id="prices" className={cn("scroll-mt-6", s.section)}>
      <div className="mx-auto max-w-6xl">
        <h2 data-reveal className={s.title}>{t("home.prices.title")}</h2>
        <p data-reveal className={cn("mt-4 text-lg", s.quiet, locale === "it" && "text-center")}>{t("home.prices.trial", { days: TRIAL_DAYS })}</p>
        <div className="mt-12 grid items-stretch gap-5 md:grid-cols-3">
          {SHOWN.map((k, i) => {
            const best = k === "business";
            return (
              // On a phone the one that has everything comes first.
              <div key={k} data-reveal style={{ "--d": `${i * 90}ms` } as CSSProperties} className={cn("flex flex-col p-7", best ? cn(s.best, "max-md:order-first") : s.card)}>
                <div className="flex min-h-8 items-center justify-between gap-3">
                  <h3 className="text-xl font-bold">{t(`plan.name.${k}`)}</h3>
                  {best && <span className={s.tag}>{t("plan.best")}</span>}
                </div>
                <p className={cn("mt-1", !best && s.quiet)}>{t(`plan.for.${k}`)}</p>
                <p className="mt-6"><span className="text-5xl font-extrabold tabular-nums">{price(k)}</span> <span className={cn(!best && s.quiet)}>{t("plan.perMonth")}</span></p>
                <p className={cn("mt-2 text-sm md:min-h-6", !best && s.quiet)}>{best && full && t("plan.extrasWorth", { full: formatPrice(full, locale) })}</p>
                <ul className="mt-5 flex-1 space-y-2.5">
                  {has(k).map((x) => <li key={x} className="flex items-start gap-2.5"><Check className={cn("mt-1 size-4 shrink-0", best ? s.bestTick : s.tick)} aria-hidden /><span>{x}</span></li>)}
                </ul>
                <Link href="/register" className={cn("mt-8 text-center", best ? s.bestButton : s.button)}>{t("home.prices.start")}</Link>
              </div>
            );
          })}
        </div>
        <div className={cn("mt-8 space-y-2", s.quiet, locale === "it" && "text-center")}>
          <p className="font-medium">{t("home.prices.site", { price: SITE_PRICE[locale] })}</p>
          <p className="text-sm">{t("home.prices.free", { replies: num(PLANS.free.aiReplies) })} {t("plan.vatNote")}</p>
        </div>
      </div>
    </section>
  );
}
