import crypto from "node:crypto";
import { ENV } from "./env";
import { db, now, logActivity } from "./db";
import { mailConfigured, sendMail } from "./mailer";
import { normalizePhone } from "../shared/phone";
import { workspaceLocale, wsText } from "./locale";
import { UserError } from "./errors";
import { assertFeature } from "./plans";

/** Swappable for tests. */
let fetchImpl: typeof fetch = (...args) => fetch(...args);
export function setFetch(f: typeof fetch) {
  fetchImpl = f;
}

export const whatsappConfigured = () => Boolean(ENV.twilioSid && ENV.twilioToken && ENV.twilioWhatsappFrom);
export const channelsStatus = () => ({ whatsapp: whatsappConfigured(), email: mailConfigured() });

const asWhatsapp = (n: string) => (n.startsWith("whatsapp:") ? n : `whatsapp:${n}`);

/** Sends a WhatsApp message through Twilio. Returns the Twilio message id. */
/** The sender a business's messages go out from: its own number when it has one, else the platform's. */
export function whatsappSender(workspaceId?: string) {
  if (workspaceId) {
    const w = db().prepare("SELECT whatsapp_from FROM workspaces WHERE id = ?").get(workspaceId) as { whatsapp_from: string } | undefined;
    if (w?.whatsapp_from) return w.whatsapp_from;
  }
  return ENV.twilioWhatsappFrom;
}

export async function sendWhatsApp(to: string, body: string, from = ENV.twilioWhatsappFrom, mediaUrl?: string): Promise<string> {
  const form = new URLSearchParams({ From: asWhatsapp(from), To: asWhatsapp(to), Body: body });
  if (mediaUrl) form.set("MediaUrl", mediaUrl);
  const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${ENV.twilioSid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${ENV.twilioSid}:${ENV.twilioToken}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form,
  });
  const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
  if (!res.ok || !data.sid) throw new Error(data.message || `Twilio ${res.status}`);
  return data.sid;
}

type OutboxRow = { id: number; workspace_id: string; channel: string; recipient: string; subject: string; body: string; status: string };

/**
 * Sends one outbox message the owner approved. On success it is marked sent with the provider id;
 * on failure it is marked failed with the reason, so the owner can fix the text or number and retry.
 */
export async function sendOutboxItem(workspaceId: string, id: number, editedBody?: string) {
  const item = db().prepare("SELECT * FROM outbox WHERE id = ? AND workspace_id = ?").get(id, workspaceId) as OutboxRow | undefined;
  if (!item) throw new UserError("err.notFound", undefined, 404);
  if (item.status === "sent") throw new UserError("err.alreadySent", undefined, 409);
  const body = (editedBody ?? item.body).trim();
  if (editedBody !== undefined) db().prepare("UPDATE outbox SET body = ? WHERE id = ?").run(body, id);

  try {
    let providerId = "";
    if (item.channel === "whatsapp") {
      assertFeature(workspaceId, "whatsapp");
      if (!whatsappConfigured()) throw new UserError("err.whatsappNotConfigured");
      const to = normalizePhone(item.recipient.replace(/^whatsapp:/, ""), workspaceLocale(workspaceId));
      if (!to.startsWith("+")) throw new UserError("err.phoneNotInternational", { phone: item.recipient });
      providerId = await sendWhatsApp(to, body, whatsappSender(workspaceId));
    } else {
      assertFeature(workspaceId, "email");
      if (!mailConfigured()) throw new UserError("err.emailNotConfigured");
      const ws = db().prepare("SELECT name, privacy_email FROM workspaces WHERE id = ?").get(workspaceId) as { name: string; privacy_email: string };
      const ok = await sendMail({ to: item.recipient, subject: item.subject, text: body, fromName: ws.name, replyTo: ws.privacy_email || undefined });
      if (!ok) throw new Error("e-mail provider refused the message");
      providerId = "email";
    }
    db().prepare("UPDATE outbox SET status = 'sent', sent_at = ?, provider_id = ?, error = '' WHERE id = ?").run(now(), providerId, id);
    logActivity(workspaceId, "outbox", wsText(workspaceId, "activity.messageSent", { to: item.recipient }));
    return { ok: true as const };
  } catch (e) {
    const reason = e instanceof UserError ? wsText(workspaceId, e.key, e.vars) : e instanceof Error ? e.message : String(e);
    db().prepare("UPDATE outbox SET status = 'failed', error = ? WHERE id = ?").run(reason.slice(0, 500), id);
    if (e instanceof UserError) throw e;
    throw new UserError("err.sendFailed", { reason: reason.slice(0, 200) }, 502);
  }
}

/**
 * Twilio signs every webhook: base64(HMAC-SHA1(auth token, full URL + sorted POST params)).
 * https://www.twilio.com/docs/usage/webhooks/webhooks-security
 */
export function twilioSignature(token: string, url: string, params: Record<string, string>): string {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return crypto.createHmac("sha1", token).update(Buffer.from(data, "utf8")).digest("base64");
}

export function validTwilioRequest(url: string, params: Record<string, string>, signature: string | undefined): boolean {
  // Without the auth token nothing can be verified, and the URL token is public (it is the widget's):
  // refuse, or anyone could post as a customer or as the owner's own WhatsApp number.
  if (!ENV.twilioToken) return false;
  if (!signature) return false;
  const expected = Buffer.from(twilioSignature(ENV.twilioToken, url, params));
  const given = Buffer.from(signature);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}
