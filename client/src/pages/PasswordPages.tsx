import { useEffect, useState } from "react";
import { NewPasswordField } from "../components/PasswordField";
import { Link, useLocation } from "wouter";
import { api, type ApiError } from "../lib/api";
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
  // Whose new password it is. An old link says so before anything is typed, not after.
  const [who, setWho] = useState<{ email: string; opened?: string; dead?: string } | null>(null);
  // An address nobody confirmed yet: did they open the account themselves? A yes keeps everything they connected.
  const [mine, setMine] = useState<boolean | null>(null);
  useEffect(() => {
    api<{ email: string; opened?: string }>(`/api/auth/reset/${encodeURIComponent(token)}`)
      .then(setWho)
      .catch((e: ApiError) => setWho({ email: "", dead: e.status === 400 ? e.message : undefined }));
  }, [token]);
  if (!who) return <Frame><Spinner /></Frame>;
  if (who.dead)
    return (
      <Frame>
        <h1 className="mb-3 text-xl font-bold">{t("auth.resetTitle")}</h1>
        <p className="mb-5 text-slate-600">{who.dead}</p>
        <Link href="/forgot" className="block rounded-lg bg-brand-600 px-4 py-2 text-center text-sm font-medium text-white">{t("auth.newLink")}</Link>
        <p className="mt-4 text-center text-sm"><Link href="/login" className="text-brand-600">{t("auth.backToLogin")}</Link></p>
      </Frame>
    );
  if (who.opened && mine === null)
    return (
      <Frame>
        <h1 className="mb-3 text-xl font-bold">{t("verify.askTitle")}</h1>
        <p className="mb-5 text-slate-600">{t("verify.askText", { email: `\u2068${who.email}\u2069`, who: who.opened })}</p>
        <div className="space-y-2">
          <Button className="w-full" onClick={() => setMine(true)}>{t("verify.mine")}</Button>
          <Button variant="secondary" className="w-full" onClick={() => setMine(false)}>{t("verify.notMine")}</Button>
        </div>
      </Frame>
    );
  return (
    <Frame>
      <h1 className="mb-1 text-xl font-bold">{t("auth.resetTitle")}</h1>
      {who.email && <p className="mb-4 text-sm text-slate-500"><bdi dir="ltr">{who.email}</bdi></p>}
      {mine === false && <p className="mb-4 text-sm text-slate-600">{t("verify.takeOver")}</p>}
      <form
        className="relative space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await api("/api/auth/reset", { body: { token, password, mine: mine === true } });
            await refresh();
            nav("/dashboard");
          } catch (err) {
            setError((err as Error).message);
            setBusy(false);
          }
        }}
      >
        {/* For the browser's keychain: without a name beside it, the new password was kept as a stranger's and the old one offered at the next sign-in. */}
        <input type="email" name="email" autoComplete="username" value={who.email} readOnly tabIndex={-1} aria-hidden className="sr-only" />
        <NewPasswordField value={password} onChange={setPassword} label={t("auth.newPassword")} context={{ email: who.email }} />
        <ErrorText error={error} />
        <Button type="submit" loading={busy} className="w-full">{t("auth.resetSubmit")}</Button>
      </form>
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
          <NewPasswordField value={form.password} onChange={(password) => setForm((f) => ({ ...f, password }))} context={{ email: form.email, name: form.name, business: info.workspace }} />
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
