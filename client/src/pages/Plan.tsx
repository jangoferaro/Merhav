import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { besidePro, formatPrice } from "@shared/addons";
import type { PlanKey, PlanLimits } from "@shared/plans";
import { safeLink } from "../../../shared/profile";
import { AddonsSection } from "../components/AddonsSection";
import { MeterTiles } from "../components/MetersCard";
import { Badge, Button, Card, ErrorText, Input, Label, PageHeader, Spinner, cn } from "../components/ui";
import { ApiError, api } from "../lib/api";
import { confirmDialog } from "../lib/dialogs";
import { useI18n } from "../lib/i18n";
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
  subscription: { plan: PlanKey; status: "active" | "canceled" | "past_due"; periodEnd: number; last4: string; amount: number; own?: boolean } | null;
  /** 7D.13-P: active agents within the plan; paused ones are kept, never deleted. */
  agentsActive?: AgentsActive;
  /** Plans the owner asked us for, where there is no payment page yet. */
  asked: PlanKey[];
  /** Our designer builds this business a site of its own, on a plan. */
  site: boolean;
  /** The files of that site, to buy once and take along. */
  files: Files | null;
  /** They are paid for here at once. */
  filesPay?: boolean;
  /** What Business includes besides, and what the same costs one by one. */
  extras: { n: number; keys: string[]; sum: number };
  /** Films and posts by the design team are open on Business. */
  crew: boolean;
  /** The smallest plan that holds what they use, in a trial that has something to go by. */
  fits: PlanKey | null;
};
type Files = { price: string; state: "none" | "can" | "asked" | "yours"; gift: number | null };

/** The site without us: bought once, a folder to take along. */
function SiteFiles({ files, pay, onChange }: { files: Files; pay: boolean; onChange: (f: Files) => void }) {
  const { t, day } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const yours = files.state === "yours";
  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      if (pay) return void window.location.assign(safeLink((await api<{ url: string }>("/api/plan/site-files/checkout", { method: "POST" })).url) || "/plan");
      onChange((await api<{ files: Files }>("/api/plan/site-files/ask", { body: {} })).files);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="flex flex-wrap items-center gap-x-8 gap-y-5 p-5 md:p-6">
      <div className="min-w-0 flex-1 basis-80 space-y-1.5">
        <h2 className="text-xl font-bold text-slate-900">{t(yours ? "siteFiles.yours" : "siteFiles.title")}</h2>
        <p className="leading-relaxed text-slate-700">{t(yours ? "siteFiles.yoursText" : "siteFiles.text")}</p>
        {!yours && <p className="text-sm leading-relaxed text-slate-600">{t("siteFiles.stays")} {files.gift && t("siteFiles.gift", { date: day(files.gift) })}</p>}
        <ErrorText error={error} />
      </div>
      <div className="flex w-full flex-col gap-3 sm:w-60">
        {!yours && <p><span className="text-3xl font-extrabold text-slate-900">{files.price}</span> <span className="text-sm text-slate-500">{t("siteFiles.once")}</span></p>}
        {yours ? <a href="/api/plan/site-files" download className="rounded-lg bg-brand-600 px-4 py-2.5 text-center font-medium text-white hover:bg-brand-700">{t("siteFiles.download")}</a>
          : files.state === "asked" && !pay ? <p role="status" className="text-sm text-emerald-700">{t("siteFiles.asked")}</p>
          : files.state === "none" ? <><p className="text-sm text-slate-600">{t("siteFiles.none")}</p><a href="/site" className="text-sm font-medium text-brand-600 underline underline-offset-2">{t("siteFiles.build")}</a></>
          : <Button variant="secondary" className="w-full py-2.5" loading={busy} onClick={ask}>{t("siteFiles.ask")}</Button>}
      </div>
    </Card>
  );
}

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
/** What tells one plan from another, and the rest for whoever wants to see all of it. */
const MAIN = ["aiReplies", "teamTasks", "media", "agents"] as const, REST = ["phoneMinutes", "apps", "docs"] as const;
const HAS = ["whatsapp", "email", "removeBranding"] as const;

/** What the business has, how much of it is left, and the plans next to one another. */
export default function Plan() {
  const { t, num, day, locale } = useI18n();
  const [d, setD] = useState<Data | null>(null);
  const [busy, setBusy] = useState<PlanKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  // Grow needs the payer's full name and mobile: asked once, before the payment page.
  const [asking, setAsking] = useState<PlanKey | null>(null);
  const [payer, setPayer] = useState({ fullName: "", phone: "" });
  const [confirming, setConfirming] = useState(false);
  const load = () => api<Data>("/api/plan").then(setD);
  useEffect(() => {
    // Back from the payment page: confirm the payment with the provider first, then show the plan.
    let here = true;
    const paid = async () => {
      // The money can take a few seconds to show at the provider's.
      for (let i = 0; here && i < 8; i++) {
        const r = await api<{ waiting?: boolean }>("/api/billing/sync", { method: "POST", body: {}, quiet: true }).catch(() => null);
        if (!r?.waiting) return;
        setConfirming(true);
        await new Promise((go) => setTimeout(go, 1500));
      }
    };
    if (new URLSearchParams(window.location.search).get("paid") === "1") void paid().then(() => { if (here) void load().then(() => setConfirming(false)); });
    else void load();
    return () => void (here = false);
  }, []);
  if (!d) return <>{confirming && <p role="status" className="p-6 pb-0 text-center text-slate-700">{t("plan.confirming")}</p>}<Spinner /></>;
  const personal = d.plans.length === 1 && d.plans[0].key === "personal";
  const name = (k: PlanKey) => t(`plan.name.${k}` as MessageKey);

  /** Where the card is changed. */
  const changeCard = async () => {
    setError(null);
    try {
      const { url } = await api<{ url: string }>("/api/billing/card", { method: "POST" });
      if (safeLink(url)) window.location.assign(safeLink(url));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const choose = async (k: PlanKey, details?: { fullName: string; phone: string }) => {
    // A subscription that is running moves to the other plan; the payment page is for a first one.
    if (d.subscription?.own && d.subscription.status !== "past_due") {
      const again = d.subscription.status === "canceled" && k === d.subscription.plan;
      if (!(await confirmDialog(again ? t("plan.sub.againConfirm", { date: day(d.subscription.periodEnd), price: priceOf(k) }) : t("plan.change.confirm", { plan: name(k), price: priceOf(k) })))) return;
      setBusy(k);
      setError(null);
      await api("/api/billing/change", { body: { plan: k } }).then(load, (e: Error) => setError(e.message));
      return setBusy(null);
    }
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
  /** The plan that stands out: the one that fits what they really use, and before that is known the one that has everything. */
  const chief: PlanKey = d.fits ?? "business";
  const priceOf = (k: PlanKey) => d.plans.find((p) => p.key === k)?.price ?? "", full = personal ? null : besidePro({ pro: priceOf("pro"), business: priceOf("business") }, d.extras.sum);
  /** The one thing to press on a plan. */
  const take = (k: PlanKey) =>
    k === d.plan && !d.trial && (d.subscription?.status !== "past_due" || d.subscription.own) ? <Badge color="green">{t("plan.yours")}</Badge>
    : !d.onlinePayment && d.asked.includes(k) ? <p role="status" className="text-sm text-emerald-700">{t("plan.asked")}</p>
    : <Button variant={personal || k === chief ? "primary" : "secondary"} className="w-full py-2.5" loading={busy === k} disabled={!!busy} onClick={() => (d.onlinePayment ? choose(k) : ask(k))}>{t(d.onlinePayment ? "plan.choose" : "plan.ask")}</Button>;

  const free = d.plans.find((p) => p.key === "free")?.limits, paid = d.plans.filter((p) => p.key !== "free");
  const line = (key: string, on: boolean, text: string, soon = false) => (
    <li key={key} className={cn("flex items-start gap-2", !on && "text-slate-500")}>
      {on ? <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden /> : <X className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <span>{!on && <span className="sr-only">{t("plan.without")} </span>}{text} {on && soon && <Badge>{t("addons.soon")}</Badge>}</span>
    </li>
  );
  const many = (l: PlanLimits, k: (typeof MAIN)[number] | (typeof REST)[number]) =>
    k === "phoneMinutes" && !l.phoneMinutes ? line(k, false, t("plan.phone"))
    : line(k, true, k === "apps" && l.apps === 1 ? t("plan.apps.one") : l[k] >= UNLIMITED ? t(`plan.${k}.all` as MessageKey) : `${num(l[k])} ${t(`plan.${k}` as MessageKey)}`, k === "phoneMinutes" && d.channels?.phone === false);
  const card = (p: Data["plans"][number], lines: React.ReactNode) => (
    <Card key={p.key} className={cn("flex flex-col p-5", (p.key === d.plan && !d.trial) || personal || (p.key === chief && (d.trial || d.plan === "free")) ? "ring-2 ring-brand-600" : "", p.key === chief && !personal && "max-md:order-first")}>
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-bold text-slate-900">{name(p.key)}</h3>
        {!personal && (d.fits ? p.key === d.fits && <Badge color="green">{t("plan.fit")}</Badge> : p.key === "business" && <Badge color="green">{t("plan.best")}</Badge>)}
      </div>
      {!personal && <p className="text-[15px] text-slate-600">{t(`plan.for.${p.key}` as MessageKey)}</p>}
      <p className="mt-0.5"><span className="text-3xl font-extrabold text-slate-900">{p.price}</span> <span className="text-sm text-slate-500">{t("plan.perMonth")}</span></p>
      {!personal && <p className="mt-1 text-sm text-slate-600 md:min-h-5">{p.key === "business" && full ? t("plan.extrasWorth", { full: formatPrice(full, locale) }) : d.trial && p.key === "pro" && t("plan.trialLike")}</p>}
      <div className="mt-4 flex-1 text-[15px] text-slate-800">{lines}</div>
      <div className="mt-5">{take(p.key)}</div>
    </Card>
  );
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <PageHeader title={t("plan.title")} />
      <Card className="space-y-5 p-5 md:p-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-2xl font-bold text-slate-900">{d.trial ? t("plan.trialNow") : name(d.plan)}</h2>
          {d.trial && d.trialEndsAt && <p className="text-slate-600">{t(personal ? "plan.trialPersonal" : "plan.trial", { date: day(d.trialEndsAt) })}</p>}
        </div>
        {d.subscription && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-sm">
            <p>
              {d.subscription.status === "active"
                ? t(d.subscription.last4 ? "plan.sub.active" : "plan.sub.activeOther", { date: day(d.subscription.periodEnd), amount: num(d.subscription.amount), last4: d.subscription.last4 })
                : d.subscription.status === "canceled"
                  ? t("plan.sub.canceled", { date: day(d.subscription.periodEnd) })
                  : t(d.subscription.own ? "plan.sub.pastDueOwn" : "plan.sub.pastDue")}
            </p>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
            {d.subscription.own && d.subscription.status !== "canceled" && <button type="button" className="text-slate-600 underline underline-offset-2" onClick={changeCard}>{t("plan.sub.card")}</button>}
            {d.subscription.own && d.subscription.status === "canceled" && <button type="button" className="text-slate-600 underline underline-offset-2" disabled={!!busy} onClick={() => choose(d.subscription!.plan)}>{t("plan.sub.again")}</button>}
            {(d.subscription.status === "active" || (d.subscription.own && d.subscription.status === "past_due")) && (
              <button
                type="button"
                className="text-slate-600 underline underline-offset-2"
                onClick={async () => {
                  if (!(await confirmDialog(t(d.subscription?.status === "past_due" ? "plan.sub.cancelUnpaid" : "plan.sub.cancelConfirm"), { danger: true }))) return;
                  await api("/api/billing/cancel", { method: "POST", body: {} });
                  void load();
                }}
              >
                {t("plan.sub.cancel")}
              </button>
            )}
            </div>
          </div>
        )}
        {!personal && (
          <MeterTiles
            also={
              <>
                <p>{t("plan.aiNote")}</p>
                <p className="font-medium text-slate-800">{t("plan.totalsTitle")}</p>
                {(["agents", "apps", "docs"] as const).map((k) => (
                  <p key={k} className="first-letter:uppercase"><span className="font-medium text-slate-800">{t(k === "agents" ? "plan.activeAgents" : `plan.${k}`)}: {d.limits[k] >= UNLIMITED ? num(d.usage[k]) : t("plan.of", { used: num(d.usage[k]), max: num(d.limits[k]) })}.</span> {d.limits[k] < UNLIMITED && t(`plan.atLimit.${k}`)}</p>
                ))}
              </>
            }
          />
        )}
      </Card>
      {!personal && d.agentsActive && <PausedAgents state={d.agentsActive} onChange={load} />}

      <section>
        {!personal && <h2 className="mb-3 text-xl font-bold text-slate-900">{t("plan.choices")}</h2>}
        <ErrorText error={error} />
        {asking && (
          <Card className="mb-4 space-y-3 p-5">
            <h3 className="font-semibold">{t("plan.payer.title")} · {name(asking)}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>{t("plan.payer.name")}</Label><Input value={payer.fullName} onChange={(e) => setPayer({ ...payer, fullName: e.target.value })} /></div>
              <div><Label>{t("plan.payer.phone")}</Label><Input dir="ltr" type="tel" placeholder={t("common.phoneSample")} value={payer.phone} onChange={(e) => setPayer({ ...payer, phone: e.target.value })} /></div>
            </div>
            <div className="flex gap-2">
              <Button loading={busy === asking} onClick={() => choose(asking, payer)}>{t("plan.payer.go")}</Button>
              <Button variant="ghost" onClick={() => setAsking(null)}>{t("common.cancel")}</Button>
            </div>
          </Card>
        )}
        {personal ? (
          <div className="max-w-md">{d.plans.map((p) => card(p, t("plan.personal.what")))}</div>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-3">
              {paid.map((p) => card(p, (
                <ul className="space-y-2">
                  {p.key === "business" && d.extras.n > 0 && (
                    <li>
                      <details className="group">
                        <summary className="flex cursor-pointer list-none items-start gap-2 font-medium"><Check className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden /><span>{t("plan.extras", { n: num(d.extras.n) })} <span className="font-normal text-brand-600 underline underline-offset-2 group-open:hidden">{t("plan.extrasShow")}</span></span></summary>
                        <p className="ps-6 pt-1 text-sm leading-relaxed text-slate-600">{d.extras.keys.map((k) => t(`addons.${k}.name` as MessageKey)).join(", ")}.</p>
                      </details>
                    </li>
                  )}
                  {p.key === "business" && d.crew && line("crew", true, t("plan.crew"))}
                  {MAIN.map((k) => many(p.limits, k))}
                  {d.site && line("site", true, t("plan.site"))}
                  {line("customDomain", p.limits.customDomain, t("plan.feature.customDomain"))}
                  {p.key === "business" && d.site && line("gift", true, t("plan.giftSite"))}
                  {all && REST.map((k) => many(p.limits, k))}
                  {all && HAS.map((k) => line(k, p.limits[k], t(`plan.feature.${k}`), k === "whatsapp" && d.channels?.whatsapp === false))}
                </ul>
              )))}
            </div>
            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 text-sm text-slate-600">
              <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="font-medium text-brand-600 underline underline-offset-2">{t(all ? "plan.less" : "plan.everything")}</button>
              <p>{t("plan.vatNote")}</p>
            </div>
            {free && (d.trial || d.plan === "free") && (
              <p className="mt-3 text-sm leading-relaxed text-slate-600">{t("plan.freeNote", { replies: num(free.aiReplies), tasks: num(free.teamTasks), media: num(free.media) })} {d.site && d.trial && t("plan.freeSite")}</p>
            )}
          </>
        )}
        {personal && <p className="mt-3 text-sm text-slate-600">{t("plan.vatNote")}</p>}
      </section>
      {!personal && d.files && <SiteFiles files={d.files} pay={!!d.filesPay} onChange={(files) => setD({ ...d, files })} />}
      {!personal && <AddonsSection plan={d.trial ? "trial" : d.plan} />}
    </div>
  );
}
