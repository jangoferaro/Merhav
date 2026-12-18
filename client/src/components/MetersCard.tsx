import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { cn } from "./ui";

type Meter = { key: string; unit: string; used: number; limit: number; left: number };

/**
 * Every monthly allowance in plain words: what is left first, big, then how much was used.
 * Amber from 80%, red when it ran out, and a link to add more right there.
 * 7D.16-M4 ("בעל העסק יוכל לראות ניצול מכסות בצורה ברורה"): what happens when each one runs out (the plan page
 * always; elsewhere once it is near the end), and the WhatsApp notes at 80% and at the end.
 */
export function Meters({ showMore = true, explain = false, onlyNear = false }: { showMore?: boolean; explain?: boolean; onlyNear?: boolean }) {
  const { t, num, day } = useI18n();
  const [d, setD] = useState<{ meters: Meter[]; renewsAt: number } | null>(null);
  useEffect(() => {
    api<{ meters: Meter[]; renewsAt: number }>("/api/meters").then(setD).catch(() => {});
  }, []);
  if (!d) return null;
  // 7D.16-M4: a new owner's dashboard hides the numbers until the first steps are done; an allowance that is
  // near its end (80%) or used up is still shown there (onlyNear), in its own card, so it never ends by surprise.
  const near = (m: Meter) => m.left === 0 || m.used / Math.max(1, m.limit) >= 0.8;
  const list = onlyNear ? d.meters.filter(near) : d.meters;
  if (onlyNear && !list.length) return null;
  const body = (
    <div className="space-y-4">
      <ul className="space-y-4">
        {list.map((m) => {
          const pct = Math.min(100, Math.round((m.used / Math.max(1, m.limit)) * 100));
          const out = m.left === 0;
          const tone = out ? "red" : pct >= 80 ? "amber" : "ok";
          const name = t(`meters.${m.key}` as MessageKey);
          return (
            <li key={m.key}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-slate-600">{name}</span>
                <span className={cn("font-semibold tabular-nums", tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-700" : "text-slate-900")}>
                  {out ? t("meters.out") : t(`meters.left.${m.unit}` as MessageKey, { n: num(m.left) })}
                </span>
              </div>
              <div className="mt-1.5 h-2.5 rounded-full bg-slate-100" role="progressbar" aria-label={name} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                <div className={cn("h-2.5 rounded-full transition-all", tone === "red" ? "bg-red-500" : tone === "amber" ? "bg-amber-500" : "bg-brand-600")} style={{ width: `${Math.max(pct, m.used ? 2 : 0)}%` }} />
              </div>
              <div className="mt-1 flex justify-between text-xs text-slate-500">
                <span className="tabular-nums">{t("meters.used", { used: num(m.used), limit: num(m.limit) })}</span>
                {showMore && tone !== "ok" && (
                  <Link href="/plan" className="text-brand-600 underline">{t("meters.more")}</Link>
                )}
              </div>
              {(explain || tone !== "ok") && (
                <p className={cn("mt-1 text-xs", tone === "red" ? "text-red-700" : "text-slate-500")}>
                  <span className="font-medium">{t("meters.atLimitLabel")}</span> {t(`meters.atLimit.${m.key}` as MessageKey)}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-slate-500">{t("meters.renews", { date: day(d.renewsAt) })}</p>
      {explain && <p className="text-xs text-slate-500">{t("meters.alertsNote")}</p>}
    </div>
  );
  if (!onlyNear) return body;
  return (
    <div className="mb-6 rounded-2xl border border-amber-300 bg-white p-5" data-testid="meters-near">
      <h2 className="mb-3 font-semibold">{t("meters.title")}</h2>
      {body}
    </div>
  );
}
