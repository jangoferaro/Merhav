import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { ApprovalRules } from "@shared/approvals";
import type { MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { Card, ErrorText, Select } from "./ui";

/** "What happens on its own": per kind of action, act at once or wait for the owner. */
export function ApprovalsCard() {
  const { t } = useI18n();
  const [rules, setRules] = useState<ApprovalRules | null>(null);
  const [saved, setSaved] = useState(false);
  // 7D.14-T5: the rules are the owner's (the server refuses staff). Staff see them read-only; a refusal is
  // shown and the choice goes back (a staff member saw "auto" as if saved while the server kept "approve").
  const { me } = useAuth();
  const owner = me?.isOwner !== false;
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<ApprovalRules>("/api/approvals").then(setRules);
  }, []);
  if (!rules) return null;
  const change = async (next: ApprovalRules) => {
    const before = rules;
    setRules(next);
    setError(null);
    try {
      setRules(await api<ApprovalRules>("/api/approvals", { method: "PUT", body: next }));
    } catch (e) {
      setRules(before);
      setError((e as Error).message);
      return;
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };
  const row = (key: keyof ApprovalRules, label: MessageKey, auto: MessageKey) => (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2">
      <span className="text-sm">{t(label)}</span>
      <Select aria-label={t(label)} className="w-48 py-1.5" disabled={!owner} value={rules[key]} onChange={(e) => change({ ...rules, [key]: e.target.value } as ApprovalRules)}>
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
      {!owner && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("setup.ownerOnly")}</p>}
      <ErrorText error={error} />
      {saved && <p className="text-sm text-emerald-700">{t("approvals.saved")}</p>}
    </Card>
  );
}
