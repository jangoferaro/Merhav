import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Check, Copy } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { useCopy } from "../lib/copy";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, PageHeader, Spinner } from "../components/ui";

type Kit = {
  name: string; category: string; moreCategories: string[]; description: string; services: string[]; firstPost: string; photos: string[];
  phone: string; website: string; hours: string; address: string; serviceArea: string;
};

/** One field to copy into Google, with a copy button. */
/** `ltr`: a number or an address of the web, which is read from the left also inside Hebrew. */
function Field({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  const { t } = useI18n();
  const { copied, copy } = useCopy();
  const done = copied !== null;
  if (!value) return null;
  return (
    <div className="flex items-start gap-3 border-b border-slate-100 py-3 last:border-0">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className="whitespace-pre-line break-words text-sm">{ltr ? <bdi dir="ltr">{value}</bdi> : value}</p>
      </div>
      <button
        type="button"
        onClick={() => copy(value)}
        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
        aria-label={`${t("gkit.copy")}: ${label}`}
      >
        {done ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />} {done ? t("common.copied") : t("gkit.copy")}
      </button>
    </div>
  );
}

/**
 * The Google kit: everything for opening a Google Business Profile, prepared by the team. The owner
 * copies each field and verifies it with Google (only they can), then connects it in Settings.
 */
export default function GoogleKit() {
  const { t } = useI18n();
  const [data, setData] = useState<{ needed: boolean; kit: Kit | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ needed: boolean; kit: Kit | null }>("/api/google-kit").then(setData);
  useEffect(() => {
    load();
  }, []);
  const make = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ kit: Kit }>("/api/google-kit", { method: "POST", body: {} });
      setData((d) => ({ needed: d?.needed ?? true, kit: r.kit }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!data) return <Spinner />;
  const k = data.kit;
  const steps: MessageKey[] = ["gkit.step1", "gkit.step2", "gkit.step3", "gkit.step4"];
  return (
    <div className="mx-auto max-w-3xl space-y-5 p-6">
      <PageHeader title={t("gkit.title")} subtitle={t("gkit.lead")} />
      {!data.needed && <Card className="p-5 text-sm text-emerald-700">{t("gkit.connected")}</Card>}
      {data.needed && !k && (
        <Card className="space-y-3 p-5">
          <p className="text-sm text-slate-600">{t("gkit.why")}</p>
          <Button onClick={make} loading={busy}>{t("gkit.make")}</Button>
        </Card>
      )}
      <ErrorText error={error} />
      {k && (
        <>
          <Card className="p-5">
            <h2 className="mb-2 font-semibold">{t("gkit.stepsTitle")}</h2>
            <ol className="list-decimal space-y-1.5 ps-5 text-sm text-slate-700">
              {steps.map((s) => <li key={s}>{t(s)}</li>)}
            </ol>
            <a href="https://business.google.com/create" target="_blank" rel="noreferrer" className="mt-3 inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
              {t("gkit.open")}
            </a>
          </Card>
          <Card className="p-5">
            <h2 className="mb-1 font-semibold">{t("gkit.fieldsTitle")}</h2>
            <Field label={t("gkit.f.name")} value={k.name} />
            <Field label={t("gkit.f.category")} value={k.category} />
            <Field label={t("gkit.f.moreCategories")} value={k.moreCategories.join(", ")} />
            <Field label={t("gkit.f.address")} value={k.address} />
            <Field label={t("gkit.f.serviceArea")} value={k.serviceArea} />
            <Field label={t("gkit.f.phone")} value={k.phone} ltr />
            <Field label={t("gkit.f.website")} value={k.website} ltr />
            <Field label={t("gkit.f.hours")} value={k.hours} />
            <Field label={t("gkit.f.description")} value={k.description} />
            <Field label={t("gkit.f.services")} value={k.services.join("\n")} />
          </Card>
          <Card className="p-5">
            <h2 className="mb-2 font-semibold">{t("gkit.photosTitle")}</h2>
            <ul className="list-disc space-y-1 ps-5 text-sm text-slate-700">
              {k.photos.map((p) => <li key={p}>{p}</li>)}
            </ul>
          </Card>
          <Card className="p-5">
            <h2 className="mb-1 font-semibold">{t("gkit.afterTitle")}</h2>
            <Field label={t("gkit.f.firstPost")} value={k.firstPost} />
            <p className="mt-2 text-sm text-slate-600">
              {t("gkit.after")} <Link href="/settings#google" className="text-brand-600 underline">{t("gkit.connect")}</Link>
            </p>
            <button type="button" onClick={make} disabled={busy} className="mt-3 text-xs text-slate-500 underline">{t("gkit.remake")}</button>
          </Card>
        </>
      )}
    </div>
  );
}
