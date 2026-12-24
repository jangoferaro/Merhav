import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import type { Field } from "@shared/appSpec";
import { api } from "../lib/api";
import { RecordForm } from "../components/RecordForm";
import { Card, Spinner } from "../components/ui";
import { useI18n } from "../lib/i18n";
import { isLocale } from "@shared/locale";

type Privacy = { controller: string; url: string; marketing_consent: string | null };
type PublicAppData = { locale?: string; privacy?: Privacy; name: string; description: string; color: string; intro: string; forms: { key: string; name: string; singular: string; fields: Field[] }[] };

export default function PublicApp({ slug }: { slug: string }) {
  const { t, brand, setLocale } = useI18n();
  const [data, setData] = useState<PublicAppData | null>(null);
  const [missing, setMissing] = useState(false);
  const [active, setActive] = useState(0);
  const [done, setDone] = useState(false);
  const [marketing, setMarketing] = useState(false);
  useEffect(() => {
    api<PublicAppData>(`/api/public/apps/${slug}`).then((d) => {
      // The form speaks the language of the business that owns it.
      if (isLocale(d.locale)) setLocale(d.locale);
      setData(d);
      document.title = d.name;
    }).catch(() => setMissing(true));
  }, [slug]);
  if (missing) return <div className="p-10 text-center text-slate-500">{t("public.notFound")}</div>;
  if (!data) return <Spinner />;
  const form = data.forms[active];
  return (
    <main className="min-h-full" style={{ background: `linear-gradient(180deg, ${data.color}14, transparent 320px)` }}>
      <div className="mx-auto max-w-xl px-5 py-12">
        <h1 className="text-3xl font-extrabold" style={{ color: data.color }}>{data.name}</h1>
        {data.intro && <p className="mt-3 text-slate-600">{data.intro}</p>}
        {data.forms.length > 1 && (
          <div className="mt-6 flex gap-2">
            {data.forms.map((f, i) => (
              <button key={f.key} onClick={() => { setActive(i); setDone(false); }} className="rounded-full px-4 py-1.5 text-sm font-medium" style={i === active ? { background: data.color, color: "#fff" } : { background: "#f1f5f9" }}>
                {f.singular}
              </button>
            ))}
          </div>
        )}
        <Card className="mt-6 p-6">
          {done ? (
            <div className="py-8 text-center">
              <CheckCircle2 className="mx-auto size-12" style={{ color: data.color }} />
              <h2 className="mt-3 text-xl font-bold">{t("public.thanks")}</h2>
              <button className="mt-4 text-sm underline" onClick={() => setDone(false)}>{t("public.sendAnother")}</button>
            </div>
          ) : form ? (
            <RecordForm
              key={form.key}
              entity={{ ...form, icon: "", boardField: "", publicForm: true, fields: form.fields }}
              accent={data.color}
              submitLabel={t("common.send")}
              footer={data.privacy && <PrivacyLine privacy={data.privacy} marketing={marketing} setMarketing={setMarketing} />}
              onSubmit={async (d) => {
                const body = data.privacy?.marketing_consent ? { ...d, _consent: { marketing } } : d;
                await api(`/api/public/apps/${slug}/${form.key}`, { body });
                setMarketing(false);
                setDone(true);
              }}
            />
          ) : (
            <p className="text-slate-500">{t("public.noForms")}</p>
          )}
        </Card>
        <p className="mt-8 text-center text-xs text-slate-400">{t("common.builtWith", { brand: brand.name })}</p>
      </div>
    </main>
  );
}

/** Who handles the data, a link to the notice and, if the owner turned it on, an optional unticked marketing box. */
function PrivacyLine({ privacy, marketing, setMarketing }: { privacy: Privacy; marketing: boolean; setMarketing: (v: boolean) => void }) {
  const { t } = useI18n();
  return (
    <div className="space-y-3 text-xs text-slate-500">
      {privacy.marketing_consent && (
        <label className="flex items-start gap-2 text-sm text-slate-600">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
          <span>{privacy.marketing_consent}</span>
        </label>
      )}
      <p>
        {t("privacy.formNotice", { business: privacy.controller })}{" "}
        <a href={privacy.url} target="_blank" rel="noopener" className="underline">{t("privacy.readNotice")}</a>
      </p>
    </div>
  );
}
