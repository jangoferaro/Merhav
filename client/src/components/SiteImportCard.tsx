import { useEffect, useState } from "react";
import { Check, Globe, Loader2 } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input } from "./ui";

type Extract = {
  businessName: string;
  about: string;
  phone: string;
  email: string;
  address: string;
  hours: string;
  faq: { q: string; a: string }[];
  services: { name: string; price: string }[];
  catalog: { kind: string; title: string; categories: string[]; items: { name: string; category: string; price: number }[] };
};
type Result = { url: string; pages: { url: string; title: string }[]; extract: Extract; docs: { title: string; url: string }[]; brand: { colors: string[]; logo: string } };
type Status = { status: "none" | "running" | "ready" | "failed" | "applied" | "dismissed"; url?: string; error?: string; result?: Result | null };
type Done = { profile: boolean; docs: number; items: number; catalog: string; brand: boolean; skipped: number };
type Part = "profile" | "knowledge" | "catalog" | "brand";

/**
 * The owner's existing website, read for them. We prepare everything; they look at it once and
 * approve, part by part. Nothing they already wrote is overwritten.
 */
/** reviewOnly: shown only while there is something to look at (reading now, or results to approve). */
export function SiteImportCard({ onApplied, reviewOnly }: { onApplied?: () => void; reviewOnly?: boolean }) {
  const { t, locale } = useI18n();
  const money = (n: number) => (locale === "it" ? `€ ${n}` : `${n} ₪`);
  const [s, setS] = useState<Status | null>(null);
  const [url, setUrl] = useState("");
  const [parts, setParts] = useState<Record<Part, boolean>>({ profile: true, knowledge: true, catalog: true, brand: true });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Status>("/api/site-import").then(setS).catch(() => setS({ status: "none" }));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (s?.status !== "running") return;
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [s?.status]);
  if (!s) return null;
  if (reviewOnly && !done && s.status !== "running" && s.status !== "ready") return null;

  const start = async () => {
    setError(null);
    setDone(null);
    try {
      setS(await api<Status>("/api/site-import", { body: { url } }));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      setDone(await api<Done>("/api/site-import/apply", { body: parts }));
      await load();
      onApplied?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const dismiss = async () => {
    await api("/api/site-import", { method: "DELETE" }).catch(() => {});
    load();
  };
    // Isolated, so a Latin address reads right inside a Hebrew sentence.
  const host = (u?: string) => (u ? `\u2068${u.replace(/^https?:\/\//, "").replace(/\/$/, "")}\u2069` : "");

  const ask = (
    <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); start(); }}>
      <Input dir="ltr" type="text" inputMode="url" placeholder={t("common.siteSample")} value={url} onChange={(e) => setUrl(e.target.value)} className="min-w-0 flex-1" />
      <Button type="submit" disabled={url.trim().length < 4}>{t("siteImport.read")}</Button>
    </form>
  );

  if (done)
    return (
      <Card className="space-y-2 p-5">
        <h2 className="flex items-center gap-2 font-semibold"><Check className="size-5 text-green-700" /> {t("siteImport.doneTitle")}</h2>
        <ul className="space-y-1 text-sm text-slate-700">
          {done.profile && <li>{t("siteImport.done.profile")}</li>}
          {done.docs > 0 && <li>{t("siteImport.done.docs", { n: done.docs })}</li>}
          {done.catalog && <li>{t("siteImport.done.catalog", { name: done.catalog, n: done.items })}</li>}
          {done.brand && <li>{t("siteImport.done.brand")}</li>}
          {done.skipped > 0 && <li className="text-amber-800">{t("siteImport.done.skipped")}</li>}
        </ul>
      </Card>
    );

  if (s.status === "running")
    return (
      <Card className="flex items-center gap-3 p-5">
        <Loader2 className="size-6 shrink-0 animate-spin text-brand-600" />
        <div>
          <p className="font-semibold">{t("siteImport.reading", { site: host(s.url) })}</p>
          <p className="text-sm text-slate-500">{t("siteImport.readingHint")}</p>
        </div>
      </Card>
    );

  if (s.status === "ready" && s.result) {
    const r = s.result;
    const x = r.extract;
    const box = (p: Part, title: string, children: React.ReactNode, show = true) =>
      show && (
        <label className="flex cursor-pointer gap-3 rounded-xl border border-slate-200 p-4 has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50/40">
          <input type="checkbox" className="mt-1 size-4 accent-brand-600" checked={parts[p]} onChange={(e) => setParts({ ...parts, [p]: e.target.checked })} />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-medium">{title}</p>
            <div className="text-sm text-slate-600">{children}</div>
          </div>
        </label>
      );
    const hasCatalog = x.catalog.kind !== "none" && x.catalog.items.length >= 3;
    return (
      <Card className="space-y-4 p-5">
        <div>
          <h2 className="flex items-center gap-2 font-semibold"><Globe className="size-5 text-brand-600" /> {t("siteImport.readyTitle", { site: host(r.url) })}</h2>
          <p className="text-sm text-slate-500">{t("siteImport.readyHint", { n: r.pages.length })}</p>
        </div>
        <div className="space-y-3">
          {box("profile", t("siteImport.part.profile"), (
            <>
              {x.about && <p>{x.about}</p>}
              <p className="text-slate-500">{[x.phone, x.address, x.hours].filter(Boolean).join(" · ")}</p>
              {x.services.length > 0 && <p>{t("siteImport.services", { n: x.services.length })}: {x.services.slice(0, 5).map((v) => (v.price ? `${v.name} (${v.price})` : v.name)).join(", ")}</p>}
              {x.faq.length > 0 && <p>{t("siteImport.faq", { n: x.faq.length })}</p>}
            </>
          ))}
          {box("knowledge", t("siteImport.part.knowledge", { n: r.docs.length }), <p className="line-clamp-2">{r.docs.map((d) => d.title).join(" · ")}</p>, r.docs.length > 0)}
          {box("catalog", t("siteImport.part.catalog", { name: x.catalog.title, n: x.catalog.items.length }), (
            <>
              {x.catalog.categories.length > 0 && (
                <div className="flex flex-wrap gap-1.5">{x.catalog.categories.slice(0, 12).map((c) => <span key={c} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{c}</span>)}</div>
              )}
              <p className="mt-1">{x.catalog.items.slice(0, 4).map((i) => (i.price ? `${i.name} ${money(i.price)}` : i.name)).join(" · ")}</p>
            </>
          ), hasCatalog)}
          {box("brand", t("siteImport.part.brand"), (
            <div className="flex items-center gap-1.5">
              {r.brand.colors.slice(0, 6).map((c) => <span key={c} className="size-6 rounded-full border border-black/10" style={{ background: c }} />)}
              {r.brand.logo && <span className="ms-2">{t("siteImport.logoFound")}</span>}
            </div>
          ), r.brand.colors.length > 0 || !!r.brand.logo)}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={apply} loading={busy} disabled={!Object.values(parts).some(Boolean)}>{t("siteImport.apply")}</Button>
          <button type="button" onClick={dismiss} className="text-sm text-slate-500 hover:underline">{t("siteImport.notNow")}</button>
        </div>
        <p className="text-xs text-slate-500">{t("siteImport.safe")}</p>
        <ErrorText error={error} />
      </Card>
    );
  }

  return (
    <Card className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Globe className="size-5 text-brand-600" /> {t(s.status === "applied" ? "siteImport.againTitle" : "siteImport.title")}</h2>
      <p className="text-sm text-slate-600">{t(s.status === "applied" ? "siteImport.againText" : "siteImport.text")}</p>
      {s.status === "failed" && <p className="text-sm text-amber-800">{t("siteImport.failed", { site: host(s.url) })}</p>}
      {ask}
      <ErrorText error={error} />
    </Card>
  );
}
