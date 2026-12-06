import { db, now } from "../db";
import type { AppSpec } from "../../shared/appSpec";

/**
 * A dashboard computed from an app's own data, no AI needed: per entity, how many records,
 * how many in the last 30 days, a daily series, the breakdown of each select field, and the
 * totals of number / currency fields.
 */
export function appDashboard(appId: string, spec: AppSpec, at = now()) {
  const DAY = 864e5;
  const since = at - 30 * DAY;
  return spec.entities.map((e) => {
    const rows = db().prepare("SELECT data, created_at FROM records WHERE app_id = ? AND entity = ?").all(appId, e.key) as { data: string; created_at: number }[];
    const data: Record<string, unknown>[] = rows.map((r) => ({ ...(JSON.parse(r.data) as Record<string, unknown>), _at: r.created_at }));
    const recent = data.filter((d) => (d._at as number) >= since);
    const daily = Array.from({ length: 30 }, (_, i) => {
      const from = at - (30 - i) * DAY;
      return { day: new Date(from + DAY / 2).toISOString().slice(0, 10), n: recent.filter((d) => (d._at as number) >= from && (d._at as number) < from + DAY).length };
    });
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
