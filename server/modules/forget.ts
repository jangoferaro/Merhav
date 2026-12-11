import { db, logActivity, tx } from "../db";
import { normalizePhone } from "../../shared/phone";
import { workspaceLocale, wsText } from "../locale";

/**
 * A customer asks the business to forget them (privacy law: the right to erasure). Everything the
 * business holds about them goes: their conversations and messages, bookings, records that hold their
 * phone or e-mail, call-back requests, messages waiting to be sent to them, and their broadcast
 * listing. One thing stays: if they opted out of broadcasts, the number is kept (without the name) so
 * they are never added back by mistake.
 */
export function forgetCustomer(ws: string, opts: { conversationId?: string; contact?: string }) {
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
  const like = (x: string) => x.replace(/[\\%_]/g, (c) => `\\${c}`);
  const needles = [...(phone.length >= 8 ? [phone] : []), ...(local.length >= 7 ? [local] : []), ...(mail ? [`"${mail}"`] : [])].map((x) => `%${like(x.toLowerCase())}%`);
  const count = { conversations: 0, bookings: 0, records: 0, other: 0 };

  tx(d, () => {
    const convIds = new Set<string>(conv ? [conv.id] : []);
    for (const k of keys)
      for (const r of d.prepare("SELECT id FROM conversations WHERE workspace_id = ? AND channel IN ('widget','whatsapp','email','phone') AND (external_id = ? OR lower(contact) = ?)").all(ws, k, k.toLowerCase()) as { id: string }[])
        convIds.add(r.id);
    for (const id of convIds) {
      // Records the conversation made (a lead, an order) belong to the customer too.
      for (const r of d.prepare("SELECT record_id FROM conversation_records WHERE conversation_id = ?").all(id) as { record_id: string }[])
        count.records += d.prepare("DELETE FROM records WHERE id = ? AND workspace_id = ?").run(r.record_id, ws).changes as number;
      d.prepare("DELETE FROM conversation_records WHERE conversation_id = ?").run(id);
      count.bookings += d.prepare("DELETE FROM bookings WHERE workspace_id = ? AND conversation_id = ?").run(ws, id).changes as number;
      count.other += d.prepare("DELETE FROM activity WHERE workspace_id = ? AND instr(detail, ?) > 0").run(ws, id).changes as number;
      try {
        d.prepare("DELETE FROM video_calls WHERE workspace_id = ? AND conversation_id = ?").run(ws, id);
      } catch {
        /* older database */
      }
      d.prepare("DELETE FROM messages WHERE conversation_id = ?").run(id);
      count.conversations += d.prepare("DELETE FROM conversations WHERE id = ? AND workspace_id = ?").run(id, ws).changes as number;
    }
    if (phone || local) {
      count.bookings += d.prepare("DELETE FROM bookings WHERE workspace_id = ? AND phone IN (?, ?)").run(ws, phone, local || phone).changes as number;
      count.other += d.prepare("DELETE FROM lead_callbacks WHERE workspace_id = ? AND phone IN (?, ?)").run(ws, phone, local || phone).changes as number;
      count.other += d.prepare("DELETE FROM broadcast_contacts WHERE workspace_id = ? AND phone = ? AND opted_out_at IS NULL").run(ws, phone).changes as number;
      d.prepare("UPDATE broadcast_contacts SET name = '' WHERE workspace_id = ? AND phone = ?").run(ws, phone);
    }
    if (mail) count.bookings += d.prepare("DELETE FROM bookings WHERE workspace_id = ? AND lower(email) = ?").run(ws, mail).changes as number;
    for (const n of needles) count.records += d.prepare("DELETE FROM records WHERE workspace_id = ? AND lower(data) LIKE ? ESCAPE '\\'").run(ws, n).changes as number;
    for (const k of keys) count.other += d.prepare("DELETE FROM outbox WHERE workspace_id = ? AND status <> 'sent' AND lower(recipient) = ?").run(ws, k.toLowerCase()).changes as number;
  });
  // The log says that a customer was forgotten, not who.
  logActivity(ws, "privacy", wsText(ws, "forget.activity", { n: count.conversations + count.bookings + count.records + count.other }));
  return count;
}
