import { siteForHost } from "./modules/site";
import { resolveAuth, rateLimit, ipBucket } from "./auth";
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
import { chancesRoutes } from "./routes/chances";
import { muse } from "./routes/muse";
import { googleLogin } from "./routes/googleLogin";
import { voice } from "./routes/voice";
import { billing } from "./routes/billing";
import { payments } from "./routes/payments";
import { studio } from "./routes/studio";
import { blog } from "./routes/blog";
import { atelier } from "./routes/atelier";
import { gallery } from "./routes/gallery";
import { nowRoutes } from "./routes/now";
import { pages } from "./modules/atelier/serve";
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
    if (process.env.NODE_ENV === "production") {
      res.setHeader("Strict-Transport-Security", "max-age=15552000");
      // A strict content policy, in report-only mode for now: the browser blocks nothing yet, it only
      // reports what the policy would have stopped, so we can tighten it once the reports are quiet.
      const widget = req.path.startsWith("/w/"), pay = req.path === "/paga";
      res.setHeader("Content-Security-Policy-Report-Only", [
        "default-src 'self'", `script-src 'self'${pay ? " https://cdn.paddle.com https://sandbox-cdn.paddle.com" : ""}`, `style-src 'self'${pay ? " 'unsafe-inline' https://cdn.paddle.com https://sandbox-cdn.paddle.com" : ""}`, "style-src-attr 'unsafe-inline'",
        "img-src 'self' data: blob:", "media-src 'self' blob:", "font-src 'self' data:", "connect-src 'self'",
        widget ? "frame-src 'none'" : pay ? "frame-src https://buy.paddle.com https://sandbox-buy.paddle.com" : "frame-src 'self' https://tavus.daily.co https://*.daily.co",
        widget ? "frame-ancestors *" : "frame-ancestors 'self'",
        "form-action 'self'", "base-uri 'none'", "object-src 'none'", "report-uri /api/csp-report",
      ].join("; "));
    }
    // A business's own domain shows its site, blog, booking, widget and privacy pages only. Signing in,
    // the dashboard and the app's API stay on the platform's address.
    const host = req.get("host") ?? "";
    if (host && siteForHost(host)) {
      (req as typeof req & { businessDomain?: boolean }).businessDomain = true;
      // Express matches paths whatever their letter case, so the check does too.
      const p = req.path.toLowerCase();
      const appPage = /^\/(login|register|forgot|reset|invite|welcome|dashboard|brain|apps|agents|outbox|results|meeting|google-kit|business|brand|calendar|inbox|settings|plan|studio|launch|social|office|admin|decisions|payments|paga|paga\.js)(\/|$)/.test(p) || p === "/blog" || p === "/blog/";
      const appApi = /^\/api\/(auth|team|invites|workspaces|account|keys|admin|mcp|muse|chances)(\/|$)/.test(p);
      if (appPage || appApi) return res.status(404).type("text").send("Not found");
    }
    // The app's own data (inbox, customers, settings) is never kept by a browser or a cache in between.
    if (req.path.startsWith("/api/") && !req.path.startsWith("/api/public/")) res.setHeader("Cache-Control", "no-store");
    next();
  });
  // Who our crawler is, for website owners who see it in their logs (its User-Agent links here).
  app.get("/bot", (_req, res) => {
    const it = ENV.market === "it";
    const [name, brandName] = it ? ["AigentiBot", "AIGENTI"] : ["BeesnessBot", "BEESNESS"];
    const t = it
      ? [`${name} — il lettore di siti di ${brandName}`, `${name} legge un sito solo quando è il titolare dell'attività a chiedercelo, per preparare i dati della sua attività a partire dal suo sito.`, "Legge solo le pagine pubbliche di quel sito, al massimo 25 per richiesta, e rispetta robots.txt (gruppo", "Per escluderlo:"]
      : [`${name} — קורא האתרים של ${brandName}`, `${name} קורא אתר רק כשבעל העסק מבקש מאיתנו, כדי להכין את פרטי העסק שלו מהאתר שלו.`, "הוא קורא רק עמודים פומביים של אותו אתר, עד 25 עמודים בכל בקשה, ומכבד את robots.txt (קבוצה", "כדי לחסום אותו:"];
    res.type("html").send(
      `<!doctype html><html lang="${it ? "it" : "he"}" dir="${it ? "ltr" : "rtl"}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title>` +
        `<body style="font-family:system-ui,sans-serif;max-width:640px;margin:3rem auto;padding:0 1rem;line-height:1.6;color:#1d201c"><h1 style="font-size:1.5rem">${t[0]}</h1><p>${t[1]}</p>` +
        `<p>${t[2]} <code>User-agent: ${name}</code> ${it ? "o" : "או"} <code>*</code>).</p><p>${t[3]}</p><pre dir="ltr" style="background:#f3f1ec;padding:1rem;border-radius:8px">User-agent: ${name}\nDisallow: /</pre></body></html>`
    );
  });
  app.use(pub);
  app.use(brandFonts);
  // The pages our designer built from an empty file (atelier/): with SITE_WORKSHOP off, and for every other business, on to the standard page.
  app.use(pages);
  app.use(shareRoute);
  app.use(voice);
  app.use(billing);
  // 7D.13: the business's own money (its customers' payments), apart from our subscription billing above.
  app.use(payments);
  // Large bodies (uploads sent as JSON) only from a signed-in caller: anyone else gets 1 MB, so an
  // anonymous request can't make the server hold tens of MB before any check.
  // What the report-only content policy would have blocked. Logged briefly, a few per minute per address.
  app.post("/api/csp-report", express.json({ type: ["application/csp-report", "application/reports+json", "application/json"], limit: "16kb" }), (req, res) => {
    if (rateLimit(`csp:${ipBucket(req.ip)}`, 10, 60_000)) {
      const r = (req.body?.["csp-report"] ?? req.body?.[0]?.body ?? req.body ?? {}) as Record<string, unknown>;
      const pick = (k: string) => String(r[k] ?? "").slice(0, 200);
      console.warn("[csp]", pick("violated-directive") || pick("effectiveDirective"), pick("blocked-uri") || pick("blockedURL"), pick("document-uri") ? new URL(pick("document-uri"), "http://x").pathname : "");
    }
    res.status(204).end();
  });
  const bigJson = express.json({ limit: "30mb" });
  const smallJson = express.json({ limit: "1mb" });
  app.use("/api", (req, res, next) => (Number(req.headers["content-length"] ?? 0) > 1024 ** 2 && resolveAuth(req) ? bigJson : smallJson)(req, res, next));
  // MCP endpoint for AI assistants and automation tools (API key auth).
  app.post("/api/mcp", (req, res) => {
    handleMcp(req, res).catch((e) => {
      console.error(e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
    });
  });
  app.all("/api/mcp", (_req, res) => res.status(405).set("Allow", "POST").json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null }));
  app.use("/api", muse);
  app.use("/api", chancesRoutes);
  app.use("/api", nowRoutes);
  app.use("/api", gallery);
  app.use("/api", core);
  app.use("/api", team);
  app.use("/api", results);
  app.use("/api", inbox);
  app.use("/api", profile);
  app.use("/api", calendar);
  app.use("/api", atelier);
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
  try {
    const n = (await import("./modules/google")).resealAll();
    if (n) console.log(`Secrets sealed again with SECRETS_KEY: ${n}`);
  } catch (e) {
    console.error("reseal:", (e as Error).message);
  }
  try {
    const r = (await import("./upgrades/releaseItLanguage")).releaseItLanguageAtStart();
    if ("applied" in r ? r.applied : true) console.log(`Italian language rule (release 2026-12-21): ${JSON.stringify(r)}`);
  } catch (e) {
    console.error("italian language rule:", (e as Error).message);
  }
  const app = createApp();
  await setupClient(app, ENV.isProd);
  startScheduler();
  try {
    const n = (await import("./modules/onboarding")).resumeFinishes();
    if (n) console.log(`Onboarding resumed: ${n}`);
    const z = (await import("./modules/starter")).resumeStarters();
    if (z) console.log(`Starter kits resumed: ${z}`);
    const m = (await import("./modules/siteImport")).resumeImports();
    if (m) console.log(`Site readings resumed: ${m}`);
    const v = (await import("./modules/studio/clips")).resumeVideos();
    if (v) console.log(`Videos resumed: ${v}`);
    void (await import("./modules/siteImport")).tidyOwnSite().catch((e) => console.warn("own site:", (e as Error).message));
    const w = (await import("./routes/public")).resumeWhatsApp();
    if (w) console.log(`WhatsApp answers resumed: ${w}`);
  } catch (e) {
    console.error("onboarding resume:", (e as Error).message);
  }
  app.listen(ENV.port, async () => {
    console.log(`Listening on http://localhost:${ENV.port}`);
    // The delivery check opens the page on this very server, so it goes on only once the server answers.
    try {
      const n = (await import("./modules/siteInspect")).resumeChecks();
      if (n) console.log(`Page checks resumed: ${n}`);
    } catch (e) {
      console.error("page checks resume:", (e as Error).message);
    }
    try {
      const n = (await import("./modules/atelier/job")).resumePages();
      if (n) console.log(`Pages our designer was building, resumed: ${n}`);
    } catch (e) {
      console.error("designer pages resume:", (e as Error).message);
    }
    try {
      const n = (await import("./modules/reel/job")).resumeFilms();
      if (n) console.log(`Films our director was making, resumed: ${n}`);
    } catch (e) {
      console.error("films resume:", (e as Error).message);
    }
    try {
      const n = (await import("./modules/poster/job")).resumePosters();
      if (n) console.log(`Posts our designer was making, resumed: ${n}`);
    } catch (e) {
      console.error("posts resume:", (e as Error).message);
    }
    try {
      const n = (await import("./modules/logo/job")).resumeLogos();
      if (n) console.log(`Logos our designer was drawing, resumed: ${n}`);
    } catch (e) {
      console.error("logos resume:", (e as Error).message);
    }
  });
}

if (process.env.VITEST === undefined) main();
