import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input, Label } from "./ui";

const FIELDS = [
  { key: "legal_name", label: "settings.privacy.legalName" },
  { key: "vat_id", label: "settings.privacy.vatId", ltr: true },
  { key: "address", label: "settings.privacy.address" },
  { key: "privacy_email", label: "settings.privacy.email", ltr: true, type: "email" },
  { key: "privacy_url", label: "settings.privacy.url", ltr: true, type: "url", hint: "settings.privacy.urlHint" },
] as const;
type Key = (typeof FIELDS)[number]["key"];

/** The business's details as data controller, used by the privacy notice of forms and the widget. Owners only. */
export function PrivacySection() {
  const { me, refresh } = useAuth();
  const { t } = useI18n();
  const w = me?.workspace;
  const [values, setValues] = useState<Record<Key, string>>(() => Object.fromEntries(FIELDS.map((f) => [f.key, w?.[f.key] ?? ""])) as Record<Key, string>);
  const [marketing, setMarketing] = useState(!!w?.marketing_consent);
  const [owner, setOwner] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ myRole: string | null }>("/api/team").then((r) => setOwner(r.myRole === "owner")).catch(() => {});
  }, []);
  if (!w) return null;
  return (
    <Card className="space-y-4 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-4" /> {t("settings.privacy.title")}</h2>
      <p className="text-sm text-slate-500">{t("settings.privacy.intro")}</p>
      <fieldset disabled={!owner} className="grid gap-4 md:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.key} className={f.key === "privacy_url" || f.key === "address" ? "md:col-span-2" : ""}>
            <Label hint={"hint" in f ? t(f.hint) : undefined}>{t(f.label)}</Label>
            <Input
              type={"type" in f ? f.type : "text"}
              dir={"ltr" in f ? "ltr" : undefined}
              value={values[f.key]}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
            />
          </div>
        ))}
        <label className="flex items-start gap-2 text-sm md:col-span-2">
          <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
          {t("settings.privacy.marketing")}
        </label>
      </fieldset>
      {!owner && <p className="text-sm text-amber-700">{t("settings.privacy.ownerOnly")}</p>}
      <ErrorText error={error} />
      {owner && (
        <div className="flex items-center gap-3">
          <Button
            onClick={async () => {
              setError(null);
              try {
                await api("/api/workspace", { method: "PATCH", body: { name: w.name, business_description: w.business_description, ...values, marketing_consent: marketing } });
                await refresh();
                setSaved(true);
                setTimeout(() => setSaved(false), 2000);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            {t("common.save")}
          </Button>
          {saved && <span className="text-sm text-emerald-600">{t("common.saved")}</span>}
        </div>
      )}
    </Card>
  );
}
