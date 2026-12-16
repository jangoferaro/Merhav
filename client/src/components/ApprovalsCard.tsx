import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { ApprovalRules } from "@shared/approvals";
import type { MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Card, Select } from "./ui";

/** "What happens on its own": per kind of action, act at once or wait for the owner. */
export function ApprovalsCard() {
  const { t } = useI18n();
  const [rules, setRules] = useState<ApprovalRules | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    api<ApprovalRules>("/api/approvals").then(setRules);
  }, []);
  if (!rules) return null;
  const change = async (next: ApprovalRules) => {
    setRules(next);
    setRules(await api<ApprovalRules>("/api/approvals", { method: "PUT", body: next }));
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  const row = (key: keyof ApprovalRules, label: MessageKey, auto: MessageKey) => (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span className="text-sm">{t(label)}</span>
      <Select className="w-48 py-1.5" value={rules[key]} onChange={(e) => change({ ...rules, [key]: e.target.value } as ApprovalRules)}>
        <option value="approve">{t("approvals.approve")}</option>
        <option value="auto">{t(auto)}</option>
      </Select>
    </div>
  );
  return (
    <Card className="space-y-2 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-4 text-brand-600" /> {t("approvals.title")}</h2>
      <p className="text-sm text-slate-500">{t("approvals.subtitle")}</p>
      <div className="divide-y divide-slate-100">
        {row("messages", "approvals.messages", "approvals.autoSend")}
        {row("bookings", "approvals.bookings", "approvals.autoBook")}
        {row("reminders", "approvals.reminders", "approvals.autoSend")}
      </div>
      <p className="text-xs text-slate-400">{t("approvals.needsChannel")}</p>
      {saved && <p className="text-sm text-emerald-700">{t("approvals.saved")}</p>}
    </Card>
  );
}
