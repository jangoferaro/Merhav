import { useEffect, useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Card, PageHeader } from "../components/ui";
import { OwnerLineCard } from "../components/OwnerLineCard";
import { AssistantCard } from "../components/AssistantCard";

type Calls = { active: boolean; ready: boolean; used: number; quota: number };
type Plan = { plan: string; trial: boolean };

/** `*x*` in a message as bold, the way WhatsApp shows it. */
export const waBold = (text: string) => text.split(/(\*[^*\n]+\*)/g).map((part, i) => (/^\*[^*\n]+\*$/.test(part) ? <strong key={i}>{part.slice(1, -1)}</strong> : part));

/** The personal account's one page: how it works, the WhatsApp link, the calls left, the details she may give. */
export default function PersonalHome() {
  const { t } = useI18n();
  const [calls, setCalls] = useState<Calls | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  useEffect(() => {
    api<{ calls: Calls }>("/api/owner-profile").then((d) => setCalls(d.calls)).catch(() => {});
    api<Plan>("/api/plan").then(setPlan).catch(() => {});
  }, []);
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <PageHeader title={t("personal.title")} subtitle={t("personal.subtitle")} />
      <Card className="space-y-2 p-5 text-[15px] text-slate-700">
        <p>{waBold(t("personal.step1"))}</p>
        <p>{waBold(t("personal.step2"))}</p>
        <p>{waBold(t("personal.step3"))}</p>
        {calls && (
          <p className="border-t border-slate-100 pt-3 text-sm">
            {calls.active ? (
              <>
                <strong>{t("personal.calls", { used: calls.used, quota: calls.quota })}</strong>
                {plan?.trial && <span className="block text-slate-500">{t("personal.trial", { quota: calls.quota })}</span>}
              </>
            ) : (
              <>
                {t("personal.off")} <Link href="/plan" className="text-brand-600 underline">{t("nav.plan")}</Link>
              </>
            )}
          </p>
        )}
      </Card>
      <div id="whatsapp" className="scroll-mt-20"><OwnerLineCard personal /></div>
      <AssistantCard personal />
    </div>
  );
}
