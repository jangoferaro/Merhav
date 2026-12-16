import { useEffect, useState } from "react";
import { isLocale } from "@shared/locale";
import { api } from "../lib/api";
import { Spinner } from "../components/ui";
import { useI18n } from "../lib/i18n";

type Notice = { locale: string; business: string; title: string; subtitle: string; sections: { title: string; body: string }[]; note: string };

/** Privacy notice of the business behind a public form (/privacy/a/:slug) or chat widget (/privacy/w/:token). */
export default function PrivacyPage({ kind, id }: { kind: "app" | "agent" | "booking"; id: string }) {
  const { t, brand, setLocale } = useI18n();
  const [n, setN] = useState<Notice | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    api<Notice>(`/api/public/privacy/${kind}/${encodeURIComponent(id)}`)
      .then((d) => {
        if (isLocale(d.locale)) setLocale(d.locale);
        setN(d);
        document.title = `${d.title} – ${d.business}`;
      })
      .catch(() => setMissing(true));
  }, [kind, id]);
  if (missing) return <div className="p-10 text-center text-slate-500">{t("public.notFound")}</div>;
  if (!n) return <Spinner />;
  return (
    <div className="mx-auto max-w-2xl px-5 py-12 text-slate-700">
      <h1 className="text-2xl font-extrabold text-slate-900">{n.title}</h1>
      <p className="mt-1 text-sm text-slate-500">{n.subtitle}</p>
      <p className="mt-1 font-medium">{n.business}</p>
      {n.sections.map((s) => (
        <section key={s.title} className="mt-6">
          <h2 className="font-bold text-slate-900">{s.title}</h2>
          <p className="mt-1 leading-relaxed">{s.body}</p>
        </section>
      ))}
      <p className="mt-10 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-800">{n.note}</p>
      <p className="mt-8 text-center text-xs text-slate-400">{t("common.builtWith", { brand: brand.name })}</p>
    </div>
  );
}
