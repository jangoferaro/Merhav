import { useEffect, useState } from "react";
import { CheckCircle2, ChevronDown, Sparkles, KeyRound, HelpCircle } from "lucide-react";
import { api } from "../lib/api";
import { Badge, Button, Card, Empty, ErrorText, PageHeader } from "../components/ui";
import { useI18n } from "../lib/i18n";

/** 7D.1-C: the owner's decisions about the team's upgrades, in plain words. Behind OWNER_DECISIONS. */
type Action = "approve" | "decline" | "later" | "choose";
type Decision = {
  key: string;
  kind: "news" | "permission" | "choice";
  agent: string;
  title: string;
  whatChanges: string;
  benefit: string;
  kept: string;
  cost: string;
  permission: string;
  undo: string;
  details: string[];
  actions: { action: Action; label: string; value?: string }[];
};

const KIND = {
  news: { icon: Sparkles, color: "brand" as const, label: "decisions.kind.news" as const },
  permission: { icon: KeyRound, color: "amber" as const, label: "decisions.kind.permission" as const },
  choice: { icon: HelpCircle, color: "slate" as const, label: "decisions.kind.choice" as const },
};

export default function Decisions() {
  const { t } = useI18n();
  const [items, setItems] = useState<Decision[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ items: Decision[] }>("/api/decisions").then((r) => setItems(r.items)).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  const act = async (d: Decision, action: Action, value?: string) => {
    setError(null);
    try {
      const r = await api<{ items: Decision[] }>(`/api/decisions/${encodeURIComponent(d.key)}`, { method: "POST", body: { action, value } });
      setItems(r.items);
    } catch (e) {
      setError((e as Error).message);
      load();
    }
  };
  return (
    <div className="mx-auto max-w-3xl p-4 sm:p-6">
      <PageHeader title={t("decisions.title")} subtitle={t("decisions.subtitle")} />
      <ErrorText error={error} />
      {items === null ? null : items.length === 0 ? (
        <Empty icon={<CheckCircle2 className="size-7" />} title={t("decisions.emptyTitle")} text={t("decisions.emptyText")} />
      ) : (
        <div className="space-y-4">
          {items.map((d) => (
            <DecisionCard key={d.key} d={d} onAct={act} />
          ))}
        </div>
      )}
    </div>
  );
}

function DecisionCard({ d, onAct }: { d: Decision; onAct: (d: Decision, a: Action, v?: string) => Promise<void> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const k = KIND[d.kind];
  const rows: [string, string][] = [
    [t("decisions.row.what"), d.whatChanges],
    [t("decisions.row.kept"), d.kept],
    [t("decisions.row.cost"), d.cost],
    [t("decisions.row.permission"), d.permission],
    [t("decisions.row.undo"), d.undo],
  ];
  const main = d.actions.filter((a) => a.action !== "later");
  const later = d.actions.find((a) => a.action === "later");
  const click = async (a: Decision["actions"][number]) => {
    setBusy(a.action + (a.value ?? ""));
    await onAct(d, a.action, a.value);
    setBusy(null);
  };
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0 rounded-xl bg-brand-50 p-2 text-brand-600">
          <k.icon className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <Badge color={k.color}>{t(k.label)}</Badge>
          <h2 className="mt-1.5 text-[17px] font-semibold leading-snug text-slate-900">{d.title}</h2>
          <p className="mt-1 text-slate-600">{d.benefit}</p>
        </div>
      </div>

      <dl className={`mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2 ${open ? "" : "hidden sm:grid"}`}>
        {rows.map(([label, text]) => (
          <div key={label}>
            <dt className="text-xs font-medium text-slate-500">{label}</dt>
            <dd className="mt-0.5 text-sm text-slate-800">{text}</dd>
          </div>
        ))}
      </dl>
      {open && d.details.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 ps-5 text-sm text-slate-700">
          {d.details.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {main.map((a, i) => (
          <Button
            key={a.action + (a.value ?? "")}
            variant={a.action === "decline" ? "secondary" : a.action === "choose" && i > 0 ? "secondary" : "primary"}
            loading={busy === a.action + (a.value ?? "")}
            onClick={() => click(a)}
            className="flex-1 whitespace-nowrap sm:flex-none"
          >
            {a.label}
          </Button>
        ))}
        {later && (
          <Button variant="ghost" loading={busy === "later"} onClick={() => click(later)}>
            {later.label}
          </Button>
        )}
        <button onClick={() => setOpen(!open)} className="ms-auto inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          {t(open ? "decisions.less" : "decisions.details")}
          <ChevronDown className={`size-4 transition ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
    </Card>
  );
}
