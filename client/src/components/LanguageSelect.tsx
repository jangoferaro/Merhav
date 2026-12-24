import { Globe } from "lucide-react";
import type { Locale } from "@shared/locale";
import { LOCALE_OPTIONS, useI18n } from "../lib/i18n";

/** Compact language switcher for pages without a workspace (landing, login). */
export function LanguageSelect({ className = "" }: { className?: string }) {
  const { locale, setLocale, t, locked } = useI18n();
  if (locked) return null;
  return (
    <label className={`inline-flex items-center gap-1 text-sm text-slate-500 ${className}`}>
      <Globe className="size-4" aria-hidden />
      <span className="sr-only">{t("common.language")}</span>
      <select value={locale} onChange={(e) => setLocale(e.target.value as Locale)} className="bg-transparent outline-none">
        {LOCALE_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}
