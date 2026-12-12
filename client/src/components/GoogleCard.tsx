import { useEffect, useState } from "react";
import { CalendarCheck } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText } from "./ui";

type Status = { available: boolean; connected: boolean; email: string; calendar: boolean; gmail: boolean; business?: boolean; offerGmail?: boolean; gmailPending?: boolean; offerBusiness?: boolean; error: string; owner?: boolean };

/** Google Calendar (busy times + bookings) and, optionally, Gmail (summaries and drafts). */
export function GoogleCard() {
  const { t } = useI18n();
  const [s, setS] = useState<Status | null>(null);
  const [gmail, setGmail] = useState(false);
  const [business, setBusiness] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const result = new URLSearchParams(location.search).get("google");
  useEffect(() => {
    api<Status>("/api/google").then((d) => {
      setS(d);
      setGmail(d.gmail);
      setBusiness(!!d.business);
    });
  }, []);
  if (!s || !s.available || s.owner === false) return null;
  const connect = async () => {
    setError(null);
    try {
      const { url } = await api<{ url: string }>("/api/google/connect", { body: { gmail, business } });
      location.href = url;
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Card className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><CalendarCheck className="size-4 text-brand-600" /> {t("google.title")}</h2>
      <p className="text-sm text-slate-600">{t("google.text")}</p>
      {s.connected && (
        <p className="text-sm">
          {t("google.connectedAs", { email: s.email })} · {t("google.calendarOn")}
          {s.gmail && ` · ${t("google.gmailOn")}`}
          {s.business && ` · ${t("google.businessOn")}`}
        </p>
      )}
      {s.error && <p className="text-sm text-amber-800">{t("google.reconnect")}</p>}
      {result === "failed" && <p className="text-sm text-red-700">{t("google.failed")}</p>}
      {(s.offerGmail || s.gmail) && <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={gmail} onChange={(e) => setGmail(e.target.checked)} />
        {t("google.gmailOption")}
      </label>}
      {gmail && s.gmailPending && <p className="text-xs text-slate-600">{t("google.gmailPending")}</p>}
      {(s.offerBusiness || s.business) && <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={business} onChange={(e) => setBusiness(e.target.checked)} />
        {t("google.businessOption")}
      </label>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={connect}>{s.connected ? t("google.update") : t("google.connect")}</Button>
        {s.connected && (
          <Button variant="secondary" onClick={async () => setS({ ...(await api<Status>("/api/google", { method: "DELETE" })), owner: true })}>
            {t("google.disconnect")}
          </Button>
        )}
      </div>
      <ErrorText error={error} />
    </Card>
  );
}
