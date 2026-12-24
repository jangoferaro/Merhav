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
import { ApiError } from "../lib/api";
import { LEAD_CONFIRM, LeadPauseDialog, type Lead } from "../components/LeadPauseDialog";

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
  /** 7D.13-P: active agents within the plan; paused ones are kept, never deleted. */
  agentsActive?: AgentsActive;
  /** Plans the owner asked us for, where there is no payment page yet. */
  asked: PlanKey[];
};

type AgentsActive = {
  limit: number | null;
  active: number;
  total: number;
  paused: { id: string; name: string; by: "plan" | "owner" }[];
  /** 7D.14-T1A: an existing business keeps every agent working until the owner chooses (a preview of the plan). */
  hold?: boolean;
  wouldPause?: { id: string; name: string }[];
};

/**
 * 7D.13-P: agents over the plan's allowance are paused, not deleted. The owner sees which, and picks who
 * works (at most the allowance), or brings one back when there is room.
 */
function PausedAgents({ state, onChange }: { state: AgentsActive; onChange: () => void }) {
  const { t, num } = useI18n();
  const [picking, setPicking] = useState<{ id: string; name: string }[] | null>(null);
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  // 7D.16-M4: leaving the team lead out of the active list pauses her: the same explanation and confirmation
  // as on her page (the server asks for it with 409 confirm_team_lead).
  const [lead, setLead] = useState<Lead | null>(null);
  const held = Boolean(state.hold && state.wouldPause?.length);
  if (!state.paused.length && !held) return null;
  const limit = state.limit;
  const run = async (f: () => Promise<unknown>) => {
    setError(null);
    try {
      await f();
      setPicking(null);
      onChange();
    } catch (e) {
      if (!(e as { quiet?: boolean }).quiet) setError((e as Error).message);
    }
  };
  const startPicking = async () => {
    setError(null);
    // 7D.13-R2: a failed load says so (it was an unhandled rejection: the button did nothing).
    try {
      const all = await api<{ id: string; name: string; paused?: string }[]>("/api/agents");
      setKeep(new Set(all.filter((a) => !a.paused).map((a) => a.id)));
      setPicking(all.map((a) => ({ id: a.id, name: a.name })));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Card className="mb-6 space-y-3 border-amber-300 p-5">
      <h3 className="font-semibold">{t(held && !state.paused.length ? "plan.hold.title" : "plan.paused.title")}</h3>
      {held && <p className="text-sm text-slate-600">{t("plan.hold.text", { limit: limit === null ? t("plan.unlimited") : num(limit), active: num(state.active), n: num(state.wouldPause!.length) })}</p>}
      {state.paused.length > 0 && <p className="text-sm text-slate-600">{t("plan.paused.text", { limit: limit === null ? t("plan.unlimited") : num(limit) })}</p>}
      {!picking && (
        <ul className="space-y-1.5 text-sm">
          {state.paused.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2">
              <span>{a.name}</span>
              {a.by === "owner" && <Badge>{t("plan.paused.byOwner")}</Badge>}
              {(limit === null || state.active < limit) && (
                <button className="text-brand-700 underline" onClick={() => run(() => api(`/api/agents/${a.id}/resume`, { method: "POST", body: {} }))}>
                  {t("plan.paused.resume")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {picking ? (
        <div className="space-y-2">
          <p className="text-xs text-slate-500">{t("plan.paused.picked", { n: num(keep.size), limit: limit === null ? t("plan.unlimited") : num(limit) })}</p>
          <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {picking.map((a) => (
              <label key={a.id} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={keep.has(a.id)}
                  disabled={!keep.has(a.id) && limit !== null && keep.size >= limit}
                  onChange={(e) => {
                    const next = new Set(keep);
                    if (e.target.checked) next.add(a.id);
                    else next.delete(a.id);
                    setKeep(next);
                  }}
                />
                {a.name}
              </label>
            ))}
          </div>
          <div className="flex gap-2">
            <Button
              onClick={() =>
                run(async () => {
                  try {
                    await api("/api/agents-limit/choose", { body: { keep: [...keep] } });
                  } catch (e) {
                    if (e instanceof ApiError && e.status === 409 && e.body?.code === "confirm_team_lead") {
                      setLead(e.body.lead as Lead);
                      throw Object.assign(new Error(""), { quiet: true });
                    }
                    throw e;
                  }
                })
              }
            >
              {t("plan.paused.save")}
            </Button>
            <Button variant="ghost" onClick={() => setPicking(null)}>{t("common.cancel")}</Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" onClick={startPicking}>{t("plan.paused.choose")}</Button>
      )}
      <ErrorText error={error} />
      <LeadPauseDialog
        lead={lead}
        open={!!lead}
        onCancel={() => setLead(null)}
        onConfirm={async () => {
          await api("/api/agents-limit/choose", { body: { keep: [...keep], confirm: LEAD_CONFIRM } });
          setLead(null);
          setPicking(null);
          onChange();
        }}
      />
    </Card>
  );
}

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

  const bar = (label: MessageKey, used: number, max: number, atLimit?: MessageKey) => {
    const pct = max >= UNLIMITED ? 0 : Math.min(100, Math.round((used / Math.max(1, max)) * 100));
    return (
      <div key={label}>
        <div className="mb-1 flex justify-between text-sm">
          <span>{t(label)}</span>
          <span className="tabular-nums text-slate-500">{max >= UNLIMITED ? `${num(used)} · ${limit(max)}` : t("plan.of", { used: num(used), max: num(max) })}</span>
        </div>
        <div className="h-2 rounded-full bg-slate-100" role="progressbar" aria-label={t(label)} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className={cn("h-2 rounded-full", pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-500" : "bg-brand-600")} style={{ width: `${pct}%` }} />
        </div>
        {atLimit && max < UNLIMITED && <p className="mt-1 text-xs text-slate-500">{t(atLimit)}</p>}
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

  // No payment page yet: the request goes to us, and stays marked here.
  const ask = async (k: PlanKey) => {
    setBusy(k);
    setError(null);
    try {
      await api("/api/plan/ask", { body: { plan: k } });
      setD({ ...d, asked: [...d.asked, k] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const wish = (k: PlanKey) =>
    d.asked.includes(k) ? (
      <p role="status" className="text-sm text-emerald-700">{t("plan.asked")}</p>
    ) : (
      <Button variant="secondary" className="w-full" loading={busy === k} disabled={!!busy} onClick={() => ask(k)}>{t("plan.ask")}</Button>
    );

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
        <Meters showMore={false} explain />
        <h3 className="border-t border-slate-100 pt-4 text-sm font-medium text-slate-500">{t("plan.totalsTitle")}</h3>
        <div className="grid gap-4 md:grid-cols-2">
          {bar("plan.activeAgents", d.usage.agents, d.limits.agents, "plan.atLimit.agents")}
          {bar("plan.apps", d.usage.apps, d.limits.apps, "plan.atLimit.apps")}
          {bar("plan.docs", d.usage.docs, d.limits.docs, "plan.atLimit.docs")}
        </div>
        <p className="text-xs text-slate-500">{t("plan.aiNote")}</p>
        </>}
      </Card>
      {!personal && d.agentsActive && <PausedAgents state={d.agentsActive} onChange={load} />}
      <ErrorText error={error} />
      {asking && (
        <Card className="mb-4 space-y-3 p-5">
          <h3 className="font-semibold">{t("plan.payer.title")} · {name(asking)}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">{t("plan.payer.name")}<input className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" value={payer.fullName} onChange={(e) => setPayer({ ...payer, fullName: e.target.value })} /></label>
            <label className="text-sm">{t("plan.payer.phone")}<input dir="ltr" type="tel" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder={t("common.phoneSample")} value={payer.phone} onChange={(e) => setPayer({ ...payer, phone: e.target.value })} /></label>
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
            ) : wish(p.key)}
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
                <li>{p.limits.apps === 1 ? t("plan.apps.one") : `${limit(p.limits.apps)} ${t("plan.apps")}`}</li>
                <li>{limit(p.limits.docs)} {t("plan.docs")}</li>
                {features.map((f) => (
                  <li key={f} className={cn("flex items-center gap-1.5", !p.limits[f] && "text-slate-400")}>
                    {p.limits[f] ? <Check className="size-4 shrink-0 text-emerald-600" /> : <X className="size-4 shrink-0" />} {t(`plan.feature.${f}` as MessageKey)}
                    {f === "whatsapp" && !!p.limits[f] && d.channels?.whatsapp === false && <Badge>{t("addons.soon")}</Badge>}
                  </li>
                ))}
              </ul>
              <div className="mt-4">
                {mine ? (
                  <Badge color="green">{t("plan.yours")}</Badge>
                ) : p.key === "free" ? null : d.onlinePayment ? (
                  <Button className="w-full" loading={busy === p.key} onClick={() => choose(p.key)}>{t("plan.choose")}</Button>
                ) : wish(p.key)}
              </div>
            </Card>
          );
        })}
      </div>}
      {!personal && <AddonsSection plan={d.trial ? "trial" : d.plan} />}
    </div>
  );
}
