import { useEffect, useState } from "react";
import { Video } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Card } from "./ui";

type Status = { active: boolean; ready: boolean; quota: number; used: number; left: number };

/** The live video assistant on the business page: nothing to set up, just whether it's on and the minutes. */
export function VideoAgentCard() {
  const { t } = useI18n();
  const [s, setS] = useState<Status | null>(null);
  useEffect(() => {
    api<Status>("/api/video-agent").then(setS).catch(() => null);
  }, []);
  if (!s) return null;
  return (
    <Card className="space-y-2 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Video className="size-4 text-brand-600" /> {t("videoAgent.title")}</h2>
      <p className="text-sm text-slate-500">{t("videoAgent.hint")}</p>
      {!s.active ? (
        <p className="text-sm text-slate-600">{t("videoAgent.locked")} <a href="/plan" className="text-brand-600 underline">{t("plan.title")}</a></p>
      ) : !s.ready ? (
        <p className="text-sm text-amber-700">{t("videoAgent.notReady")}</p>
      ) : (
        <>
          <p className="text-sm text-emerald-700">{t("videoAgent.on")}</p>
          <p className="text-xs text-slate-500">{t("videoAgent.minutes", { used: s.used, quota: s.quota })}</p>
        </>
      )}
    </Card>
  );
}
