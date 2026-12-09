import { useEffect, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Phone } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText } from "./ui";

type Status = { number: string; ready: boolean; allowed: boolean; minutes: number };

/**
 * Phone answering in one click: the platform gives the business its own number and the owner forwards
 * their mobile to it with a standard GSM code (works with every Israeli and Italian carrier).
 */
export function PhoneCard() {
  const { t } = useI18n();
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Status>("/api/phone").then(setS).catch(() => setS(null));
  }, []);
  if (!s) return null;
  const act = async (fn: () => Promise<Status>) => {
    setBusy(true);
    setError(null);
    try {
      setS(await fn());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // Standard forwarding codes: **004* = when busy, unanswered or unreachable; **21* = always.
  const codes = s.number
    ? [
        { label: t("phone.card.whenNoAnswer"), code: `**004*${s.number}#` },
        { label: t("phone.card.always"), code: `**21*${s.number}#` },
        { label: t("phone.card.cancel"), code: "##002#" },
      ]
    : [];
  return (
    <Card className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Phone className="size-4 text-brand-600" /> {t("phone.card.title")}</h2>
      <p className="text-sm text-slate-600">{t("phone.card.text")}</p>
      {!s.number && !s.allowed && <p className="text-sm text-slate-500">{t("phone.card.notInPlan")}</p>}
      {!s.number && s.allowed && !s.ready && <p className="text-sm text-slate-500">{t("phone.card.notReady")}</p>}
      {!s.number && s.allowed && s.ready && (
        <Button onClick={() => act(() => api<Status>("/api/phone/activate", { method: "POST", body: {} }))} loading={busy}>
          {busy ? t("phone.card.activating") : t("phone.card.activate")}
        </Button>
      )}
      {s.number && (
        <div className="space-y-4">
          <div>
            <p className="text-xs text-slate-500">{t("phone.card.yourNumber")}</p>
            <p dir="ltr" className="text-xl font-bold tabular-nums rtl:text-end">{s.number}</p>
          </div>
          <div className="rounded-xl bg-brand-50 p-4">
            <p className="font-medium">{t("phone.card.forwardTitle")}</p>
            <p className="mt-1 text-sm text-slate-600">{t("phone.card.forwardText")}</p>
            <ul className="mt-3 space-y-2">
              {codes.map((c) => (
                <li key={c.code} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
                  <span className="text-sm">{c.label}</span>
                  <span className="flex items-center gap-2">
                    <code dir="ltr" className="text-sm">{c.code}</code>
                    <a href={`tel:${c.code.replace(/#/g, "%23")}`} className="rounded-md bg-brand-600 px-2.5 py-1 text-xs font-medium text-white">{t("phone.card.dial")}</a>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <button
            className="text-sm text-slate-500 underline"
            disabled={busy}
            onClick={async () => (await confirmDialog(t("phone.card.deactivateConfirm"), { danger: true })) && act(() => api<Status>("/api/phone", { method: "DELETE" }))}
          >
            {t("phone.card.deactivate")}
          </button>
        </div>
      )}
      <ErrorText error={error} />
    </Card>
  );
}
