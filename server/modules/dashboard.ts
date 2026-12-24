import { db, now } from "../db";
import type { AppSpec } from "../../shared/appSpec";
import { lastLocalDays } from "../../shared/time";
import { zoneOf } from "./localTime";

/**
 * A dashboard computed from an app's own data, no AI needed: per entity, how many records,
 * how many in the last 30 days, a daily series, the breakdown of each select field, and the
 * totals of number / currency fields.
 */
export function appDashboard(appId: string, spec: AppSpec, at = now()) {
  const DAY = 864e5;
  const since = at - 30 * DAY;
  // 7D.17 N3: the daily series is by the business's local days (midnight to midnight in its zone), today last.
  const ws = (db().prepare("SELECT workspace_id FROM apps WHERE id = ?").get(appId) as { workspace_id: string } | undefined)?.workspace_id;
  const days = lastLocalDays(at, ws ? zoneOf(ws) : "UTC", 30);
  return spec.entities.map((e) => {
    const rows = db().prepare("SELECT data, created_at FROM records WHERE app_id = ? AND entity = ?").all(appId, e.key) as { data: string; created_at: number }[];
    const data: Record<string, unknown>[] = rows.map((r) => ({ ...(JSON.parse(r.data) as Record<string, unknown>), _at: r.created_at }));
    const recent = data.filter((d) => (d._at as number) >= since);
    const daily = days.map(({ date, from, to }) => ({ day: date, n: recent.filter((d) => (d._at as number) >= from && (d._at as number) < to).length }));
    const breakdowns = e.fields
      .filter((f) => f.type === "select")
      .map((f) => ({
        field: f.key,
        label: f.label,
        isBoard: f.key === e.boardField,
        values: [...f.options, ""].map((opt) => ({ value: opt, n: data.filter((d) => (d[f.key] ?? "") === opt).length })).filter((v) => v.value || v.n),
      }));
    const totals = e.fields
      .filter((f) => f.type === "currency" || f.type === "number")
      .map((f) => {
        const nums = data.map((d) => d[f.key]).filter((v): v is number => typeof v === "number");
        const recentNums = recent.map((d) => d[f.key]).filter((v): v is number => typeof v === "number");
        return { field: f.key, label: f.label, type: f.type, sum: nums.reduce((a, b) => a + b, 0), recentSum: recentNums.reduce((a, b) => a + b, 0), count: nums.length };
      });
    return { entity: e.key, name: e.name, total: data.length, last30: recent.length, daily, breakdowns, totals };
  });
}
