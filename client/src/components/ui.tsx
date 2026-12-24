import { clsx } from "clsx";
import { ChevronDown, Loader2, X } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes, SelectHTMLAttributes } from "react";
import { useEffect, useId } from "react";
import { useI18n } from "../lib/i18n";

export const cn = clsx;

type Variant = "primary" | "secondary" | "ghost" | "danger";
/** The look of a button, also for a link that is pressed like one. */
export const buttonCls = (variant: Variant = "primary", className?: string) =>
  cn(
    "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50 disabled:cursor-not-allowed",
    variant === "primary" && "bg-brand-600 text-white hover:bg-brand-700 shadow-sm",
    variant === "secondary" && "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50",
    variant === "ghost" && "text-slate-600 hover:bg-slate-100",
    variant === "danger" && "bg-white text-red-600 border border-red-200 hover:bg-red-50",
    className
  );
export function Button({
  variant = "primary",
  loading,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={buttonCls(variant, className)}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export const inputCls =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100";

export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cn(inputCls, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cn(inputCls, p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cn(inputCls, p.className)} />;

export function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    // data-autolabel: linked to the form field that follows it (see lib/a11y.ts).
    <label data-autolabel className="mb-1 block text-sm font-medium text-slate-700">
      {children}
      {hint && <span className="ms-2 font-normal text-slate-400">{hint}</span>}
    </label>
  );
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-xl border border-slate-200 bg-white shadow-sm", className)}>{children}</div>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** What not everybody needs: one line that opens. */
export function Fold({ title, text, open, className, children }: { title: ReactNode; text?: ReactNode; open?: boolean; className?: string; children: ReactNode }) {
  return (
    <details open={open} className={cn("group rounded-xl border border-slate-200 bg-white", className)}>
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl p-4 hover:bg-slate-50 md:px-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-slate-900">{title}</span>
          {text && <span className="block text-sm text-slate-600">{text}</span>}
        </span>
        <ChevronDown className="size-5 shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="px-4 pb-5 pt-1 md:px-5">{children}</div>
    </details>
  );
}

/** Two or three views of one page, side by side: this or that. */
export function Segments<K extends string>({ value, options, onChange, label }: { value: K; options: { key: K; label: ReactNode }[]; onChange: (key: K) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm">
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(o.key)} className={cn("rounded-md px-3 py-1.5 font-medium transition-colors", value === o.key ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:text-slate-900")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const { t } = useI18n();
  const titleId = useId();
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 pt-[8vh]" onMouseDown={onClose}>
      {/* A dialog to screen readers too (7D.13-H: the new-booking form was announced as page content). */}
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={cn("w-full rounded-2xl bg-white shadow-xl", wide ? "max-w-3xl" : "max-w-lg")} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label={t("common.close")}>
            <X className="size-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return (
    <Card className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-3 rounded-2xl bg-brand-50 p-3 text-brand-600">{icon}</div>
      <h3 className="text-lg font-semibold">{title}</h3>
      <p className="mt-1 max-w-md text-slate-500">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}

export function ErrorText({ error }: { error?: string | null }) {
  if (!error) return null;
  return <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>;
}

export function Badge({ children, color = "slate" }: { children: ReactNode; color?: "slate" | "green" | "amber" | "brand" | "red" }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        color === "slate" && "bg-slate-100 text-slate-700",
        color === "green" && "bg-emerald-50 text-emerald-700",
        color === "amber" && "bg-amber-50 text-amber-700",
        color === "brand" && "bg-brand-50 text-brand-700",
        color === "red" && "bg-red-50 text-red-700"
      )}
    >
      {children}
    </span>
  );
}

export function Spinner() {
  const { t } = useI18n();
  // 7D.13-R2: announced to screen readers ("loading"), in the page's language.
  return (
    <div role="status" aria-label={t("common.loading")} className="flex justify-center py-16 text-slate-400">
      <Loader2 aria-hidden="true" className="size-6 animate-spin" />
    </div>
  );
}
