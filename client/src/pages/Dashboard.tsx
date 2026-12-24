import { BriefCard } from "../components/BriefCard";
import { PauseCard } from "../components/Pause";
import { useEffect, useState } from "react";
import { Link, Redirect } from "wouter";
import { Bot, Brain, LayoutGrid, Send, Database, MessagesSquare, Headset } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { Card, PageHeader, Spinner } from "../components/ui";
import { Meters } from "../components/MetersCard";
import { MeetingCard } from "../components/MeetingCard";
import { FirstSteps, type Onboarding } from "../components/FirstSteps";
import { Tour } from "../components/Tour";

type Overview = {
  counts: Record<"apps" | "records" | "agents" | "docs" | "conversations" | "outbox" | "needsHuman", number>;
  usage: { input: number; output: number; calls: number };
  activity: { id: number; kind: string; summary: string; created_at: number }[];
  onboarding: Onboarding | null;
};

export default function Dashboard() {
  const { me } = useAuth();
  const { t, num } = useI18n();
  const [data, setData] = useState<Overview | null>(null);
  const [all, setAll] = useState(false);
  const load = () => api<Overview>("/api/overview").then(setData);
  useEffect(() => {
    load();
  }, []);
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
  // A new owner sees only what to do next. The numbers and the activity come once the first steps are done
  // (or when they ask): until then they are mostly zeros and system notes, and only crowd the screen.
  const starting = !!data.onboarding && Object.entries(data.onboarding).some(([k, v]) => k !== "welcomed" && !v);
  const isNew = data.counts.apps + data.counts.agents + data.counts.docs === 0;
  // A new owner who has not seen the first questions starts there, not on an empty dashboard.
  if (isNew && data.onboarding && !data.onboarding.welcomed) return <Redirect to="/welcome" />;
  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader title={t("dashboard.hello", { name: (me?.user?.name ?? "").split(" ")[0] })} subtitle={t("dashboard.subtitle", { workspace: me?.workspace?.name ?? t("dashboard.businessFallback") })} />
      {/* Once, for a new owner: what the team does for them, in four short cards. */}
      {starting && me?.user && <Tour userId={me.user.id} />}
      <BriefCard />
      {data.onboarding && <FirstSteps steps={data.onboarding} />}
      {starting && !all && <Meters onlyNear />}
      {starting && !all ? (
        <button type="button" onClick={() => setAll(true)} className="mx-auto block py-2 text-sm text-slate-500 underline">
          {t("dashboard.showAll")}
        </button>
      ) : (
      <>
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
                <li key={a.id} className="flex items-start justify-between gap-4 py-2.5 text-sm">
                  <span className="text-slate-700">{a.summary}</span>
                  <span className="shrink-0 whitespace-nowrap text-slate-400">{fmtDate(a.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <MeetingCard />
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">{t("meters.title")}</h2>
          <Meters />
          <Link href="/plan" className="mt-3 inline-block text-sm text-brand-600 underline">{t("dashboard.usage.more")}</Link>
        </Card>
      </div>
      <div className="mt-6">
        <PauseCard />
      </div>
      </>
      )}
    </div>
  );
}
