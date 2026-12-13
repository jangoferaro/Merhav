import { useState } from "react";
import { Link } from "wouter";
import { PhoneOutgoing } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Logo } from "../components/Logo";
import { Button, Card, ErrorText, Input, Label } from "../components/ui";
import { NewPasswordField } from "../components/PasswordField";
import { waBold } from "./PersonalHome";

/** The personal assistant on her own (Israel): what she does, the price, and a short sign-up. */
export default function PersonalLanding() {
  const { t, locale } = useI18n();
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/register", { body: { ...form, workspaceName: form.name, locale, kind: "personal" } });
      // A full load, so the whole app starts with the new account (and its own menu).
      window.location.assign("/assistant");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="min-h-full bg-gradient-to-b from-brand-50 to-white">
      <div className="mx-auto max-w-5xl px-6 py-6">
        <div className="flex items-center justify-between">
          <Link href="/"><Logo className="text-2xl" /></Link>
          <Link href="/login" className="text-sm text-slate-600 hover:text-brand-600">{t("auth.login")}</Link>
        </div>
        <div className="mt-10 grid items-start gap-10 md:grid-cols-2">
          <section>
            <span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-sm text-brand-700 shadow-sm"><PhoneOutgoing className="size-4" /> {t("errand.assistant")}</span>
            <h1 className="mt-4 text-4xl font-extrabold leading-tight text-slate-900">{t("land.personal.title")}</h1>
            <p className="mt-4 text-lg text-slate-700">{t("land.personal.sub")}</p>
            <ul className="mt-6 space-y-2 text-[15px] text-slate-700">
              {(["b1", "b2", "b3", "b4"] as const).map((k) => <li key={k}>{waBold(t(`land.personal.${k}`))}</li>)}
            </ul>
            <p className="mt-6 text-xl font-bold text-slate-900">{t("land.personal.price")}</p>
          </section>
          <Card className="p-6">
            <h2 className="mb-1 text-xl font-bold">{t("land.personal.cta")}</h2>
            <p className="mb-5 text-sm text-slate-500">{t("land.personal.trialNote")}</p>
            <form onSubmit={submit} className="space-y-4">
              <div><Label>{t("land.personal.name")}</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={80} /></div>
              <div><Label>{t("auth.email")}</Label><Input type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
              <NewPasswordField value={form.password} onChange={(password) => setForm((f) => ({ ...f, password }))} context={{ email: form.email, name: form.name, business: form.name }} />
              <ErrorText error={error} />
              <Button type="submit" loading={busy} className="w-full">{t("land.personal.cta")}</Button>
              <p className="text-center text-xs text-slate-500">
                {t("auth.agreeBefore")} <a href="/legal/terms" target="_blank" rel="noreferrer" className="underline">{t("auth.terms")}</a> {t("auth.agreeAnd")}{" "}
                <a href="/legal/privacy" target="_blank" rel="noreferrer" className="underline">{t("auth.privacy")}</a>
                {t("auth.agreeAfter")}
              </p>
            </form>
          </Card>
        </div>
      </div>
    </main>
  );
}
