import { brandFor } from "./brand";
import { localeInfo, type Locale } from "./locale";

/**
 * Puts the market's language, direction and brand into index.html before it reaches the browser,
 * so a single-market instance (AIUTO.it) never flashes the Hebrew right-to-left shell.
 */
export function applyMarketToHtml(html: string, market: Locale | null): string {
  if (!market) return html;
  const info = localeInfo(market);
  const brand = brandFor(market);
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return html
    .replace(/<html[^>]*>/, `<html lang="${market}" dir="${info.dir}" data-market="${market}" data-brand="${brand.key}">`)
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(brand.name)}</title>`);
}
