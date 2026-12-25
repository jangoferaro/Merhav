import { useEffect, useState } from "react";
import { askText, confirmDialog, notify } from "../lib/dialogs";
import { api, fmtDate } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { PLAN_KEYS } from "@shared/plans";
import type { MessageKey } from "@shared/i18n";
import { Button, Card, ErrorText, Input, PageHeader, Select } from "../components/ui";

type W = { id: string; name: string; plan: string; locale?: string; whatsapp_from?: string; trial_ends_at?: number | null; site?: number; site_owned?: number; created_at: number; emails: string; apps: number; agents: number; tokens: number };

export default function Admin() {
  const { me } = useAuth();
  const { t, num } = useI18n();
  const [list, setList] = useState<W[]>([]);
  const load = () => api<W[]>("/api/admin/workspaces").then(setList);
  useEffect(() => {
    if (me?.user?.isAdmin) load();
  }, [me]);
  if (!me?.user?.isAdmin) return <p className="p-6">{t("common.noPermission")}</p>;
  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader title={t("nav.admin")} subtitle={t("admin.customers", { n: list.length })} />
      <MarketsStats />
      <CostsCard names={Object.fromEntries(list.map((w) => [w.id, w.name]))} />
      <ProvidersCard />
      <OwnNumbersCard />
      <ResetLinkCard />
      <TestAccountsCard onDone={load} />
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500">
            <tr>{(["business", "users", "apps", "agents", "tokens", "plan", "trial", "whatsapp", "language", "created"] as const).map((h) => <th key={h} className="px-4 py-2.5 text-start font-medium">{t(`admin.col.${h}` as MessageKey)}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((w) => (
              <tr key={w.id}>
                <td className="px-4 py-2.5 font-medium">{w.name}</td>
                <td className="px-4 py-2.5" dir="ltr">{w.emails}</td>
                <td className="px-4 py-2.5">{w.apps}</td>
                <td className="px-4 py-2.5">{w.agents}</td>
                <td className="px-4 py-2.5 tabular-nums">{num(w.tokens)}</td>
                <td className="px-4 py-2.5">
                  <Select className="w-28 py-1" value={w.plan} onChange={async (e) => { await api(`/api/admin/workspaces/${w.id}`, { method: "PATCH", body: { plan: e.target.value } }); load(); }}>
                    {PLAN_KEYS.map((p) => <option key={p}>{p}</option>)}
                  </Select>
                </td>
                <td className="px-4 py-2.5 whitespace-nowrap text-xs">
                  {!!w.site && (
                    <button
                      className="mb-1 block text-brand-600 underline"
                      onClick={async () => {
                        if (!w.site_owned && !(await confirmDialog(t("admin.siteGiveSure", { business: w.name })))) return;
                        await api(`/api/admin/workspaces/${w.id}`, { method: "PATCH", body: { site_owned: !w.site_owned } }).catch((err) => notify(err.message));
                        load();
                      }}
                    >
                      {t(w.site_owned ? "admin.siteGiven" : "admin.siteGive")}
                    </button>
                  )}
                  {w.trial_ends_at && w.trial_ends_at > Date.now() ? fmtDate(w.trial_ends_at) : "—"}
                  <button
                    className="ms-2 text-brand-600 underline"
                    onClick={async () => {
                      const answer = await askText(t("admin.trialDays"), "60");
                      // Cancel is not "0 days".
                      if (answer === null || answer.trim() === "") return;
                      const days = Number(answer);
                      if (!Number.isFinite(days) || days < 0) return;
                      await api(`/api/admin/workspaces/${w.id}`, { method: "PATCH", body: { trial_days: days } });
                      load();
                    }}
                  >
                    {t("admin.setTrial")}
                  </button>
                </td>
                <td className="px-4 py-2.5">
                  <input
                    dir="ltr"
                    defaultValue={w.whatsapp_from ?? ""}
                    placeholder="+9725..."
                    className="w-36 rounded border border-slate-200 px-2 py-1 text-xs"
                    onBlur={async (e) => {
                      if (e.target.value === (w.whatsapp_from ?? "")) return;
                      await api(`/api/admin/workspaces/${w.id}`, { method: "PATCH", body: { whatsapp_from: e.target.value.replace(/[\s-]/g, "") } }).catch((err) => notify(err.message));
                      load();
                    }}
                  />
                </td>
                <td className="px-4 py-2.5">{w.locale ?? "he"}</td>
                <td className="px-4 py-2.5 text-slate-400">{fmtDate(w.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

type Providers = {
  elevenlabs: { tier?: string; status?: string; used?: number; limit?: number; resetsAt?: number | null; error?: unknown } | null;
  domains: { auto: boolean; limit: number; list: { business: string; host: string; status: string; started_at: number }[] };
  /** Models still in use that shut down within 30 days, or already did (server/modules/continuity). */
  continuity?: { model: string; shutdown: string; daysLeft: number; status: "warn" | "switched" | "blocked"; successorSetting: string; successorConfigured: string; successorProblem?: string; documented: string[] }[];
};

/** ElevenLabs plan and credits left (voice, music), and the businesses' domains. */
function ProvidersCard() {
  const { t, num } = useI18n();
  const [p, setP] = useState<Providers | null>(null);
  useEffect(() => {
    api<Providers>("/api/admin/providers").then(setP).catch(() => setP(null));
  }, []);
  if (!p) return null;
  const e = p.elevenlabs;
  return (
    <Card className="mb-6 p-5">
      <h2 className="mb-3 font-semibold">{t("admin.providers")}</h2>
      <div className="space-y-2 text-sm">
        <p>
          <span className="font-medium">ElevenLabs: </span>
          {!e ? t("admin.notConnected") : e.error ? `${t("admin.providerError")} (${String(e.error)})` : `${e.tier} · ${num(e.used ?? 0)} / ${num(e.limit ?? 0)} ${t("admin.credits")}${e.resetsAt ? ` · ${t("admin.resets")} ${fmtDate(e.resetsAt)}` : ""}`}
        </p>
        <p>
          <span className="font-medium">{t("admin.domains")}: </span>
          {num(p.domains.list.length)} / {num(p.domains.limit)} · {p.domains.auto ? t("admin.domainsAuto") : t("admin.domainsManual")}
        </p>
        {p.domains.list.length > 0 && (
          <ul className="space-y-1 text-xs text-slate-600">
            {p.domains.list.map((d) => (
              <li key={d.host}>{d.business} · <span dir="ltr">{d.host}</span> · {d.status}</li>
            ))}
          </ul>
        )}
        {!!p.continuity?.length && (
          <div className="rounded border border-amber-300 bg-amber-50 p-3">
            <p className="font-medium">{t("admin.continuity")}</p>
            <ul className="mt-1 space-y-1 text-xs">
              {p.continuity.map((c) => (
                <li key={c.model}>
                  <span dir="ltr">{c.model}</span> · {c.shutdown} ·{" "}
                  {c.status === "warn" ? t("admin.continuity.daysLeft", { n: c.daysLeft }) : c.status === "switched" ? t("admin.continuity.switched") : t("admin.continuity.blocked")} ·{" "}
                  <span dir="ltr">{c.successorSetting}={c.successorConfigured || "—"}</span>
                  {c.successorProblem ? ` (${t("admin.continuity.unusable")})` : !c.successorConfigured && c.documented.length ? <> · {t("admin.continuity.documented")}: <span dir="ltr">{c.documented.join(", ")}</span></> : null}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}

type OwnReq = { workspaceId: string; business: string; displayName: string; source: string; number: string; at: number; webhook: string };

/** Businesses waiting for their own WhatsApp number: register the sender in Twilio, point it at the webhook, then type the number in the table. */
function OwnNumbersCard() {
  const { t } = useI18n();
  const [list, setList] = useState<OwnReq[]>([]);
  useEffect(() => {
    api<OwnReq[]>("/api/admin/own-numbers").then(setList).catch(() => setList([]));
  }, []);
  if (!list.length) return null;
  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">{t("admin.ownNumbers")}</h2>
      <p className="mb-3 text-sm text-slate-500">{t("admin.ownNumbersHint")}</p>
      <ul className="space-y-3 text-sm">
        {list.map((r) => (
          <li key={r.workspaceId} className="rounded-lg border border-slate-200 p-3">
            <div className="font-medium">{r.business} → “{r.displayName}”</div>
            <div className="text-slate-600" dir="ltr">{r.source === "new" ? t("admin.ownNumbersNew") : r.number}</div>
            <div className="mt-1 break-all text-xs text-slate-500" dir="ltr">Webhook: {r.webhook}</div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Creates a password-reset link for a client, for when e-mail sending isn't configured. */
function ResetLinkCard() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className="mb-6 p-5">
      <h2 className="mb-3 font-semibold">{t("admin.resetLinkTitle")}</h2>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          setLink(null);
          try {
            setLink((await api<{ link: string }>("/api/admin/users/reset-link", { body: { email } })).link);
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        <Input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("admin.resetLinkPlaceholder")} required />
        <Button type="submit">{t("admin.resetLinkCreate")}</Button>
      </form>
      <ErrorText error={error} />
      {link && (
        <p className="mt-3 text-sm">
          {t("admin.resetLinkResult")}
          <code dir="ltr" className="mt-1 block break-all rounded bg-slate-100 p-2 text-xs">{link}</code>
        </p>
      )}
    </Card>
  );
}

type Stats = {
  market: string;
  currency: string;
  businesses: number;
  users: number;
  verifiedUsers: number;
  newBusinesses: { day: number; week: number; month: number };
  trials: number;
  trialsEndingWeek: number;
  lapsed: number;
  paying: number;
  plans: Record<string, number>;
  addonsActive: number;
  revenue: { plans: number; addons: number; total: number };
  activity: { conversationsWeek: number; messagesWeek: number; bookingsWeek: number; activeBusinessesWeek: number; tokensMonth: number };
  days: { day: number; count: number }[];
  /** What led the ones who signed up to us; the other server may be of an earlier version. */
  from?: { channel: string; campaign: string; n: number; paying: number }[];
  recent: { kind: "signup" | "plan" | "asked" | "addon" | "page" | "wrong"; business: string; what: string; amount: number; at: number; fault?: number; done?: number }[];
  /** What the designer's pages cost this month; the other server may be of an earlier version. */
  sites?: { on: boolean; usd: number; most: number; repair: number };
};

/** Both markets on one page: this server's numbers, and the other server's when they are linked. */
function MarketsStats() {
  const { t } = useI18n();
  const [mine, setMine] = useState<Stats | null>(null);
  const fix = (fault: number) => api<Stats>(`/api/admin/site-fault/${fault}/fix`, { method: "POST" }).then(setMine, (e) => notify((e as Error).message));
  const [peer, setPeer] = useState<{ available: boolean; stats?: Stats; error?: string } | null>(null);
  useEffect(() => {
    api<Stats>("/api/admin/stats").then(setMine).catch(() => setMine(null));
    api<{ available: boolean; stats?: Stats; error?: string }>("/api/admin/stats/peer").then(setPeer).catch(() => setPeer(null));
  }, []);
  return (
    <>
      {mine && <StatsCard s={mine} onFix={fix} />}
      {peer?.stats && <StatsCard s={peer.stats} />}
      {peer?.available && !peer.stats && <p className="mb-6 text-sm text-amber-800">{t("admin.stats.peerError", { e: peer.error ?? "" })}</p>}
    </>
  );
}

/** The platform owner's numbers at a glance: who joined, who pays, what it brings in, what's moving. */
function StatsCard({ s, onFix }: { s: Stats; onFix?: (fault: number) => Promise<unknown> }) {
  const { t, num } = useI18n();
  const [fixing, setFixing] = useState(0);
  const usd = (n: number) => `$${n.toFixed(2)}`;
  const cur = (n: number) => `${s.currency}${num(Math.round(n))}`;
  const max = Math.max(1, ...s.days.map((d) => d.count));
  const tile = (label: string, value: string, sub: string) => (
    <div className="rounded-xl border border-slate-200 p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{sub}</p>
    </div>
  );
  return (
    <Card className="mb-6 space-y-5 p-5">
      <h2 className="text-lg font-semibold">{t("admin.stats.title")} · {t(s.market === "it" ? "admin.stats.market.it" : "admin.stats.market.he")}</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tile(t("admin.stats.businesses"), num(s.businesses), t("admin.stats.new", { d: s.newBusinesses.day, w: s.newBusinesses.week, m: s.newBusinesses.month }))}
        {tile(t("admin.stats.trials"), num(s.trials), t("admin.stats.endingWeek", { n: s.trialsEndingWeek }))}
        {tile(t("admin.stats.paying"), num(s.paying), Object.entries(s.plans).map(([p, c]) => `${t(`plan.name.${p}` as MessageKey)} ${c}`).join(" · "))}
        {tile(t("admin.stats.revenue"), cur(s.revenue.total), t("admin.stats.revenueSplit", { p: cur(s.revenue.plans), a: cur(s.revenue.addons), n: s.addonsActive }))}
      </div>
      <p className="text-sm text-slate-600">
        {t("admin.stats.users")}: {num(s.users)} · {t("admin.stats.verified", { n: s.verifiedUsers })} · {t("admin.stats.lapsed", { n: s.lapsed })}
      </p>
      <div>
        <p className="text-sm font-medium">{t("admin.stats.activity")}</p>
        <p className="text-sm text-slate-600">
          {t("admin.stats.activityLine", { b: s.activity.activeBusinessesWeek, c: s.activity.conversationsWeek, m: s.activity.messagesWeek, k: s.activity.bookingsWeek })} ·{" "}
          {t("admin.stats.tokens", { n: num(s.activity.tokensMonth) })}
        </p>
        {s.sites?.on && <p className="text-sm text-slate-600">{t("admin.stats.sites", { usd: usd(s.sites.usd), most: usd(s.sites.most) })}</p>}
      </div>
      <div>
        <p className="mb-2 text-sm font-medium">{t("admin.stats.signups")}</p>
        <div className="flex h-24 items-end gap-1" dir="ltr">
          {s.days.map((d) => (
            <div key={d.day} className="flex flex-1 flex-col items-center gap-1" title={`${fmtDate(d.day)}: ${d.count}`}>
              <span className="text-[10px] tabular-nums text-slate-500">{d.count || ""}</span>
              <div className="w-full rounded-t bg-brand-500" style={{ height: `${(d.count / max) * 64}px`, minHeight: d.count ? 3 : 1, opacity: d.count ? 1 : 0.15 }} />
            </div>
          ))}
        </div>
      </div>
      {s.from && (
        <div>
          <p className="text-sm font-medium">{t("admin.stats.from")}</p>
          <p className="mb-2 text-xs text-slate-500">{t("admin.stats.fromHint")}</p>
          <ul className="divide-y divide-slate-100 text-sm">
            {s.from.map((r) => (
              <li key={`${r.channel} ${r.campaign}`} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  <span className="font-semibold">{t(`admin.from.${r.channel}` as MessageKey)}</span>
                  {r.campaign && <> · <bdi>{r.campaign}</bdi></>}
                </span>
                <span className="text-slate-500">{t("admin.stats.fromLine", { n: num(r.n), p: num(r.paying) })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {s.recent.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-medium">{t("admin.stats.recent")}</p>
          <ul className="divide-y divide-slate-100 text-sm">
            {s.recent.map((r, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  <span className="font-semibold">{r.business}</span> {t(`admin.stats.kind.${r.kind}` as MessageKey)}
                  {r.what && r.kind !== "signup" && ` · ${r.kind === "plan" || r.kind === "asked" ? t(`plan.name.${r.what}` as MessageKey) : r.what}${r.amount ? ` · ${cur(r.amount)}` : ""}`}
                </span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-500">
                  {!!r.fault && (r.done ? t("admin.stats.fixSent") : onFix && s.sites && <Button variant="secondary" className="whitespace-nowrap" loading={fixing === r.fault} disabled={!!fixing} onClick={() => (setFixing(r.fault!), onFix(r.fault!).finally(() => setFixing(0)))}>{t("admin.stats.fix", { usd: usd(s.sites.repair) })}</Button>)}
                  {fmtDate(r.at)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/** Our own test accounts (@example.com): listed, and deleted on both sites with one click after a confirm. */
function TestAccountsCard({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const [names, setNames] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    api<string[]>("/api/admin/test-accounts").then(setNames).catch(() => setNames([]));
  }, []);
  if (!names) return null;
  const run = async () => {
    if (!(await confirmDialog(t("admin.test.confirm", { n: names.length })))) return;
    setBusy(true);
    try {
      const here = await api<{ deleted: string[]; failed: string[] }>("/api/admin/test-accounts/delete", { body: {} });
      type Peer = { available: boolean; deleted?: string[]; failed?: string[]; error?: string };
      const peer = await api<Peer>("/api/admin/test-accounts/delete-peer", { body: {} }).catch((): Peer => ({ available: true, error: "unreachable" }));
      setMsg(
        t("admin.test.done", { n: here.deleted.length, f: here.failed.length }) +
          (peer.available ? " · " + (peer.error ? t("admin.test.peerFailed") : t("admin.test.peerDone", { n: peer.deleted?.length ?? 0 })) : "")
      );
      setNames([]);
      onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="mb-6 space-y-2 p-5">
      <h2 className="font-semibold">{t("admin.test.title")}</h2>
      <p className="text-sm text-slate-600">{names.length ? t("admin.test.found", { n: names.length, list: names.slice(0, 8).join(" · ") }) : t("admin.test.none")}</p>
      {names.length > 0 && <Button variant="secondary" loading={busy} onClick={run}>{t("admin.test.delete")}</Button>}
      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
    </Card>
  );
}

type CostLine = { key: string; calls: number; measuredUsd: number; estimatedUsd: number; usd: number; input: number; output: number; cacheRead: number; cacheWrite: number };
type CostReport = { month: string; totalUsd: number; measuredUsd: number; estimatedUsd: number; byBusiness: CostLine[]; byAgent: (CostLine & { workspace: string; name: string; agentKey: string })[]; byModel: CostLine[]; byRoute: CostLine[]; tasks: { count: number; avgUsd: number; maxUsd: number } };

/**
 * 7D.14-T5: the model-cost report (7D.13-E, GET /api/admin/costs) had no screen. Per month: total, measured
 * and estimated shown apart, and the top businesses, agents, models and routes. Dollars at list price.
 */
function CostsCard({ names }: { names: Record<string, string> }) {
  const { t, num } = useI18n();
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [r, setR] = useState<CostReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
    api<CostReport>(`/api/admin/costs?month=${month}`).then(setR).catch((e) => setError((e as Error).message));
  }, [month]);
  const usd = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`;
  const table = (title: string, rows: { label: string; l: CostLine }[]) => (
    <div className="min-w-0">
      <h3 className="mb-1 text-sm font-medium text-slate-600">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-xs text-slate-400">{t("admin.costs.none")}</p>
      ) : (
        <table className="w-full text-xs">
          <thead className="text-slate-500">
            <tr><th className="py-1 text-start font-medium" /><th className="py-1 text-end font-medium">{t("admin.costs.calls")}</th><th className="py-1 text-end font-medium">{t("admin.costs.measured")}</th><th className="py-1 text-end font-medium">{t("admin.costs.estimated")}</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.slice(0, 8).map(({ label, l }) => (
              <tr key={l.key}>
                <td className="max-w-[12rem] truncate py-1" dir="auto">{label}</td>
                <td className="py-1 text-end tabular-nums">{num(l.calls)}</td>
                <td className="py-1 text-end tabular-nums" dir="ltr">{usd(l.measuredUsd)}</td>
                <td className="py-1 text-end tabular-nums" dir="ltr">{usd(l.estimatedUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
  return (
    <Card className="mb-6 space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{t("admin.costs.title")}</h2>
          <p className="text-xs text-slate-500">{t("admin.costs.text")}</p>
        </div>
        <Input type="month" dir="ltr" className="w-40" aria-label={t("admin.costs.month")} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </div>
      <ErrorText error={error} />
      {r && (
        <>
          <div className="flex flex-wrap gap-6 text-sm">
            <span>{t("admin.costs.total")}: <b dir="ltr">{usd(r.totalUsd)}</b></span>
            <span>{t("admin.costs.measured")}: <b dir="ltr">{usd(r.measuredUsd)}</b></span>
            <span>{t("admin.costs.estimated")}: <b dir="ltr">{usd(r.estimatedUsd)}</b></span>
            <span>{t("admin.costs.tasks", { n: num(r.tasks.count) })} · {t("admin.costs.avgTask")}: <b dir="ltr">{usd(r.tasks.avgUsd)}</b></span>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            {table(t("admin.costs.byBusiness"), r.byBusiness.map((l) => ({ label: names[l.key] ?? l.key, l })))}
            {table(t("admin.costs.byAgent"), r.byAgent.map((l) => ({ label: `${l.name || l.agentKey || "—"}${names[l.workspace] ? ` · ${names[l.workspace]}` : ""}`, l })))}
            {table(t("admin.costs.byModel"), r.byModel.map((l) => ({ label: l.key, l })))}
            {table(t("admin.costs.byRoute"), r.byRoute.map((l) => ({ label: l.key, l })))}
          </div>
        </>
      )}
    </Card>
  );
}
