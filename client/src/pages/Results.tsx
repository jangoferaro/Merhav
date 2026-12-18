import { useEffect, useState } from "react";
import { CalendarCheck, Clock, Inbox, Moon, Send, Sparkles, Wallet } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Card, PageHeader, Spinner, cn } from "../components/ui";

type Stats = {
  inquiries: number;
  conversations: number;
  byChannel: Record<string, number>;
  formSubmissions: number;
  afterHours: number;
  recordsCreatedAutomatically: number;
  bookings: number;
  value: number;
  messagesPrepared: number;
  messagesSent: number;
  minutesSaved: number;
};
type Results = { days: number; current: Stats; previous: Stats; daily: { day: string; inquiries: number }[] };

export default function ResultsPage() {
  const { t, num, money, info } = useI18n();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Results | null>(null);
  useEffect(() => {
    setData(null);
    api<Results>(`/api/results?days=${days}`).then(setData);
  }, [days]);

  const change = (key: keyof Stats) => {
    if (!data) return null;
    const cur = data.current[key] as number;
    const prev = data.previous[key] as number;
    if (!prev) return null; // nothing to compare with: say nothing rather than repeat it on every tile
    const pct = Math.round(((cur - prev) / prev) * 100);
    return t("results.vsPrevious", { sign: pct > 0 ? "+" : "", pct });
  };

  const c = data?.current;
  const tiles = c
    ? [
        { icon: Inbox, label: t("results.inquiries"), value: num(c.inquiries), hint: t("results.inquiriesHint"), delta: change("inquiries"), hero: true },
        { icon: Moon, label: t("results.afterHours"), value: num(c.afterHours), hint: t("results.afterHoursHint"), delta: change("afterHours") },
        ...(c.bookings || data!.previous.bookings ? [{ icon: CalendarCheck, label: t("results.bookings"), value: num(c.bookings), hint: t("results.bookingsHint"), delta: change("bookings") }] : []),
        { icon: Sparkles, label: t("results.records"), value: num(c.recordsCreatedAutomatically), hint: t("results.recordsHint"), delta: change("recordsCreatedAutomatically") },
        // Only businesses whose records carry a price or budget get a value tile.
        ...(c.value || data!.previous.value ? [{ icon: Wallet, label: t("results.value"), value: money(c.value), hint: t("results.valueHint"), delta: change("value") }] : []),
        { icon: Send, label: t("results.messages"), value: num(c.messagesPrepared), hint: t("results.messagesHint", { sent: num(c.messagesSent) }), delta: change("messagesPrepared") },
        { icon: Clock, label: t("results.timeSaved"), value: t("results.hours", { n: num(Math.round(c.minutesSaved / 6) / 10) }), hint: t("results.timeSavedHint"), delta: null },
      ]
    : [];

  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader
        title={t("results.title")}
        subtitle={t("results.subtitle")}
        actions={
          <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm" role="group">
            {[7, 30, 90].map((d) => (
              <button key={d} onClick={() => setDays(d)} aria-pressed={days === d} className={cn("rounded-md px-3 py-1", days === d && "bg-slate-100 font-medium")}>
                {t("results.days", { n: d })}
              </button>
            ))}
          </div>
        }
      />
      {!data || !c ? (
        <Spinner />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {tiles.map((tile) => (
              <Card key={tile.label} className={cn("p-5", tile.hero && "border-brand-500")}>
                <div className="flex items-center gap-2 text-sm font-medium text-slate-600">
                  <tile.icon className="size-4 text-brand-600" aria-hidden /> {tile.label}
                </div>
                <div className="mt-2 text-3xl font-bold tabular-nums text-slate-900">{tile.value}</div>
                <div className="mt-1 text-xs text-slate-500">{tile.hint}</div>
                {tile.delta && <div className="mt-2 text-xs text-slate-600">{tile.delta}</div>}
              </Card>
            ))}
          </div>

          {c.inquiries === 0 ? (
            <Card className="mt-6 p-6 text-center text-slate-500">{t("results.empty")}</Card>
          ) : (
            <div className="mt-6 grid gap-6 lg:grid-cols-3">
              <Card className="p-5 lg:col-span-2">
                <h2 className="mb-3 font-semibold">{t("results.chartTitle")}</h2>
                <DailyColumns data={data.daily} locale={info.intl} textDir={info.dir} tooltip={(day, n) => t("results.chartTooltip", { day, n })} />
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer text-slate-500">{t("results.showTable")}</summary>
                  <table className="mt-2 w-full text-sm">
                    <thead className="text-slate-500"><tr><th className="py-1 text-start font-medium">{t("results.colDay")}</th><th className="py-1 text-start font-medium">{t("results.colInquiries")}</th></tr></thead>
                    <tbody>
                      {data.daily.filter((d) => d.inquiries > 0).map((d) => (
                        <tr key={d.day}><td className="py-0.5">{new Date(`${d.day}T12:00:00Z`).toLocaleDateString(info.intl, { timeZone: "UTC" })}</td><td className="py-0.5 tabular-nums">{num(d.inquiries)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </Card>
              <Card className="p-5">
                <h2 className="mb-3 font-semibold">{t("results.byChannel")}</h2>
                <ChannelBars
                  rows={[
                    ...(["widget", "whatsapp", "email", "phone"] as const).map((ch) => ({ label: t(`results.channel.${ch}` as MessageKey), n: c.byChannel[ch] ?? 0 })),
                    { label: t("results.channel.forms"), n: c.formSubmissions },
                  ]}
                  format={num}
                />
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Single-series column chart: thin columns, rounded tops, 2px gaps, hover tooltip. */
export function DailyColumns({
  data,
  locale,
  textDir,
  tooltip,
  color = "#4f46e5",
}: {
  data: { day: string; inquiries: number }[];
  locale: string;
  textDir: "rtl" | "ltr";
  tooltip: (day: string, n: number) => string;
  color?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 180;
  const pad = { top: 12, bottom: 22, side: 28 };
  const max = Math.max(1, ...data.map((d) => d.inquiries));
  const ticks = max <= 4 ? Array.from({ length: max + 1 }, (_, i) => i) : [0, Math.round(max / 2), max];
  const slot = (W - pad.side * 2) / data.length;
  const barW = Math.min(24, Math.max(2, slot - 2));
  const y = (v: number) => H - pad.bottom - (v / max) * (H - pad.top - pad.bottom);
  // d is a local calendar day (YYYY-MM-DD): shown as written, not shifted by the browser's own zone (7D.17 N3).
  const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const h = hover !== null ? data[hover] : null;

  return (
    <div className="relative" dir="ltr">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={data.map((d) => `${d.day}: ${d.inquiries}`).join(", ")}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={pad.side} x2={W - pad.side} y1={y(v)} y2={y(v)} stroke="#e2e8f0" strokeWidth={1} />
            <text x={pad.side - 6} y={y(v) + 4} textAnchor="end" fontSize={10} fill="#64748b">{v}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = pad.side + i * slot + (slot - barW) / 2;
          const top = y(d.inquiries);
          const height = H - pad.bottom - top;
          const r = Math.min(4, height, barW / 2);
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              {/* Hit target taller and wider than the mark. */}
              <rect x={pad.side + i * slot} y={pad.top} width={slot} height={H - pad.top - pad.bottom} fill="transparent" />
              {height > 0 && (
                <path
                  d={`M${x},${H - pad.bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${H - pad.bottom} Z`}
                  fill={color}
                  opacity={hover === null || hover === i ? 1 : 0.45}
                />
              )}
            </g>
          );
        })}
        {[0, Math.floor(data.length / 2), data.length - 1].map((i) => (
          <text key={i} x={pad.side + i * slot + slot / 2} y={H - 6} textAnchor="middle" fontSize={10} fill="#64748b">{fmtDay(data[i].day)}</text>
        ))}
      </svg>
      {h && hover !== null && (
        <div
          dir={textDir}
          className="pointer-events-none absolute -translate-x-1/2 rounded-md bg-slate-900 px-2 py-1 text-xs whitespace-nowrap text-white shadow"
          style={{ left: `${((pad.side + hover * slot + slot / 2) / W) * 100}%`, top: 0 }}
        >
          {tooltip(fmtDay(h.day), h.inquiries)}
        </div>
      )}
    </div>
  );
}

/** Horizontal bars for a handful of channels, value at the bar end. */
function ChannelBars({ rows, format }: { rows: { label: string; n: number }[]; format: (n: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label} className="text-sm">
          <div className="mb-1 flex justify-between text-slate-700">
            <span>{r.label}</span>
            <span className="tabular-nums text-slate-900">{format(r.n)}</span>
          </div>
          <div className="h-2 rounded-e bg-slate-100">
            <div className="h-2 rounded-e bg-brand-600" style={{ width: `${(r.n / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
