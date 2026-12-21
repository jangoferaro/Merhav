import { whatsappSender } from "../channels";
import { db, logActivity, tx } from "../db";
import { normalizePhone } from "../../shared/phone";
import { workspaceLocale, wsText } from "../locale";
import { forgetPaymentCustomer } from "./payments";

/**
 * A customer asks the business to forget them (privacy law: the right to erasure). Everything the
 * business holds about them goes: their conversations and messages, bookings, records that hold their
 * phone or e-mail, call-back requests, messages waiting to be sent to them, and their broadcast
 * listing. One thing stays: if they opted out of broadcasts, the number is kept (without the name) so
 * they are never added back by mistake.
 */
export async function forgetCustomer(ws: string, opts: { conversationId?: string; contact?: string }) {
  const d = db();
  const conv = opts.conversationId
    ? (d.prepare("SELECT id, external_id, contact FROM conversations WHERE id = ? AND workspace_id = ? AND channel IN ('widget','whatsapp','email','phone')").get(opts.conversationId, ws) as
        | { id: string; external_id: string; contact: string }
        | undefined)
    : undefined;
  const raw = (opts.contact || conv?.contact || (conv && conv.external_id.match(/^whatsapp:|@|^\+/) ? conv.external_id : "") || "").replace(/^whatsapp:/, "").trim();
  const isMail = raw.includes("@");
  const phone = raw && !isMail ? normalizePhone(raw, workspaceLocale(ws)) : "";
  const local = phone.startsWith("+972") ? `0${phone.slice(4)}` : phone.startsWith("+39") ? phone.slice(3) : "";
  const mail = isMail ? raw.toLowerCase() : "";
  // What the contact may look like where it's stored.
  const keys = [phone, local, phone && `whatsapp:${phone}`, mail].filter((x): x is string => Boolean(x));
  const count = { conversations: 0, bookings: 0, records: 0, other: 0 };
  const locale = workspaceLocale(ws);
  // Is this stored number theirs, however it was written (+972..., 050-..., 050 123 4567)?
  const sameNumber = (x: string) => Boolean(phone) && /\d{7}/.test(x.replace(/\D/g, "")) && normalizePhone(x, locale) === phone;
  // A record holds them if a number in it is theirs, or their e-mail is in it.
  const holds = (data: string) =>
    (mail && data.toLowerCase().includes(mail)) || (phone && (data.match(/\+?\d[\d\s\-().]{5,18}\d/g) ?? []).some(sameNumber));
  // Calendar events made for their bookings: removed at Google after the database (below).
  const events: string[] = [];
  const bookingIds: string[] = [];

  tx(d, () => {
    // A stay goes with the nights it held (free again), and what still waits to be sent about it.
    const forgetStay = (id: string) => {
      bookingIds.push(id);
      d.prepare("DELETE FROM stay_nights WHERE workspace_id = ? AND stay_id = ?").run(ws, id);
      count.other += d.prepare("DELETE FROM outbox WHERE workspace_id = ? AND substr(ref, 1, length(?)) = ?").run(ws, `stay:${id}@`, `stay:${id}@`).changes as number;
      count.bookings += d.prepare("DELETE FROM stays WHERE id = ? AND workspace_id = ?").run(id, ws).changes as number;
    };
    const collect = (rows: { id: string; google_event_id: string | null }[]) => {
      for (const b of rows) {
        bookingIds.push(b.id);
        if (b.google_event_id && b.google_event_id !== "pending") events.push(b.google_event_id);
      }
    };
    const convIds = new Set<string>(conv ? [conv.id] : []);
    for (const k of keys)
      for (const r of d.prepare("SELECT id FROM conversations WHERE workspace_id = ? AND channel IN ('widget','whatsapp','email','phone') AND (external_id = ? OR lower(contact) = ?)").all(ws, k, k.toLowerCase()) as { id: string }[])
        convIds.add(r.id);
    for (const id of convIds) {
      // Records the conversation made (a lead, an order) belong to the customer too.
      for (const r of d.prepare("SELECT record_id FROM conversation_records WHERE conversation_id = ?").all(id) as { record_id: string }[])
        count.records += d.prepare("DELETE FROM records WHERE id = ? AND workspace_id = ?").run(r.record_id, ws).changes as number;
      d.prepare("DELETE FROM conversation_records WHERE conversation_id = ?").run(id);
      collect(d.prepare("SELECT id, google_event_id FROM bookings WHERE workspace_id = ? AND conversation_id = ?").all(ws, id) as never);
      count.bookings += d.prepare("DELETE FROM bookings WHERE workspace_id = ? AND conversation_id = ?").run(ws, id).changes as number;
      // 7D.13-B: lodging stays the conversation made (guest, party, dates); their nights are freed.
      for (const st of d.prepare("SELECT id FROM stays WHERE workspace_id = ? AND conversation_id = ?").all(ws, id) as { id: string }[]) forgetStay(st.id);
      count.other += d.prepare("DELETE FROM activity WHERE workspace_id = ? AND instr(detail, ?) > 0").run(ws, id).changes as number;
      try {
        d.prepare("DELETE FROM video_calls WHERE workspace_id = ? AND conversation_id = ?").run(ws, id);
      } catch {
        /* older database */
      }
      d.prepare("DELETE FROM messages WHERE conversation_id = ?").run(id);
      count.conversations += d.prepare("DELETE FROM conversations WHERE id = ? AND workspace_id = ?").run(id, ws).changes as number;
    }
    // Their bookings, however the number or address was typed.
    const theirs = (d.prepare("SELECT id, phone, email, google_event_id FROM bookings WHERE workspace_id = ?").all(ws) as { id: string; phone: string | null; email: string | null; google_event_id: string | null }[]).filter(
      (b) => (b.phone && sameNumber(b.phone)) || (mail && (b.email ?? "").toLowerCase() === mail)
    );
    collect(theirs);
    for (const b of theirs) count.bookings += d.prepare("DELETE FROM bookings WHERE id = ? AND workspace_id = ?").run(b.id, ws).changes as number;
    // 7D.13-B: their lodging stays, however the number or address was typed (a class seat is a booking, above).
    for (const st of d.prepare("SELECT id, phone, email FROM stays WHERE workspace_id = ?").all(ws) as { id: string; phone: string; email: string }[])
      if ((st.phone && sameNumber(st.phone)) || (mail && st.email.toLowerCase() === mail)) forgetStay(st.id);
    for (const r of d.prepare("SELECT id, data FROM records WHERE workspace_id = ?").all(ws) as { id: string; data: string }[])
      if (holds(r.data)) count.records += d.prepare("DELETE FROM records WHERE id = ? AND workspace_id = ?").run(r.id, ws).changes as number;
    // Messages to them, sent or not.
    for (const o of d.prepare("SELECT id, recipient FROM outbox WHERE workspace_id = ?").all(ws) as { id: number; recipient: string }[]) {
      const to = o.recipient.replace(/^whatsapp:/, "");
      if ((mail && to.toLowerCase() === mail) || (!to.includes("@") && sameNumber(to))) count.other += d.prepare("DELETE FROM outbox WHERE id = ?").run(o.id).changes as number;
    }
    // 7D.13: payment requests stay for the books, without who they were (payments.ts forgetPaymentCustomer).
    count.other += forgetPaymentCustomer(ws, (c) => (mail ? c.trim().toLowerCase() === mail : false) || (!c.includes("@") && sameNumber(c)));
    // The waiting list, by number or address.
    for (const w of d.prepare("SELECT id, phone, email FROM waitlist WHERE workspace_id = ?").all(ws) as { id: string; phone: string; email: string }[])
      if ((phone && w.phone && sameNumber(w.phone)) || (mail && w.email.toLowerCase() === mail)) {
        bookingIds.push(w.id); // 7D.13-B: the log line "added to the waiting list: <name>" goes too
        count.other += d.prepare("DELETE FROM waitlist WHERE id = ?").run(w.id).changes as number;
      }
    if (phone) {
      d.prepare("DELETE FROM recalls WHERE workspace_id = ? AND phone = ?").run(ws, phone);
      for (const c of d.prepare("SELECT id, phone FROM lead_callbacks WHERE workspace_id = ?").all(ws) as { id: string; phone: string }[])
        if (sameNumber(c.phone)) count.other += d.prepare("DELETE FROM lead_callbacks WHERE id = ?").run(c.id).changes as number;
      count.other += d.prepare("DELETE FROM broadcast_contacts WHERE workspace_id = ? AND phone = ? AND opted_out_at IS NULL").run(ws, phone).changes as number;
      d.prepare("UPDATE broadcast_contacts SET name = '' WHERE workspace_id = ? AND phone = ?").run(ws, phone);
      // Counted for the month's allowances, so the rows stay, without the number.
      d.prepare("UPDATE broadcast_sends SET phone = 'x' || lower(hex(randomblob(8))) WHERE phone = ? AND broadcast_id IN (SELECT id FROM broadcasts WHERE workspace_id = ?)").run(phone, ws);
      d.prepare("UPDATE phone_calls SET to_number = '' WHERE workspace_id = ? AND to_number = ?").run(ws, phone);
      // Messages waiting on the business's WhatsApp line for their next message, and the line's note of them.
      const line = whatsappSender(ws).replace(/^whatsapp:/, "");
      for (const t of ["wa_pending", "wa_inbound"]) d.prepare(`DELETE FROM ${t} WHERE contact = ?${line ? " AND line = ?" : ""}`).run(...(line ? [phone, line] : [phone]));
    }
    // The activity log: lines about their conversations, bookings, or with their number or address.
    for (const a of d.prepare("SELECT id, summary, detail FROM activity WHERE workspace_id = ?").all(ws) as { id: number; summary: string; detail: string }[]) {
      const t = `${a.summary} ${a.detail}`;
      if (bookingIds.some((b) => t.includes(b)) || holds(t)) count.other += d.prepare("DELETE FROM activity WHERE id = ?").run(a.id).changes as number;
    }
  });
  if (events.length) {
    const { deleteGoogleEvent } = await import("./google");
    for (const e of events) await deleteGoogleEvent(ws, e).catch((err) => console.error("forget: calendar", (err as Error).message));
  }
  // The log says that a customer was forgotten, not who.
  logActivity(ws, "privacy", wsText(ws, "forget.activity", { n: count.conversations + count.bookings + count.records + count.other }));
  return count;
}
