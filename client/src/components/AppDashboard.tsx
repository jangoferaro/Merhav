import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Card, Spinner } from "./ui";
import { DailyColumns } from "../pages/Results";

type EntityStats = {
  entity: string;
  name: string;
  total: number;
  last30: number;
  daily: { day: string; n: number }[];
  breakdowns: { field: string; label: string; isBoard: boolean; values: { value: string; n: number }[] }[];
  totals: { field: string; label: string; type: string; sum: number; recentSum: number; count: number }[];
};

/** An app's dashboard, computed from its own records: counts, trend, breakdowns, totals. */
export function AppDashboard({ appId, color }: { appId: string; color: string }) {
  const { t, num, money, info } = useI18n();
  const [stats, setStats] = useState<EntityStats[] | null>(null);
  useEffect(() => {
    api<EntityStats[]>(`/api/apps/${appId}/dashboard`).then(setStats);
  }, [appId]);
  if (!stats) return <Spinner />;
  return (
    <div className="space-y-6 p-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((e) => (
          <Card key={e.entity} className="p-4">
            <div className="text-sm text-slate-500">{e.name}</div>
            <div className="mt-1 text-3xl font-bold tabular-nums">{num(e.total)}</div>
            <div className="text-xs text-slate-500">{t("appDash.last30", { n: num(e.last30) })}</div>
          </Card>
        ))}
        {stats.flatMap((e) =>
          e.totals
            .filter((x) => x.count > 0 && x.type === "currency") // summing other numbers (e.g. capacity) means nothing
            .map((x) => (
              <Card key={`${e.entity}.${x.field}`} className="p-4">
                <div className="text-sm text-slate-500">{e.name} · {x.label}</div>
                <div className="mt-1 text-3xl font-bold tabular-nums">{x.type === "currency" ? money(x.sum) : num(x.sum)}</div>
                <div className="text-xs text-slate-500">{t("appDash.last30", { n: x.type === "currency" ? money(x.recentSum) : num(x.recentSum) })}</div>
              </Card>
            ))
        )}
      </div>
      {stats.map((e) => (
        <div key={e.entity} className="grid gap-4 lg:grid-cols-3">
          <Card className="p-5 lg:col-span-2">
            <h3 className="mb-2 font-semibold">{t("appDash.perDay", { name: e.name })}</h3>
            {e.last30 === 0 ? (
              <p className="text-sm text-slate-400">{t("appDash.noRecent")}</p>
            ) : (
              <DailyColumns data={e.daily.map((d) => ({ day: d.day, inquiries: d.n }))} locale={info.intl} textDir={info.dir} color={color} tooltip={(day, n) => `${day}: ${n}`} />
            )}
          </Card>
          <Card className="space-y-5 p-5">
            {e.breakdowns.length === 0 ? (
              <p className="text-sm text-slate-400">{t("appDash.noBreakdown")}</p>
            ) : (
              e.breakdowns.map((b) => {
                const max = Math.max(1, ...b.values.map((v) => v.n));
                return (
                  <div key={b.field}>
                    <h4 className="mb-2 text-sm font-semibold">{e.name} · {b.label}</h4>
                    <ul className="space-y-2">
                      {b.values.map((v) => (
                        <li key={v.value || "none"} className="text-sm" title={`${v.value || t("appDash.none")}: ${v.n}`}>
                          <div className="mb-0.5 flex justify-between">
                            <span>{v.value || t("appDash.none")}</span>
                            <span className="tabular-nums text-slate-600">{num(v.n)}</span>
                          </div>
                          <div className="h-2 rounded-e bg-slate-100">
                            <div className="h-2 rounded-e" style={{ width: `${(v.n / max) * 100}%`, background: color }} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })
            )}
          </Card>
        </div>
      ))}
    </div>
  );
}
