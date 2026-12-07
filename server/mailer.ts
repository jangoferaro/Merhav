import { ENV } from "./env";
import { brandFor } from "../shared/brand";

export type Mail = { to: string; subject: string; text: string; replyTo?: string; fromName?: string };

/** Last messages, for tests and for running without an e-mail provider. */
export const sentMail: Mail[] = [];

export const mailConfigured = () => Boolean(ENV.resendApiKey && ENV.mailFrom);

/** Sends a transactional e-mail. Returns false when no provider is configured (the mail is logged). */
export async function sendMail(mail: Mail): Promise<boolean> {
  sentMail.push(mail);
  if (sentMail.length > 50) sentMail.shift();
  if (!mailConfigured()) {
    console.log(`[mail not configured] to=${mail.to} subject=${mail.subject}\n${mail.text}`);
    return false;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${ENV.resendApiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      // MAIL_FROM may be a bare address or "Name <address>": only the address is used here.
      from: `${mail.fromName || brandFor(ENV.market).name} <${ENV.mailFrom.match(/<([^>]+)>/)?.[1] ?? ENV.mailFrom.trim()}>`,
      to: [mail.to],
      subject: mail.subject,
      text: mail.text,
      ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
    }),
  });
  if (!res.ok) {
    console.error("mail failed", res.status, await res.text().catch(() => ""));
    return false;
  }
  return true;
}

/** Base URL for links in e-mails: PUBLIC_URL, else the request's own origin. */
export function linkBase(reqOrigin: string) {
  return ENV.publicUrl || reqOrigin;
}
