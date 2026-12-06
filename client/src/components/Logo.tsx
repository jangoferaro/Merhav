import { useI18n } from "../lib/i18n";

export function Logo({ className = "" }: { className?: string }) {
  const { brand } = useI18n();
  if (brand.key === "aiuto") {
    // Typographic wordmark until the final vector logo exists (design guide: the current logo is a placeholder).
    return (
      <span dir="ltr" className={`inline-flex items-baseline font-extrabold tracking-tight ${className}`} style={{ fontFamily: "Manrope, Inter, system-ui, sans-serif" }}>
        <span className="text-nero">AIUTO</span>
        <span className="text-brand-600">.it</span>
      </span>
    );
  }
  return (
    <span className={`inline-flex items-center gap-2 font-extrabold ${className}`}>
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="8" fill={brand.primary} />
        <path d="M8 22V10h4v12zM14 22V14h4v8zM20 22V7h4v15z" fill="#fff" />
      </svg>
      <span dir="ltr" className="contents">{brand.name}</span>
    </span>
  );
}
