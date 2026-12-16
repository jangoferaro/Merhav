import { useState, type FormEvent } from "react";
import { Link } from "wouter";
import { CheckCircle2, CircleAlert, Loader2, MessageCircleQuestion } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { api } from "../lib/api";
import type { MessageKey } from "@shared/i18n";

/**
 * The free business check on the landing pages: the visitor writes their site's address and sees
 * what we understood, what is already there, and where customers go unanswered. The colours come
 * from the page around it (each market has its own brand).
 */

type Result = {
  url: string;
  pages: number;
  business: { name: string; about: string; area: string };
  checks: { key: string; ok: boolean }[];
  questions: string[];
};

export type SiteCheckTheme = {
  /** The result card's surface. */
  card: string;
  /** The main button. */
  button: string;
  /** Softer text. */
  muted: string;
  /** Icon colour for what is missing. */
  gap: string;
  /** Icon colour for what is there. */
  ok: string;
  /** The address field. */
  input: string;
};

export function SiteCheck({ theme }: { theme: SiteCheckTheme }) {
  const { t } = useI18n();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function run(e: FormEvent) {
    e.preventDefault();
    if (!url.trim() || busy) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await api<Result>("/api/public/site-check", { body: { url: url.trim() } });
      setResult(r);
      try {
        // Filled in for them later, when they sign up and tell us about the business.
        localStorage.setItem("site-check-url", r.url);
      } catch {
        /* private mode */
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const label = (key: string, ok: boolean) => t(`siteCheck.c.${key}.${ok ? "ok" : "missing"}` as MessageKey);
  const gaps = result?.checks.filter((c) => !c.ok) ?? [];
  const found = result?.checks.filter((c) => c.ok) ?? [];

  return (
    <div>
      <form onSubmit={run} className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor="site-check-url" className="sr-only">
          {t("siteCheck.label")}
        </label>
        <input
          id="site-check-url"
          type="text"
          inputMode="url"
          autoComplete="url"
          dir="ltr"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={t("siteCheck.placeholder")}
          className={`min-w-0 flex-1 rounded-lg px-4 py-3.5 text-lg outline-none focus-visible:ring-2 ${theme.input}`}
          maxLength={300}
          required
        />
        <button type="submit" disabled={busy} className={`inline-flex items-center justify-center gap-2 rounded-lg px-7 py-3.5 text-lg font-bold transition duration-200 disabled:opacity-70 ${theme.button}`}>
          {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}
          {t("siteCheck.go")}
        </button>
      </form>
      <p className={`mt-2 text-sm ${theme.muted}`}>{t("siteCheck.privacy")}</p>

      <div aria-live="polite">
        {busy && <p className={`mt-6 text-lg ${theme.muted}`}>{t("siteCheck.reading")}</p>}
        {error && (
          <p role="alert" className="mt-6 rounded-lg bg-red-50 px-4 py-3 text-red-800">
            {error}
          </p>
        )}
        {result && (
          <div className={`mt-8 rounded-2xl p-6 md:p-8 ${theme.card}`}>
            <p className={`text-sm font-bold ${theme.muted}`}>{t("siteCheck.understood")}</p>
            <h3 className="mt-1 text-2xl font-bold">{result.business.name}</h3>
            {result.business.about && <p className="mt-2 text-lg leading-relaxed">{result.business.about}</p>}
            {result.business.area && <p className={`mt-1 ${theme.muted}`}>{result.business.area}</p>}
            <p className={`mt-2 text-sm ${theme.muted}`}>{t("siteCheck.pages", { n: result.pages })}</p>

            <div className="mt-6 grid gap-6 md:grid-cols-2">
              <div>
                <h4 className="text-lg font-bold">{t("siteCheck.missing")}</h4>
                {gaps.length ? (
                  <ul className="mt-3 space-y-2.5">
                    {gaps.map((c) => (
                      <li key={c.key} className="flex gap-2.5">
                        <CircleAlert className={`mt-0.5 size-5 shrink-0 ${theme.gap}`} aria-hidden />
                        <span>{label(c.key, false)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3">{t("siteCheck.allGood")}</p>
                )}
              </div>
              {found.length > 0 && (
                <div>
                  <h4 className="text-lg font-bold">{t("siteCheck.found")}</h4>
                  <ul className="mt-3 space-y-2.5">
                    {found.map((c) => (
                      <li key={c.key} className="flex gap-2.5">
                        <CheckCircle2 className={`mt-0.5 size-5 shrink-0 ${theme.ok}`} aria-hidden />
                        <span>{label(c.key, true)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {result.questions.length > 0 && (
              <div className="mt-6">
                <h4 className="text-lg font-bold">{t("siteCheck.questions")}</h4>
                <ul className="mt-3 space-y-2.5">
                  {result.questions.map((q) => (
                    <li key={q} className="flex gap-2.5">
                      <MessageCircleQuestion className={`mt-0.5 size-5 shrink-0 ${theme.gap}`} aria-hidden />
                      <span>{q}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="mt-8 text-lg font-bold">{t("siteCheck.cta")}</p>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <Link href="/register" className={`inline-flex items-center justify-center rounded-lg px-7 py-3.5 text-lg font-bold transition duration-200 ${theme.button}`}>
                {t("siteCheck.start")}
              </Link>
              <button
                type="button"
                className={`underline underline-offset-4 ${theme.muted}`}
                onClick={() => {
                  setResult(null);
                  setUrl("");
                }}
              >
                {t("siteCheck.again")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
