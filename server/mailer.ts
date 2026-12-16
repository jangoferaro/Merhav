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
    // In production the text stays out of the logs (it can hold reset and invite links).
    console.log(`[mail not configured] to=${process.env.NODE_ENV === "production" ? mail.to.replace(/^(.).*(@.*)$/, "$1…$2") : mail.to} subject=${mail.subject}${process.env.NODE_ENV === "production" ? "" : `\n${mail.text}`}`);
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
      // A plain HTML twin of the text: mail providers trust a message with both more than text alone.
      html: htmlOf(mail.text),
      ...(mail.replyTo ? { reply_to: mail.replyTo } : {}),
    }),
  });
  if (!res.ok) {
    console.error("mail failed", res.status, await res.text().catch(() => ""));
    return false;
  }
  return true;
}

/** The text as simple HTML: paragraphs, line breaks and clickable links, right-to-left for Hebrew. */
export function htmlOf(text: string) {
  const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const rtl = /[\u0590-\u05FF]/.test(text);
  const body = text
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#1d4d3c">${u}</a>`).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<!doctype html><html dir="${rtl ? "rtl" : "ltr"}"><body style="margin:0;padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1c1a17;text-align:${rtl ? "right" : "left"}">${body}</body></html>`;
}

/** Base URL for links in e-mails: PUBLIC_URL, else the request's own origin. */
export function linkBase(reqOrigin: string) {
  // In production links always use the configured address: the Host header is the caller's to choose.
  if (!ENV.publicUrl && process.env.NODE_ENV === "production") throw new Error("PUBLIC_URL is required in production");
  return ENV.publicUrl || reqOrigin;
}
