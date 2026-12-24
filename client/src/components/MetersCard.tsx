import { useEffect, useState } from "react";
import { Link } from "wouter";
import type { MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { cn } from "./ui";

type Meter = { key: string; unit: string; used: number; limit: number; left: number };

/** What is left of every monthly allowance. */
function useMeters() {
  const [d, setD] = useState<{ meters: Meter[]; renewsAt: number } | null>(null);
  useEffect(() => {
    api<{ meters: Meter[]; renewsAt: number }>("/api/meters").then(setD).catch(() => {});
  }, []);
  return d;
}
const part = (m: Meter) => Math.min(100, Math.round((m.used / Math.max(1, m.limit)) * 100));
/** Amber from 80%, red when it ran out. */
const tone = (m: Meter) => (m.left === 0 ? "red" : part(m) >= 80 ? "amber" : "ok");
const FILL = { ok: "bg-brand-600", amber: "bg-amber-500", red: "bg-red-500" };

function Bar({ m, name }: { m: Meter; name: string }) {
  return (
    <div className="h-2 rounded-full bg-slate-200/70" role="progressbar" aria-label={name} aria-valuenow={part(m)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-2 rounded-full transition-all", FILL[tone(m)])} style={{ width: `${Math.max(part(m), m.used ? 2 : 0)}%` }} />
    </div>
  );
}

/**
 * Every monthly allowance in plain words: what is left first, big, then how much was used.
 * 7D.16-M4 ("בעל העסק יוכל לראות ניצול מכסות בצורה ברורה"): what happens when one runs out, once it is near its end,
 * with a link to add more right there; the plan page says it of each one (MeterTiles).
 */
export function Meters({ onlyNear = false }: { onlyNear?: boolean }) {
  const { t, num, day } = useI18n();
  const d = useMeters();
  if (!d) return null;
  // An allowance near its end is shown on the home page by itself, so that it never ends by surprise.
  const list = onlyNear ? d.meters.filter((m) => tone(m) !== "ok") : d.meters;
  if (onlyNear && !list.length) return null;
  const body = (
    <div className="space-y-4">
      <ul className="space-y-4">
        {list.map((m) => {
          const at = tone(m), name = t(`meters.${m.key}` as MessageKey);
          return (
            <li key={m.key}>
              <div className="mb-1.5 flex items-baseline justify-between gap-3">
                <span className="text-sm text-slate-600">{name}</span>
                <span className={cn("font-semibold tabular-nums", at === "red" ? "text-red-600" : at === "amber" ? "text-amber-700" : "text-slate-900")}>
                  {m.left ? t(`meters.left.${m.unit}` as MessageKey, { n: num(m.left) }) : t("meters.out")}
                </span>
              </div>
              <Bar m={m} name={name} />
              <div className="mt-1 flex justify-between text-xs text-slate-500">
                <span className="tabular-nums">{t("meters.used", { used: num(m.used), limit: num(m.limit) })}</span>
                {at !== "ok" && <Link href="/plan" className="text-brand-600 underline">{t("meters.more")}</Link>}
              </div>
              {at !== "ok" && <p className={cn("mt-1 text-xs", at === "red" ? "text-red-700" : "text-slate-500")}><span className="font-medium">{t("meters.atLimitLabel")}</span> {t(`meters.atLimit.${m.key}` as MessageKey)}</p>}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-slate-500">{t("meters.renews", { date: day(d.renewsAt) })}</p>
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

/** The same at a glance, for the plan page: a number for each, and what happens when it runs out one press away. */
export function MeterTiles({ also }: { /** More about what the plan counts, under the explanations. */ also?: React.ReactNode }) {
  const { t, num, day } = useI18n();
  const d = useMeters();
  if (!d) return null;
  const near = d.meters.filter((m) => tone(m) !== "ok");
  const why = (m: Meter) => <><span className="font-medium text-slate-800">{t(`meters.${m.key}` as MessageKey)}:</span> {t(`meters.atLimit.${m.key}` as MessageKey)}</>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="font-medium text-slate-900">{t("meters.title")}</h3>
        <p className="text-sm text-slate-500">{t("meters.renews", { date: day(d.renewsAt) })}</p>
      </div>
      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))]">
        {d.meters.map((m) => {
          const at = tone(m), name = t(`meters.${m.key}` as MessageKey);
          return (
            <li key={m.key} className={cn("rounded-lg p-3", at === "red" ? "bg-red-50" : at === "amber" ? "bg-amber-50" : "bg-slate-50")}>
              <p className={cn("text-2xl font-bold tabular-nums", at === "red" ? "text-red-700" : at === "amber" ? "text-amber-800" : "text-slate-900")}>{num(m.left)}</p>
              <p className="mb-2.5 text-sm leading-snug text-slate-600">{name}</p>
              <Bar m={m} name={name} />
              <p className="mt-1 text-xs tabular-nums text-slate-500">{t("plan.of", { used: num(m.used), max: num(m.limit) })}</p>
            </li>
          );
        })}
      </ul>
      {near.map((m) => <p key={m.key} className={cn("rounded-lg p-3 text-sm", m.left ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-800")}>{why(m)}</p>)}
      <details className="text-sm">
        <summary className="cursor-pointer font-medium text-brand-600">{t("meters.whatThen")}</summary>
        <div className="mt-3 space-y-2 leading-relaxed text-slate-600">
          {d.meters.filter((m) => !near.includes(m)).map((m) => <p key={m.key}>{why(m)}</p>)}
          <p>{t("meters.alertsNote")}</p>
          {also}
        </div>
      </details>
    </div>
  );
}
