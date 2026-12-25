import { useEffect, useState } from "react";
import { NewPasswordField, PasswordInput } from "../components/PasswordField";
import { Link } from "wouter";
import { api } from "../lib/api";
import { CAME_FROM } from "../lib/cameFrom";
import { useAuth } from "../lib/auth";
import { Logo } from "../components/Logo";
import { Button, Card, ErrorText, Input, Label, Select } from "../components/ui";
import { LanguageSelect } from "../components/LanguageSelect";
import { LOCALE_OPTIONS, useI18n } from "../lib/i18n";
import type { Locale } from "@shared/locale";

export default function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { refresh } = useAuth();
  const { t, locale, setLocale, locked, brand } = useI18n();
  const [form, setForm] = useState({ name: "", email: "", password: "", workspaceName: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);
  useEffect(() => {
    api<{ available: boolean }>("/api/auth/google/available").then((d) => setGoogle(d.available)).catch(() => {});
  }, []);
  const googleError = new URLSearchParams(location.search).get("google");
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(mode === "login" ? "/api/auth/login" : "/api/auth/register", { body: mode === "login" ? form : { ...form, locale, cameFrom: CAME_FROM } });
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
          {mode === "login" && new URLSearchParams(location.search).get("ended") === "1" && (
            <p role="status" className="mb-5 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">{t("auth.ended")}</p>
          )}
          {google && (
            <>
              <a
                href={`/api/auth/google?from=${encodeURIComponent(JSON.stringify(CAME_FROM))}`}
                className="flex w-full items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white px-4 py-2.5 font-medium text-slate-800 transition hover:bg-slate-50"
              >
                <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
                  <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
                  <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                  <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                  <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
                </svg>
                {t("auth.google")}
              </a>
              <div className="my-4 flex items-center gap-3 text-xs text-slate-400">
                <span className="h-px flex-1 bg-slate-200" /> {t("auth.or")} <span className="h-px flex-1 bg-slate-200" />
              </div>
            </>
          )}
          {googleError && googleError !== "cancelled" && <p className="mb-3 text-sm text-red-700">{t("auth.googleFailed")}</p>}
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
            {mode === "register" ? (
              <NewPasswordField value={form.password} onChange={(password) => setForm((f) => ({ ...f, password }))} context={{ email: form.email, name: form.name, business: form.workspaceName }} />
            ) : (
              <div><Label>{t("auth.password")}</Label><PasswordInput autoComplete="current-password" value={form.password} onChange={set("password")} required /></div>
            )}
            <ErrorText error={error} />
            <Button type="submit" loading={busy} className="w-full">{mode === "login" ? t("auth.submitLogin") : t("auth.submitRegister")}</Button>
            {mode === "register" && (
              // The terms and the privacy notice, available when the details are collected (GDPR art. 13; Israeli privacy law).
              <p className="text-center text-xs text-slate-500">
                {t("auth.agreeBefore")}{" "}
                <a href={brand.key === "aiuto" ? "/note-legali/termini" : "/legal/terms"} target="_blank" rel="noreferrer" className="underline">{t("auth.terms")}</a>{" "}
                {t("auth.agreeAnd")}{" "}
                <a href={brand.key === "aiuto" ? "/privacy-policy" : "/legal/privacy"} target="_blank" rel="noreferrer" className="underline">{t("auth.privacy")}</a>
                {t("auth.agreeAfter")}
              </p>
            )}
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
