/**
 * Our site, and every business's page, as words alone: inside the HTML itself (until the page is drawn over it), as a clean
 * page at /text, and as Markdown at /llms.txt for AI assistants. A business has the same under its own address. Only what the
 * public page shows is told here: a page that is switched off has no words either.
 */
import fs from "node:fs";
import path from "node:path";
import express, { type Response } from "express";
import { db } from "../db";
import { ENV } from "../env";
import { fmtDay, translate } from "../../shared/i18n";
import { brandFor } from "../../shared/brand";
import { HOME } from "../../shared/home";
import { localeInfo, type Locale } from "../../shared/locale";
import { esc, linesOfMarkdown, questions, toHtml, toMarkdown, type Line } from "../plain";
import { workspaceLocale } from "../locale";
import { hideAccessSecretsDeep } from "./accessSecrets";
import { pageFor, siteBase, type Meta } from "./seo";
import { publicSite, siteForHost, workspaceBySite } from "./site";

const COMPANY = "I.T. PRACTICE LTD.";
const here = (): Locale => ENV.market ?? "he";
const root = () => ENV.publicUrl;

let built: Record<string, Line[]> | undefined;
/** The words of our home page as the build took them from the page itself (server/plainPages.tsx). None in development. */
function home(): Line[] {
  try {
    built ??= JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "..", "..", "dist", "plain.json"), "utf8"));
  } catch {
    return [];
  }
  return built?.[here()] ?? [];
}

export function homeText(): Line[] {
  const l = here(), lines = home(), brand = brandFor(l).name;
  if (!lines.length) return [];
  const legal = l === "it" ? ["/note-legali/termini", "/privacy-policy"] : ["/legal/terms", "/legal/privacy"];
  const at = lines.findIndex((x) => x.t === "h1");
  return [
    { t: "h1", s: `${brand}: ${lines[at].s}` },
    { t: "p", s: HOME[l].description },
    ...lines.filter((_, i) => i !== at),
    { t: "h2", s: translate(l, "text.more") },
    { t: "li", s: translate(l, "text.start"), href: "/register" },
    { t: "li", s: translate(l, "text.terms"), href: legal[0] },
    { t: "li", s: translate(l, "text.privacy"), href: legal[1] },
    { t: "p", s: translate(l, "text.by", { brand, company: COMPANY }).replace("..", ".") },
  ];
}

export function homeMeta(): Meta {
  const l = here(), url = `${root()}/`, brand = brandFor(l), faq = questions(home());
  const icon = `${root()}/brand/${brand.key}/${brand.key === "aiuto" ? "favicon-512x512.png" : "icon-512.png"}`;
  const org = { "@type": "Organization", name: brand.name, legalName: COMPANY, url, logo: icon };
  return {
    ...HOME[l],
    // What a person sees when the link is sent to them. AIGENTI has no such picture yet: its mark.
    ...(brand.key === "beesness" ? { image: `${root()}/brand/beesness/share.jpg` } : { image: icon, smallImage: true }),
    url,
    locale: l === "it" ? "it_IT" : "he_IL",
    jsonLd: [
      { "@context": "https://schema.org", ...org },
      { "@context": "https://schema.org", "@type": "WebSite", name: brand.name, url, inLanguage: l },
      { "@context": "https://schema.org", "@type": "SoftwareApplication", name: brand.name, applicationCategory: "BusinessApplication", operatingSystem: "Web", url, description: HOME[l].description, inLanguage: l, publisher: org },
      ...(faq.length ? [{ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) }] : []),
    ],
  };
}

type Post = { slug: string; title: string; excerpt: string; body: string; published_at: number | null };
const posts = (ws: string) => db().prepare("SELECT slug, title, excerpt, body, published_at FROM posts WHERE workspace_id = ? AND status = 'published' ORDER BY published_at DESC LIMIT 200").all(ws) as Post[];

/** What the business's public page says, or one published article of it. */
export function businessText(ws: string, post: string | null = null): Line[] {
  const l = workspaceLocale(ws), t = (k: Parameters<typeof translate>[1], v?: Parameters<typeof translate>[2]) => translate(l, k, v);
  const s = hideAccessSecretsDeep(ws, publicSite(ws)), c = s.content, base = siteBase(ws);
  const out: Line[] = [];
  const add = (kind: Line["t"], text?: string | null, href?: string) => void (text?.trim() && out.push({ t: kind, s: text.replace(/\s+/g, " ").trim(), ...(href && { href }) }));
  const rows = (kind: Line["t"], text: string) => text.split("\n").forEach((x) => add(kind, x));
  if (post !== null) {
    const p = posts(ws).find((x) => x.slug === post);
    if (!p) return [];
    add("h1", p.title);
    if (p.published_at) add("p", `${s.business} · ${fmtDay(l, p.published_at)}`);
    add("p", p.excerpt);
    out.push(...linesOfMarkdown(p.body));
    add("li", s.business, base);
    return out;
  }
  add("h1", s.business);
  add("p", c.headline);
  add("p", c.sub);
  rows("p", s.about);
  for (const b of c.benefits) (add("h3", b.title), add("p", b.text));
  if (s.services.length) add("h2", t("site.services"));
  for (const x of s.services) add("li", [x.name, x.price, x.minutes ? t("site.minutes", { n: x.minutes }) : ""].filter(Boolean).join(" · "));
  if (c.story) (add("h2", c.storyTitle), rows("p", c.story));
  for (const x of c.steps) (add("h3", x.title), add("p", x.text));
  if (s.hours) (add("h2", t("site.hoursPlain")), rows("li", s.hours));
  if (s.faq.length) add("h2", t("site.faq"));
  for (const f of s.faq) (add("q", f.q), rows("p", f.a));
  add("h2", t("site.contact"));
  if (s.phone) add("li", `${t("site.phoneLabel")}: ${s.phone}`);
  if (s.email) add("li", s.email);
  if (s.address) add("li", `${t("site.addressLabel")}: ${s.address}`);
  if (s.serviceArea) add("li", `${t("site.area")}: ${s.serviceArea}`);
  if (s.bookingPath) add("li", t("site.book"), `${root()}${s.bookingPath}`);
  else if (s.externalBooking) add("li", t("site.book"), s.externalBooking);
  // No way to reach them was given: no heading over nothing.
  if (out[out.length - 1].t === "h2") out.pop();
  const all = posts(ws);
  if (all.length) add("h2", t("site.blog"));
  for (const p of all) add("li", p.title, `${base}/blog/${encodeURIComponent(p.slug)}`);
  return out;
}

/** The words go where the page will be drawn; who does not run scripts reads them as they are (client/src/index.css hides them from the rest). */
export function withText(html: string, lines: Line[]) {
  if (!lines.length) return html;
  return html
    .replace('<div id="root"></div>', () => `<div id="root"><div class="text-first">${toHtml(lines)}</div></div>`)
    .replace("</head>", () => `  <noscript><style>.text-first{display:block!important;max-width:44rem;margin:0 auto;padding:24px;line-height:1.6}.text-first h1{font-size:2rem;font-weight:700}.text-first h2{font-size:1.4rem;font-weight:700;margin-top:2em}.text-first h3{font-weight:700;margin-top:1em}</style></noscript>\n  </head>`);
}

const STYLE = "body{margin:0;background:#fff;color:#1b1b1b;font:18px/1.65 system-ui,Arial,sans-serif}main{max-width:42rem;margin:0 auto;padding:32px 20px 64px}h1{font-size:2rem;line-height:1.2}h2{font-size:1.4rem;margin-top:2.2em}h3{font-size:1.1rem;margin:1.4em 0 .2em}p{margin:.4em 0}ul{padding-inline-start:1.2em}a{color:#0b4f8a}";
function textPage(o: { locale: Locale; title: string; description: string; full: string; lines: Line[] }) {
  return `<!doctype html>
<html lang="${o.locale}" dir="${localeInfo(o.locale).dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)} · ${esc(translate(o.locale, "text.only"))}</title>
<meta name="description" content="${esc(o.description)}">
<link rel="canonical" href="${esc(o.full)}">
<style>${STYLE}</style>
</head>
<body><main>
<p><a href="${esc(o.full)}">${esc(translate(o.locale, "text.full"))}</a></p>
${toHtml(o.lines)}</main></body>
</html>
`;
}

export const texts = express.Router();
type Kind = "text" | "llms.txt";
function send(res: Response, kind: Kind, o: Parameters<typeof textPage>[0], origin: string) {
  res.set("Cache-Control", "public, max-age=600");
  if (kind === "llms.txt") return res.type("text/plain; charset=utf-8").send(toMarkdown(o.lines, origin));
  // This page has a style of its own and nothing else: no script can run in it.
  res.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");
  res.removeHeader("Content-Security-Policy-Report-Only");
  return res.type("html").send(textPage(o));
}
const business = (res: Response, kind: Kind, ws: string, post: string | null) => {
  const lines = businessText(ws, post);
  if (!lines.length) return false;
  const base = siteBase(ws);
  send(res, kind, { locale: workspaceLocale(ws), title: lines[0].s, description: lines.find((x) => x.t === "p")?.s ?? "", full: post === null ? base : `${base}/blog/${encodeURIComponent(post)}`, lines }, base);
  return true;
};
texts.get(["/text", "/llms.txt"], (req, res, next) => {
  const kind = req.path.slice(1) as Kind, own = siteForHost(req.get("host") ?? ""), ws = own && workspaceBySite(own);
  if (own) return void ((ws && business(res, kind, ws, null)) || res.status(404).type("text").send("Not found"));
  const lines = homeText();
  if (!lines.length) return next();
  send(res, kind, { locale: here(), ...HOME[here()], full: `${root()}/`, lines }, root());
});
texts.get(["/p/:slug/text", "/p/:slug/llms.txt"], (req, res) => {
  const page = pageFor(req.get("host") ?? "", `/p/${encodeURIComponent(req.params.slug)}`);
  if (!page || !business(res, req.path.endsWith("/text") ? "text" : "llms.txt", page.ws, null)) res.status(404).type("text").send("Not found");
});
