import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Bot, Brain, LayoutGrid, Send, Database, MessagesSquare } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Card, PageHeader, Spinner } from "../components/ui";

type Overview = {
  counts: Record<"apps" | "records" | "agents" | "docs" | "conversations" | "outbox", number>;
  usage: { input: number; output: number; calls: number };
  activity: { id: number; kind: string; summary: string; created_at: number }[];
};

export default function Dashboard() {
  const { me } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  useEffect(() => {
    api<Overview>("/api/overview").then(setData);
  }, []);
  if (!data) return <Spinner />;
  const tiles = [
    { label: "אפליקציות", value: data.counts.apps, icon: LayoutGrid, href: "/apps" },
    { label: "רשומות", value: data.counts.records, icon: Database, href: "/apps" },
    { label: "סוכנים", value: data.counts.agents, icon: Bot, href: "/agents" },
    { label: "מסמכים במוח", value: data.counts.docs, icon: Brain, href: "/brain" },
    { label: "שיחות", value: data.counts.conversations, icon: MessagesSquare, href: "/agents" },
    { label: "ממתינות לשליחה", value: data.counts.outbox, icon: Send, href: "/outbox" },
  ];
  const isNew = data.counts.apps + data.counts.agents + data.counts.docs === 0;
  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader title={`שלום ${me?.user?.name ?? ""}`} subtitle={`מה קורה ב${me?.workspace?.name ?? "עסק"}`} />
      {isNew && (
        <Card className="mb-6 p-6">
          <h2 className="text-lg font-bold">איך מתחילים?</h2>
          <ol className="mt-3 space-y-2 text-slate-600">
            <li>1. <Link href="/settings" className="text-brand-600">ספרו לנו על העסק</Link> – כל ה-AI ישתמש בזה.</li>
            <li>2. <Link href="/apps" className="text-brand-600">בנו אפליקציה</Link> מתיאור במילים שלכם.</li>
            <li>3. <Link href="/brain" className="text-brand-600">העלו מסמכים</Link> למוח העסקי.</li>
            <li>4. <Link href="/agents" className="text-brand-600">הקימו צוות סוכנים</Link> ופרסמו אותו באתר או בוואטסאפ.</li>
          </ol>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href}>
            <Card className="p-4 transition hover:border-brand-500">
              <t.icon className="size-5 text-brand-600" />
              <div className="mt-3 text-3xl font-bold tabular-nums">{t.value.toLocaleString("he-IL")}</div>
              <div className="text-sm text-slate-500">{t.label}</div>
            </Card>
          </Link>
        ))}
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="mb-3 font-semibold">פעילות אחרונה</h2>
          {data.activity.length === 0 ? (
            <p className="text-slate-500">עדיין אין פעילות.</p>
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
          <h2 className="mb-3 font-semibold">שימוש ב-AI (30 יום)</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">קריאות</dt><dd className="font-semibold tabular-nums">{data.usage.calls.toLocaleString("he-IL")}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">טוקנים נכנסים</dt><dd className="font-semibold tabular-nums">{data.usage.input.toLocaleString("he-IL")}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">טוקנים יוצאים</dt><dd className="font-semibold tabular-nums">{data.usage.output.toLocaleString("he-IL")}</dd></div>
          </dl>
        </Card>
      </div>
    </div>
  );
}
