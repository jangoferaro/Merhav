import { useEffect, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Link } from "wouter";
import { BedDouble, Briefcase, Dumbbell, GraduationCap, Scissors, LayoutTemplate, Sparkles, Wheat, Wrench, CheckCircle2, type LucideIcon } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Modal } from "./ui";

type TemplateItem = { key: string; name: string; description: string; icon: string; apps: string[]; agents: string[]; docs: number };
type Installed = { placeholders: string[] };

const ICONS: Record<string, LucideIcon> = {
  "bed-double": BedDouble, wheat: Wheat, sparkles: Sparkles, briefcase: Briefcase, wrench: Wrench,
  "graduation-cap": GraduationCap, dumbbell: Dumbbell, scissors: Scissors,
};

/**
 * Ready starts for the workspace's language (GET /api/templates). Owners only: for anyone else
 * the list call fails and nothing is shown.
 */
export function TemplatePicker({ onInstalled }: { onInstalled?: () => void }) {
  const { t } = useI18n();
  const { refresh } = useAuth();
  const [list, setList] = useState<TemplateItem[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Installed | null>(null);
  useEffect(() => {
    api<TemplateItem[]>("/api/templates").then(setList).catch(() => setList([]));
  }, []);

  if (done) {
    return (
      <div className="space-y-3">
        <h3 className="flex items-center gap-2 text-lg font-bold"><CheckCircle2 className="size-5 text-emerald-600" /> {t("template.done.title")}</h3>
        <p className="text-slate-600">{t("template.done.text")}</p>
        <ul className="flex flex-wrap gap-1.5">
          {done.placeholders.map((p) => <li key={p} className="rounded-md bg-amber-50 px-2 py-0.5 text-sm text-amber-800">[{p}]</li>)}
        </ul>
        <div className="flex gap-4 text-sm font-medium">
          <Link href="/brain" className="text-brand-600 underline">{t("template.done.brain")}</Link>
          <Link href="/business" className="text-brand-600 underline">{t("template.done.settings")}</Link>
        </div>
      </div>
    );
  }
  if (!list?.length) return null;
  return (
    <div>
      <div className="grid gap-4 md:grid-cols-2">
        {list.map((tpl) => {
          const Icon = ICONS[tpl.icon] ?? LayoutTemplate;
          return (
            <div key={tpl.key} className="flex flex-col rounded-xl border border-slate-200 p-4">
              <div className="flex items-center gap-2 font-semibold"><Icon className="size-5 text-brand-600" /> {tpl.name}</div>
              <p className="mt-2 flex-1 text-sm text-slate-600">{tpl.description}</p>
              <p className="mt-3 text-xs text-slate-500">{t("template.agents", { names: tpl.agents.join(", ") })} · {t("template.docs", { n: tpl.docs })}</p>
              <Button
                className="mt-3 self-start"
                loading={busy === tpl.key}
                disabled={!!busy}
                onClick={async () => {
                  if (!(await confirmDialog(t("template.confirm", { name: tpl.name })))) return;
                  setBusy(tpl.key);
                  setError(null);
                  try {
                    const r = await api<Installed>(`/api/templates/${tpl.key}/install`, { body: {} });
                    await refresh();
                    setDone(r);
                    onInstalled?.();
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                {t("template.use")}
              </Button>
            </div>
          );
        })}
      </div>
      <ErrorText error={error} />
    </div>
  );
}

/** Dashboard card for a new workspace. */
export function TemplateCard({ onInstalled }: { onInstalled?: () => void }) {
  const { t } = useI18n();
  const [has, setHas] = useState(true);
  useEffect(() => {
    api<unknown[]>("/api/templates").then((l) => setHas(l.length > 0)).catch(() => setHas(false));
  }, []);
  if (!has) return null;
  return (
    <Card className="mb-6 p-6">
      <h2 className="text-lg font-bold">{t("template.title")}</h2>
      <p className="mb-4 mt-1 text-slate-600">{t("template.subtitle")}</p>
      <TemplatePicker onInstalled={onInstalled} />
    </Card>
  );
}

/** "From a template" button for pages of workspaces that already have data. */
export function TemplateButton({ onInstalled }: { onInstalled?: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [has, setHas] = useState(false);
  useEffect(() => {
    api<unknown[]>("/api/templates").then((l) => setHas(l.length > 0)).catch(() => {});
  }, []);
  if (!has) return null;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}><LayoutTemplate className="size-4" /> {t("template.fromTemplate")}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={t("template.title")} wide>
        <p className="mb-4 text-slate-600">{t("template.subtitle")}</p>
        <TemplatePicker onInstalled={onInstalled} />
      </Modal>
    </>
  );
}
