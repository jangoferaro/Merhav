import type { Express } from "express";
import express from "express";
import path from "node:path";
import fs from "node:fs";

const root = path.resolve(import.meta.dirname, "..");

export async function setupClient(app: Express, isProd: boolean) {
  if (!isProd) {
    const { createServer } = await import("vite");
    const vite = await createServer({
      configFile: path.join(root, "vite.config.ts"),
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
    return;
  }
  const dist = path.join(root, "dist", "client");
  app.use(express.static(dist, { index: false, maxAge: "1h" }));
  app.get("*", (_req, res) => {
    const index = path.join(dist, "index.html");
    if (!fs.existsSync(index)) return res.status(500).send("Run `npm run build` first.");
    res.sendFile(index);
  });
}
