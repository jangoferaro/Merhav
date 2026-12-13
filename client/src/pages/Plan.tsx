import { useEffect, useState } from "react";
import { safeLink } from "../../../shared/profile";
import { confirmDialog } from "../lib/dialogs";
import { Check, X } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import type { PlanKey, PlanLimits } from "@shared/plans";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Badge, Button, Card, ErrorText, PageHeader, Spinner, cn } from "../components/ui";
import { AddonsSection } from "../components/AddonsSection";
import { Meters } from "../components/MetersCard";

type Data = {
  plan: PlanKey;
  trial: boolean;
  trialEndsAt: number | null;
  limits: PlanLimits;
  usage: { aiReplies: number; teamTasks: number; phoneMinutes: number; agents: number; apps: number; docs: number; media: number };
  plans: { key: PlanKey; price: string; limits: PlanLimits }[];
  onlinePayment: boolean;
  channels?: { whatsapp: boolean; phone: boolean };
  payer: { fullName: string; phone: string; email: string } | null;
  subscription: { plan: PlanKey; status: "active" | "canceled" | "past_due"; periodEnd: number; last4: string; amount: number } | null;
};

const UNLIMITED = 1_000_000;

export default function Plan() {
  const { t, num, day } = useI18n();
  const [d, setD] = useState<Data | null>(null);
  const [busy, setBusy] = useState<PlanKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Grow needs the payer's full name and mobile: asked once, before the payment page.
  const [asking, setAsking] = useState<PlanKey | null>(null);
  const [payer, setPayer] = useState({ fullName: "", phone: "" });
  const load = () => api<Data>("/api/plan").then(setD);
  useEffect(() => {
    // Back from the payment page: confirm the payment with the provider first, then show the plan.
    if (new URLSearchParams(window.location.search).get("paid") === "1") api("/api/billing/sync", { method: "POST", body: {} }).catch(() => {}).finally(load);
    else load();
  }, []);
  if (!d) return <Spinner />;
  const personal = d.plans.length === 1 && d.plans[0].key === "personal";
  const name = (k: PlanKey) => t(`plan.name.${k}` as MessageKey);
  const limit = (n: number) => (n >= UNLIMITED ? t("plan.unlimited") : num(n));

  const bar = (label: MessageKey, used: number, max: number) => {
    const pct = max >= UNLIMITED ? 0 : Math.min(100, Math.round((used / Math.max(1, max)) * 100));
    return (
      <div key={label}>
        <div className="mb-1 flex justify-between text-sm">
          <span>{t(label)}</span>
          <span className="tabular-nums text-slate-500">{num(used)} / {limit(max)}</span>
        </div>
        <div className="h-2 rounded-full bg-slate-100" role="progressbar" aria-label={t(label)} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className={cn("h-2 rounded-full", pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-500" : "bg-brand-600")} style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  };

  const choose = async (k: PlanKey, details?: { fullName: string; phone: string }) => {
    if (d.payer && !details) {
      setPayer({ fullName: d.payer.fullName, phone: d.payer.phone });
      setAsking(k);
      return;
    }
    setBusy(k);
    setError(null);
    try {
      const r = await api<{ url: string }>("/api/billing/checkout", { body: { plan: k, ...(details ?? {}) } });
      if (safeLink(r.url)) window.location.assign(safeLink(r.url));
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  const features: (keyof PlanLimits)[] = ["whatsapp", "email", "customDomain", "removeBranding"];
  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader title={t("plan.title")} subtitle={t("plan.subtitle")} />
      <Card className="mb-6 space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">{t("plan.current", { plan: name(d.plan) })}</h2>
          {d.trial && d.trialEndsAt && <Badge color="amber">{t(personal ? "plan.trialPersonal" : "plan.trial", { date: day(d.trialEndsAt) })}</Badge>}
        </div>
        {d.subscription && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-sm">
            <p>
              {d.subscription.status === "active"
                ? t("plan.sub.active", { date: day(d.subscription.periodEnd), amount: num(d.subscription.amount), last4: d.subscription.last4 })
                : d.subscription.status === "canceled"
                  ? t("plan.sub.canceled", { date: day(d.subscription.periodEnd) })
                  : t("plan.sub.pastDue")}
            </p>
            {d.subscription.status === "active" && (
              <button
                className="text-slate-500 underline"
                onClick={async () => {
                  if (!(await confirmDialog(t("plan.sub.cancelConfirm"), { danger: true }))) return;
                  await api("/api/billing/cancel", { method: "POST", body: {} });
                  load();
                }}
              >
                {t("plan.sub.cancel")}
              </button>
            )}
          </div>
        )}
        {!personal && <>
        <h3 className="text-sm font-medium text-slate-500">{t("meters.title")}</h3>
        <Meters showMore={false} />
        <div className="grid gap-4 border-t border-slate-100 pt-4 md:grid-cols-2">
          {bar("plan.agents", d.usage.agents, d.limits.agents)}
          {bar("plan.apps", d.usage.apps, d.limits.apps)}
          {bar("plan.docs", d.usage.docs, d.limits.docs)}
        </div>
        <p className="text-xs text-slate-500">{t("plan.aiNote")}</p>
        </>}
      </Card>
      <ErrorText error={error} />
      {asking && (
        <Card className="mb-4 space-y-3 p-5">
          <h3 className="font-semibold">{t("plan.payer.title")} · {name(asking)}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">{t("plan.payer.name")}<input className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" value={payer.fullName} onChange={(e) => setPayer({ ...payer, fullName: e.target.value })} /></label>
            <label className="text-sm">{t("plan.payer.phone")}<input dir="ltr" type="tel" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder="050-0000000" value={payer.phone} onChange={(e) => setPayer({ ...payer, phone: e.target.value })} /></label>
          </div>
          <div className="flex gap-2">
            <Button loading={busy === asking} onClick={() => choose(asking, payer)}>{t("plan.payer.go")}</Button>
            <Button variant="ghost" onClick={() => setAsking(null)}>{t("common.cancel")}</Button>
          </div>
        </Card>
      )}
      <p className="mb-2 text-xs text-slate-500">{t("plan.vatNote")}</p>
      {personal && d.plans.map((p) => (
        <Card key={p.key} className="max-w-md border-brand-500 p-5">
          <h3 className="text-lg font-bold">{name(p.key)}</h3>
          <div className="mt-1"><span className="text-3xl font-extrabold">{p.price}</span> <span className="text-xs text-slate-500">{t("plan.perMonth")}</span></div>
          <p className="mt-3 text-sm text-slate-700">{t("plan.personal.what")}</p>
          <div className="mt-4">
            {p.key === d.plan && !d.trial ? (
              <Badge color="green">{t("plan.yours")}</Badge>
            ) : d.onlinePayment ? (
              <Button className="w-full" loading={busy === p.key} onClick={() => choose(p.key)}>{t("plan.choose")}</Button>
            ) : (
              <p className="text-xs text-slate-500">{t("plan.contact")}</p>
            )}
          </div>
        </Card>
      ))}
      {!personal && <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {d.plans.map((p) => {
          const mine = p.key === d.plan && !d.trial;
          return (
            <Card key={p.key} className={cn("flex flex-col p-5", p.key === "pro" && "border-brand-500")}>
              <h3 className="text-lg font-bold">{name(p.key)}</h3>
              <div className="mt-1"><span className="text-3xl font-extrabold">{p.price}</span> <span className="text-xs text-slate-500">{t("plan.perMonth")}</span></div>
              <ul className="mt-4 flex-1 space-y-1.5 text-sm">
                <li>{limit(p.limits.aiReplies)} {t("plan.aiReplies")}</li>
                <li>{limit(p.limits.teamTasks)} {t("plan.teamTasks")}</li>
                <li className={cn(!p.limits.phoneMinutes && "text-slate-400")}>{p.limits.phoneMinutes ? `${limit(p.limits.phoneMinutes)} ${t("plan.phoneMinutes")}` : t("plan.noPhone")}
                  {!!p.limits.phoneMinutes && d.channels?.phone === false && <span className="ms-1.5"><Badge>{t("addons.soon")}</Badge></span>}</li>
                <li>{limit(p.limits.media)} {t("plan.media")}</li>
                <li>{limit(p.limits.agents)} {t("plan.agents")}</li>
                <li>{limit(p.limits.apps)} {t("plan.apps")}</li>
                <li>{limit(p.limits.docs)} {t("plan.docs")}</li>
                {features.map((f) => (
                  <li key={f} className={cn("flex items-center gap-1.5", !p.limits[f] && "text-slate-400")}>
                    {p.limits[f] ? <Check className="size-4 text-emerald-600" /> : <X className="size-4" />} {t(`plan.feature.${f}` as MessageKey)}
                    {f === "whatsapp" && !!p.limits[f] && d.channels?.whatsapp === false && <Badge>{t("addons.soon")}</Badge>}
                  </li>
                ))}
              </ul>
              <div className="mt-4">
                {mine ? (
                  <Badge color="green">{t("plan.yours")}</Badge>
                ) : p.key === "free" ? null : d.onlinePayment ? (
                  <Button className="w-full" loading={busy === p.key} onClick={() => choose(p.key)}>{t("plan.choose")}</Button>
                ) : (
                  <p className="text-xs text-slate-500">{t("plan.contact")}</p>
                )}
              </div>
            </Card>
          );
        })}
      </div>}
      {!personal && <AddonsSection plan={d.trial ? "trial" : d.plan} />}
    </div>
  );
}
