import { useState } from "react";
import { Link } from "wouter";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Logo } from "../components/Logo";
import { Button, Card, ErrorText, Input, Label } from "../components/ui";

export default function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { refresh } = useAuth();
  const [form, setForm] = useState({ name: "", email: "", password: "", workspaceName: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(mode === "login" ? "/api/auth/login" : "/api/auth/register", { body: form });
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <Link href="/"><Logo className="text-3xl" /></Link>
        </div>
        <Card className="p-6">
          <h1 className="mb-5 text-xl font-bold">{mode === "login" ? "התחברות" : "פתיחת חשבון"}</h1>
          <form onSubmit={submit} className="space-y-4">
            {mode === "register" && (
              <>
                <div><Label>השם שלך</Label><Input value={form.name} onChange={set("name")} required /></div>
                <div><Label>שם העסק</Label><Input value={form.workspaceName} onChange={set("workspaceName")} required /></div>
              </>
            )}
            <div><Label>מייל</Label><Input type="email" dir="ltr" value={form.email} onChange={set("email")} required /></div>
            <div><Label hint={mode === "register" ? "8 תווים לפחות" : undefined}>סיסמה</Label><Input type="password" dir="ltr" value={form.password} onChange={set("password")} required minLength={mode === "register" ? 8 : 1} /></div>
            <ErrorText error={error} />
            <Button type="submit" loading={busy} className="w-full">{mode === "login" ? "כניסה" : "יצירת חשבון"}</Button>
          </form>
          <p className="mt-4 text-center text-sm text-slate-500">
            {mode === "login" ? <>אין לך חשבון? <Link href="/register" className="text-brand-600">להרשמה</Link></> : <>כבר רשומים? <Link href="/login" className="text-brand-600">להתחברות</Link></>}
          </p>
        </Card>
      </div>
    </div>
  );
}
