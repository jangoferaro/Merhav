import type { Express } from "express";
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { ENV } from "./env";
import { applyMarketToHtml } from "../shared/marketHtml";
import { brandFor } from "../shared/brand";
import { museOpen } from "./modules/muse";
import { siteForHost } from "./modules/site";

const root = path.resolve(import.meta.dirname, "..");

let indexHtml: string | undefined;

export async function setupClient(app: Express, isProd: boolean) {
  // Each deployment serves only its own brand's files: the Hebrew site never answers with AIGENTI.it icons.
  const brandKey = brandFor(ENV.market).key;
  app.use("/brand/:key", (req, res, next) => (req.params.key === brandKey ? next() : res.status(404).end()));
  // Browsers also ask for /favicon.ico on their own; answer with this deployment's brand icon.
  // In production Vite has copied client/public into dist/client.
  const ico = path.join(root, ...(isProd ? ["dist", "client"] : ["client", "public"]), "brand", brandKey, "favicon.ico");
  if (fs.existsSync(ico)) app.get("/favicon.ico", (_req, res) => res.set("Cache-Control", "public, max-age=86400").sendFile(ico));
  // Search engines: robots.txt and a sitemap of the business pages (per host: a business's own domain
  // lists only its page and posts).
  const { robots, sitemap, pageFor, pageMeta, injectMeta } = await import("./modules/seo");
  app.get("/robots.txt", (req, res) => res.type("text/plain").set("Cache-Control", "public, max-age=3600").send(robots(req.get("host") ?? "")));
  app.get("/sitemap.xml", (req, res) => res.type("application/xml").set("Cache-Control", "public, max-age=3600").send(sitemap(req.get("host") ?? "")));
  const { texts, homeMeta, homeText, businessText, withText } = await import("./modules/textSite");
  app.use(texts);
  if (!isProd) {
    const { createServer } = await import("vite");
    const vite = await createServer({
      configFile: path.join(root, "vite.config.ts"),
      // The dev server never serves the database or the data folder (/@fs/ reaches the whole repo).
      server: { middlewareMode: true, fs: { deny: [".env", ".env.*", "**/data/**", "**/*.db", "**/*.db-*"] } },
      appType: "spa",
      plugins: [{ name: "market-html", transformIndexHtml: (html: string) => applyMarketToHtml(html, ENV.market, { muse: museOpen() }) }],
    });
    app.use(vite.middlewares);
    return;
  }
  const dist = path.join(root, "dist", "client");
  // No redirect: a page that has a folder of files under its own name (/brand) is the page, without a slash at the end.
  app.use(express.static(dist, { index: false, maxAge: "1h", redirect: false }));
  app.get("*", (req, res) => {
    const index = path.join(dist, "index.html");
    if (!fs.existsSync(index)) return res.status(500).send("Run `npm run build` first.");
    indexHtml ??= applyMarketToHtml(fs.readFileSync(index, "utf8"), ENV.market, { muse: museOpen() });
    // Our home page and every business page: title, description, picture, structured data and the words themselves, for
    // link previews, search engines and AI assistants, which do not all run the page.
    let html = indexHtml;
    try {
      const page = pageFor(req.get("host") ?? "", req.path);
      if (page) html = withText(injectMeta(indexHtml, pageMeta(page.ws, page.post)), businessText(page.ws, page.post));
      else if (req.path === "/" && !siteForHost(req.get("host") ?? "")) html = withText(injectMeta(indexHtml, { ...homeMeta(), text: `${ENV.publicUrl}/llms.txt` }), homeText());
    } catch (e) {
      console.error("page meta:", (e as Error).message);
    }
    res.type("html").set("Cache-Control", "no-cache").send(html);
  });
}
