/**
 * The platform owner's numbers, for this server (one market): businesses and people, trials and paying
 * customers, monthly revenue (plans at list price plus add-ons in force), activity, and what happened lately
 * (also a page our designer could not finish for a business: why is in the server's log, under [atelier]; and a fault
 * on a page that a business reported when its money for the month was gone, for us to decide: `fault` is its number,
 * for the press that sends the designer, and `done` that somebody pressed). What the designer's pages cost is in `sites`.
 */
import { db, now } from "../db";
import { ENV } from "../env";
import { PLAN_KEYS, PRICES, type PlanKey } from "../../shared/plans";
import { lastLocalDays } from "../../shared/time";
import { localeInfo } from "../../shared/locale";
import { spentOnSites } from "./atelier/job";

const DAY = 864e5;
const priceOf = (plan: PlanKey) => Number(PRICES[ENV.market === "it" ? "it" : "he"][plan].replace(/[^\d.]/g, "")) || 0;
const n = (sql: string, ...args: (string | number)[]) => (db().prepare(sql).get(...args) as { n: number | null }).n ?? 0;

export function adminStats(at = now()) {
  const plans = Object.fromEntries(PLAN_KEYS.filter((p) => p !== "free").map((p) => [p, n("SELECT count(*) AS n FROM workspaces WHERE plan = ? AND kind != 'bench'", p)])) as Record<Exclude<PlanKey, "free">, number>;
  const paying = Object.values(plans).reduce((s, x) => s + x, 0);
  const planRevenue = Object.entries(plans).reduce((s, [p, c]) => s + priceOf(p as PlanKey) * c, 0);
  const addonsActive = n("SELECT count(*) AS n FROM addon_subscriptions WHERE status IN ('active','past_due') AND period_end > ?", at);
  const addonRevenue = n("SELECT sum(amount) AS n FROM addon_subscriptions WHERE status IN ('active','past_due') AND period_end > ?", at);
  const signups = (db().prepare("SELECT created_at FROM workspaces WHERE created_at > ?").all(at - 14 * DAY) as { created_at: number }[]).map((r) => r.created_at);
  // 7D.17 N3: the platform's local days (its market's zone), not the server's own clock zone.
  const days = lastLocalDays(at, localeInfo(ENV.market ?? "he").timeZone, 14).map(({ from, to }) => ({ day: from, count: signups.filter((t) => t >= from && t < to).length }));
  // What brings people, and what brings the ones who pay.
  const from = db()
    .prepare("SELECT json_extract(came_from, '$.channel') AS channel, json_extract(came_from, '$.campaign') AS campaign, count(*) AS n, sum(plan != 'free') AS paying FROM workspaces WHERE came_from != '' AND kind != 'bench' GROUP BY 1, 2 ORDER BY n DESC, channel LIMIT 30")
    .all() as { channel: string; campaign: string; n: number; paying: number }[];
  const recent = db()
    .prepare(
      `SELECT * FROM (
         SELECT 'signup' AS kind, w.name AS business, w.plan AS what, 0 AS amount, w.created_at AS at, 0 AS fault, 0 AS done FROM workspaces w
         UNION ALL SELECT 'plan', w.name, c.plan, c.amount, c.created_at, 0, 0 FROM billing_checkouts c JOIN workspaces w ON w.id = c.workspace_id WHERE c.status = 'paid'
         UNION ALL SELECT 'asked', w.name, c.plan, 0, c.created_at, 0, 0 FROM billing_checkouts c JOIN workspaces w ON w.id = c.workspace_id WHERE c.status = 'asked'
         UNION ALL SELECT 'addon', w.name, a.product, a.amount, a.created_at, 0, 0 FROM addon_subscriptions a JOIN workspaces w ON w.id = a.workspace_id
         UNION ALL SELECT 'page', w.name, '', 0, p.updated_at, 0, 0 FROM site_pages p JOIN workspaces w ON w.id = p.workspace_id WHERE p.status = 'failed'
         UNION ALL SELECT 'wrong', w.name, substr(json_extract(a.detail, '$.what'), 1, 300), 0, a.created_at, a.id, f.id IS NOT NULL FROM activity a JOIN workspaces w ON w.id = a.workspace_id LEFT JOIN site_pages f ON f.id = json_extract(a.detail, '$.fixed') AND f.status != 'failed' WHERE a.kind = 'site_wrong'
       ) ORDER BY at DESC LIMIT 20`
    )
    .all();
  return {
    market: ENV.market,
    currency: ENV.market === "it" ? "€" : "₪",
    businesses: n("SELECT count(*) AS n FROM workspaces WHERE kind != 'bench'"),
    users: n("SELECT count(*) AS n FROM users"),
    verifiedUsers: n("SELECT count(*) AS n FROM users WHERE email_verified = 1"),
    newBusinesses: { day: n("SELECT count(*) AS n FROM workspaces WHERE created_at > ?", at - DAY), week: n("SELECT count(*) AS n FROM workspaces WHERE created_at > ?", at - 7 * DAY), month: n("SELECT count(*) AS n FROM workspaces WHERE created_at > ?", at - 30 * DAY) },
    trials: n("SELECT count(*) AS n FROM workspaces WHERE plan = 'free' AND trial_ends_at > ?", at),
    trialsEndingWeek: n("SELECT count(*) AS n FROM workspaces WHERE plan = 'free' AND trial_ends_at > ? AND trial_ends_at <= ?", at, at + 7 * DAY),
    lapsed: n("SELECT count(*) AS n FROM workspaces WHERE plan = 'free' AND (trial_ends_at IS NULL OR trial_ends_at <= ?)", at),
    paying,
    plans,
    addonsActive,
    revenue: { plans: planRevenue, addons: addonRevenue, total: planRevenue + addonRevenue },
    activity: {
      conversationsWeek: n("SELECT count(*) AS n FROM conversations WHERE created_at > ?", at - 7 * DAY),
      messagesWeek: n("SELECT count(*) AS n FROM messages WHERE created_at > ?", at - 7 * DAY),
      bookingsWeek: n("SELECT count(*) AS n FROM bookings WHERE created_at > ?", at - 7 * DAY),
      activeBusinessesWeek: n("SELECT count(DISTINCT workspace_id) AS n FROM usage WHERE created_at > ?", at - 7 * DAY),
      tokensMonth: n("SELECT sum(input_tokens + output_tokens) AS n FROM usage WHERE created_at > ?", at - 30 * DAY),
    },
    days,
    from,
    sites: spentOnSites(),
    recent,
  };
}
