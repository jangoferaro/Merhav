import { useEffect, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Key, MessageCircle, Plug, ShieldCheck, Store, Trash2, Users } from "lucide-react";
import { Link } from "wouter";
import type { MessageKey } from "@shared/i18n";
import { api, fmtDate } from "../lib/api";
import { publicBase, useAuth } from "../lib/auth";
import { useHash } from "../lib/place";
import { Button, Card, ErrorText, Input, Label, PageHeader, Select, Textarea, cn } from "../components/ui";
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
import { PauseCard } from "../components/Pause";
import { MuseCard } from "../components/Muse";
import { SocialCard } from "../components/SocialCard";
import { MemoriesCard } from "../components/MemoriesCard";
import { ApprovalsCard } from "../components/ApprovalsCard";
import { PrivacySection } from "../components/PrivacySection";
import { DeleteAccountCard } from "../components/DeleteAccountCard";
import { SignOutEverywhereCard } from "../components/SignOutEverywhereCard";
import { ChangePasswordCard } from "../components/PasswordField";

/** The categories, and what else in the address leads to each: every card keeps the link it always had. */
const PLACES = [
  { key: "business", icon: Store, holds: [] },
  { key: "phone", icon: MessageCircle, holds: ["whatsapp", "own-number", "assistant", "voice", "video"] },
  { key: "links", icon: Plug, holds: ["muse", "google", "social", "invoicing"] },
  { key: "team", icon: Users, holds: ["pause"] },
  { key: "account", icon: ShieldCheck, holds: ["password"] },
] as const;
const placeOf = (hash: string) => {
  const p = PLACES.find((x) => x.key === hash || (x.holds as readonly string[]).includes(hash));
  // Back from connecting Google or Facebook: to where the answer is written.
  const back = new URLSearchParams(window.location.search);
  return p?.key ?? (back.has("google") || back.has("meta") ? "links" : "business");
};

type ApiKey = { id: string; name: string; prefix: string; created_at: number };

export default function Settings() {
  const { me, refresh } = useAuth();
  const [name, setName] = useState(me?.workspace?.name ?? "");
  const [desc, setDesc] = useState(me?.workspace?.business_description ?? "");
  const { t, locked } = useI18n();
  const hash = useHash();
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

  const business = (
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
  );
  const at = placeOf(hash);
  return (
    <div className="mx-auto max-w-5xl p-4 md:p-6">
      <PageHeader title={t("settings.title")} />
      <div className="gap-8 md:grid md:grid-cols-[13rem_minmax(0,1fr)]">
        <nav aria-label={t("settings.title")} className="mb-5 flex flex-wrap gap-2 self-start md:sticky md:top-6 md:mb-0 md:flex-col md:gap-0.5">
          {PLACES.map((p) => (
            <Link key={p.key} href={`/settings#${p.key}`} aria-current={at === p.key ? "true" : undefined} className={cn("flex items-center gap-2.5 rounded-lg border px-3 py-2 text-[15px] font-medium transition-colors md:border-transparent", at === p.key ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200 bg-white text-slate-700 hover:text-slate-900 md:bg-transparent md:hover:bg-white")}>
              <p.icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden /> {t(`settings.place.${p.key}` as MessageKey)}
            </Link>
          ))}
        </nav>
        <div className="group min-w-0 space-y-6">
          {at === "business" && business}
          {at === "phone" && (
            <>
              <div id="whatsapp" className="scroll-mt-20"><OwnerLineCard /></div>
              <div id="own-number" className="scroll-mt-20"><OwnNumberCard /></div>
              <PhoneCard />
              <div id="assistant" className="scroll-mt-20"><AssistantCard /></div>
              <div id="voice" className="scroll-mt-20"><VoiceCloneCard /></div>
              <div id="video" className="scroll-mt-20"><MeetingCard always /></div>
            </>
          )}
          {at === "links" && (
            <>
              <div id="muse" className="scroll-mt-20"><MuseCard /></div>
              <div id="google" className="scroll-mt-20"><GoogleCard /></div>
              <div id="social" className="scroll-mt-20"><SocialCard /></div>
              <div id="invoicing" className="scroll-mt-20"><InvoicingCard /></div>
              {/* Each card is there only when there is something to connect to. */}
              <Card className="late p-5 text-slate-600 group-has-[h2]:hidden">{t("settings.noLinks")}</Card>
            </>
          )}
          {at === "team" && (
            <>
              <ApprovalsCard />
              <TeamSection />
              <MemoriesCard />
              <PauseCard />
            </>
          )}
          {at === "account" && (
            <>
              <div id="password" className="scroll-mt-20"><ChangePasswordCard /></div>
              <SignOutEverywhereCard />
              <PrivacySection />
              <DeleteAccountCard />
            </>
          )}
      {/* Platform admins only: business owners never see keys. */}
      {at === "account" && me?.user?.isAdmin && (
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
      </div>
    </div>
  );
}
