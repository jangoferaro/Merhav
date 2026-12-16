import { useEffect, useState } from "react";
import { askText, confirmDialog, notify } from "../lib/dialogs";
import { api, fmtDate } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { PLAN_KEYS } from "@shared/plans";
import type { MessageKey } from "@shared/i18n";
import { Button, Card, ErrorText, Input, PageHeader, Select } from "../components/ui";

type W = { id: string; name: string; plan: string; locale?: string; whatsapp_from?: string; trial_ends_at?: number | null; created_at: number; emails: string; apps: number; agents: number; tokens: number };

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
  recent: { kind: "signup" | "plan" | "addon"; business: string; what: string; amount: number; at: number }[];
};

/** Both markets on one page: this server's numbers, and the other server's when they are linked. */
function MarketsStats() {
  const { t } = useI18n();
  const [mine, setMine] = useState<Stats | null>(null);
  const [peer, setPeer] = useState<{ available: boolean; stats?: Stats; error?: string } | null>(null);
  useEffect(() => {
    api<Stats>("/api/admin/stats").then(setMine).catch(() => setMine(null));
    api<{ available: boolean; stats?: Stats; error?: string }>("/api/admin/stats/peer").then(setPeer).catch(() => setPeer(null));
  }, []);
  return (
    <>
      {mine && <StatsCard s={mine} />}
      {peer?.stats && <StatsCard s={peer.stats} />}
      {peer?.available && !peer.stats && <p className="mb-6 text-sm text-amber-800">{t("admin.stats.peerError", { e: peer.error ?? "" })}</p>}
    </>
  );
}

/** The platform owner's numbers at a glance: who joined, who pays, what it brings in, what's moving. */
function StatsCard({ s }: { s: Stats }) {
  const { t, num } = useI18n();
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
      {s.recent.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-medium">{t("admin.stats.recent")}</p>
          <ul className="divide-y divide-slate-100 text-sm">
            {s.recent.map((r, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 py-1.5">
                <span>
                  <span className="font-medium">{r.business}</span> {t(`admin.stats.kind.${r.kind}` as MessageKey)}
                  {r.kind !== "signup" && ` · ${r.what}${r.amount ? ` · ${cur(r.amount)}` : ""}`}
                </span>
                <span className="text-slate-500">{fmtDate(r.at)}</span>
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
