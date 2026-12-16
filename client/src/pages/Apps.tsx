import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { LayoutGrid, Sparkles } from "lucide-react";
import type { AppSpec } from "@shared/appSpec";
import { api, fmtDate } from "../lib/api";
import { Badge, Button, Card, Empty, ErrorText, PageHeader, Spinner, Textarea } from "../components/ui";
import { useI18n } from "../lib/i18n";
import { TemplateButton } from "../components/TemplatePicker";

type AppItem = { id: string; name: string; slug: string; published: boolean; updated_at: number; spec: AppSpec; recordCount: number };

const IDEAS = ["apps.idea1", "apps.idea2", "apps.idea3", "apps.idea4"] as const;

export default function Apps() {
  const { t } = useI18n();
  const [apps, setApps] = useState<AppItem[] | null>(null);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, nav] = useLocation();
  const load = () => api<AppItem[]>("/api/apps").then(setApps);
  useEffect(() => {
    load();
  }, []);

  const build = async () => {
    setBusy(true);
    setError(null);
    try {
      const app = await api<AppItem>("/api/apps/generate", { body: { prompt } });
      nav(`/apps/${app.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  if (!apps) return <Spinner />;
  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader title={t("apps.title")} subtitle={t("apps.subtitle")} actions={<TemplateButton onInstalled={load} />} />
      <Card className="mb-8 p-5">
        <div className="mb-2 flex items-center gap-2 font-semibold"><Sparkles className="size-5 text-brand-600" /> {t("apps.new")}</div>
        <Textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={t("apps.placeholder")} />
        <div className="mt-2 flex flex-wrap gap-2">
          {IDEAS.map((k) => t(k)).map((i) => (
            <button key={i} onClick={() => setPrompt(i)} className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600 hover:bg-brand-50 hover:text-brand-700">
              {i.split(":")[0]}
            </button>
          ))}
        </div>
        <ErrorText error={error} />
        <div className="mt-3 flex items-center gap-3">
          <Button onClick={build} loading={busy} disabled={prompt.trim().length < 3}>{t("apps.build")}</Button>
          {busy && <span className="text-sm text-slate-500">{t("apps.building")}</span>}
        </div>
      </Card>
      {apps.length === 0 ? (
        <Empty icon={<LayoutGrid className="size-7" />} title={t("apps.emptyTitle")} text={t("apps.emptyText")} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {apps.map((a) => (
            <Link key={a.id} href={`/apps/${a.id}`}>
              <Card className="h-full p-5 transition hover:border-brand-500">
                <div className="mb-3 flex items-center justify-between">
                  <span className="size-3 rounded-full" style={{ background: a.spec.color }} />
                  {a.published ? <Badge color="green">{t("common.published")}</Badge> : <Badge>{t("common.draft")}</Badge>}
                </div>
                <h3 className="text-lg font-bold">{a.name}</h3>
                <p className="mt-1 line-clamp-2 text-sm text-slate-500">{a.spec.description}</p>
                <div className="mt-4 flex justify-between text-xs text-slate-400">
                  <span>{t("apps.stats", { tables: a.spec.entities.length, records: a.recordCount })}</span>
                  <span>{fmtDate(a.updated_at)}</span>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
