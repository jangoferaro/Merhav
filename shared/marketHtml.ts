import { brandFor } from "./brand";
import { localeInfo, type Locale } from "./locale";

/** Tab and home-screen icons per brand (files in client/public/brand/<key>/). */
const ICONS: Partial<Record<string, string>> = {
  beesness: [
    '<link rel="icon" href="/brand/beesness/favicon.ico?v=2" sizes="16x16 32x32 48x48 64x64" />',
    '<link rel="icon" type="image/png" sizes="32x32" href="/brand/beesness/favicon-32.png?v=2" />',
    '<link rel="apple-touch-icon" sizes="180x180" href="/brand/beesness/apple-touch-icon.png?v=2" />',
    '<link rel="manifest" href="/brand/beesness/site.webmanifest?v=2" />',
    '<meta name="theme-color" content="#F7F4EE" />',
  ].join("\n    "),
  aiuto: [
    // AIGENTI.it icons (brand pack in /brand/aiuto/aigenti/). ?v=2 so browsers drop the cached AIUTO icon.
    '<link rel="icon" href="/brand/aiuto/favicon.ico?v=2" sizes="16x16 32x32 48x48 64x64" />',
    '<link rel="icon" href="/brand/aiuto/favicon.svg?v=2" type="image/svg+xml" />',
    '<link rel="apple-touch-icon" sizes="180x180" href="/brand/aiuto/apple-touch-icon.png?v=2" />',
    '<link rel="manifest" href="/brand/aiuto/site.webmanifest?v=2" />',
    '<meta name="theme-color" content="#213E32" />',
  ].join("\n    "),
};

/**
 * Puts the market's language, direction and brand into index.html before it reaches the browser,
 * so a single-market instance (AIGENTI.it) never flashes the Hebrew right-to-left shell.
 */
export function applyMarketToHtml(html: string, market: Locale | null, more: { muse?: boolean } = {}): string {
  if (!market) return html;
  const info = localeInfo(market);
  const brand = brandFor(market);
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return html
    .replace(/<html[^>]*>/, `<html lang="${market}" dir="${info.dir}" data-market="${market}" data-brand="${brand.key}"${more.muse ? ' data-muse="on"' : ""}>`)
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(brand.name)}</title>\n    <meta name="theme-color" content="${brand.key === "aiuto" ? "#fefaf3" : "#f7f4ee"}" />${ICONS[brand.key] ? `\n    ${ICONS[brand.key]}` : ""}`);
}
