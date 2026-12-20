import "dotenv/config";
import path from "node:path";
import { isLocale, type Locale } from "../shared/locale";

export const ENV = {
  port: Number(process.env.PORT || 3000),
  isProd: process.env.NODE_ENV === "production",
  dataDir: path.resolve(process.env.DATA_DIR || "data"),
  /** Main model for agents, the business brain and the app builder. */
  model: process.env.CLAUDE_MODEL || "claude-opus-5-5",
  /** Model for replies to customers (site chat, WhatsApp, e-mail); the team and the owner's chats keep the main model. */
  customerModel: process.env.CUSTOMER_MODEL || process.env.CLAUDE_MODEL || "claude-opus-5-5",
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
   * Every deployment is ONE market, a separate product with its own site, audience and data:
   * Israel (MARKET=he, the default) or Italy (MARKET=it, AIGENTI.it). Everything uses that language
   * and there are no language pickers. MARKET=multi is only for development and tests.
   */
  market: (process.env.MARKET === "multi" ? null : isLocale(process.env.MARKET) ? process.env.MARKET : "he") as Locale | null,
  /** Transactional e-mail through Resend (resend.com). Without it, links are logged and shown to admins. */
  resendApiKey: process.env.RESEND_API_KEY || "",
  /** WhatsApp sending and webhook signature checks through Twilio. */
  /** Subscriptions through Stripe Checkout. Prices per plan: STRIPE_PRICE_STARTER / _PRO / _BUSINESS. */
  stripeKey: process.env.STRIPE_SECRET_KEY || "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || "",
  twilioSid: process.env.TWILIO_ACCOUNT_SID || "",
  twilioToken: process.env.TWILIO_AUTH_TOKEN || "",
  /**
   * Optional: a separate Twilio account for WhatsApp only (its sender sits in its own WABA). When both are set,
   * every WhatsApp call (send, typing, media, templates, broadcast, webhook signature) uses them; voice and phone
   * numbers stay on TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN. Unset: WhatsApp uses those too, as before.
   */
  twilioWaSid: process.env.TWILIO_WA_ACCOUNT_SID || "",
  twilioWaToken: process.env.TWILIO_WA_AUTH_TOKEN || "",
  /** The WhatsApp sender, e.g. +14155238886 (Twilio sandbox) or the business's approved number. */
  twilioWhatsappFrom: process.env.TWILIO_WHATSAPP_FROM || "",
  /** The approved WhatsApp template (Twilio Content SID, HX…) that opens a conversation outside the 24-hour window. */
  twilioTemplateSid: process.env.TWILIO_TEMPLATE_SID || "",
  /** The CEO's own template: her whole message inside it, so the owner reads it at once (one variable). */
  twilioOwnerTemplateSid: process.env.TWILIO_OWNER_TEMPLATE_SID || "",
  mailFrom: process.env.MAIL_FROM || "",
};
