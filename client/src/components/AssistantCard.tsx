import { useEffect, useState } from "react";
import { Link } from "wouter";
import { PhoneOutgoing, Lock } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input } from "./ui";

type Field = { key: string; set: boolean; value: string };
type Calls = { active: boolean; ready: boolean; used: number; quota: number };

/**
 * Nirit (Camilla in Italy), the owner's assistant who calls for them: how to ask her, the calls left,
 * and the personal details she may give on a call. Owner only. Saved values come back masked and the
 * inputs start empty: typing replaces a value, the full one is never shown again.
 */
export function AssistantCard({ personal = false }: { personal?: boolean }) {
  const { t } = useI18n();
  const [fields, setFields] = useState<Field[] | null>(null);
  const [calls, setCalls] = useState<Calls | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ fields: Field[]; calls: Calls }>("/api/owner-profile")
      .then((d) => {
        setFields(d.fields);
        setCalls(d.calls);
      })
      .catch(() => setFields(null));
  }, []);
  if (!fields || !calls) return null;
  const save = async () => {
    setError(null);
    setMsg(null);
    try {
      const values = Object.fromEntries(Object.entries(draft).filter(([, v]) => v.trim()));
      const d = await api<{ fields: Field[] }>("/api/owner-profile", { method: "PUT", body: { values } });
      setFields(d.fields);
      setDraft({});
      setMsg(t("errand.card.saved"));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const clear = async (key?: string) => {
    setError(null);
    setMsg(null);
    try {
      const d = key
        ? await api<{ fields: Field[] }>("/api/owner-profile", { method: "PUT", body: { values: { [key]: null } } })
        : await api<{ fields: Field[] }>("/api/owner-profile", { method: "DELETE" });
      setFields(d.fields);
      setDraft({});
      if (!key) setMsg(t("errand.card.deleted"));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Card className="space-y-4 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><PhoneOutgoing className="size-4 text-brand-600" /> {t("errand.card.title")}</h2>
      <p className="text-sm text-slate-700">{t("errand.card.intro")}</p>
      {!personal && <p className="text-sm text-slate-600">{t("errand.card.how")}</p>}
      {personal ? null : calls.active ? (
        <p className="text-sm font-medium text-slate-800">{t("errand.card.calls", { used: calls.used, quota: calls.quota })}</p>
      ) : (
        <p className="text-sm text-slate-600">
          {t("errand.card.off")} <Link href="/plan" className="text-brand-600 underline">{t("meters.more")}</Link>
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.key} className={f.key === "extra" ? "sm:col-span-2" : ""}>
            <label htmlFor={`pf-${f.key}`} className="mb-1 block text-sm font-medium text-slate-700">{t(`errand.field.${f.key}` as MessageKey)}</label>
            <div className="flex gap-2">
              <Input
                id={`pf-${f.key}`}
                autoComplete="off"
                value={draft[f.key] ?? ""}
                placeholder={f.value}
                dir={f.key === "fullName" || f.key === "address" || f.key === "extra" || f.key === "healthFund" ? undefined : "ltr"}
                onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
              />
              {f.set && (
                <button type="button" onClick={() => clear(f.key)} className="text-xs text-slate-500 underline" aria-label={`${t("common.delete")} ${t(`errand.field.${f.key}` as MessageKey)}`}>
                  {t("common.delete")}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      {fields.some((f) => f.set) && <p className="flex items-center gap-1.5 text-xs text-slate-500"><Lock className="size-3.5 shrink-0" /> {t("errand.card.keep")}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={!Object.values(draft).some((v) => v.trim())}>{t("common.save")}</Button>
        {fields.some((f) => f.set) && (
          <button type="button" onClick={() => clear()} className="text-sm text-red-600 underline">{t("errand.card.deleteAll")}</button>
        )}
        {msg && <span className="text-sm text-emerald-700" role="status">{msg}</span>}
      </div>
      <ErrorText error={error} />
    </Card>
  );
}
