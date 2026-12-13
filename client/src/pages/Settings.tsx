import { useEffect, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Key, Trash2 } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { publicBase, useAuth } from "../lib/auth";
import { Button, Card, ErrorText, Input, Label, PageHeader, Select, Textarea } from "../components/ui";
import { LOCALE_OPTIONS, asLocale, useI18n } from "../lib/i18n";
import type { Locale } from "@shared/locale";
import { TeamSection } from "../components/TeamSection";
import { OwnerLineCard } from "../components/OwnerLineCard";
import { AssistantCard } from "../components/AssistantCard";
import { PhoneCard } from "../components/PhoneCard";
import { GoogleCard } from "../components/GoogleCard";
import { InvoicingCard } from "../components/InvoicingCard";
import { OwnNumberCard } from "../components/OwnNumberCard";
import { VoiceCloneCard } from "../components/VoiceCloneCard";
import { MeetingCard } from "../components/MeetingCard";
import { SocialCard } from "../components/SocialCard";
import { MemoriesCard } from "../components/MemoriesCard";
import { ApprovalsCard } from "../components/ApprovalsCard";
import { PrivacySection } from "../components/PrivacySection";
import { DeleteAccountCard } from "../components/DeleteAccountCard";
import { SignOutEverywhereCard } from "../components/SignOutEverywhereCard";
import { ChangePasswordCard } from "../components/PasswordField";

type ApiKey = { id: string; name: string; prefix: string; created_at: number };

export default function Settings() {
  const { me, refresh } = useAuth();
  const [name, setName] = useState(me?.workspace?.name ?? "");
  const [desc, setDesc] = useState(me?.workspace?.business_description ?? "");
  const { t, locked } = useI18n();
  const [locale, setLocale] = useState<Locale>(asLocale(me?.workspace?.locale));
  const [saved, setSaved] = useState(false);
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [keyName, setKeyName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const loadKeys = () => api<ApiKey[]>("/api/keys").then(setKeys);
  useEffect(() => {
    loadKeys();
  }, []);
  const base = publicBase(me);

  // A personal account: only what concerns the assistant and the account.
  if (me?.workspace?.kind === "personal")
    return (
      <div className="mx-auto max-w-3xl space-y-6 p-6">
        <PageHeader title={t("settings.title")} />
        <div id="whatsapp" className="scroll-mt-20"><OwnerLineCard personal /></div>
        <div id="assistant" className="scroll-mt-20"><AssistantCard personal /></div>
        <div id="google" className="scroll-mt-20"><GoogleCard /></div>
        <MemoriesCard />
        <div id="password" className="scroll-mt-20"><ChangePasswordCard /></div>
        <SignOutEverywhereCard />
        <DeleteAccountCard />
      </div>
    );

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <PageHeader title={t("settings.title")} />
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">{t("settings.business")}</h2>
        <div><Label>{t("settings.businessName")}</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div>
          <Label hint={t("settings.descriptionHint")}>{t("settings.description")}</Label>
          <Textarea rows={6} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={t("settings.descriptionPlaceholder")} />
        </div>
        {!locked && <div>
          <Label hint={t("settings.languageHint")}>{t("settings.language")}</Label>
          <Select className="max-w-xs" value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
            {LOCALE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </div>}
        <ErrorText error={error} />
        <div className="flex items-center gap-3">
          <Button
            onClick={async () => {
              try {
                await api("/api/workspace", { method: "PATCH", body: { name, business_description: desc, locale } });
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
      </Card>

      <div id="whatsapp" className="scroll-mt-20"><OwnerLineCard /></div>
      <div id="assistant" className="scroll-mt-20"><AssistantCard /></div>
      <PhoneCard />
      <div id="google" className="scroll-mt-20"><GoogleCard /></div>
      <SocialCard />
      <div id="invoicing" className="scroll-mt-20"><InvoicingCard /></div>
      <div id="own-number" className="scroll-mt-20"><OwnNumberCard /></div>
      <div id="voice" className="scroll-mt-20"><VoiceCloneCard /></div>
      <div id="video" className="scroll-mt-20"><MeetingCard always /></div>
      <MemoriesCard />
      <ApprovalsCard />
      <TeamSection />

      <PrivacySection />
      <div id="password" className="scroll-mt-20"><ChangePasswordCard /></div>
      <SignOutEverywhereCard />
      <DeleteAccountCard />

      {/* Platform admins only: business owners never see keys. */}
      {me?.user?.isAdmin && (
      <details className="rounded-2xl border border-slate-200 bg-white p-5">
        <summary className="cursor-pointer text-sm font-medium text-slate-600">{t("agent.tech.title")}</summary>
        <div className="mt-4">
      <div className="space-y-4 p-5">
        <h2 className="flex items-center gap-2 font-semibold"><Key className="size-4" /> {t("settings.apiKeys")}</h2>
        <p className="text-sm text-slate-500">
          {t("settings.apiText1")} <code dir="ltr">Authorization: Bearer &lt;key&gt;</code> {t("settings.apiText2")} <code dir="ltr">{base}/api</code>, {t("settings.apiText3")}{" "}
          <code dir="ltr">GET /api/apps</code>, <code dir="ltr">POST /api/apps/:id/records</code>, <code dir="ltr">POST /api/agents/:id/chat</code>.
        </p>
        <p className="text-sm text-slate-500">
          {t("settings.mcpText")} <code dir="ltr">{base}/api/mcp</code>
        </p>
        {newKey && (
          <div className="rounded-lg bg-amber-50 p-3 text-sm">
            {t("settings.newKey")}
            <code dir="ltr" className="mt-1 block break-all rounded bg-white p-2">{newKey}</code>
          </div>
        )}
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await api<{ key: string }>("/api/keys", { body: { name: keyName } });
            setNewKey(r.key);
            setKeyName("");
            loadKeys();
          }}
        >
          <Input value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder={t("settings.keyPlaceholder")} required />
          <Button type="submit">{t("common.create")}</Button>
        </form>
        <ul className="divide-y divide-slate-100">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center justify-between py-2 text-sm">
              <span>{k.name} <code dir="ltr" className="text-slate-400">{k.prefix}…</code></span>
              <span className="flex items-center gap-2 text-slate-400">
                {fmtDate(k.created_at)}
                <button onClick={async () => { if ((await confirmDialog(t("settings.revokeKey"), { danger: true }))) { await api(`/api/keys/${k.id}`, { method: "DELETE" }); loadKeys(); } }} className="hover:text-red-600"><Trash2 className="size-4" /></button>
              </span>
            </li>
          ))}
        </ul>
      </div>
        </div>
      </details>
      )}
    </div>
  );
}
