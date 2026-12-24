import { z } from "zod";
import { isPaused } from "./pause";
import { db, now, newId, logActivity } from "../db";
import { ENV } from "../env";
import { waCreds } from "../channels";
import { UserError } from "../errors";
import { workspaceLocale, wsText } from "../locale";
import { normalizePhone } from "../../shared/phone";
import { assertAddon, hasAddon } from "./addons";
import { ended } from "./now";
import { notifyOwner } from "./ownerline";
import { ensureActionTable, recordAction } from "../actionResults";
import { usageCycle, workspacePlan } from "../plans";
import { generateStructured } from "../llm";
import { marketingOptedOut, whatsappSender } from "../channels";
import { givenLine } from "./given";

/**
 * WhatsApp broadcasts (the "broadcast" add-on): a promotion, a holiday greeting or a reminder to the
 * customers who agreed to receive them, and to no one else.
 *
 * Who is on the list: people who ticked the marketing box on one of the business's forms, and people
 * the owner adds after confirming each gave explicit consent. Anyone who answers "הסרה" / "STOP" is
 * taken off at once and never written to again.
 *
 * WhatsApp lets a business start a conversation only with a template Meta approved, so each broadcast
 * becomes its own marketing template (Twilio Content API): the owner approves the text, Meta approves
 * the template (usually minutes), then it goes out in batches within the month's allowance. In Israel
 * an advertisement must say so up front ("פרסומת") and say how to opt out; the text always does.
 */

let fetchImpl: typeof fetch = (...args) => fetch(...args);
export function setBroadcastFetch(f: typeof fetch) {
  fetchImpl = f;
}

const BATCH = 40;
const POLL_EVERY = 2 * 60e3;

export const OPT_OUT = /^\s*(הסר|הסרה|הסירו|להסרה|(?:הסר|הסירו|הסירי|תסיר|תסירו|תסירי)\s+אותי|stop|unsubscribe|cancella|cancellami|cancellatemi|rimuovi|rimuovimi|disiscrivi|disiscrivimi|annulla\s+iscrizione|basta)\s*[.!]*\s*$/i;

/**
 * 7D.13: someone who is not on the broadcast list but whom the team contacted (a lead who got a follow-up,
 * a customer who got an offer) answers with the opt-out word: recorded too, by phone or e-mail, so no
 * marketing message reaches them again (checked when queued and when sent: channels.marketingOptedOut).
 * A stranger the business never wrote to is not recorded. Returns true when recorded now.
 */
/**
 * 7D.13-R: the team wrote to this phone in any written form (052-123 4567, 0521234567, +972...): the
 * outbox keeps the recipient as written, the reply comes from the international form.
 */
function wroteToPhone(ws: string, phone: string) {
  if (!/^\+\d{8,15}$/.test(phone)) return false;
  const tail = phone.slice(-7);
  const rows = db()
    .prepare("SELECT DISTINCT recipient FROM outbox WHERE workspace_id = ? AND channel = 'whatsapp' AND instr(replace(replace(replace(replace(recipient, ' ', ''), '-', ''), '(', ''), ')', ''), ?) > 0 LIMIT 50")
    .all(ws, tail) as { recipient: string }[];
  return rows.some((r) => normalizePhone(r.recipient.replace(/^whatsapp:/, ""), workspaceLocale(ws)) === phone);
}

export function recordMarketingOptOut(ws: string, contact: string, opts: { known?: boolean } = {}) {
  const raw = contact.replace(/^whatsapp:/, "").trim();
  const key = raw.includes("@") ? raw.toLowerCase() : normalizePhone(raw, workspaceLocale(ws));
  const contacted = opts.known || db().prepare("SELECT 1 FROM outbox WHERE workspace_id = ? AND (recipient = ? OR lower(recipient) = ? OR recipient = ?) LIMIT 1").get(ws, key, key, raw) || wroteToPhone(ws, key);
  if (!contacted) return false;
  const r = db().prepare("INSERT INTO marketing_optouts (workspace_id, contact, at) VALUES (?,?,?) ON CONFLICT(workspace_id, contact) DO NOTHING").run(ws, key, now());
  if (Number(r.changes)) logActivity(ws, "broadcast", wsText(ws, "broadcast.activity.optOut"), {});
  return true;
}

async function content<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetchImpl(`https://content.twilio.com/v1${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Basic ${Buffer.from(`${waCreds().sid}:${waCreds().token}`).toString("base64")}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error(`Twilio Content ${res.status}: ${data.message ?? ""}`.trim());
  return data;
}

async function sendTemplate(to: string, from: string, contentSid: string) {
  const res = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${waCreds().sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${waCreds().sid}:${waCreds().token}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ From: `whatsapp:${from.replace(/^whatsapp:/, "")}`, To: `whatsapp:${to}`, ContentSid: contentSid }),
  });
  const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
  // Twilio answered no: nothing went out, so one retry is safe. (A network error before any answer
  // throws from fetch itself: the message may have gone out, so that one is never retried.)
  if (!res.ok || !data.sid) throw Object.assign(new Error(data.message || `Twilio ${res.status}`), { refused: true });
  return data.sid;
}

export const broadcastReady = () => Boolean(waCreds().sid && waCreds().token);

// ---- The list ---------------------------------------------------------------------------------

type Contact = { phone: string; name: string; source: string; consent_at: number; opted_out_at: number | null };

/** People who ticked the marketing box on a form, and left a phone number there. */
function syncFromForms(ws: string) {
  const rows = db()
    .prepare(
      `SELECT c.created_at, c.text, r.data FROM consents c JOIN records r ON r.id = c.record_id
       WHERE c.workspace_id = ? AND c.purpose = 'marketing' AND c.granted = 1 AND c.withdrawn_at IS NULL`
    )
    .all(ws) as { created_at: number; text: string; data: string }[];
  const loc = workspaceLocale(ws);
  for (const r of rows) {
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(r.data);
    } catch {
      continue;
    }
    const values = Object.entries(data).filter(([, v]) => typeof v === "string") as [string, string][];
    const phone = values.map(([, v]) => normalizePhone(v, loc)).find((p) => /^\+\d{8,15}$/.test(p));
    if (!phone) continue;
    const name = values.find(([k]) => /name|שם|nome/i.test(k))?.[1] ?? "";
    db()
      .prepare("INSERT INTO broadcast_contacts (workspace_id, phone, name, source, consent_at, consent_text) VALUES (?,?,?, 'form', ?, ?) ON CONFLICT DO NOTHING")
      .run(ws, phone, name.slice(0, 80), r.created_at, r.text.slice(0, 500));
  }
}

export function audience(ws: string) {
  syncFromForms(ws);
  return db().prepare("SELECT phone, name, source, consent_at, opted_out_at FROM broadcast_contacts WHERE workspace_id = ? ORDER BY consent_at DESC").all(ws) as Contact[];
}

export const AddContacts = z.object({
  contacts: z.array(z.object({ name: z.string().max(80).default(""), phone: z.string().max(30) })).min(1).max(2000),
  /** The owner confirms each of these people agreed to receive marketing messages. */
  consent: z.literal(true),
});

export function addContacts(ws: string, input: z.infer<typeof AddContacts>) {
  assertAddon(ws, "broadcast");
  const loc = workspaceLocale(ws);
  let added = 0;
  const bad: string[] = [];
  for (const c of input.contacts) {
    const phone = normalizePhone(c.phone, loc);
    if (!/^\+\d{8,15}$/.test(phone)) {
      bad.push(c.phone);
      continue;
    }
    // Someone who opted out stays out: the owner can't add them back.
    const r = db()
      .prepare("INSERT INTO broadcast_contacts (workspace_id, phone, name, source, consent_at, consent_text) VALUES (?,?,?, 'owner', ?, ?) ON CONFLICT DO NOTHING")
      .run(ws, phone, c.name.trim(), now(), wsText(ws, "broadcast.ownerConsent"));
    added += Number(r.changes);
  }
  return { added, bad };
}

export function removeContact(ws: string, phone: string) {
  db().prepare("UPDATE broadcast_contacts SET opted_out_at = ? WHERE workspace_id = ? AND phone = ? AND opted_out_at IS NULL").run(now(), ws, phone);
}

/** A reply asking to stop: off the list at once. Returns true when it was such a reply. */
export function handleOptOut(ws: string, contact: string, text: string) {
  if (!OPT_OUT.test(text)) return false;
  const phone = contact.replace(/^whatsapp:/, "").trim();
  const r = db().prepare("UPDATE broadcast_contacts SET opted_out_at = ? WHERE workspace_id = ? AND phone = ? AND opted_out_at IS NULL").run(now(), ws, phone);
  if (Number(r.changes)) {
    logActivity(ws, "broadcast", wsText(ws, "broadcast.activity.optOut"), {});
    return true;
  }
  // Not on the list, but invited to come again: no more such messages either (kept as "asked to be removed").
  if (db().prepare("SELECT 1 FROM recalls WHERE workspace_id = ? AND phone = ?").get(ws, phone) && !db().prepare("SELECT 1 FROM broadcast_contacts WHERE workspace_id = ? AND phone = ?").get(ws, phone)) {
    db().prepare("INSERT INTO broadcast_contacts (workspace_id, phone, name, source, consent_at, opted_out_at) VALUES (?,?,'','reply',0,?)").run(ws, phone, now());
    logActivity(ws, "broadcast", wsText(ws, "broadcast.activity.optOut"), {});
    return true;
  }
  return false;
}

// ---- Broadcasts -------------------------------------------------------------------------------

type Broadcast = { id: string; workspace_id: string; body: string; status: string; content_sid: string; reason: string; total: number; sent: number; checked_at: number; created_at: number };

/** What goes out: the advertisement label, the business, the owner's text, how to opt out. */
export function composeBody(ws: string, text: string) {
  const w = db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string };
  return wsText(ws, "broadcast.frame", { business: w.name, text: text.trim() });
}

export function sentThisMonth(ws: string, at = now()) {
  const { start } = usageCycle(ws, at);
  return (db().prepare("SELECT COUNT(*) AS n FROM broadcast_sends s JOIN broadcasts b ON b.id = s.broadcast_id WHERE b.workspace_id = ? AND s.sent_at >= ?").get(ws, start) as { n: number }).n;
}

export function allowanceLeft(ws: string) {
  const a = workspacePlan(ws).addons.broadcast;
  return a.active ? Math.max(0, a.quota - sentThisMonth(ws)) : 0;
}

/** The system suggests a short text for the occasion; the owner edits and approves it. */
export async function suggestBroadcast(ws: string, occasion: string) {
  assertAddon(ws, "broadcast");
  const w = db().prepare("SELECT name, business_description FROM workspaces WHERE id = ?").get(ws) as { name: string; business_description: string };
  const out = await generateStructured({
    workspaceId: ws,
    feature: "broadcast-draft",
    schema: z.object({ text: z.string() }),
    system:
      "You write one short WhatsApp message a small business sends to customers who asked to hear from it. Write like the owner would, warm and plain, " +
      "2 to 4 short lines, one concrete reason to reply or come in, no hashtags, no ALL CAPS, at most one emoji, no invented discounts, prices or dates: only what the owner said. " +
      "Don't add the business name, an advertisement label or opt-out words: they are added automatically. Language: " +
      (workspaceLocale(ws) === "it" ? "Italian." : "Hebrew."),
    prompt: `Business: ${w.name}\nAbout: ${w.business_description.slice(0, 1500)}${givenLine(ws)}\n\nWhat the owner wants to send: ${occasion || "(no details: a short friendly hello with something useful from the business)"}`,
  });
  return out.text.trim();
}

/** The owner approved the text: it becomes a WhatsApp template and goes to Meta for approval. */
export async function submitBroadcast(ws: string, text: string) {
  assertAddon(ws, "broadcast");
  if (!broadcastReady()) throw new UserError("broadcast.err.notReady", undefined, 503);
  const clean = text.trim();
  if (clean.length < 5 || clean.length > 900) throw new UserError("err.invalidInput");
  const total = audience(ws).filter((c) => !c.opted_out_at).length;
  if (!total) throw new UserError("broadcast.err.noAudience");
  if (!allowanceLeft(ws)) throw new UserError("broadcast.err.noAllowance");
  const open = db().prepare("SELECT COUNT(*) AS n FROM broadcasts WHERE workspace_id = ? AND status IN ('pending','sending')").get(ws) as { n: number };
  if (open.n) throw new UserError("broadcast.err.busy", undefined, 409);
  const body = composeBody(ws, clean);
  const id = newId();
  const name = `b_${id.replace(/-/g, "").slice(0, 20)}`;
  const created = await content<{ sid: string }>("/Content", { friendly_name: name, language: workspaceLocale(ws), types: { "twilio/text": { body } } });
  await content(`/Content/${created.sid}/ApprovalRequests/whatsapp`, { name, category: "MARKETING" });
  db()
    .prepare("INSERT INTO broadcasts (id, workspace_id, body, status, content_sid, reason, total, sent, checked_at, created_at) VALUES (?,?,?, 'pending', ?, '', ?, 0, ?, ?)")
    .run(id, ws, body, created.sid, total, now(), now());
  logActivity(ws, "broadcast", wsText(ws, "broadcast.activity.submitted", { n: total }), { id });
  return broadcastRow(id)!;
}

function broadcastRow(id: string) {
  return (db().prepare("SELECT * FROM broadcasts WHERE id = ?").get(id) as Broadcast | undefined) ?? null;
}

export function listBroadcasts(ws: string) {
  return db().prepare("SELECT id, body, status, reason, total, sent, created_at FROM broadcasts WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 20").all(ws);
}

export function cancelBroadcast(ws: string, id: string) {
  db().prepare("UPDATE broadcasts SET status = 'cancelled' WHERE id = ? AND workspace_id = ? AND status IN ('pending','sending')").run(id, ws);
}

/** Waits for Meta's answer, then sends in batches within the allowance. Runs from the scheduler. */
export async function dueBroadcasts(at = now()) {
  let sent = 0;
  const rows = db().prepare("SELECT * FROM broadcasts WHERE status IN ('pending','sending') ORDER BY created_at").all() as Broadcast[];
  for (const b of rows) {
    const ws = b.workspace_id;
    if (!hasAddon(ws, "broadcast") || isPaused(ws)) continue;
    if (b.status === "pending") {
      if (at - b.checked_at < POLL_EVERY) continue;
      db().prepare("UPDATE broadcasts SET checked_at = ? WHERE id = ?").run(at, b.id);
      // F19: a failed check is recorded (once per broadcast), never swallowed.
      const r = await content<{ whatsapp?: { status?: string; rejection_reason?: string } }>(`/Content/${b.content_sid}/ApprovalRequests`).catch((e) => {
        console.warn("broadcast approval check:", (e as Error).message);
        recordAction({ workspaceId: ws, kind: "broadcast.approval", status: "FAILED", failure: "temporary", reason: `Meta's approval could not be checked: ${(e as Error).message.slice(0, 120)}`, recovery: "checked again on the next run; nothing is sent before approval", proof: { broadcast: b.id }, needsHuman: false, idemKey: `broadcast:${b.id}:check` });
        return null;
      });
      const status = r?.whatsapp?.status ?? "";
      // Still waiting after three days: the owner hears it once, with what they can do.
      if (status !== "approved" && status !== "rejected" && at - b.created_at > 3 * 864e5) {
        ensureActionTable();
        const before = db().prepare("SELECT 1 FROM action_results WHERE workspace_id = ? AND idem_key = ?").get(ws, `broadcast:${b.id}:waiting`);
        if (!before) {
          recordAction({ workspaceId: ws, kind: "broadcast.approval", status: "PENDING_APPROVAL", reason: "still waiting for Meta's approval after three days", recovery: "the owner can wait or cancel it; nothing is sent before approval", proof: { broadcast: b.id }, needsHuman: true, idemKey: `broadcast:${b.id}:waiting` });
          await notifyOwner(ws, wsText(ws, "broadcast.owner.stillWaiting")).catch(() => false);
        }
      }
      if (status === "rejected") {
        db().prepare("UPDATE broadcasts SET status = 'rejected', reason = ? WHERE id = ?").run(r?.whatsapp?.rejection_reason ?? "", b.id);
        const why = wsText(ws, "broadcast.owner.rejected", { reason: r?.whatsapp?.rejection_reason || "—" });
        ended(ws, { kind: "broadcast", title: b.body }, false, why);
        void notifyOwner(ws, why);
        continue;
      }
      if (status !== "approved") continue;
      db().prepare("UPDATE broadcasts SET status = 'sending' WHERE id = ?").run(b.id);
    }
    const from = whatsappSender(ws);
    const left = allowanceLeft(ws);
    const to = db()
      .prepare(
        `SELECT phone FROM broadcast_contacts c WHERE workspace_id = ? AND opted_out_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM broadcast_sends s WHERE s.broadcast_id = ? AND s.phone = c.phone) ORDER BY consent_at LIMIT ?`
      )
      .all(ws, b.id, Math.min(BATCH, left)) as { phone: string }[];
    const attempt = async (phone: string) => {
      try {
        const sid = await sendTemplate(phone, from, b.content_sid);
        db().prepare("UPDATE broadcast_sends SET sid = ?, error = '', state = 'sent', sent_at = ? WHERE broadcast_id = ? AND phone = ?").run(sid, at, b.id, phone);
        sent++;
      } catch (e) {
        const err = e as Error & { refused?: boolean };
        console.error("broadcast send:", err.message);
        // Refused: may be tried once more. Unknown (no answer): never again, it may have gone out.
        db().prepare("UPDATE broadcast_sends SET error = ?, state = ?, sent_at = ? WHERE broadcast_id = ? AND phone = ?").run(err.message.slice(0, 200), err.refused ? "refused" : "unknown", at, b.id, phone);
      }
    };
    for (const { phone } of to) {
      // 7D.13: someone who opted out another way (withdrew a form's consent, answered STOP to the team,
      // unsubscribed by e-mail) is taken off the list now, and gets nothing.
      if (marketingOptedOut(ws, phone)) {
        db().prepare("UPDATE broadcast_contacts SET opted_out_at = ? WHERE workspace_id = ? AND phone = ? AND opted_out_at IS NULL").run(at, ws, phone);
        continue;
      }
      // The row is written before the send: a crash mid-send leaves 'unknown', never a second message.
      db().prepare("INSERT INTO broadcast_sends (broadcast_id, phone, sid, sent_at, state, tries) VALUES (?,?, '', ?, 'unknown', 1)").run(b.id, phone, at);
      await attempt(phone);
    }
    // One retry for sends Twilio refused, on a later run (not in the same minute).
    const again = db().prepare("SELECT phone FROM broadcast_sends WHERE broadcast_id = ? AND state = 'refused' AND tries < 2 AND sent_at < ? LIMIT ?").all(b.id, at - 60e3, Math.max(0, allowanceLeft(ws))) as { phone: string }[];
    for (const { phone } of again) {
      if (marketingOptedOut(ws, phone)) continue;
      db().prepare("UPDATE broadcast_sends SET tries = tries + 1 WHERE broadcast_id = ? AND phone = ?").run(b.id, phone);
      await attempt(phone);
    }
    const done = (db().prepare("SELECT COUNT(*) AS n FROM broadcast_sends WHERE broadcast_id = ? AND sid != ''").get(b.id) as { n: number }).n;
    db().prepare("UPDATE broadcasts SET sent = ? WHERE id = ?").run(done, b.id);
    const remaining = (
      db()
        .prepare("SELECT COUNT(*) AS n FROM broadcast_contacts c WHERE workspace_id = ? AND opted_out_at IS NULL AND NOT EXISTS (SELECT 1 FROM broadcast_sends s WHERE s.broadcast_id = ? AND s.phone = c.phone)")
        .get(ws, b.id) as { n: number }
    ).n;
    const retryable = (db().prepare("SELECT COUNT(*) AS n FROM broadcast_sends WHERE broadcast_id = ? AND state = 'refused' AND tries < 2").get(b.id) as { n: number }).n;
    if ((!remaining && !retryable) || !allowanceLeft(ws)) {
      db().prepare("UPDATE broadcasts SET status = 'sent' WHERE id = ?").run(b.id);
      logActivity(ws, "broadcast", wsText(ws, "broadcast.activity.sent", { n: done }), { id: b.id });
      ended(ws, { kind: "broadcast", title: b.body }, done > 0);
      const failed = db().prepare("SELECT state, error FROM broadcast_sends WHERE broadcast_id = ? AND sid = ''").all(b.id) as { state: string; error: string }[];
      const unknown = failed.filter((f) => f.state === "unknown").length;
      const reason = failed.find((f) => f.error)?.error ?? "";
      const total = done + failed.length + remaining;
      const { recordAction } = await import("../actionResults");
      recordAction({
        workspaceId: ws, kind: "broadcast", idemKey: `broadcast:${b.id}`, done, total, delivery: done ? "accepted" : "none", proof: { broadcast: b.id },
        status: !failed.length && !remaining ? "SUCCESS" : done ? "PARTIAL_SUCCESS" : "FAILED",
        failure: !failed.length && !remaining ? null : remaining && !failed.length ? "over_budget" : done ? "partial" : "permanent",
        reason, needsHuman: failed.length > 0,
        recovery: unknown ? `${unknown} may or may not have gone out (no answer from WhatsApp): not resent, to avoid a double message` : failed.length ? "check the numbers or the template, then send a new broadcast to them" : "",
      });
      const key = failed.length ? (done ? "broadcast.owner.someFailed" : "broadcast.owner.allFailed") : remaining ? "broadcast.owner.partial" : "broadcast.owner.sent";
      void notifyOwner(ws, wsText(ws, key, { n: done, left: remaining, failed: failed.length, reason: reason.slice(0, 120) || "—" }));
    }
  }
  return sent;
}
