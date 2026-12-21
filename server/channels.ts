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

/** The Twilio account WhatsApp goes through: the WhatsApp-only pair when both are set, otherwise the main one. */
export function waCreds(): { sid: string; token: string } {
  return ENV.twilioWaSid && ENV.twilioWaToken ? { sid: ENV.twilioWaSid, token: ENV.twilioWaToken } : { sid: ENV.twilioSid, token: ENV.twilioToken };
}
const waAuth = () => `Basic ${Buffer.from(`${waCreds().sid}:${waCreds().token}`).toString("base64")}`;
export const whatsappConfigured = () => Boolean(waCreds().sid && waCreds().token && ENV.twilioWhatsappFrom);
export const channelsStatus = () => ({ whatsapp: whatsappConfigured(), email: mailConfigured() });

const asWhatsapp = (n: string) => (n.startsWith("whatsapp:") ? n : `whatsapp:${n}`);

/** The sender a business's messages go out from: its own number when it has one, else the platform's. */
export function whatsappSender(workspaceId?: string) {
  if (workspaceId) {
    const w = db().prepare("SELECT whatsapp_from FROM workspaces WHERE id = ?").get(workspaceId) as { whatsapp_from: string } | undefined;
    if (w?.whatsapp_from) return w.whatsapp_from;
  }
  return ENV.twilioWhatsappFrom;
}

// ---- The 24-hour window ---------------------------------------------------------------------
// WhatsApp lets a business write freely only within 24 hours of the person's last message. Outside
// it, one approved template goes out ("you have a new message from …, reply to get it"), the full
// message waits, and it is delivered the moment the person replies.

const bare = (n: string) => n.replace(/^whatsapp:/, "").trim();
const WINDOW = 23.5 * 3600e3;

/** Every inbound WhatsApp message opens (or renews) the window between that person and that line. */
export function noteInbound(contact: string, line: string) {
  db().prepare("INSERT INTO wa_inbound (contact, line, at) VALUES (?,?,?) ON CONFLICT(contact, line) DO UPDATE SET at = excluded.at").run(bare(contact), bare(line), now());
}

export function windowOpen(contact: string, line: string) {
  const r = db().prepare("SELECT at FROM wa_inbound WHERE contact = ? AND line = ?").get(bare(contact), bare(line)) as { at: number } | undefined;
  return !!r && r.at > now() - WINDOW;
}

/** Sends what waited for the person's reply (up to a week old). Returns how many went out. */
export async function deliverPending(contact: string, line: string) {
  const rows = db()
    .prepare("SELECT id, body, media, purpose, workspace_id FROM wa_pending WHERE contact = ? AND line = ? AND created_at > ? ORDER BY id")
    .all(bare(contact), bare(line), now() - 7 * 864e5) as { id: number; body: string; media: string; purpose: string; workspace_id: string }[];
  db().prepare("DELETE FROM wa_pending WHERE contact = ? AND line = ?").run(bare(contact), bare(line));
  // 7D.13: the held rest of a marketing message goes only while the person has not opted out (their
  // reply may be the opt-out itself).
  const due = rows.filter((r) => !(r.purpose === "marketing" && r.workspace_id && marketingOptedOut(r.workspace_id, bare(contact))));
  for (const r of due) await sendWhatsApp(contact, r.body, line, r.media || undefined);
  return due.length;
}

/**
 * WhatsApp allows no line breaks inside a template variable and about 1,000 characters: the message
 * goes in flat, and what does not fit (or a picture) waits until the person replies.
 */
function templateText(to: string, from: string, body: string, mediaUrl?: string, held: { purpose?: string; workspaceId?: string } = {}) {
  const flat = body.replace(/\s*\n+\s*/g, " · ").replace(/\s{2,}/g, " ").trim();
  let head = flat;
  if (flat.length > 900) {
    const space = flat.lastIndexOf(" ", 880);
    const cut = space > 600 ? space : 880;
    head = flat.slice(0, cut) + "…";
    db().prepare("INSERT INTO wa_pending (contact, line, body, media, created_at, purpose, workspace_id) VALUES (?,?,?,?,?,?,?)").run(bare(to), bare(from), "…" + flat.slice(cut).trim(), mediaUrl ?? "", now(), held.purpose ?? "", held.workspaceId ?? "");
  } else if (mediaUrl) {
    db().prepare("INSERT INTO wa_pending (contact, line, body, media, created_at, purpose, workspace_id) VALUES (?,?,?,?,?,?,?)").run(bare(to), bare(from), "", mediaUrl, now(), held.purpose ?? "", held.workspaceId ?? "");
  }
  return head;
}

/**
 * Sends a WhatsApp message through Twilio and returns the Twilio message id. Outside the 24-hour
 * window an approved template carries the message itself, so the person reads it at once, not a
 * notice that a message is waiting: to the owner from the CEO, to a customer from the business (`who`).
 */
/**
 * WhatsApp's own formatting: *bold*, _italic_, • lists. Markdown that slips into a model's reply
 * (**bold**, ## headings, - lists, [text](url)) would show as raw symbols, so it is translated.
 */
export function whatsappFormat(text: string) {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/^#{1,6}\s+(.+?)\s*#*$/gm, (_m, t: string) => `*${t.replace(/\*/g, "")}*`)
    .replace(/^(\s*)[-*+]\s+/gm, "$1• ")
    .replace(/\*\*(.+?)\*\*/g, "*$1*")
    .replace(/__(.+?)__/g, "*$1*")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "$1: $2")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function sendWhatsApp(to: string, body: string, from = ENV.twilioWhatsappFrom, mediaUrl?: string, who?: string, toOwner = false): Promise<string> {
  return (await sendWhatsAppDetailed(to, body, from, mediaUrl, who, toOwner)).sid;
}

/**
 * What really went out. `held`: outside the 24-hour window only the template went, and the picture
 * or video (or the rest of a long text) waits until the person replies (up to a week). Accepted by
 * Twilio is not delivered: there is no delivery receipt here.
 */
export interface WhatsAppSend { sid: string; template: boolean; mediaHeld: boolean; textHeld: boolean }
export async function sendWhatsAppDetailed(to: string, body: string, from = ENV.twilioWhatsappFrom, mediaUrl?: string, who?: string, toOwner = false, heldFor: { purpose?: string; workspaceId?: string } = {}): Promise<WhatsAppSend> {
  body = whatsappFormat(body);
  const tpl = toOwner && ENV.twilioOwnerTemplateSid ? "owner" : ENV.twilioTemplateSid && who ? "business" : "";
  if (tpl && !windowOpen(to, from)) {
    const before = (db().prepare("SELECT count(*) AS n FROM wa_pending WHERE contact = ? AND line = ?").get(bare(to), bare(from)) as { n: number }).n;
    const head = templateText(to, from, body, mediaUrl, heldFor);
    const held = (db().prepare("SELECT count(*) AS n FROM wa_pending WHERE contact = ? AND line = ?").get(bare(to), bare(from)) as { n: number }).n > before;
    const vars = tpl === "owner" ? { 1: head } : { 1: who!.replace(/\s+/g, " ").slice(0, 60), 2: head };
    const sid = await twilioMessage(new URLSearchParams({ From: asWhatsapp(from), To: asWhatsapp(to), ContentSid: tpl === "owner" ? ENV.twilioOwnerTemplateSid : ENV.twilioTemplateSid, ContentVariables: JSON.stringify(vars) }));
    return { sid, template: true, mediaHeld: held && !!mediaUrl, textHeld: held && head.endsWith("…") };
  }
  return { sid: await twilioMessage(new URLSearchParams({ From: asWhatsapp(from), To: asWhatsapp(to), Body: body }), mediaUrl), template: false, mediaHeld: false, textHeld: false };
}

/**
 * The message was read (blue ticks) and "typing…" shows while the answer is being written: Twilio's
 * typing indicator for WhatsApp, which also marks the message read. Best effort, never throws.
 */
let typingWarned = false;
export async function markReadTyping(messageSid: string) {
  if (!waCreds().sid || !waCreds().token || !/^(SM|MM)[0-9a-f]{32}$/i.test(messageSid)) return false;
  try {
    const res = await fetchImpl("https://messaging.twilio.com/v2/Indicators/Typing.json", {
      method: "POST",
      headers: {
        Authorization: waAuth(),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ messageId: messageSid, channel: "whatsapp" }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok && !typingWarned) {
      typingWarned = true;
      console.warn(`whatsapp typing indicator: ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`);
    }
    return res.ok;
  } catch (e) {
    if (!typingWarned) {
      typingWarned = true;
      console.warn("whatsapp typing indicator:", (e as Error).message);
    }
    return false;
  }
}

async function twilioMessage(form: URLSearchParams, mediaUrl?: string): Promise<string> {
  if (mediaUrl) form.set("MediaUrl", mediaUrl);
  const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${waCreds().sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: waAuth(),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form,
  });
  const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
  if (!res.ok || !data.sid) throw new Error(data.message || `Twilio ${res.status}`);
  return data.sid;
}

type OutboxRow = { id: number; workspace_id: string; channel: string; recipient: string; subject: string; body: string; status: string; purpose?: string; ref?: string };

/**
 * Sends one outbox message the owner approved. On success it is marked sent with the provider id;
 * on failure it is marked failed with the reason, so the owner can fix the text or number and retry.
 */
/** +972501234567 → 0501234567; +393331234567 → 3331234567. */
const localForms = (phone: string) => (phone.startsWith("+972") ? [`0${phone.slice(4)}`] : phone.startsWith("+39") ? [phone.slice(3)] : []);
const dashed = (p: string) => (p.length === 10 && p.startsWith("05") ? `${p.slice(0, 3)}-${p.slice(3)}` : p);

/** Has this number been in touch with the business: a conversation, a booking, or a record with it? */
export function knownContact(workspaceId: string, phone: string) {
  const d = db();
  return Boolean(
    // Wrote on WhatsApp or called (a website visitor's id is theirs to choose, so it proves nothing).
    d.prepare("SELECT 1 FROM conversations WHERE workspace_id = ? AND ((channel = 'whatsapp' AND external_id = ?) OR (channel = 'phone' AND contact = ?)) LIMIT 1").get(workspaceId, `whatsapp:${phone}`, phone) ||
      d.prepare("SELECT 1 FROM bookings WHERE workspace_id = ? AND phone = ? LIMIT 1").get(workspaceId, phone) ||
      d.prepare("SELECT 1 FROM records WHERE workspace_id = ? AND instr(data, ?) > 0 LIMIT 1").get(workspaceId, `"${phone}"`) ||
      // 7D.17-N8: a customer the business itself asked for a payment (the owner, or the team for them) is
      // its own contact: otherwise the reminder the owner approved could never go out. Not one an API key wrote.
      (Boolean(d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'biz_pay_requests'").get()) &&
        [phone, ...localForms(phone).flatMap((p) => [p, dashed(p)])].some((p) =>
        d.prepare("SELECT 1 FROM biz_pay_requests WHERE workspace_id = ? AND customer_contact = ? AND created_by <> 'API' AND created_by NOT LIKE '% (via API key)' LIMIT 1").get(workspaceId, p)
        )) ||
      // Saved the way people write numbers at home (050..., 333...): the same contact.
      localForms(phone).some((p) => d.prepare("SELECT 1 FROM records WHERE workspace_id = ? AND (instr(data, ?) > 0 OR instr(data, ?) > 0) LIMIT 1").get(workspaceId, `"${p}"`, `"${dashed(p)}"`) || d.prepare("SELECT 1 FROM bookings WHERE workspace_id = ? AND phone = ? LIMIT 1").get(workspaceId, p))
  );
}

/**
 * 7D.12: the person asked not to get marketing messages from this business: answered "הסרה"/"STOP"
 * (broadcast_contacts.opted_out_at), or withdrew the marketing consent they gave on a form (consents).
 * Checked when a marketing message is queued and again right before it goes out.
 */
export function marketingOptedOut(workspaceId: string, recipient: string) {
  const raw = recipient.replace(/^whatsapp:/, "").trim();
  const d = db();
  if (raw.includes("@")) {
    return Boolean(
      d.prepare("SELECT 1 FROM marketing_optouts WHERE workspace_id = ? AND contact = ?").get(workspaceId, raw.toLowerCase()) ||
        d.prepare("SELECT 1 FROM consents c JOIN records r ON r.id = c.record_id WHERE c.workspace_id = ? AND c.purpose = 'marketing' AND c.withdrawn_at IS NOT NULL AND instr(lower(r.data), lower(?)) > 0 LIMIT 1").get(workspaceId, `"${raw}"`)
    );
  }
  const phone = normalizePhone(raw, workspaceLocale(workspaceId));
  const forms = [phone, ...localForms(phone)];
  return (
    forms.some((p) => d.prepare("SELECT 1 FROM marketing_optouts WHERE workspace_id = ? AND contact = ?").get(workspaceId, p)) ||
    forms.some((p) => d.prepare("SELECT 1 FROM broadcast_contacts WHERE workspace_id = ? AND phone = ? AND opted_out_at IS NOT NULL").get(workspaceId, p)) ||
    forms.some((p) => d.prepare("SELECT 1 FROM consents c JOIN records r ON r.id = c.record_id WHERE c.workspace_id = ? AND c.purpose = 'marketing' AND c.withdrawn_at IS NOT NULL AND instr(r.data, ?) > 0 LIMIT 1").get(workspaceId, `"${p}"`))
  );
}

/**
 * 7D.12/7D.13: what must still hold for a waiting message to go out (by the provider, or by a person who
 * marks it sent after sending it by hand): a marketing message only to someone who did not opt out
 * (checked again now: consent can be withdrawn between the draft and the approval), and a message about a
 * booking only while that booking still stands at that time. Throws, and marks the item, when not.
 */
export function assertStillSendable(workspaceId: string, item: OutboxRow) {
  if (item.status === "sent") return;
  if (item.purpose === "marketing" && marketingOptedOut(workspaceId, item.recipient)) {
    db().prepare("UPDATE outbox SET status = 'failed', error = ? WHERE id = ? AND status NOT IN ('sent','sending')").run("opted out of marketing messages: not sent", item.id);
    throw new UserError("err.optedOut", undefined, 409);
  }
  // A reminder for a cancelled appointment, or for its old time, is withdrawn and never sent.
  const bookingRef = /^booking:([^@]+)@(\d+)$/.exec(item.ref ?? "");
  if (bookingRef) {
    const b = db().prepare("SELECT status, starts_at FROM bookings WHERE id = ? AND workspace_id = ?").get(bookingRef[1], workspaceId) as { status: string; starts_at: number } | undefined;
    if (!b || !["confirmed", "pending"].includes(b.status) || b.starts_at !== Number(bookingRef[2])) {
      db().prepare("UPDATE outbox SET status = 'discarded', error = 'the booking was cancelled or moved' WHERE id = ? AND status NOT IN ('sent','sending')").run(item.id);
      throw new UserError("err.messageStale", undefined, 409);
    }
  }
  // 7D.13-R: the same for a stay (lodging.ts stayRef: stay:<id>@<check_in>[#kind]): a confirmation,
  // reminder or review request goes out only while the stay still stands at those dates.
  const stayRef = /^stay:([^@]+)@(\d{4}-\d{2}-\d{2})/.exec(item.ref ?? "");
  if (stayRef) {
    const s = db().prepare("SELECT status, check_in FROM stays WHERE id = ? AND workspace_id = ?").get(stayRef[1], workspaceId) as { status: string; check_in: string } | undefined;
    if (!s || s.status === "cancelled" || s.check_in !== stayRef[2]) {
      db().prepare("UPDATE outbox SET status = 'discarded', error = 'the stay was cancelled or moved' WHERE id = ? AND status NOT IN ('sent','sending')").run(item.id);
      throw new UserError("err.messageStale", undefined, 409);
    }
  }
}

export async function sendOutboxItem(workspaceId: string, id: number, editedBody?: string) {
  const item = db().prepare("SELECT * FROM outbox WHERE id = ? AND workspace_id = ?").get(id, workspaceId) as OutboxRow | undefined;
  if (!item) throw new UserError("err.notFound", undefined, 404);
  assertStillSendable(workspaceId, item);
  // 7D.13: a payment reminder goes out only with the balance as it is now (payments.ts reminderAtSend).
  if ((item.ref ?? "").startsWith("payreq:") && item.status !== "sent") {
    const why = (await import("./modules/payments")).reminderAtSend(workspaceId, item.ref!);
    if (why) throw new UserError("err.paymentReminderStale", undefined, 409);
  }
  // Claimed before anything is awaited: two approvals pressed together send once.
  if (item.status === "sent" || db().prepare("UPDATE outbox SET status = 'sending' WHERE id = ? AND status NOT IN ('sent','sending')").run(id).changes === 0)
    throw new UserError("err.alreadySent", undefined, 409);
  const body = (editedBody ?? item.body).trim();
  if (editedBody !== undefined) db().prepare("UPDATE outbox SET body = ? WHERE id = ?").run(body, id);

  try {
    // Messages go out under the business's name on our shared line and mail. Answering someone who wrote
    // in is always fine; writing first needs an owner whose e-mail is proven (a throwaway sign-up can't
    // use them to reach strangers).
    const wroteIn = db()
      .prepare("SELECT 1 FROM conversations WHERE workspace_id = ? AND channel IN ('whatsapp','email') AND lower(external_id) IN (lower(?), lower(?)) LIMIT 1")
      .get(workspaceId, item.recipient, `whatsapp:${item.recipient.replace(/^whatsapp:/, "")}`);
    if (!wroteIn && !db().prepare("SELECT 1 FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner' AND u.email_verified = 1 LIMIT 1").get(workspaceId))
      throw new UserError("err.verifyToSend", undefined, 403);
    let providerId = "";
    // A day's sends per business are bounded (a resent message counts again).
    const sentToday = (db().prepare("SELECT count(*) AS n FROM outbox WHERE workspace_id = ? AND channel = ? AND ((status = 'sent' AND sent_at > ?) OR (status = 'sending' AND id <> ?))").get(workspaceId, item.channel, now() - 864e5, id) as { n: number }).n;
    if (sentToday >= (item.channel === "whatsapp" ? Number(process.env.OUTBOX_WHATSAPP_PER_DAY) || 200 : Number(process.env.OUTBOX_EMAIL_PER_DAY) || 300)) throw new UserError("err.sendDailyLimit", undefined, 429);
    if (item.channel === "whatsapp") {
      assertFeature(workspaceId, "whatsapp");
      if (!whatsappConfigured()) throw new UserError("err.whatsappNotConfigured");
      const to = normalizePhone(item.recipient.replace(/^whatsapp:/, ""), workspaceLocale(workspaceId));
      if (!to.startsWith("+")) throw new UserError("err.phoneNotInternational", { phone: item.recipient });
      // Our shared WhatsApp line writes only to people who are the business's own contacts (wrote to it,
      // booked, or are in its records): never a cold list, which would get the line blocked for everyone.
      if (!knownContact(workspaceId, to)) throw new UserError("err.unknownContact", { phone: to });
      const biz = (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(workspaceId) as { name: string }).name;
      providerId = (await sendWhatsAppDetailed(to, body, whatsappSender(workspaceId), undefined, biz, false, { purpose: item.purpose ?? "", workspaceId })).sid;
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
    if ((item.ref ?? "").startsWith("payreq:")) (await import("./modules/payments")).reminderSent(workspaceId, item.ref!);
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

export function validTwilioRequest(url: string, params: Record<string, string>, signature: string | undefined, token: string = ENV.twilioToken): boolean {
  // Without the auth token nothing can be verified, and the URL token is public (it is the widget's):
  // refuse, or anyone could post as a customer or as the owner's own WhatsApp number.
  // WhatsApp webhooks pass waCreds().token; voice keeps the main account's token.
  if (!token) return false;
  if (!signature) return false;
  const expected = Buffer.from(twilioSignature(token, url, params));
  const given = Buffer.from(signature);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}
