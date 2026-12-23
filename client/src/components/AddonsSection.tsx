import { useEffect, useState } from "react";
import { safeLink } from "../../../shared/profile";
import { confirmDialog } from "../lib/dialogs";
import { Check, Package } from "lucide-react";
import { fmtDay, type MessageKey } from "@shared/i18n";
import { formatPrice, type AddonKey, type AddonUnit, type BundleKey, type ProductKey } from "@shared/addons";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Badge, Button, Card, ErrorText, cn } from "./ui";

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

  return (
    <section className="mt-10 space-y-4" id="addons">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-bold"><Package className="size-5" /> {t("addons.title")}</h2>
        <p className="text-slate-600">{t("addons.subtitle")}</p>
        <p className="mt-1 text-sm text-slate-500">{plan === "business" ? t("addons.businessText") : d.canBuy ? t("addons.payNote") : t("addons.needPlanText")}</p>
      </div>
      <ErrorText error={error} />
      {asking && (
        <Card className="space-y-3 p-5">
          <h3 className="font-semibold">{t("plan.payer.title")} · {t(`addons.${asking}.name` as MessageKey)}</h3>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm">{t("plan.payer.name")}<input className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" value={payer.fullName} onChange={(e) => setPayer({ ...payer, fullName: e.target.value })} /></label>
            <label className="text-sm">{t("plan.payer.phone")}<input dir="ltr" type="tel" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" placeholder={t("common.phoneSample")} value={payer.phone} onChange={(e) => setPayer({ ...payer, phone: e.target.value })} /></label>
          </div>
          <div className="flex gap-2">
            <Button loading={busy === asking} onClick={() => buy(asking, payer)}>{t("plan.payer.go")}</Button>
            <Button variant="secondary" onClick={() => setAsking(null)}>{t("common.cancel")}</Button>
          </div>
        </Card>
      )}

      {plan !== "business" && (
        <div className="grid gap-4 md:grid-cols-3">
          {d.bundles.map((b) => (
            <Card key={b.key} className="flex flex-col gap-2 bg-brand-50 p-5">
              <h3 className="font-semibold">{t(`addons.${b.key}.name` as MessageKey)}</h3>
              <p className="text-sm text-slate-600">{t(`addons.${b.key}.desc` as MessageKey)}</p>
              <p className="text-2xl font-bold">
                {formatPrice(b.price, loc)} <s className="text-base font-normal text-slate-400">{formatPrice(b.full, loc)}</s>
              </p>
              <span className="text-xs font-semibold text-brand-700">{t("addons.bundleSave", { n: Math.round((1 - b.price / b.full) * 100) })}</span>
              <ul className="space-y-1 text-sm">{b.items.map((i) => <li key={i} className="flex items-center gap-1"><Check className="size-4 text-brand-600" /> {t(`addons.${i}.name` as MessageKey)}</li>)}</ul>
              <div className="mt-auto flex items-center justify-between pt-2">
                {b.bought && status(b.bought)}
                {action(b.key, b.ready, b.bought, null)}
              </div>
            </Card>
          ))}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {d.addons.map((a) => {
          const q = a.included || a.active ? a.quota : a.quotas[tier];
          return (
            <Card key={a.key} className={cn("flex flex-col gap-2 p-5", !a.ready && !a.included && "opacity-75")}>
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-semibold">{t(`addons.${a.key}.name` as MessageKey)}</h3>
                {a.included ? <Badge color="green">{t("addons.included")}</Badge> : (
                  <span className="whitespace-nowrap font-bold">{formatPrice(a.price, loc)} <span className="text-xs font-normal text-slate-500">{t("addons.perMonth")}</span></span>
                )}
              </div>
              <p className="text-sm text-slate-600">{t(`addons.${a.key}.desc` as MessageKey)}</p>
              {a.unit !== "none" && q > 0 && <p className="text-xs text-slate-500">{t(`addons.quota.${a.unit}` as MessageKey, { n: q })}</p>}
              {!a.included && (
                <div className="mt-auto flex items-center justify-between pt-2">
                  {a.bought ? status(a.bought) : a.via ? <Badge color="green">{t("addons.active")}</Badge> : <span />}
                  {action(a.key, a.ready, a.bought, a.via)}
                </div>
              )}
              {a.included && !a.ready && <p className="text-xs text-slate-400">{t("addons.soon")}</p>}
            </Card>
          );
        })}
      </div>
    </section>
  );
}
