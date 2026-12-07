import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { Logo } from "../components/Logo";
import { Button, Card, ErrorText, Input, Label, Spinner } from "../components/ui";

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <Link href="/"><Logo className="text-3xl" /></Link>
        </div>
        <Card className="p-6">{children}</Card>
      </div>
    </main>
  );
}

export function ForgotPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ mailConfigured: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <Frame>
      <h1 className="mb-2 text-xl font-bold">{t("auth.forgotTitle")}</h1>
      {done ? (
        <p className="text-slate-600">{done.mailConfigured ? t("auth.forgotSent") : t("auth.forgotNoMail")}</p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              setDone(await api("/api/auth/forgot", { body: { email } }));
            } catch (err) {
              setError((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="text-sm text-slate-500">{t("auth.forgotText")}</p>
          <div><Label>{t("auth.email")}</Label><Input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
          <ErrorText error={error} />
          <Button type="submit" loading={busy} className="w-full">{t("auth.forgotSend")}</Button>
        </form>
      )}
      <p className="mt-4 text-center text-sm"><Link href="/login" className="text-brand-600">{t("auth.backToLogin")}</Link></p>
    </Frame>
  );
}

export function ResetPage({ token }: { token: string }) {
  const { t } = useI18n();
  const { refresh } = useAuth();
  const [, nav] = useLocation();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Frame>
      <h1 className="mb-4 text-xl font-bold">{t("auth.resetTitle")}</h1>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api("/api/auth/reset", { body: { token, password } });
            await refresh();
            nav("/dashboard");
          } catch (err) {
            setError((err as Error).message);
            setBusy(false);
          }
        }}
      >
        <div><Label hint={t("auth.passwordHint")}>{t("auth.newPassword")}</Label><Input type="password" dir="ltr" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
        <ErrorText error={error} />
        <Button type="submit" loading={busy} className="w-full">{t("auth.resetSubmit")}</Button>
      </form>
      <p className="mt-4 text-center text-sm"><Link href="/forgot" className="text-brand-600">{t("auth.forgot")}</Link></p>
    </Frame>
  );
}

export function InvitePage({ token }: { token: string }) {
  const { t } = useI18n();
  const { me, refresh } = useAuth();
  const [, nav] = useLocation();
  const [info, setInfo] = useState<{ workspace: string; email: string } | null | "invalid">(null);
  const [form, setForm] = useState({ name: "", email: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ workspace: string; email: string }>(`/api/invites/${token}`)
      .then((i) => {
        setInfo(i);
        setForm((f) => ({ ...f, email: i.email }));
      })
      .catch(() => setInfo("invalid"));
  }, [token]);
  if (info === null || !me) return <Spinner />;
  if (info === "invalid") return <Frame><p className="text-slate-600">{t("invite.invalid")}</p></Frame>;

  const accept = async (body: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/invites/${token}/accept`, { body });
      await refresh();
      nav("/dashboard");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  return (
    <Frame>
      <h1 className="mb-4 text-xl font-bold">{t("invite.title", { workspace: info.workspace })}</h1>
      {me.user ? (
        <>
          <p className="mb-4 text-sm text-slate-500">{t("invite.loggedInText")}</p>
          <ErrorText error={error} />
          <Button loading={busy} className="w-full" onClick={() => accept({})}>{t("invite.joinAsMe")}</Button>
        </>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            accept(form);
          }}
        >
          <div><Label>{t("auth.yourName")}</Label><Input value={form.name} onChange={set("name")} required /></div>
          <div><Label>{t("auth.email")}</Label><Input type="email" dir="ltr" value={form.email} onChange={set("email")} readOnly={!!info.email} required /></div>
          <div><Label hint={t("auth.passwordHint")}>{t("auth.password")}</Label><Input type="password" dir="ltr" minLength={8} value={form.password} onChange={set("password")} required /></div>
          <ErrorText error={error} />
          <Button type="submit" loading={busy} className="w-full">{t("invite.createAccount")}</Button>
          <p className="text-center text-sm text-slate-500">
            {t("invite.haveAccount")}{" "}
            <Link href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`} className="text-brand-600">{t("invite.loginFirst")}</Link>
          </p>
        </form>
      )}
    </Frame>
  );
}
