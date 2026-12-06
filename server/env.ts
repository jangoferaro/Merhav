import "dotenv/config";
import path from "node:path";
import { isLocale, type Locale } from "../shared/locale";

export const ENV = {
  port: Number(process.env.PORT || 3000),
  isProd: process.env.NODE_ENV === "production",
  dataDir: path.resolve(process.env.DATA_DIR || "data"),
  /** Main model for agents, the business brain and the app builder. */
  model: process.env.CLAUDE_MODEL || "claude-opus-5-5",
  /** Thinking effort for chat-style replies: low | medium | high | xhigh | max. */
  chatEffort: (process.env.CHAT_EFFORT || "medium") as "low" | "medium" | "high" | "xhigh" | "max",
  /** Comma-separated e-mails that see the platform admin page. */
  adminEmails: (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  /** Public base URL, used in embed snippets and webhooks. */
  publicUrl: (process.env.PUBLIC_URL || "").replace(/\/$/, ""),
  allowSignup: process.env.ALLOW_SIGNUP !== "false",
  /**
   * Single-market instance (e.g. MARKET=it for AIUTO.it on its own server and domain): every
   * workspace, page and e-mail uses this locale and the language pickers are hidden.
   * Empty = multi-market, the language is chosen per workspace.
   */
  market: (isLocale(process.env.MARKET) ? process.env.MARKET : null) as Locale | null,
  /** Transactional e-mail through Resend (resend.com). Without it, links are logged and shown to admins. */
  resendApiKey: process.env.RESEND_API_KEY || "",
  /** WhatsApp sending and webhook signature checks through Twilio. */
  /** Subscriptions through Stripe Checkout. Prices per plan: STRIPE_PRICE_STARTER / _PRO / _BUSINESS. */
  stripeKey: process.env.STRIPE_SECRET_KEY || "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
  twilioSid: process.env.TWILIO_ACCOUNT_SID || "",
  twilioToken: process.env.TWILIO_AUTH_TOKEN || "",
  /** The WhatsApp sender, e.g. +14155238886 (Twilio sandbox) or the business's approved number. */
  twilioWhatsappFrom: process.env.TWILIO_WHATSAPP_FROM || "",
  mailFrom: process.env.MAIL_FROM || "",
};
