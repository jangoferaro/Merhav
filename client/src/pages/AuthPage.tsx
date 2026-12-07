import { useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Logo } from "../components/Logo";
import { Button, Card, ErrorText, Input, Label, Select } from "../components/ui";
import { LanguageSelect } from "../components/LanguageSelect";
import { LOCALE_OPTIONS, useI18n } from "../lib/i18n";
import type { Locale } from "@shared/locale";

export default function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { refresh } = useAuth();
  const { t, locale, setLocale, locked } = useI18n();
  const [form, setForm] = useState({ name: "", email: "", password: "", workspaceName: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(mode === "login" ? "/api/auth/login" : "/api/auth/register", { body: mode === "login" ? form : { ...form, locale } });
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <Link href="/"><Logo className="text-3xl" /></Link>
        </div>
        {mode === "login" && (
          <div className="mb-3 flex justify-end">
            <LanguageSelect />
          </div>
        )}
        <Card className="p-6">
          <h1 className="mb-5 text-xl font-bold">{mode === "login" ? t("auth.login") : t("auth.register")}</h1>
          <form onSubmit={submit} className="space-y-4">
            {mode === "register" && (
              <>
                <div><Label>{t("auth.yourName")}</Label><Input value={form.name} onChange={set("name")} required /></div>
                <div><Label>{t("auth.businessName")}</Label><Input value={form.workspaceName} onChange={set("workspaceName")} required /></div>
                {!locked && <div>
                  <Label hint={t("auth.workspaceLanguageHint")}>{t("auth.workspaceLanguage")}</Label>
                  <Select value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
                    {LOCALE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                </div>}
              </>
            )}
            <div><Label>{t("auth.email")}</Label><Input type="email" dir="ltr" value={form.email} onChange={set("email")} required /></div>
            <div><Label hint={mode === "register" ? t("auth.passwordHint") : undefined}>{t("auth.password")}</Label><Input type="password" dir="ltr" value={form.password} onChange={set("password")} required minLength={mode === "register" ? 8 : 1} /></div>
            <ErrorText error={error} />
            <Button type="submit" loading={busy} className="w-full">{mode === "login" ? t("auth.submitLogin") : t("auth.submitRegister")}</Button>
            {mode === "login" && (
              <p className="text-center text-sm"><Link href="/forgot" className="text-slate-500 hover:text-brand-600">{t("auth.forgot")}</Link></p>
            )}
          </form>
          <p className="mt-4 text-center text-sm text-slate-500">
            {mode === "login" ? <>{t("auth.noAccount")} <Link href="/register" className="text-brand-600">{t("auth.toRegister")}</Link></> : <>{t("auth.haveAccount")} <Link href="/login" className="text-brand-600">{t("auth.toLogin")}</Link></>}
          </p>
        </Card>
      </div>
    </main>
  );
}
