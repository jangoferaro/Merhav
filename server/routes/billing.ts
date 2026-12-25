import { whatsappConfigured } from "../channels";
import express, { Router } from "express";
import { z } from "zod";
import { db, logActivity } from "../db";
import { ENV } from "../env";
import { ipBucket, rateLimit, requireAdmin, requireAuth } from "../auth";
import { workspacePlan, usageCounts } from "../plans";
import { agentLimitState } from "../modules/agentLimit";
import { BUSINESS_PLAN_KEYS, PLANS, PRICES } from "../../shared/plans";
import { isPersonal } from "../modules/personal";
import { workspaceLocale, tr, wsText } from "../locale";
import { sendMail } from "../mailer";
import { h, isOwnerUser, ws } from "./util";
import { cancel as cardcomCancel, cardcomReady, checkout as cardcomCheckout, confirm as cardcomConfirm, subscription } from "../modules/cardcom";
import { growAddonCheckout, growCancel, growCheckout, growConfirm, growReady, growWebhook } from "../modules/grow";
import { paddleCancel, paddleCard, paddleChange, paddleCheckout, paddleConfirm, paddleFor, paddleReady, paddleWebhook, validPaddleSignature } from "../modules/paddle";
import { PAY_SCRIPT, payPage } from "../modules/payPage";
import { cancelAddon, stopAddons } from "../modules/addonCharges";
import { activateProduct, addonCatalog, assertAddon, extrasHere, hasAddon } from "../modules/addons";
import { filmsOn } from "../modules/reel/job";
import { postersOn } from "../modules/poster/job";
import { askForFiles, folderOf, siteFilesView } from "../modules/siteFiles";
import { fits } from "../modules/planFit";
import { filesOwned, livePage, workshopOn } from "../modules/atelier/store";
import { ConnectInput, DOC_KINDS, IssueInput, connectInvoicing, disconnectInvoicing, invoicingStatus, issueDocument, recentDocuments, setInvoicingKind } from "../modules/invoicing";
import { isProductKey, PRODUCT_KEYS, soldIn } from "../../shared/addons";

/** The owner's mobile from their WhatsApp line, to prefill the payment page. */
function ownerPhone(w: string) {
  const raw = (db().prepare("SELECT owner_whatsapp FROM workspaces WHERE id = ?").get(w) as { owner_whatsapp: string } | undefined)?.owner_whatsapp ?? "";
  return (raw.split(",")[0] ?? "").replace(/^\+972/, "0");
}

/** What the plan page shows about the paid subscription (never the token). */
function subscriptionView(w: string) {
  const s = subscription(w);
  // `own`: the plan and the card of this subscription are changed on it, without a new one.
  return s ? { plan: s.plan, status: s.status, periodEnd: s.period_end, last4: s.last4, amount: s.amount, own: s.provider === "paddle" } : null;
}

export const billing = Router();

billing.get(
  "/api/plan",
  requireAuth,
  h((req, res) => {
    const w = ws(req);
    // 7D.13-P: who is active within the plan and who is paused (kept, not deleted); first, so usage counts it.
    const agentsActive = agentLimitState(w);
    res.json({
      ...workspacePlan(w),
      usage: usageCounts(w),
      agentsActive,
      // A personal account sees only its own plan; a business never sees it.
      plans: (isPersonal(w) ? (["personal"] as const) : BUSINESS_PLAN_KEYS).map((k) => ({ key: k, price: PRICES[workspaceLocale(w)][k], limits: PLANS[k] })),
      onlinePayment: paddleFor(w) || cardcomReady() || growReady(),
      // A line not set up on this server yet: the plan cards say "soon" rather than sell it.
      channels: { whatsapp: whatsappConfigured(), phone: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) },
      // Grow needs the payer's full name and Israeli mobile on the payment page.
      payer: growReady() ? { fullName: req.auth!.user?.name ?? "", phone: ownerPhone(w), email: req.auth!.user?.email ?? "" } : null,
      subscription: subscriptionView(w),
      // Plans this business asked for in the last month, while there is no payment page to send it to.
      asked: (db().prepare("SELECT plan FROM billing_checkouts WHERE workspace_id = ? AND status = 'asked' AND created_at > ?").all(w, Date.now() - 30 * 864e5) as { plan: string }[]).map((r) => r.plan),
      // Our designer builds this business a site of its own, once it is on a plan (or in its free month).
      site: workshopOn(w),
      // Its files, to buy once and take along.
      files: isPersonal(w) ? null : siteFilesView(w),
      // Paid here at once; without a payment page the owner asks.
      filesPay: paddleFor(w),
      // Every add-on that works here today comes with Business: how many, and what they cost one by one.
      extras: { n: extrasHere(w).keys.length, keys: extrasHere(w).keys, sum: extrasHere(w).sum },
      // Films and posts by our design team are open to whoever is on Business (and to nobody who only reads about it).
      crew: process.env.STUDIO_REEL === "business" && process.env.STUDIO_POSTER === "business",
      // The smallest plan that holds what they used so far, once there is enough to go by.
      fits: isPersonal(w) ? null : fits(w),
    });
  })
);

/**
 * No payment page on this server yet: the owner asks for a plan here, and the platform's people hear of it by mail and
 * in what happened lately (adminStats.ts). Asked again within a week, it is the same request: no second mail.
 */
billing.post(
  "/api/plan/ask",
  express.json(),
  requireAuth,
  h(async (req, res) => {
    const { plan } = z.object({ plan: z.enum(["starter", "pro", "business", "personal"]) }).parse(req.body);
    const w = ws(req), at = Date.now();
    if (!isOwnerUser(req) || (plan === "personal") !== isPersonal(w)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const fresh = db()
      .prepare("INSERT INTO billing_checkouts (lp_id, workspace_id, plan, amount, status, created_at, provider) VALUES (?,?,?,0,'asked',?,'asked') ON CONFLICT(lp_id) DO UPDATE SET created_at = excluded.created_at WHERE billing_checkouts.created_at < excluded.created_at - 604800000")
      .run(`asked:${w}:${plan}`, w, plan, at).changes;
    if (fresh) {
      const { name: business } = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(w) as { name: string }, today = workspacePlan(w);
      const about = { business, plan: wsText(w, `plan.name.${plan}`), name: req.auth!.user!.name || "-", email: req.auth!.user!.email, phone: ownerPhone(w) || "-", now: wsText(w, today.trial ? "plan.trialNow" : `plan.name.${today.plan}`) };
      for (const to of ENV.adminEmails) await sendMail({ to, subject: wsText(w, "plan.ask.mailSubject", about), text: wsText(w, "plan.ask.mailText", about) }).catch(() => false);
    }
    res.json({ ok: true });
  })
);

billing.post(
  "/api/plan/site-files/ask",
  express.json(),
  requireAuth,
  h(async (req, res) => {
    const w = ws(req);
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    if (siteFilesView(w)?.state === "can") await askForFiles(w, { name: req.auth!.user!.name, email: req.auth!.user!.email, phone: ownerPhone(w) });
    res.json({ files: siteFilesView(w) });
  })
);
billing.get(
  "/api/plan/site-files",
  requireAuth,
  h((req, res) => {
    const w = ws(req), page = livePage(w);
    if (!isOwnerUser(req) || !page || !filesOwned(w)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    if (!rateLimit(`site-files:${w}`, 20, 3600e3)) return res.status(429).json({ error: tr(req, "err.tooManyAttempts") });
    res.setHeader("Content-Disposition", 'attachment; filename="site.zip"');
    res.setHeader("Cache-Control", "private, no-store");
    res.type("application/zip").send(folderOf(page));
  })
);

/** The files of the site, paid once. */
billing.post(
  "/api/plan/site-files/checkout",
  requireAuth,
  h(async (req, res) => {
    const w = ws(req), state = siteFilesView(w)?.state;
    if (!isOwnerUser(req) || (state !== "can" && state !== "asked")) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json({ url: await paddleCheckout(w, "site") });
  })
);

/** Starts the subscription to a plan; returns the payment page to send the owner to. */
billing.post(
  "/api/billing/checkout",
  express.json(),
  requireAuth,
  h(async (req, res) => {
    const { plan, fullName, phone } = z.object({ plan: z.enum(["starter", "pro", "business", "personal"]), fullName: z.string().max(80).optional(), phone: z.string().max(20).optional() }).parse(req.body);
    // The personal plan is for personal accounts only, and they buy nothing else.
    if ((plan === "personal") !== isPersonal(ws(req))) return res.status(400).json({ error: tr(req, "err.forbidden") });
    // Italy: Paddle. Israel: Grow (direct debit run by Grow, invoices included), else Cardcom.
    if (paddleFor(ws(req))) {
      if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
      return res.json({ url: await paddleCheckout(ws(req), plan) });
    }
    if (growReady()) {
      if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
      return res.json({ url: await growCheckout(ws(req), plan, { fullName: fullName ?? req.auth!.user?.name ?? "", phone: phone ?? ownerPhone(ws(req)), email: req.auth!.user?.email ?? "" }) });
    }
    if (cardcomReady()) {
      if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
      return res.json({ url: await cardcomCheckout(ws(req), plan) });
    }
    return res.status(400).json({ error: tr(req, "err.billingNotConfigured") });
  })
);

/** The owner moves the running subscription to another plan, or goes to the page where the card is changed (Paddle). */
billing.post(
  "/api/billing/change",
  express.json(),
  requireAuth,
  h(async (req, res) => {
    const { plan } = z.object({ plan: z.enum(["starter", "pro", "business"]) }).parse(req.body);
    if (!isOwnerUser(req) || isPersonal(ws(req))) return res.status(403).json({ error: tr(req, "err.forbidden") });
    await paddleChange(ws(req), plan);
    res.json({ subscription: subscriptionView(ws(req)) });
  })
);
billing.post(
  "/api/billing/card",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json({ url: await paddleCard(ws(req)) });
  })
);

/** Paddle's messages (signed). They only say where to look: the state itself is read back from Paddle (paddle.ts). */
billing.post(
  "/hooks/paddle",
  express.raw({ type: "*/*", limit: "1mb" }),
  h(async (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    if (!validPaddleSignature(raw, req.get("Paddle-Signature"), process.env.PADDLE_WEBHOOK_SECRET ?? "")) return res.status(400).json({ error: "bad signature" });
    try {
      await paddleWebhook(JSON.parse(raw));
    } catch (e) {
      // Not taken: Paddle sends it again.
      console.error("paddle webhook:", (e as Error).message);
      return res.status(500).json({ ok: false });
    }
    res.json({ ok: true });
  })
);

/** The payment page: Paddle's window opens on it by itself, for the sale named in the address. Also where the links in Paddle's e-mails lead. */
billing.get("/paga", (_req, res, next) => (paddleReady() ? res.setHeader("Cache-Control", "no-store").type("html").send(payPage()) : next()));
billing.get("/paga.js", (_req, res, next) => (paddleReady() ? res.type("js").send(PAY_SCRIPT) : next()));

/**
 * Cardcom calls this when a payment page finishes. Its body is only a hint: the deal is read back
 * from Cardcom (GetLpResult) before anything changes.
 */
billing.post(
  "/hooks/cardcom",
  express.json({ limit: "1mb" }),
  express.urlencoded({ extended: false, limit: "1mb" }),
  h(async (req, res) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const lp = String(b.LowProfileId ?? b.lowprofilecode ?? req.query.lowprofilecode ?? "");
    if (/^[\w-]{8,64}$/.test(lp)) await cardcomConfirm(lp).catch((e) => console.error("cardcom webhook:", (e as Error).message));
    res.json({ ok: true });
  })
);

/** After the redirect back from the payment page: confirm this business's open payment pages now. */
billing.post(
  "/api/billing/sync",
  requireAuth,
  h(async (req, res) => {
    const open = db().prepare("SELECT lp_id, provider FROM billing_checkouts WHERE workspace_id = ? AND status = 'pending' AND created_at > ?").all(ws(req), Date.now() - 3 * 3600e3) as { lp_id: string; provider: string }[];
    const done = await Promise.all(open.map((o) => (o.provider === "paddle" ? paddleConfirm(o.lp_id) : o.provider === "grow" ? growConfirm(o.lp_id) : cardcomConfirm(o.lp_id)).catch((e) => (console.error("billing sync:", (e as Error).message), false))));
    // `waiting`: nothing was confirmed yet (the money can take a few seconds to show), so the page may ask again.
    res.json({ ...workspacePlan(ws(req)), subscription: subscriptionView(ws(req)), waiting: open.length > 0 && !done.includes(true) });
  })
);

/**
 * Stops every charge before a business is deleted, the plan's and the add-ons' (otherwise the card keeps
 * being charged with no account left to cancel from).
 */
export async function stopAllCharges(w: string) {
  await stopAddons(w);
  const by = subscription(w)?.provider;
  if (by === "paddle") await paddleCancel(w, "now");
  else if (by === "grow") await growCancel(w);
  else cardcomCancel(w);
}

billing.post(
  "/api/billing/cancel",
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const by = subscription(ws(req))?.provider;
    if (by === "paddle") await paddleCancel(ws(req));
    else if (by === "grow") await growCancel(ws(req));
    else cardcomCancel(ws(req));
    res.json({ subscription: subscriptionView(ws(req)) });
  })
);

/** Grow: the first charge of a direct debit (form-encoded, nested data[...]). Verified with Grow before use. */
billing.post(
  "/hooks/grow/notify",
  express.urlencoded({ extended: true, limit: "1mb" }),
  express.json({ limit: "1mb" }),
  h(async (req, res) => {
    const b = (req.body ?? {}) as { data?: Record<string, string>; processId?: string };
    const data = (b.data && typeof b.data === "object" ? b.data : (b as Record<string, string>)) ?? {};
    const processId = String(data.processId ?? b.processId ?? "").replace(/\D/g, "");
    // Public URL: guessing process ids is slowed down (Grow sends a handful per payment).
    if (!rateLimit(`grow-notify:${ipBucket(req.ip)}`, 60, 3600e3)) return res.status(429).json({ ok: false });
    if (processId) await growConfirm(processId, data).catch((e) => console.error("grow notify:", (e as Error).message));
    res.status(200).json({ ok: true });
  })
);

/** Grow account webhooks: monthly charges and failed charges (checked against GROW_WEBHOOK_KEY). */
billing.post(
  "/hooks/grow/webhook",
  express.json({ limit: "1mb" }),
  express.urlencoded({ extended: true, limit: "1mb" }),
  h(async (req, res) => {
    await growWebhook((req.body ?? {}) as Record<string, unknown>).catch((e) => console.error("grow webhook:", (e as Error).message));
    res.status(200).json({ ok: true });
  })
);

/** Add-ons: the catalog with this business's state, buying one, cancelling one. */
billing.get(
  "/api/addons",
  requireAuth,
  h((req, res) => res.json({ ...addonCatalog(ws(req)), onlinePayment: growReady() || paddleFor(ws(req)), payer: growReady() ? { fullName: req.auth!.user?.name ?? "", phone: ownerPhone(ws(req)) } : null }))
);

billing.post(
  "/api/addons/checkout",
  express.json(),
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { product, fullName, phone } = z.object({ product: z.enum(PRODUCT_KEYS), fullName: z.string().max(80).optional(), phone: z.string().max(20).optional() }).parse(req.body);
    if (paddleFor(ws(req))) return res.json({ url: await paddleCheckout(ws(req), `addon:${product}`) });
    if (!growReady()) return res.status(400).json({ error: tr(req, "err.billingNotConfigured") });
    res.json({ url: await growAddonCheckout(ws(req), product, { fullName: fullName ?? req.auth!.user?.name ?? "", phone: phone ?? ownerPhone(ws(req)), email: req.auth!.user?.email ?? "" }) });
  })
);

billing.post(
  "/api/addons/cancel",
  express.json(),
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    const { product } = z.object({ product: z.enum(PRODUCT_KEYS) }).parse(req.body);
    await cancelAddon(ws(req), product);
    res.json(addonCatalog(ws(req)));
  })
);

/** Admin: turn an add-on on for a business by hand (a gift, a pilot, a payment taken elsewhere). */
billing.post(
  "/api/admin/addons/grant",
  express.json(),
  requireAdmin,
  h((req, res) => {
    const { workspaceId, product, months } = z.object({ workspaceId: z.string().min(1).max(64), product: z.string(), months: z.number().int().min(1).max(24).default(1) }).parse(req.body);
    if (!isProductKey(product)) return res.status(400).json({ error: "unknown product" });
    if (!db().prepare("SELECT 1 FROM workspaces WHERE id = ?").get(workspaceId)) return res.status(404).json({ error: "unknown workspace" });
    activateProduct(workspaceId, product, 0, { provider: "manual" }, Date.now() + months * 30 * 864e5);
    res.json({ ok: true });
  })
);

// ---- Receipts and invoices for the business's own customers (the "invoices" add-on). ----

billing.get(
  "/api/invoicing",
  requireAuth,
  h((req, res) =>
    res.json({
      ...invoicingStatus(ws(req)),
      available: soldIn("invoices", workspaceLocale(ws(req))),
      owner: isOwnerUser(req),
      active: hasAddon(ws(req), "invoices"),
      docs: recentDocuments(ws(req)),
    })
  )
);

billing.post(
  "/api/invoicing/connect",
  express.json(),
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    assertAddon(ws(req), "invoices");
    if (!soldIn("invoices", workspaceLocale(ws(req)))) return res.status(400).json({ error: tr(req, "addons.err.soon") });
    res.json(await connectInvoicing(ws(req), ConnectInput.parse(req.body)));
  })
);

billing.put(
  "/api/invoicing",
  express.json(),
  requireAuth,
  h((req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    res.json(setInvoicingKind(ws(req), z.object({ kind: z.enum(DOC_KINDS) }).parse(req.body).kind));
  })
);

billing.delete(
  "/api/invoicing",
  requireAuth,
  h((req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    disconnectInvoicing(ws(req));
    res.json({ ok: true });
  })
);

billing.post(
  "/api/invoicing/issue",
  express.json(),
  requireAuth,
  h(async (req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    assertAddon(ws(req), "invoices");
    res.json(await issueDocument(ws(req), IssueInput.parse(req.body)));
  })
);
