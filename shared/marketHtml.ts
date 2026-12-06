import { brandFor } from "./brand";
import { localeInfo, type Locale } from "./locale";

/** Tab and home-screen icons per brand (files in client/public/brand/<key>/). */
const ICONS: Partial<Record<string, string>> = {
  beesness: [
    '<link rel="icon" href="/brand/beesness/favicon.ico" sizes="32x32" />',
    '<link rel="icon" href="/brand/beesness/favicon.svg" type="image/svg+xml" />',
    '<link rel="apple-touch-icon" href="/brand/beesness/apple-touch-icon.png" />',
    '<link rel="manifest" href="/brand/beesness/site.webmanifest" />',
    '<meta name="theme-color" content="#F7F4EE" />',
  ].join("\n    "),
  aiuto: [
    '<link rel="icon" href="/brand/aiuto/favicon.ico" sizes="32x32" />',
    '<link rel="icon" href="/brand/aiuto/favicon.svg" type="image/svg+xml" />',
    '<link rel="apple-touch-icon" href="/brand/aiuto/apple-touch-icon.png" />',
    '<link rel="manifest" href="/brand/aiuto/site.webmanifest" />',
    '<meta name="theme-color" content="#fefaf3" />',
  ].join("\n    "),
};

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
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(brand.name)}</title>${ICONS[brand.key] ? `\n    ${ICONS[brand.key]}` : ""}`);
}
