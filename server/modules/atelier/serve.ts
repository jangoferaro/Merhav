/**
 * What a visitor gets when a business has a page our designer built: that page, put together with today's facts, in a
 * locked document. Everything else (no such page, another language, the switch turned off) goes on to the standard page,
 * so there is always one to show.
 */
import express, { type NextFunction, type Request, type Response } from "express";
import { ENV } from "../../env";
import { workspaceLocale } from "../../locale";
import { linkTags, pageMeta } from "../seo";
import { siteAt, siteForHost, workspaceBySite } from "../site";
import { exampleDocument, exampleFile } from "./examples";
import { assemble, headOf, locked } from "./page";
import { factsFor, pageOnline, pictureAt, pictureForPhone, picturesOf, type Page } from "./store";

/** The address this request came to; what stands in a policy may only be a plain host name. */
const originOf = (req: Request) => {
  const host = req.get("host") ?? "";
  return /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host) ? `${req.protocol}://${host}` : ENV.publicUrl;
};
const address = (file: string) => `/page-pictures/${file}`;

/**
 * In a preview only. The page is locked away from the app around it, so the app asks it: what lies at this place of the
 * screen, from the front to the back, and how far down are we? (SitePageCard, where the owner points at what is wrong.)
 */
const POINTING = `<script>addEventListener("message", (e) => {
  const q = e.data && e.data.whatIsAt; if (e.source !== parent || parent === self || !q) return;
  const x = q.x * innerWidth, y = q.y * innerHeight, all = document.documentElement, end = all.scrollHeight - innerHeight, seen = new Set(), things = [];
  const hit = (o) => { const r = o.getBoundingClientRect(); return r.left <= x && r.right >= x && r.top <= y && r.bottom >= y; };
  // What only shows and cannot be pressed counts too, and so do words that something else hides.
  const words = [...document.querySelectorAll("body *")].filter((o) => [...o.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && !/^(SCRIPT|STYLE)$/.test(o.tagName) && hit(o));
  for (const o of [...document.elementsFromPoint(x, y), ...words]) {
    if (o === all || o === document.body || seen.has(o) || things.length > 5) continue; seen.add(o);
    const says = (o.innerText || o.getAttribute("alt") || "").replace(/\\s+/g, " ").trim().slice(0, 80);
    things.push((o.tagName.toLowerCase() + (o.id ? "#" + o.id : "") + [...o.classList].slice(0, 2).map((c) => "." + c).join("") + (says ? ' "' + says + '"' : "") + (o.checkVisibility && !o.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? " (cannot be seen now)" : "")).slice(0, 200));
  }
  e.source.postMessage({ thisIsAt: { n: q.n, way: end > 0 ? Math.min(1, Math.max(0, scrollY / end)) : 0, things } }, "*");
});</script>\n`;

const onPhone = (req: Request) => /\bMobi/i.test(req.get("user-agent") ?? "");
/** The whole document. `live`: as the public sees it; otherwise a preview, whose links open beside it. `phone`: with the pictures a phone needs. */
export function documentOf(page: Page, o: { live: boolean; phone?: boolean }) {
  const { facts } = factsFor(page), pictures = picturesOf(page.id), files = new Map(pictures.map((p) => [p.name, p.file]));
  let head = '<meta name="robots" content="noindex">\n<base target="_blank">\n' + POINTING;
  if (o.live) {
    const m = pageMeta(page.ws), image = page.card ? `${ENV.publicUrl}${address(page.card)}` : m.image, says = headOf(page.files, facts, pictures);
    head = `${linkTags({ ...m, title: says.title || m.title, description: says.description || m.description, image, jsonLd: m.jsonLd.map((j) => ({ ...j, image: image || undefined })) })}\n`;
  }
  return assemble(page.files, facts, pictures, { img: (name) => `${address(files.get(name) ?? "")}${o.phone ? "?phone" : ""}` }, { head });
}
export function send(req: Request, res: Response, page: Page, live: boolean) {
  res.setHeader("Content-Security-Policy", locked(originOf(req)));
  // The page's own policy is far stricter than the one the app only reports on.
  res.removeHeader("Content-Security-Policy-Report-Only");
  res.setHeader("Cache-Control", live ? "no-cache" : "private, no-store");
  res.vary("User-Agent");
  if (!live) res.setHeader("X-Robots-Tag", "noindex");
  res.type("html").send(documentOf(page, { live, phone: onPhone(req) }));
}

export const pages = express.Router();
pages.get("/page-pictures/:file", async (req, res) => {
  const p = pictureAt(req.params.file);
  if (!p) return res.status(404).end();
  // The page runs locked, as if from nowhere: its canvases may read a picture only when anybody may.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  const small = "phone" in req.query && (await pictureForPhone(p).catch((e: Error) => void console.warn("[atelier] for a phone:", e.message)));
  res.type(small ? "image/webp" : p.mime).sendFile(small || p.path);
});
/** One page of each kind, for an owner who is choosing (examples.ts). Not on a business's own address, and not for search engines: these businesses do not exist. */
pages.get("/site-examples/:locale/:look", (req, res, next) => {
  const html = siteForHost(req.get("host") ?? "") ? null : exampleDocument(req.params.locale, req.params.look);
  if (!html) return next();
  res.setHeader("Content-Security-Policy", locked(originOf(req)));
  res.removeHeader("Content-Security-Policy-Report-Only");
  res.setHeader("X-Robots-Tag", "noindex");
  res.setHeader("Cache-Control", "no-cache");
  res.type("html").send(html);
});
pages.get("/site-examples/:locale/:look/:file", (req, res) => {
  const file = exampleFile(req.params.locale, req.params.look, req.params.file);
  if (!file) return res.status(404).end();
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.type("image/webp").sendFile(file);
});
const show = (slug: string, req: Request, res: Response, next: NextFunction) => {
  let page: Page | null = null;
  try {
    const ws = workspaceBySite(slug), lang = typeof req.query.lang === "string" ? req.query.lang : "";
    if (ws && (!lang || lang === workspaceLocale(ws))) page = pageOnline(ws);
    if (page) return send(req, res, page, true);
  } catch (e) {
    console.error("[atelier] serving", slug, (e as Error).message);
    if (res.headersSent) return;
    // Back to what the standard page is served with.
    res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");
  }
  next();
};
pages.get("/", (req, res, next) => {
  const own = siteForHost(req.get("host") ?? "");
  return own ? show(own, req, res, next) : next();
});
pages.get("/p/:slug", (req, res, next) => {
  const own = siteForHost(req.get("host") ?? "");
  return !own || siteAt(own)?.id === siteAt(req.params.slug)?.id ? show(req.params.slug, req, res, next) : next();
});
