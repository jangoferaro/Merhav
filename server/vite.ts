import type { Express } from "express";
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { ENV } from "./env";
import { applyMarketToHtml } from "../shared/marketHtml";

const root = path.resolve(import.meta.dirname, "..");

let indexHtml: string | undefined;

export async function setupClient(app: Express, isProd: boolean) {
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
