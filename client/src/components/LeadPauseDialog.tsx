import { useEffect, useState } from "react";
import type { MessageKey } from "@shared/i18n";
import { useI18n } from "../lib/i18n";
import { Button, ErrorText, Modal } from "./ui";

/** The word the server checks before it pauses the team lead (server/routes/agents.ts, LEAD_CONFIRM). */
export const LEAD_CONFIRM = "pause_team_lead";

export type Lead = { id: string; name: string; widget_enabled?: boolean | number };

/**
 * 7D.16-M4, owner decision: "אפשר לבעל העסק להשהות את המנכ"לית לאחר הסבר ברור על ההשלכות ואישורו."
 * What stops and what goes on while the team lead is paused (each line taken from the code: the owner's
 * WhatsApp and chat go to her, she hands the owner's requests to the team, her routines, the video meeting;
 * the brief and alerts are written by the system and still arrive). The pause button stays off until the
 * owner ticks "I understand"; the server refuses a pause of the team lead without that confirmation.
 */
export function LeadPauseDialog({ lead, open, onCancel, onConfirm }: { lead: Lead | null; open: boolean; onCancel: () => void; onConfirm: () => Promise<void> }) {
  const { t } = useI18n();
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setOk(false);
      setError(null);
    }
  }, [open]);
  if (!lead) return null;
  const name = lead.name.split(" · ")[0];
  const stops: MessageKey[] = ["agent.lead.stop.whatsapp", "agent.lead.stop.chat", "agent.lead.stop.delegate", "agent.lead.stop.routines", "agent.lead.stop.meeting"];
  if (lead.widget_enabled) stops.push("agent.lead.stop.customers");
  const goes: MessageKey[] = ["agent.lead.go.team", "agent.lead.go.brief", "agent.lead.go.approvals", "agent.lead.go.kept"];
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onCancel} title={t("agent.lead.title", { name })}>
      <div className="space-y-4 text-sm" data-testid="lead-pause">
        <p className="text-slate-700">{t("agent.lead.intro", { name })}</p>
        <div>
          <h3 className="mb-1.5 font-semibold text-red-700">{t("agent.lead.stops")}</h3>
          <ul className="list-disc space-y-1.5 ps-5 text-slate-700">
            {stops.map((k) => (
              <li key={k}>{t(k)}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-1.5 font-semibold text-emerald-700">{t("agent.lead.continues")}</h3>
          <ul className="list-disc space-y-1.5 ps-5 text-slate-700">
            {goes.map((k) => (
              <li key={k}>{t(k)}</li>
            ))}
          </ul>
        </div>
        <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-3">
          <input type="checkbox" className="mt-0.5" checked={ok} onChange={(e) => setOk(e.target.checked)} />
          <span>{t("agent.lead.understand")}</span>
        </label>
        <ErrorText error={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>{t("common.cancel")}</Button>
          <Button variant="danger" disabled={!ok} loading={busy} onClick={confirm}>{t("agent.lead.confirm", { name })}</Button>
        </div>
      </div>
    </Modal>
  );
}
