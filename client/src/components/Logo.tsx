import { useI18n } from "../lib/i18n";
import { AiutoLogo } from "./AiutoLogo";

export function Logo({ className = "" }: { className?: string }) {
  const { brand } = useI18n();
  if (brand.key === "aiuto") {
    // Height follows the font size the caller sets (text-xl, text-2xl...), like the Hebrew wordmark.
    return <AiutoLogo className={`inline-block h-[1.15em] w-auto text-nero ${className}`} />;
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
