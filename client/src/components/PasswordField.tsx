import { useState, type InputHTMLAttributes } from "react";
import { Link } from "wouter";
import { Check, Eye, EyeOff, LockKeyhole } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { passwordProblem, PASSWORD_MIN, type PasswordContext } from "@shared/password";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input, Label } from "./ui";

/** A password, with a way to look at what was typed: a slip of the finger was found out only by "wrong password". */
export function PasswordInput(p: Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className" | "dir">) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  const Icon = shown ? EyeOff : Eye;
  return (
    <div className="relative" dir="ltr">
      <Input {...p} type={shown ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} className="pe-11" />
      <button type="button" onClick={() => setShown(!shown)} aria-label={t(shown ? "auth.hidePassword" : "auth.showPassword")} className="absolute inset-y-0 end-0 grid w-11 place-items-center rounded-e-lg text-slate-500 hover:text-slate-800">
        <Icon className="size-5" />
      </button>
    </div>
  );
}

/**
 * A new password with the same check the server makes, said while typing: the hint first, then
 * what is wrong with it, then a calm "strong password". No surprises on submit.
 */
export function NewPasswordField({ value, onChange, context, label }: { value: string; onChange: (v: string) => void; context?: PasswordContext; label?: string }) {
  const { t } = useI18n();
  const problem = value ? passwordProblem(value, context) : null;
  // Too short is the hint itself until they have typed enough; other problems are said at once.
  const say = !value || (problem === "err.passwordShort" && [...value].length < PASSWORD_MIN) ? null : problem;
  return (
    <div>
      <Label>{label ?? t("auth.password")}</Label>
      <PasswordInput autoComplete="new-password" minLength={PASSWORD_MIN} value={value} onChange={(e) => onChange(e.target.value)} required aria-describedby="pw-hint" />
      <p id="pw-hint" aria-live="polite" className={say ? "mt-1 text-sm text-red-600" : value && !problem ? "mt-1 flex items-center gap-1 text-sm text-emerald-700" : "mt-1 text-sm text-slate-500"}>
        {say ? t(say as MessageKey) : value && !problem ? (<><Check className="size-4" /> {t("auth.passwordGood")}</>) : t("auth.passwordHint")}
      </p>
    </div>
  );
}

/** The owner changes their password here; the banner for a weak password links to it. */
export function ChangePasswordCard() {
  const { t } = useI18n();
  const { me, refresh } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const context = { email: me?.user?.email, name: me?.user?.name, business: me?.workspace?.name };
  return (
    <Card className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><LockKeyhole className="size-4" /> {t("account.passwordTitle")}</h2>
      <p className="text-sm text-slate-600">{t("account.passwordText")}</p>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (passwordProblem(next, context)) return;
          setBusy(true);
          setError(null);
          try {
            await api("/api/auth/password", { body: { current, password: next } });
            setDone(true);
            setCurrent("");
            setNext("");
            await refresh();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div><Label>{t("account.passwordCurrent")}</Label><PasswordInput autoComplete="current-password" value={current} onChange={(e) => { setCurrent(e.target.value); setDone(false); }} required /></div>
        <NewPasswordField value={next} onChange={(v) => { setNext(v); setDone(false); }} context={context} label={t("auth.newPassword")} />
        <ErrorText error={error} />
        <div className="flex items-center gap-3">
          <Button type="submit" loading={busy}>{t("account.passwordSave")}</Button>
          {done && <span className="text-sm text-emerald-700">{t("account.passwordSaved")}</span>}
        </div>
      </form>
      <p className="text-xs text-slate-500"><Link href="/forgot" className="underline">{t("account.passwordGoogle")}</Link></p>
    </Card>
  );
}
