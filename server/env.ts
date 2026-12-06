import "dotenv/config";
import path from "node:path";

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
  /** Transactional e-mail through Resend (resend.com). Without it, links are logged and shown to admins. */
  resendApiKey: process.env.RESEND_API_KEY || "",
  mailFrom: process.env.MAIL_FROM || "",
};
