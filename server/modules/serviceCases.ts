/**
 * 7D.13-D: two read-only views the team's back office needs and could not reach.
 *
 * Service cases: customer conversations that were handed to a person, or closed. The service head (cxo)
 * answers for "every customer gets a right answer", and retention must not invite back a customer whose
 * complaint is still open; both only had query_records, which never sees conversations or hand-offs.
 * "Closed without an answer" is a closed conversation whose last message is the customer's.
 *
 * Marketing consent: what the business has on record for a contact (opted out / consent recorded / none),
 * from the same tables the send path checks (channels.marketingOptedOut). Quality promised to check consent
 * and email to send only to people who agreed; neither could see consent at all. This only reads: the
 * send path still enforces the opt-out by itself.
 */
import { db } from "../db";
import { marketingOptedOut } from "../channels";
import { normalizePhone } from "../../shared/phone";
import { workspaceLocale } from "../locale";
import { localeInfo } from "../../shared/locale";
import { addDays, utcToZoned, zonedToUtc } from "../../shared/booking";
import { wsStamp } from "./localTime";

const CUSTOMER_CHANNELS = ["widget", "whatsapp", "email", "phone"];
export type CaseState = "waiting_for_person" | "closed_unanswered" | "closed" | "back_to_ai";

function textOf(raw: string): string {
  try {
    const c = JSON.parse(raw) as unknown;
    if (typeof c === "string") return c;
    if (Array.isArray(c)) return c.map((p) => (p && typeof p === "object" && "text" in p ? String((p as { text: unknown }).text) : "")).filter(Boolean).join(" ");
  } catch {
    /* plain text */
  }
  return raw;
}

export function listServiceCases(workspaceId: string, opts: { state?: "open" | "closed_unanswered" | "all"; contact?: string; days?: number } = {}) {
  const since = Date.now() - Math.min(Math.max(opts.days ?? 30, 1), 365) * 864e5;
  const rows = db()
    .prepare(
      `SELECT id, channel, title, contact, external_id, mode, handoff_summary, handoff_at, updated_at FROM conversations
       WHERE workspace_id = ? AND kind = 'agent' AND owner_private = 0 AND channel IN (${CUSTOMER_CHANNELS.map(() => "?").join(",")})
         AND (handoff_at IS NOT NULL OR mode != 'ai') AND updated_at >= ? ORDER BY updated_at DESC LIMIT 200`
    )
    .all(workspaceId, ...CUSTOMER_CHANNELS, since) as { id: string; channel: string; title: string; contact: string; external_id: string; mode: string; handoff_summary: string; handoff_at: number | null; updated_at: number }[];
  const want = opts.contact?.trim().toLowerCase();
  const wantPhone = want && /\d{6,}/.test(want) ? normalizePhone(want, workspaceLocale(workspaceId)).replace(/\D/g, "").slice(-9) : "";
  const out = [];
  for (const r of rows) {
    const who = `${r.contact} ${r.external_id} ${r.title}`.toLowerCase();
    if (want && !(who.includes(want) || (wantPhone && who.replace(/\D/g, "").includes(wantPhone)))) continue;
    const last = db().prepare("SELECT role, content, created_at FROM messages WHERE conversation_id = ? AND role IN ('user','assistant') ORDER BY id DESC LIMIT 1").get(r.id) as
      | { role: string; content: string; created_at: number }
      | undefined;
    const lastFrom = last?.role === "user" ? "customer" : last ? "business" : "none";
    // Whether the owner was really told about the hand-off (handoff.notify): a case is never reported as received when the notice failed.
    let notice: { status: string } | undefined;
    try {
      notice = r.handoff_at
        ? (db().prepare("SELECT status FROM action_results WHERE workspace_id = ? AND kind = 'handoff.notify' AND json_extract(proof, '$.conversation') = ? ORDER BY created_at DESC LIMIT 1").get(workspaceId, r.id) as { status: string } | undefined)
        : undefined;
    } catch {
      notice = undefined; // no action log yet
    }
    const state: CaseState = r.mode === "human" ? "waiting_for_person" : r.mode === "closed" ? (lastFrom === "customer" ? "closed_unanswered" : "closed") : "back_to_ai";
    if (opts.state === "open" && state !== "waiting_for_person" && state !== "closed_unanswered") continue;
    if (opts.state === "closed_unanswered" && state !== "closed_unanswered") continue;
    out.push({
      conversation: r.id,
      channel: r.channel,
      contact: r.contact || r.external_id.replace(/^whatsapp:/, "") || r.title,
      state,
      handed_off_at: r.handoff_at ? wsStamp(workspaceId, r.handoff_at) : null, // 7D.17 N3: local time, not UTC
      reason: r.handoff_summary.slice(0, 600),
      owner_notified: notice ? notice.status === "SUCCESS" : null,
      last_from: lastFrom,
      last_at: last ? wsStamp(workspaceId, last.created_at) : null,
      last_text: last ? textOf(last.content).slice(0, 300) : "",
    });
  }
  return out;
}

export type ConsentState = "opted_out" | "consent_recorded" | "no_consent_recorded" | "not_a_contact";

export function marketingConsentStatus(workspaceId: string, contact: string): ConsentState {
  const raw = contact.replace(/^whatsapp:/, "").trim();
  if (!raw.includes("@") && !/\d{6,}/.test(raw.replace(/\D/g, ""))) return "not_a_contact";
  if (marketingOptedOut(workspaceId, raw)) return "opted_out";
  const d = db();
  if (raw.includes("@")) {
    const hit = d
      .prepare("SELECT 1 FROM consents c JOIN records r ON r.id = c.record_id WHERE c.workspace_id = ? AND c.purpose = 'marketing' AND c.granted = 1 AND c.withdrawn_at IS NULL AND instr(lower(r.data), lower(?)) > 0 LIMIT 1")
      .get(workspaceId, `"${raw}"`);
    return hit ? "consent_recorded" : "no_consent_recorded";
  }
  const phone = normalizePhone(raw, workspaceLocale(workspaceId));
  const forms = [phone, ...(phone.startsWith("+972") ? [`0${phone.slice(4)}`] : phone.startsWith("+39") ? [phone.slice(3)] : [])];
  const listed = forms.some((p) => d.prepare("SELECT 1 FROM broadcast_contacts WHERE workspace_id = ? AND phone = ? AND opted_out_at IS NULL").get(workspaceId, p));
  const form = forms.some((p) =>
    d.prepare("SELECT 1 FROM consents c JOIN records r ON r.id = c.record_id WHERE c.workspace_id = ? AND c.purpose = 'marketing' AND c.granted = 1 AND c.withdrawn_at IS NULL AND instr(r.data, ?) > 0 LIMIT 1").get(workspaceId, `"${p}"`)
  );
  return listed || form ? "consent_recorded" : "no_consent_recorded";
}

/**
 * 7D.13-D: the appointments, read only, for the team (never customers). Reminders ("tomorrow's
 * appointments"), reputation ("customers who got the service"), the analyst ("bookings, cancellations")
 * and the marketing head ("only six slots") promised to work from the calendar, and no team agent could
 * read it: the booking tools only find one customer's own bookings. Dates are the business's local days.
 * reminder_prepared / review_asked say what the system already did, so no agent does it a second time.
 */
export function listAppointments(workspaceId: string, opts: { from_date: string; to_date?: string; status?: "active" | "all" }) {
  const zone = localeInfo(workspaceLocale(workspaceId)).timeZone;
  const from = zonedToUtc(opts.from_date, "00:00", zone);
  const toDay = opts.to_date && opts.to_date >= opts.from_date ? opts.to_date : opts.from_date;
  // The end of the last local day: the next local midnight (a day the clocks go back has 25 hours).
  const to = zonedToUtc(addDays(toDay, 1), "00:00", zone);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to - from > 93 * 864e5) throw new Error("Give from_date and to_date as YYYY-MM-DD, at most 92 days apart.");
  const rows = db()
    .prepare(
      `SELECT id, service, customer_name, phone, email, starts_at, ends_at, status, resource, reminder_at, review_asked_at FROM bookings
       WHERE workspace_id = ? AND starts_at >= ? AND starts_at < ? ORDER BY starts_at LIMIT 300`
    )
    .all(workspaceId, from, to) as { id: string; service: string; customer_name: string; phone: string; email: string; starts_at: number; ends_at: number; status: string; resource: string; reminder_at: number | null; review_asked_at: number | null }[];
  return rows
    .filter((r) => opts.status !== "active" || !["cancelled", "declined", "no_show"].includes(r.status))
    .filter((r) => utcToZoned(r.starts_at, zone).date <= toDay)
    .map((r) => {
      const s = utcToZoned(r.starts_at, zone);
      return {
        id: r.id,
        date: s.date,
        time: s.time,
        minutes: Math.round((r.ends_at - r.starts_at) / 60e3),
        service: r.service,
        customer: r.customer_name,
        phone: r.phone,
        email: r.email,
        status: r.status,
        ...(r.resource ? { resource: r.resource } : {}),
        reminder_prepared: r.reminder_at !== null,
        review_asked: r.review_asked_at !== null && r.review_asked_at > 0,
      };
    });
}
