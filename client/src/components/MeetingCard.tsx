import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Video } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Card } from "./ui";
import { firstName } from "../pages/Meeting";

/** The way into a meeting with the CEO, shown once the video add-on is on and connected. */
export function MeetingCard({ always = false }: { always?: boolean }) {
  const { t } = useI18n();
  const [s, setS] = useState<{ active: boolean; connected: boolean; ceo: string; left: number } | null>(null);
  useEffect(() => {
    api<{ active: boolean; connected: boolean; ceo: string; left: number }>("/api/meeting").then(setS).catch(() => null);
  }, []);
  if (!s || (!always && !(s.active && s.connected))) return null;
  const name = firstName(s.ceo);
  return (
    <Card className="space-y-2 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Video className="size-4 text-brand-600" /> {t("meeting.heading", { name })}</h2>
      <p className="text-sm text-slate-600">{t("meeting.lead")}</p>
      {s.active ? (
        <Link href="/meeting" className="inline-block rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">{t("meeting.start")}</Link>
      ) : (
        <p className="text-sm text-slate-600">{t("meeting.locked", { name })} <a href="/plan" className="text-brand-600 underline">{t("plan.title")}</a></p>
      )}
    </Card>
  );
}
