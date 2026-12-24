import { useEffect, useRef } from "react";
import { Link } from "wouter";
import { Clapperboard, Globe, Image, MessageCircle, Newspaper, Palette, Send, X } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { useI18n } from "../lib/i18n";

/** Everything that can be made for a business, and the exact place where it is made. */
export const CREATE = [
  { key: "post", href: "/studio#post", icon: Image },
  { key: "video", href: "/studio#video", icon: Clapperboard },
  { key: "logo", href: "/brand", icon: Palette },
  { key: "site", href: "/site", icon: Globe },
  { key: "article", href: "/blog", icon: Newspaper },
  { key: "message", href: "/social#message", icon: Send },
] as const;

/** Opens the window below from anywhere on a page. */
export const openCreate = () => window.dispatchEvent(new Event("create"));

/** "Create something new": one window from every page (at the bottom of a phone, where the thumb is). */
export function CreateMenu({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    box.current?.querySelector("a")?.focus();
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => {
      window.removeEventListener("keydown", k);
      from?.focus?.();
    };
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 md:items-start md:p-4 md:pt-[12vh]" onMouseDown={onClose}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby="create-title" onMouseDown={(e) => e.stopPropagation()} className="create-sheet max-h-[85dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 pb-6 shadow-xl md:max-w-2xl md:rounded-2xl md:p-6">
        <div className="mb-3 flex items-center justify-between md:mb-4">
          <h2 id="create-title" className="text-lg font-bold">{t("create.title")}</h2>
          <button type="button" onClick={onClose} aria-label={t("common.close")} className="grid size-9 place-items-center rounded-full text-slate-500 hover:bg-slate-100"><X className="size-5" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 md:gap-3">
          {CREATE.map((c) => (
            <Link key={c.key} href={c.href} onClick={onClose} className="rounded-xl border border-slate-200 p-3 transition-colors hover:border-brand-500 hover:bg-brand-50 md:p-4">
              <c.icon className="size-6 text-brand-600" strokeWidth={1.6} aria-hidden />
              <span className="mt-2 block font-medium text-slate-900 md:mt-3">{t(`create.${c.key}` as MessageKey)}</span>
              <span className="mt-0.5 block text-sm leading-snug text-slate-600">{t(`create.${c.key}.text` as MessageKey)}</span>
            </Link>
          ))}
        </div>
        <Link href="/office" onClick={onClose} className="mt-2 flex items-center gap-3 rounded-xl bg-slate-50 p-3 transition-colors hover:bg-brand-50 md:mt-3 md:p-4">
          <MessageCircle className="size-6 shrink-0 text-brand-600" strokeWidth={1.6} aria-hidden />
          <span className="min-w-0">
            <span className="block font-medium text-slate-900">{t("create.ask")}</span>
            <span className="block text-sm text-slate-600">{t("create.ask.text")}</span>
          </span>
        </Link>
      </div>
    </div>
  );
}
