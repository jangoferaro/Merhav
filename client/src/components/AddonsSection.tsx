import { useEffect, useState } from "react";
import { fmtDay, type MessageKey } from "@shared/i18n";
import { formatPrice, type AddonKey, type AddonUnit, type BundleKey, type ProductKey } from "@shared/addons";
import { safeLink } from "../../../shared/profile";
import { api } from "../lib/api";
import { confirmDialog } from "../lib/dialogs";
import { useI18n } from "../lib/i18n";
import { useHash } from "../lib/place";
import { Badge, Button, ErrorText, Fold, Input, Label } from "./ui";

type Bought = { status: "active" | "canceled" | "past_due"; periodEnd: number } | null;
type AddonView = {
  key: AddonKey;
  price: number;
  ready: boolean;
  unit: AddonUnit;
  quotas: { starter: number; pro: number; business: number };
  active: boolean;
  included: boolean;
  quota: number;
  via: ProductKey | null;
  bought: Bought;
};
type BundleView = { key: BundleKey; price: number; full: number; items: AddonKey[]; ready: boolean; bought: Bought };
type Data = { canBuy: boolean; addons: AddonView[]; bundles: BundleView[]; onlinePayment: boolean; payer: { fullName: string; phone: string } | null };

/**
 * The add-ons, on the plan page: Business sees them all included; Starter and Pro buy one (or a
 * bundle) as its own monthly payment, and can cancel it (it runs to the end of the paid month).
 */
export function AddonsSection({ plan }: { plan: string }) {
  const { t, locale } = useI18n();
  /** Folded for whoever came to look at their plan; open for whoever was sent to it. */
  const open = useHash() === "addons";
  const [d, setD] = useState<Data | null>(null);
  const [busy, setBusy] = useState<ProductKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState<ProductKey | null>(null);
  const [payer, setPayer] = useState({ fullName: "", phone: "" });
  const load = () => api<Data>("/api/addons").then(setD).catch((e) => setError((e as Error).message));
  useEffect(() => {
    load();
  }, [plan]);
  if (!d) return null;

  const loc = locale === "it" ? "it" : "he";
  const tier = plan === "business" ? "business" : plan === "pro" ? "pro" : "starter";
  const date = (ms: number) => fmtDay(locale, ms); // the business's zone (7D.17 N3)
  const buy = async (k: ProductKey, details?: { fullName: string; phone: string }) => {
    if (d.payer && !details) {
      setPayer({ fullName: d.payer.fullName, phone: d.payer.phone });
      setAsking(k);
      return;
    }
    setBusy(k);
    setError(null);
    try {
      const r = await api<{ url: string }>("/api/addons/checkout", { body: { product: k, ...(details ?? {}) } });
      if (safeLink(r.url)) window.location.href = safeLink(r.url);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };
  const cancel = async (k: ProductKey) => {
    if (!(await confirmDialog(t("addons.cancelConfirm"), { danger: true }))) return;
    setBusy(k);
    try {
      await api("/api/addons/cancel", { body: { product: k } });
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const status = (b: Bought) =>
    b?.status === "canceled" ? <Badge>{t("addons.canceledUntil", { date: date(b.periodEnd) })}</Badge> : b?.status === "past_due" ? <Badge color="red">{t("addons.pastDue")}</Badge> : <Badge color="green">{t("addons.active")}</Badge>;
  const action = (k: ProductKey, ready: boolean, bought: Bought, coveredBy: ProductKey | null) => {
    if (!ready) return <Badge>{t("addons.soon")}</Badge>;
    if (bought && bought.status !== "canceled") return <button type="button" className="text-sm text-slate-500 hover:text-red-600" onClick={() => cancel(k)}>{t("addons.cancel")}</button>;
    if (coveredBy && coveredBy !== k) return <span className="text-xs text-slate-500">{t("addons.inBundle", { bundle: t(`addons.${coveredBy}.name` as MessageKey) })}</span>;
    if (!d.canBuy || !d.onlinePayment) return null;
    return <Button loading={busy === k} onClick={() => buy(k)}>{t("addons.buy")}</Button>;
  };

  const covered = plan === "business", on = d.addons.filter((a) => a.ready || a.bought || a.via), soon = d.addons.filter((a) => !on.includes(a));
  const row = (k: ProductKey, price: React.ReactNode, end: React.ReactNode, mark?: React.ReactNode, more?: React.ReactNode) => (
    <li key={k} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
      <div className="min-w-0 flex-1 basis-60">
        <p className="flex flex-wrap items-center gap-2 font-medium text-slate-900">{t(`addons.${k}.name` as MessageKey)} {mark}</p>
        <p className="text-sm leading-relaxed text-slate-600">{t(`addons.${k}.desc` as MessageKey)} {more}</p>
      </div>
      <span className="whitespace-nowrap">{price}</span>
      {end}
    </li>
  );
  return (
    <section id="addons">
    <Fold key={String(open)} open={open} title={t("addons.title")} text={t(covered ? "addons.businessText" : "addons.subtitle")}>
      {!covered && <p className="text-sm text-slate-600">{t(!d.onlinePayment ? "addons.noPayYet" : d.canBuy ? "addons.payNote" : "addons.needPlanText")}</p>}
      <ErrorText error={error} />
      {asking && (
        <div className="mt-3 space-y-3 rounded-lg bg-slate-50 p-4">
          <h3 className="font-semibold">{t("plan.payer.title")} · {t(`addons.${asking}.name` as MessageKey)}</h3>
          <div className="grid gap-3 md:grid-cols-2">
            <div><Label>{t("plan.payer.name")}</Label><Input value={payer.fullName} onChange={(e) => setPayer({ ...payer, fullName: e.target.value })} /></div>
            <div><Label>{t("plan.payer.phone")}</Label><Input dir="ltr" type="tel" placeholder={t("common.phoneSample")} value={payer.phone} onChange={(e) => setPayer({ ...payer, phone: e.target.value })} /></div>
          </div>
          <div className="flex gap-2">
            <Button loading={busy === asking} onClick={() => buy(asking, payer)}>{t("plan.payer.go")}</Button>
            <Button variant="secondary" onClick={() => setAsking(null)}>{t("common.cancel")}</Button>
          </div>
        </div>
      )}
      <ul className="divide-y divide-slate-100">
        {!covered && d.bundles.filter((b) => b.ready || b.bought).map((b) => row(
          b.key,
          <><span className="font-bold">{formatPrice(b.price, loc)}</span> <s className="text-slate-500">{formatPrice(b.full, loc)}</s> <span className="text-sm text-slate-500">{t("addons.perMonth")}</span></>,
          action(b.key, b.ready, b.bought, null),
          b.bought ? status(b.bought) : <Badge color="green">{t("addons.bundleSave", { n: Math.round((1 - b.price / b.full) * 100) })}</Badge>,
          b.items.map((i) => t(`addons.${i}.name` as MessageKey)).join(" + ")
        ))}
        {on.map((a) => {
          const q = a.included || a.active ? a.quota : a.quotas[tier];
          return row(
            a.key,
            a.included ? null : <><span className="font-bold">{formatPrice(a.price, loc)}</span> <span className="text-sm text-slate-500">{t("addons.perMonth")}</span></>,
            a.included ? null : action(a.key, a.ready, a.bought, a.via),
            a.included ? <Badge color="green">{t("addons.included")}</Badge> : a.bought ? status(a.bought) : a.via ? <Badge color="green">{t("addons.active")}</Badge> : null,
            a.unit !== "none" && q > 0 ? `${t(`addons.quota.${a.unit}` as MessageKey, { n: q })}.` : null
          );
        })}
      </ul>
      {soon.length > 0 && <p className="mt-2 border-t border-slate-100 pt-4 text-sm leading-relaxed text-slate-600"><span className="font-medium text-slate-800">{t("addons.soon")}:</span> {soon.map((a) => t(`addons.${a.key}.name` as MessageKey)).join(", ")}.</p>}
    </Fold>
    </section>
  );
}
