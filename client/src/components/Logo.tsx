import { useI18n } from "../lib/i18n";
import { AiutoLogo } from "./AiutoLogo";

export function Logo({ className = "" }: { className?: string }) {
  const { brand } = useI18n();
  if (brand.key === "aiuto") {
    // Height follows the font size the caller sets (text-xl, text-2xl...), like the Hebrew wordmark.
    return <AiutoLogo className={`inline-block h-[1.15em] w-auto text-nero ${className}`} />;
  }
  // BEESNESS.ai: the traced vector logo from the brand kit, never retyped. Height follows the font size.
  return <img src="/brand/beesness/logo-horizontal.svg" alt={brand.name} className={`inline-block h-[1.3em] w-auto ${className}`} />;
}
