import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Bot, ChevronDown, Crown, Plus, Sparkles } from "lucide-react";
import { api } from "../lib/api";
import { Badge, Button, Card, Empty, ErrorText, PageHeader, Spinner, Textarea } from "../components/ui";
import { useI18n } from "../lib/i18n";
import { TemplateButton } from "../components/TemplatePicker";
import { AgentBee } from "../components/Bee";
import { shownRole } from "@shared/team/shown";

export type Agent = {
  id: string;
  name: string;
  role: "manager" | "specialist";
  parent_id: string | null;
  description: string;
  instructions: string;
  rules: string;
  tools: string[];
  public_token: string;
  widget_enabled: boolean;
  /** 7D.13-P: '' = active; 'plan' / 'owner' = paused (kept, see the plan page). */
  paused?: string;
  greeting: string;
  avatar?: string;
};

export default function Agents() {
  const { t } = useI18n();
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, nav] = useLocation();
  const load = () => api<Agent[]>("/api/agents").then(setAgents);
  useEffect(() => {
    load();
  }, []);
  if (!agents) return <Spinner />;

  const managers = agents.filter((a) => a.role === "manager");
  const loose = agents.filter((a) => a.role === "specialist" && !agents.some((m) => m.id === a.parent_id));
  const reportsOf = (id: string) => agents.filter((a) => a.parent_id === id);

  const createBlank = async () => {
    const a = await api<Agent>("/api/agents", { body: { name: t("agents.blankName"), role: "manager", tools: ["knowledge", "read_data"] } });
    nav(`/agents/${a.id}`);
  };

  const maker = (
    <details className="group mb-8 rounded-2xl border border-slate-200 bg-white p-5" open={!agents.length}>
      <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden"><Sparkles className="size-5 text-brand-600" aria-hidden /> <span className="flex-1">{t("agents.fromDescription")}</span> <ChevronDown className="size-4 text-slate-500 transition-transform group-open:rotate-180" aria-hidden /></summary>
      <div className="mt-3">
        <Textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={t("agents.placeholder")} />
        <ErrorText error={error} />
        <div className="mt-3 flex items-center gap-3">
          <Button
            loading={busy}
            disabled={desc.trim().length < 3}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const t = await api<{ manager: Agent }>("/api/agents/generate-team", { body: { description: desc } });
                nav(`/agents/${t.manager.id}`);
              } catch (e) {
                setError((e as Error).message);
                setBusy(false);
              }
            }}
          >
            {t("agents.build")}
          </Button>
          {busy && <span className="text-sm text-slate-500">{t("agents.building")}</span>}
        </div>
      </div>
    </details>
  );
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <PageHeader title={t("agents.title")} subtitle={t("agents.subtitle")} actions={<div className="flex gap-2"><TemplateButton onInstalled={load} /><Button variant="secondary" onClick={createBlank}><Plus className="size-4" /> {t("agents.blank")}</Button></div>} />
      {!agents.length && maker}
      {agents.length === 0 ? (
        <Empty icon={<Bot className="size-7" />} title={t("agents.emptyTitle")} text={t("agents.emptyText")} />
      ) : (
        <div className="space-y-6">
          {managers.map((m) => (
            <Card key={m.id} className="p-5">
              <AgentLine agent={m} />
              {agents.filter((a) => a.parent_id === m.id).length > 0 && (
                <div className="mt-4 grid gap-3 border-s-2 border-brand-100 ps-4 md:grid-cols-2 lg:grid-cols-3">
                  {reportsOf(m.id).map((s) => (
                    <Card key={s.id} className="p-4">
                      <AgentLine agent={s} />
                      {reportsOf(s.id).length > 0 && (
                        <ul className="mt-3 space-y-1 border-s-2 border-brand-100 ps-3 text-sm">
                          {reportsOf(s.id).map((x) => (
                            <li key={x.id}><Link href={`/agents/${x.id}`} className="text-slate-700 hover:text-brand-700">{x.name}</Link></li>
                          ))}
                        </ul>
                      )}
                    </Card>
                  ))}
                </div>
              )}
            </Card>
          ))}
          {loose.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {loose.map((s) => <Card key={s.id} className="p-4"><AgentLine agent={s} /></Card>)}
            </div>
          )}
          {maker}
        </div>
      )}
    </div>
  );
}

function AgentLine({ agent }: { agent: Agent }) {
  const { t, brand } = useI18n();
  return (
    <Link href={`/agents/${agent.id}`} className="flex items-start gap-3">
      <div className="rounded-xl bg-brand-50 p-1.5 text-brand-600">{brand.key === "beesness" ? <AgentBee agent={agent} className="size-7" /> : agent.role === "manager" ? <Crown className="size-5" /> : <Bot className="size-5" />}</div>
      <div className="min-w-0 flex-1">
        {/* 7D.14-T5: badges wrap under the name on a phone (the name was squeezed to a word per line). */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold hover:text-brand-700">{agent.name}</span>
          {agent.role === "manager" ? <Badge color="brand">{t("agents.manager")}</Badge> : <Badge>{t("agents.specialist")}</Badge>}
          {agent.widget_enabled && <Badge color="green">{t("agents.onSite")}</Badge>}
          {!!agent.paused && <Badge color="amber">{t("agents.paused")}</Badge>}
        </div>
        <p className="mt-0.5 line-clamp-2 text-sm text-slate-500">{shownRole(agent.description)}</p>
      </div>
    </Link>
  );
}
