import { useEffect, useState } from "react";
import { MessageCircle } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input, Label } from "./ui";

/** Noa on WhatsApp: the owner's own number, their whole line to the business. */
export function OwnerLineCard({ personal = false }: { personal?: boolean }) {
  const { t } = useI18n();
  const [phone, setPhone] = useState("");
  const [connected, setConnected] = useState(true);
  const [line, setLine] = useState("");
  const [code, setCode] = useState("");
  const [linked, setLinked] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brief, setBrief] = useState(true);
  useEffect(() => {
    if (!personal) api<{ enabled: boolean }>("/api/brief").then((d) => setBrief(d.enabled));
    api<{ phones: string[]; whatsapp: boolean; line?: string; code: string; connected: boolean }>("/api/owner-line").then((d) => {
      setPhone(d.phones[0] ?? "");
      setConnected(d.whatsapp);
      setLine(d.line ?? "");
      setCode(d.code);
      setLinked(d.connected);
    });
  }, []);
  const save = async () => {
    setError(null);
    setMsg(null);
    try {
      const d = await api<{ phones: string[] }>("/api/owner-line", { method: "PUT", body: { phones: phone.trim() ? [phone] : [] } });
      setPhone(d.phones[0] ?? "");
      setLinked(false);
      setMsg(t(personal ? "personal.line.saved" : "ownerLine.saved"));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Card className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><MessageCircle className="size-4 text-brand-600" /> {t(personal ? "personal.line.title" : "ownerLine.title")}</h2>
      {!personal && <ul className="space-y-1 text-sm text-slate-700">
        <li>{t("ownerLine.do1")}</li>
        <li>{t("ownerLine.do2")}</li>
        <li>{t("ownerLine.do3")}</li>
      </ul>}
      <div>
        <Label>{t("ownerLine.phone")}</Label>
        <div className="flex gap-2">
          <Input dir="ltr" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("common.phoneSample")} className="max-w-60" />
          <Button onClick={save}>{t("common.save")}</Button>
        </div>
      </div>
      {!personal && <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-brand-600"
          checked={brief}
          onChange={async (e) => {
            setBrief(e.target.checked);
            await api("/api/brief", { method: "PUT", body: { enabled: e.target.checked } });
          }}
        />
        <span className="min-w-0">
          <span className="block font-medium">{t("brief.toggle")}</span>
          <span className="block text-slate-500">{t("brief.toggleHint")}</span>
        </span>
      </label>}
      {connected && line && phone.trim() && (
        <a
          href={`https://wa.me/${line}?text=${encodeURIComponent(`${t(personal ? "personal.line.firstText" : "ownerLine.firstText")}${code ? ` 🔑${code}` : ""}`)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <MessageCircle className="size-4" /> {t(personal ? "personal.line.open" : "ownerLine.open")}
        </a>
      )}
      {connected && line && phone.trim() && !linked && <p className="text-xs text-slate-600">{t("ownerLine.verifyHint")}</p>}
      {!connected && <p className="text-xs text-slate-500">{t("ownerLine.notConnected")}</p>}
      <ErrorText error={error} />
      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
    </Card>
  );
}
