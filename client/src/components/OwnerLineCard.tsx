import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input, Label } from "./ui";

/** The owner's own WhatsApp number, their direct line to the team. */
export function OwnerLineCard() {
  const { t } = useI18n();
  const [phone, setPhone] = useState("");
  const [connected, setConnected] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brief, setBrief] = useState(true);
  useEffect(() => {
    api<{ enabled: boolean }>("/api/brief").then((d) => setBrief(d.enabled));
    api<{ phones: string[]; whatsapp: boolean }>("/api/owner-line").then((d) => {
      setPhone(d.phones[0] ?? "");
      setConnected(d.whatsapp);
    });
  }, []);
  const save = async () => {
    setError(null);
    setMsg(null);
    try {
      const d = await api<{ phones: string[] }>("/api/owner-line", { method: "PUT", body: { phones: phone.trim() ? [phone] : [] } });
      setPhone(d.phones[0] ?? "");
      setMsg(t("ownerLine.saved"));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Card className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><MessageCircle className="size-4 text-brand-600" /> {t("ownerLine.title")}</h2>
      <p className="text-sm text-slate-600">{t("ownerLine.text")}</p>
      <div>
        <Label>{t("ownerLine.phone")}</Label>
        <div className="flex gap-2">
          <Input dir="ltr" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="050-0000000" className="max-w-60" />
          <Button onClick={save}>{t("common.save")}</Button>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-brand-600"
          checked={brief}
          onChange={async (e) => {
            setBrief(e.target.checked);
            await api("/api/brief", { method: "PUT", body: { enabled: e.target.checked } });
          }}
        />
        {t("brief.toggle")}
      </label>
      {!connected && <p className="text-xs text-slate-500">{t("ownerLine.notConnected")}</p>}
      <ErrorText error={error} />
      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
    </Card>
  );
}
