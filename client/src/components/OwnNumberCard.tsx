import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input, Label } from "./ui";

type Status = {
  active: boolean;
  number: string;
  phoneNumber: string;
  canBuy: boolean;
  request: { displayName: string; source: string; number: string; status: string; at: number } | null;
};

/** The business's own WhatsApp number: the owner asks once, the platform registers it. */
export function OwnNumberCard() {
  const { t, info } = useI18n();
  const [s, setS] = useState<Status | null>(null);
  const [name, setName] = useState("");
  const [source, setSource] = useState<"phone" | "new" | "mine">("new");
  const [number, setNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Status>("/api/own-number").then((r) => {
      setS(r);
      setSource(r.phoneNumber ? "phone" : r.canBuy ? "new" : "mine");
    });
  }, []);
  if (!s) return null;
  const head = (
    <div>
      <h2 className="flex items-center gap-2 font-semibold"><MessageCircle className="size-4 text-brand-600" /> {t("ownNumber.title")}</h2>
      <p className="mt-1 text-sm text-slate-500">{t("ownNumber.hint")}</p>
    </div>
  );
  if (!s.active && !s.number)
    return (
      <Card className="space-y-2 p-5">
        {head}
        <p className="text-sm text-slate-600">
          {t("ownNumber.locked")} <a href="/plan" className="text-brand-600 underline">{t("plan.title")}</a>
        </p>
      </Card>
    );
  const send = async (fn: () => Promise<Status>) => {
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
  return (
    <Card className="space-y-4 p-5">
      {head}
      {s.number ? (
        <p className="text-sm text-emerald-700">{t("ownNumber.live", { number: s.number })}</p>
      ) : s.request ? (
        <div className="space-y-2">
          <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{t("ownNumber.pending", { name: s.request.displayName })}</p>
          <Button variant="ghost" loading={busy} onClick={() => send(() => api<Status>("/api/own-number", { method: "DELETE" }))}>{t("ownNumber.cancel")}</Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <Label hint={t("ownNumber.displayHint")}>{t("ownNumber.displayName")}</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </div>
          <div>
            <Label>{t("ownNumber.source")}</Label>
            <div className="space-y-1.5 text-sm">
              {s.phoneNumber && (
                <label className="flex items-center gap-2">
                  <input type="radio" name="src" className="accent-brand-600" checked={source === "phone"} onChange={() => setSource("phone")} />
                  {t("ownNumber.source.phone", { number: s.phoneNumber })}
                </label>
              )}
              {s.canBuy && (
                <label className="flex items-center gap-2">
                  <input type="radio" name="src" className="accent-brand-600" checked={source === "new"} onChange={() => setSource("new")} />
                  {t("ownNumber.source.new")}
                </label>
              )}
              <label className="flex items-center gap-2">
                <input type="radio" name="src" className="accent-brand-600" checked={source === "mine"} onChange={() => setSource("mine")} />
                {t("ownNumber.source.mine")}
              </label>
            </div>
            {source === "mine" && (
              <div className="mt-2">
                <Input dir="ltr" type="tel" value={number} onChange={(e) => setNumber(e.target.value)} placeholder={`${info.phonePrefix}…`} />
                <p className="mt-1 text-xs text-slate-500">{t("ownNumber.mineHint")}</p>
              </div>
            )}
          </div>
          <Button
            loading={busy}
            disabled={name.trim().length < 2 || (source === "mine" && !number.trim())}
            onClick={() => send(() => api<Status>("/api/own-number", { method: "POST", body: { displayName: name, source, number } }))}
          >
            {t("ownNumber.request")}
          </Button>
        </div>
      )}
      <ErrorText error={error} />
    </Card>
  );
}
