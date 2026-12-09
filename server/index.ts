import { brand, brandFonts } from "./routes/brand";
import express from "express";
import { ENV } from "./env";
import { db } from "./db";
import { core } from "./routes/core";
import { brain } from "./routes/brain";
import { apps } from "./routes/apps";
import { agents } from "./routes/agents";
import { pub } from "./routes/public";
import { team } from "./routes/team";
import { results } from "./routes/results";
import { inbox } from "./routes/inbox";
import { profile } from "./routes/profile";
import { calendar } from "./routes/calendar";
import { google } from "./routes/google";
import { growth, shareRoute } from "./routes/growth";
import { googleLogin } from "./routes/googleLogin";
import { voice } from "./routes/voice";
import { billing } from "./routes/billing";
import { studio } from "./routes/studio";
import { blog } from "./routes/blog";
import { handleMcp } from "./mcp";
import { setupClient } from "./vite";
import { startScheduler } from "./scheduler";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  // Basic security headers. Only the chat widget (/w/<token>) may be shown inside another site's page;
  // nothing else can be framed (clickjacking).
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (!req.path.startsWith("/w/")) {
      res.setHeader("X-Frame-Options", "SAMEORIGIN");
      res.setHeader("Content-Security-Policy", "frame-ancestors 'self'");
    }
    if (process.env.NODE_ENV === "production") res.setHeader("Strict-Transport-Security", "max-age=15552000");
    next();
  });
  app.use(pub);
  app.use(brandFonts);
  app.use(shareRoute);
  app.use(voice);
  app.use(billing);
  app.use("/api", express.json({ limit: "30mb" }));
  // MCP endpoint for AI assistants and automation tools (API key auth).
  app.post("/api/mcp", (req, res) => {
    handleMcp(req, res).catch((e) => {
      console.error(e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
    });
  });
  app.all("/api/mcp", (_req, res) => res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null }));
  app.use("/api", core);
  app.use("/api", team);
  app.use("/api", results);
  app.use("/api", inbox);
  app.use("/api", profile);
  app.use("/api", calendar);
  app.use("/api", google);
  app.use("/api", growth);
  app.use("/api", googleLogin);
  app.use("/api", studio);
  app.use("/api", brand);
  app.use("/api", blog);
  app.use("/api/brain", brain);
  app.use("/api", apps);
  app.use("/api", agents);
  app.use("/api", (_req, res) => res.status(404).json({ error: "not found" }));
  return app;
}

async function main() {
  db();
  const app = createApp();
  await setupClient(app, ENV.isProd);
  startScheduler();
  app.listen(ENV.port, () => console.log(`Listening on http://localhost:${ENV.port}`));
}

if (process.env.VITEST === undefined) main();
