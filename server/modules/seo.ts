import { db } from "../db";
import { ENV } from "../env";
import { parseProfile } from "../../shared/profile";
import { getSiteContent, getSiteSettings, siteForHost, workspaceBySite } from "./site";
import { workspaceLocale } from "../locale";

/**
 * A business page as WhatsApp, Facebook and Google first see it. The page itself is drawn in the
 * browser, so without this the link preview reads "BEESNESS.ai" and search engines see an empty page.
 * The server puts the business's own title, description, picture and a schema.org LocalBusiness block
 * into the HTML, and serves a sitemap and robots.txt for every business page.
 */

/** `smallImage`: a mark, not a picture. `text`: where the same page stands as words alone (textSite.ts). */
export type Meta = { title: string; description: string; image: string; smallImage?: boolean; text?: string; url: string; locale: string; jsonLd: object[] };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").replace(/\[[^\]]*\]/g, "").trim();
  return t.length <= n ? t : `${t.slice(0, n - 1).replace(/\s+\S*$/, "")}…`;
};

/** The public address of a business page: its own domain, else /p/<slug> on the platform. */
export function siteBase(ws: string) {
  const s = getSiteSettings(ws);
  return s.customDomain ? `https://${s.customDomain}` : `${ENV.publicUrl}/p/${s.slug}`;
}

/** Which business page (and blog post) this request is for, if any. */
export function pageFor(host: string, path: string): { ws: string; post: string | null } | null {
  const own = siteForHost(host);
  if (own) {
    const ws = workspaceBySite(own);
    const m = path.match(/^\/blog\/([^/?#]+)/);
    return ws ? { ws, post: m ? decodeURIComponent(m[1]) : null } : null;
  }
  const m = path.match(/^\/p\/([^/?#]+)(?:\/blog\/([^/?#]+))?/);
  if (!m) return null;
  const ws = workspaceBySite(decodeURIComponent(m[1]));
  return ws ? { ws, post: m[2] ? decodeURIComponent(m[2]) : null } : null;
}

const DAYS: Record<string, string> = { sun: "Su", mon: "Mo", tue: "Tu", wed: "We", thu: "Th", fri: "Fr", sat: "Sa" };

export function pageMeta(ws: string, post: string | null = null): Meta {
  const w = db().prepare("SELECT name, business_description, profile FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string; profile: string };
  const p = parseProfile(w.profile);
  const c = getSiteContent(ws);
  const s = getSiteSettings(ws);
  const base = siteBase(ws);
  const media = (id: string) => `${ENV.publicUrl}/api/public/site/${s.slug}/media/${id}`;
  const image = c.heroId ? media(c.heroId) : c.gallery[0] ? media(c.gallery[0]) : "";
  const locale = workspaceLocale(ws) === "it" ? "it_IT" : "he_IL";
  const description = clip(c.sub || w.business_description || c.headline || w.name, 160);
  const business: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: w.name,
    url: base,
    description: clip(w.business_description || c.sub || "", 300) || undefined,
    image: image || undefined,
    telephone: p.phone || undefined,
    email: p.email || undefined,
    address: p.address ? { "@type": "PostalAddress", streetAddress: p.address, addressCountry: workspaceLocale(ws) === "it" ? "IT" : "IL" } : undefined,
    areaServed: p.serviceArea || undefined,
    openingHours: openingHours(p.hours),
    makesOffer: p.services.filter((x) => x.name.trim()).slice(0, 20).map((x) => ({ "@type": "Offer", itemOffered: { "@type": "Service", name: x.name }, ...(priceOf(x.price) ? { price: priceOf(x.price), priceCurrency: workspaceLocale(ws) === "it" ? "EUR" : "ILS" } : {}) })),
  };
  if (post) {
    const row = db().prepare("SELECT title, excerpt, cover_id, published_at FROM posts WHERE workspace_id = ? AND slug = ? AND status = 'published'").get(ws, post) as
      | { title: string; excerpt: string; cover_id: string; published_at: number | null }
      | undefined;
    if (row) {
      const url = `${base}/blog/${encodeURIComponent(post)}`;
      const img = row.cover_id ? media(row.cover_id) : image;
      return {
        title: `${row.title} · ${w.name}`,
        description: clip(row.excerpt || description, 160),
        image: img,
        url,
        locale,
        jsonLd: [
          { "@context": "https://schema.org", "@type": "BlogPosting", headline: row.title, description: row.excerpt || undefined, image: img || undefined, datePublished: row.published_at ? new Date(row.published_at).toISOString() : undefined, url, publisher: { "@type": "Organization", name: w.name } },
        ],
      };
    }
  }
  return { title: c.headline ? `${w.name} · ${clip(c.headline, 60)}` : w.name, description, image, url: base, text: `${base}/llms.txt`, locale, jsonLd: [business] };
}

/** "₪120", "120 ש\"ח", "da 30 €" → "120" / "30"; anything vaguer gives no price. */
function priceOf(s: string) {
  const m = s.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? m[0] : "";
}

/** The profile's hours as schema.org lines when they are written in a form we can read ("Sun-Thu 9:00-18:00"); otherwise none. */
function openingHours(hours: string) {
  const out: string[] = [];
  for (const part of hours.split(/[\n;,]+/)) {
    const m = part.trim().toLowerCase().match(/^(sun|mon|tue|wed|thu|fri|sat)[a-z]*(?:\s*[-–]\s*(sun|mon|tue|wed|thu|fri|sat)[a-z]*)?\s+(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$/);
    if (m) out.push(`${DAYS[m[1]]}${m[2] ? `-${DAYS[m[2]]}` : ""} ${m[3].padStart(5, "0")}-${m[4].padStart(5, "0")}`);
  }
  return out.length ? out : undefined;
}

/** What link previews and search engines read, beside the page's own title and description. */
export const linkTags = (m: Meta) =>
  [
    `<link rel="canonical" href="${esc(m.url)}" />`,
    ...(m.text ? [`<link rel="alternate" type="text/markdown" href="${esc(m.text)}" />`] : []),
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${esc(m.title)}" />`,
    `<meta property="og:description" content="${esc(m.description)}" />`,
    `<meta property="og:url" content="${esc(m.url)}" />`,
    `<meta property="og:locale" content="${m.locale}" />`,
    ...(m.image ? [`<meta property="og:image" content="${esc(m.image)}" />`, `<meta name="twitter:card" content="${m.smallImage ? "summary" : "summary_large_image"}" />`] : [`<meta name="twitter:card" content="summary" />`]),
    ...m.jsonLd.map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`),
  ].join("\n    ");
/** Puts the business's title, description, picture and structured data into the page's HTML. */
export function injectMeta(html: string, m: Meta) {
  const tags = `<meta name="description" content="${esc(m.description)}" />\n    ${linkTags(m)}`;
  // Replacer functions, so "$&" or "$`" in a business's own text is kept as text.
  return html.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(m.title)}</title>`).replace("</head>", () => `    ${tags}\n  </head>`);
}

/** Every page Google should know: on a business's own domain, its page and posts; on the platform, every enabled business page. */
export function sitemap(host: string) {
  const own = siteForHost(host);
  const ids = own
    ? [workspaceBySite(own)].filter(Boolean) as string[]
    : (db().prepare("SELECT id FROM workspaces WHERE site_enabled = 1 AND site_slug != '' AND (custom_domain IS NULL OR custom_domain = '')").all() as { id: string }[]).map((r) => r.id);
  const urls: { loc: string; mod: number }[] = [];
  for (const ws of ids) {
    const base = own ? `https://${host.replace(/:\d+$/, "")}` : `${ENV.publicUrl}/p/${getSiteSettings(ws).slug}`;
    const updated = (db().prepare("SELECT max(coalesce(published_at, created_at)) AS t FROM posts WHERE workspace_id = ? AND status = 'published'").get(ws) as { t: number | null }).t;
    urls.push({ loc: base, mod: updated ?? 0 });
    for (const p of db().prepare("SELECT slug, published_at FROM posts WHERE workspace_id = ? AND status = 'published' ORDER BY published_at DESC LIMIT 500").all(ws) as { slug: string; published_at: number | null }[])
      urls.push({ loc: `${base}/blog/${encodeURIComponent(p.slug)}`, mod: p.published_at ?? 0 });
  }
  if (!own && ENV.publicUrl) urls.unshift({ loc: `${ENV.publicUrl}/`, mod: 0 });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.mod ? `<lastmod>${new Date(u.mod).toISOString().slice(0, 10)}</lastmod>` : ""}</url>`)
    .join("\n")}\n</urlset>\n`;
}

/**
 * Search engines and AI assistants may read the public pages, never the app or the API. What draws those pages is open too
 * (the scripts, the pictures, what a page asks for): with it closed, Google draws an empty page.
 */
export function robots(host: string) {
  const own = siteForHost(host);
  const origin = own ? `https://${host.replace(/:\d+$/, "")}` : ENV.publicUrl;
  return [
    "User-agent: *",
    ...(own ? ["Allow: /"] : ["Allow: /$", "Allow: /?", "Allow: /text$", "Allow: /llms.txt$", "Allow: /assets/", "Allow: /brand/", "Allow: /brand-fonts/", "Allow: /page-pictures/", "Allow: /favicon.ico$", "Allow: /p/", "Allow: /b/", "Allow: /legal/", "Allow: /privacy-policy", "Allow: /note-legali/", "Allow: /accessibilita"]),
    "Allow: /api/public/site/",
    "Allow: /api/me$",
    "Disallow: /api/",
    "Disallow: /hooks/",
    ...(own ? [] : ["Disallow: /"]),
    origin ? `Sitemap: ${origin}/sitemap.xml` : "",
  ]
    .filter(Boolean)
    .join("\n") + "\n";
}
