import { BRAND } from "@shared/brand";

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-extrabold ${className}`}>
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <rect width="32" height="32" rx="8" fill={BRAND.primary} />
        <path d="M8 22V10h4v12zM14 22V14h4v8zM20 22V7h4v15z" fill="#fff" />
      </svg>
      {BRAND.name}
    </span>
  );
}
