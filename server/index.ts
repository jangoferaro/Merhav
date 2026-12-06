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
import { billing } from "./routes/billing";
import { setupClient } from "./vite";
import { startScheduler } from "./scheduler";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(pub);
  app.use(billing);
  app.use("/api", express.json({ limit: "30mb" }));
  app.use("/api", core);
  app.use("/api", team);
  app.use("/api", results);
  app.use("/api", inbox);
  app.use("/api", profile);
  app.use("/api", calendar);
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
