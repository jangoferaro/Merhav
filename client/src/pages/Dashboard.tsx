import { BriefCard } from "../components/BriefCard";
import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Bot, Brain, LayoutGrid, Send, Database, MessagesSquare, Headset, Rocket, ChevronLeft } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { Card, PageHeader, Spinner } from "../components/ui";
import { TemplateCard } from "../components/TemplatePicker";

type Overview = {
  counts: Record<"apps" | "records" | "agents" | "docs" | "conversations" | "outbox" | "needsHuman", number>;
  usage: { input: number; output: number; calls: number };
  activity: { id: number; kind: string; summary: string; created_at: number }[];
};

export default function Dashboard() {
  const { me } = useAuth();
  const { t, num } = useI18n();
  const [data, setData] = useState<Overview | null>(null);
  const load = () => api<Overview>("/api/overview").then(setData);
  // The month's allowances in plain words (replies, requests to the team, images), not tokens.
  const [plan, setPlan] = useState<{ usage: Record<string, number>; limits: Record<string, number> } | null>(null);
  useEffect(() => {
    api<{ usage: Record<string, number>; limits: Record<string, number> }>("/api/plan").then(setPlan).catch(() => {});
  }, []);
  useEffect(() => {
    load();
  }, []);
  // Set when the first-run card installed a template: keep it on screen with the "fill in" list.
  const [installed, setInstalled] = useState(false);
  if (!data) return <Spinner />;
  const tiles = [
    { label: t("dashboard.tile.apps"), value: data.counts.apps, icon: LayoutGrid, href: "/apps" },
    { label: t("dashboard.tile.records"), value: data.counts.records, icon: Database, href: "/apps" },
    { label: t("dashboard.tile.agents"), value: data.counts.agents, icon: Bot, href: "/agents" },
    { label: t("dashboard.tile.docs"), value: data.counts.docs, icon: Brain, href: "/brain" },
    { label: t("dashboard.needsHuman"), value: data.counts.needsHuman ?? 0, icon: Headset, href: "/inbox" },
    { label: t("dashboard.tile.conversations"), value: data.counts.conversations, icon: MessagesSquare, href: "/inbox" },
    { label: t("dashboard.tile.outbox"), value: data.counts.outbox, icon: Send, href: "/outbox" },
  ];
  const isNew = data.counts.apps + data.counts.agents + data.counts.docs === 0;
  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader title={t("dashboard.hello", { name: me?.user?.name ?? "" })} subtitle={t("dashboard.subtitle", { workspace: me?.workspace?.name ?? t("dashboard.businessFallback") })} />
      <BriefCard />
      {(isNew || installed) && <TemplateCard onInstalled={() => { setInstalled(true); load(); }} />}
      {!isNew && data.counts.conversations === 0 && (
        <Link href="/launch" className="mb-6 flex items-center gap-4 rounded-2xl border border-brand-200 bg-brand-50 p-5 transition hover:shadow-md">
          <Rocket className="size-8 shrink-0 text-brand-600" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{t("dashboard.launch.title")}</span>
            <span className="block text-sm text-slate-600">{t("dashboard.launch.text")}</span>
          </span>
          <span className="shrink-0 text-sm font-semibold text-brand-700">{t("dashboard.launch.cta")} <ChevronLeft className="inline size-4 ltr:rotate-180" /></span>
        </Link>
      )}
      {isNew && (
        <Card className="mb-6 p-6">
          <h2 className="text-lg font-bold">{t("dashboard.start.title")}</h2>
          <ol className="mt-3 space-y-2 text-slate-600">
            <li>1. <Link href="/settings" className="text-brand-600">{t("dashboard.start.1")}</Link> {t("dashboard.start.1b")}</li>
            <li>2. <Link href="/apps" className="text-brand-600">{t("dashboard.start.2")}</Link> {t("dashboard.start.2b")}</li>
            <li>3. <Link href="/brain" className="text-brand-600">{t("dashboard.start.3")}</Link> {t("dashboard.start.3b")}</li>
            <li>4. <Link href="/agents" className="text-brand-600">{t("dashboard.start.4")}</Link> {t("dashboard.start.4b")}</li>
          </ol>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-7">
        {tiles.map((tile) => (
          <Link key={tile.label} href={tile.href}>
            <Card className="p-4 transition hover:border-brand-500">
              <tile.icon className="size-5 text-brand-600" />
              <div className="mt-3 text-3xl font-bold tabular-nums">{num(tile.value)}</div>
              <div className="text-sm text-slate-500">{tile.label}</div>
            </Card>
          </Link>
        ))}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="mb-3 font-semibold">{t("dashboard.activity")}</h2>
          {data.activity.length === 0 ? (
            <p className="text-slate-500">{t("dashboard.noActivity")}</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.activity.map((a) => (
                <li key={a.id} className="flex justify-between gap-4 py-2.5 text-sm">
                  <span className="text-slate-700">{a.summary}</span>
                  <span className="shrink-0 text-slate-400">{fmtDate(a.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">{t("dashboard.usage")}</h2>
          <dl className="space-y-2 text-sm">
            {plan && (
              <>
                <div className="flex justify-between"><dt className="text-slate-500">{t("plan.aiReplies")}</dt><dd className="font-semibold tabular-nums">{num(plan.usage.aiReplies)} / {num(plan.limits.aiReplies)}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-500">{t("plan.teamTasks")}</dt><dd className="font-semibold tabular-nums">{num(plan.usage.teamTasks)} / {num(plan.limits.teamTasks)}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-500">{t("plan.media")}</dt><dd className="font-semibold tabular-nums">{num(plan.usage.media)} / {num(plan.limits.media)}</dd></div>
              </>
            )}
          </dl>
          <Link href="/plan" className="mt-3 inline-block text-sm text-brand-600 underline">{t("dashboard.usage.more")}</Link>
        </Card>
      </div>
    </div>
  );
}
