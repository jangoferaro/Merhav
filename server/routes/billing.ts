import express, { Router } from "express";
import crypto from "node:crypto";
import { z } from "zod";
import { db, logActivity } from "../db";
import { ENV } from "../env";
import { requireAuth } from "../auth";
import { workspacePlan, usageCounts } from "../plans";
import { PLAN_KEYS, PLANS, PRICES, isPlanKey, type PlanKey } from "../../shared/plans";
import { workspaceLocale, tr, wsText } from "../locale";
import { linkBase } from "../mailer";
import { h, isOwnerUser, ws } from "./util";
import { cancel as cardcomCancel, cardcomReady, checkout as cardcomCheckout, confirm as cardcomConfirm, subscription } from "../modules/cardcom";

/** What the plan page shows about the paid subscription (never the token). */
function subscriptionView(w: string) {
  const s = subscription(w);
  return s ? { plan: s.plan, status: s.status, periodEnd: s.period_end, last4: s.last4, amount: s.amount } : null;
}

export const billing = Router();

/** Swappable for tests. */
let fetchImpl: typeof fetch = (...a) => fetch(...a);
export const setBillingFetch = (f: typeof fetch) => (fetchImpl = f);

const priceId = (plan: PlanKey) => process.env[`STRIPE_PRICE_${plan.toUpperCase()}`] || "";
const stripeReady = () => Boolean(ENV.stripeKey && PLAN_KEYS.filter((p) => p !== "free").every((p) => priceId(p)));

billing.get(
  "/api/plan",
  requireAuth,
  h((req, res) => {
    const w = ws(req);
    res.json({
      ...workspacePlan(w),
      usage: usageCounts(w),
      plans: PLAN_KEYS.map((k) => ({ key: k, price: PRICES[workspaceLocale(w)][k], limits: PLANS[k] })),
      onlinePayment: stripeReady() || cardcomReady(),
      subscription: subscriptionView(w),
    });
  })
);

/** Starts a Stripe Checkout subscription for a plan; returns the page to send the owner to. */
billing.post(
  "/api/billing/checkout",
  express.json(),
  requireAuth,
  h(async (req, res) => {
    const { plan } = z.object({ plan: z.enum(["starter", "pro", "business"]) }).parse(req.body);
    // Israel: Cardcom (shekels, invoices). Stripe stays for markets that use it.
    if (cardcomReady()) {
      if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
      return res.json({ url: await cardcomCheckout(ws(req), plan) });
    }
    if (!stripeReady()) return res.status(400).json({ error: tr(req, "err.billingNotConfigured") });
    const w = ws(req);
    const base = linkBase(`${req.protocol}://${req.get("host")}`);
    const form = new URLSearchParams({
      mode: "subscription",
      "line_items[0][price]": priceId(plan),
      "line_items[0][quantity]": "1",
      success_url: `${base}/plan?paid=1`,
      cancel_url: `${base}/plan`,
      client_reference_id: w,
      "metadata[workspace_id]": w,
      "metadata[plan]": plan,
      "subscription_data[metadata][workspace_id]": w,
      "subscription_data[metadata][plan]": plan,
    });
    const customer = (db().prepare("SELECT stripe_customer FROM workspaces WHERE id = ?").get(w) as { stripe_customer: string | null }).stripe_customer;
    if (customer) form.set("customer", customer);
    else if (req.auth!.user?.email) form.set("customer_email", req.auth!.user.email);
    const r = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { Authorization: `Bearer ${ENV.stripeKey}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    const data = (await r.json().catch(() => ({}))) as { url?: string; error?: { message?: string } };
    if (!r.ok || !data.url) return res.status(502).json({ error: data.error?.message ?? "Stripe error" });
    res.json({ url: data.url });
  })
);

/** Stripe signs webhooks: v1 = HMAC-SHA256(secret, `${t}.${raw body}`). */
export function validStripeSignature(raw: string, header: string | undefined, secret: string, tolerance = 300, nowSec = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(nowSec - t) > tolerance) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex");
  return header
    .split(",")
    .filter((p) => p.startsWith("v1="))
    .some((p) => {
      const given = Buffer.from(p.slice(3));
      const want = Buffer.from(expected);
      return given.length === want.length && crypto.timingSafeEqual(given, want);
    });
}

function setPlan(workspaceId: string, plan: PlanKey, extra: { customer?: string; subscription?: string | null } = {}) {
  const exists = db().prepare("SELECT 1 FROM workspaces WHERE id = ?").get(workspaceId);
  if (!exists) return;
  db()
    .prepare("UPDATE workspaces SET plan = ?, stripe_customer = coalesce(?, stripe_customer), stripe_subscription = ? WHERE id = ?")
    .run(plan, extra.customer ?? null, extra.subscription === undefined ? null : extra.subscription, workspaceId);
  logActivity(workspaceId, "plan", wsText(workspaceId, "activity.planChanged", { plan }));
}

billing.post(
  "/hooks/stripe",
  express.raw({ type: "*/*", limit: "1mb" }),
  h((req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    if (!validStripeSignature(raw, req.get("Stripe-Signature"), ENV.stripeWebhookSecret)) return res.status(400).json({ error: "bad signature" });
    const event = JSON.parse(raw) as { type: string; data: { object: Record<string, any> } };
    const o = event.data.object;
    if (event.type === "checkout.session.completed") {
      const w = o.metadata?.workspace_id ?? o.client_reference_id;
      if (w && isPlanKey(o.metadata?.plan)) setPlan(w, o.metadata.plan, { customer: o.customer, subscription: o.subscription });
    } else if (event.type === "customer.subscription.updated") {
      const w = o.metadata?.workspace_id;
      if (w && isPlanKey(o.metadata?.plan)) setPlan(w, ["active", "trialing", "past_due"].includes(o.status) ? o.metadata.plan : "free", { subscription: o.id });
    } else if (event.type === "customer.subscription.deleted") {
      const w = o.metadata?.workspace_id;
      if (w) setPlan(w, "free", { subscription: null });
    }
    res.json({ received: true });
  })
);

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
    const open = db().prepare("SELECT lp_id FROM billing_checkouts WHERE workspace_id = ? AND status = 'pending' AND created_at > ?").all(ws(req), Date.now() - 3 * 3600e3) as { lp_id: string }[];
    for (const o of open) await cardcomConfirm(o.lp_id).catch((e) => console.error("cardcom sync:", (e as Error).message));
    res.json({ ...workspacePlan(ws(req)), subscription: subscriptionView(ws(req)) });
  })
);

billing.post(
  "/api/billing/cancel",
  requireAuth,
  h((req, res) => {
    if (!isOwnerUser(req)) return res.status(403).json({ error: tr(req, "err.forbidden") });
    cardcomCancel(ws(req));
    res.json({ subscription: subscriptionView(ws(req)) });
  })
);
