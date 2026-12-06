import type { Express } from "express";
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { ENV } from "./env";
import { applyMarketToHtml } from "../shared/marketHtml";
import { brandFor } from "../shared/brand";

const root = path.resolve(import.meta.dirname, "..");

let indexHtml: string | undefined;

export async function setupClient(app: Express, isProd: boolean) {
  // Each deployment serves only its own brand's files: the Hebrew site never answers with AIUTO.it icons.
  const brandKey = brandFor(ENV.market).key;
  app.use("/brand/:key", (req, res, next) => (req.params.key === brandKey ? next() : res.status(404).end()));
  // Browsers also ask for /favicon.ico on their own; answer with this deployment's brand icon.
  if (brandKey === "aiuto") {
    // In production Vite has copied client/public into dist/client.
    const ico = path.join(root, ...(isProd ? ["dist", "client"] : ["client", "public"]), "brand", "aiuto", "favicon.ico");
    app.get("/favicon.ico", (_req, res) => res.set("Cache-Control", "public, max-age=86400").sendFile(ico));
  }
  if (!isProd) {
    const { createServer } = await import("vite");
    const vite = await createServer({
      configFile: path.join(root, "vite.config.ts"),
      server: { middlewareMode: true },
      appType: "spa",
      plugins: [{ name: "market-html", transformIndexHtml: (html: string) => applyMarketToHtml(html, ENV.market) }],
    });
    app.use(vite.middlewares);
    return;
  }
  const dist = path.join(root, "dist", "client");
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  app.get("*", (_req, res) => {
    const index = path.join(dist, "index.html");
    if (!fs.existsSync(index)) return res.status(500).send("Run `npm run build` first.");
    indexHtml ??= applyMarketToHtml(fs.readFileSync(index, "utf8"), ENV.market);
    res.type("html").set("Cache-Control", "no-cache").send(indexHtml);
  });
}
