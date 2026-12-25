import { z } from "zod";
import { learnFrom, learningOn } from "./corrections";
import type { ToolImpl } from "../llm";
import { searchKnowledge } from "./brain";
import { createRecord, describeApps, findApp, findEntity, listRecords, TRUSTED_EDIT, updateRecord } from "./apps";
import { db, now, logActivity } from "../db";
import { workspaceLocale, wsText } from "../locale";
import { approveOutboxItem, bookingRef, decideOutboxItem, FOLLOWUP_TAG, outreachRef, queueMessageDetailed, reminderKey } from "../approvals";
import { canApprove, currentActor, notAllowedText, type Actor } from "../authority";
import type { ToolKey as ToolKeyShared } from "../../shared/tools";
import { normalizePhone } from "../../shared/phone";
import { TEMPLATES } from "../../shared/templates";
import { productionTools } from "./studio/productionTools";
import { designTools } from "./design/tools";
import { visualTools } from "./design/visualTools";
import { DOC_KINDS, IssueInput, PAY_METHODS, invoicingConnected, issueDocument } from "./invoicing";
import { hasAddon } from "./addons";
import { gbpConnected } from "./gbp";
import { pendingDrafts, publishReply, skipReply } from "./reviews";
import { bizPaymentsOn } from "./bizPaymentsSwitch";
import { customerPaymentTool, moneyMessageCheck, paymentDetailsCheck, paymentTools } from "./paymentTools";
import { stayTeamTools } from "./lodging";
import { wsStamp } from "./localTime";
type ToolKey = ToolKeyShared;

/** Tool keys an agent can be given in its settings. */
export const TOOL_CATALOG = [
  { key: "knowledge", label: "Business brain search", description: "reads the documents and information the business uploaded" },
  { key: "read_data", label: "Read app data", description: "sees the records in the business apps" },
  { key: "write_data", label: "Create and update records", description: "adds and updates leads, bookings, tasks, etc." },
  { key: "messaging", label: "Messages", description: "prepares e-mails / WhatsApp messages to customers (outbox, owner approves)" },
  { key: "web_search", label: "Web search", description: "looks up current information on the web" },
  { key: "booking", label: "Bookings", description: "checks free times, books and cancels appointments in the calendar" },
  { key: "approvals", label: "Approvals", description: "lists the messages waiting for the owner's approval and sends or discards them when the owner says so" },
  { key: "invoices", label: "Receipts and invoices", description: "issues a receipt or invoice in the business's own accounting system (Morning / iCount) when the owner asks" },
  { key: "blog", label: "Blog articles", description: "writes an article for the blog on the business page, as a draft the owner publishes" },
  { key: "studio", label: "Content studio", description: "creates ready social posts, stories and short videos as drafts in the content studio" },
  { key: "design", label: "Design school and critique", description: "draws on the design library, the brand's visual language and its references; proposes directions and critiques rendered work" },
] as const;
export type { ToolKey } from "../../shared/tools";
// The catalogue and the shared key list must stay identical.
type CatalogKey = (typeof TOOL_CATALOG)[number]["key"];
const _sameKeys: [CatalogKey, ToolKeyShared] extends [ToolKeyShared, CatalogKey] ? true : never = true;
void _sameKeys;

function tool<S extends z.ZodType>(t: ToolImpl<S>): ToolImpl {
  return t as unknown as ToolImpl;
}

/**
 * Tools a CUSTOMER conversation (website chat, WhatsApp, e-mail, phone) may use. The person on the other
 * side is a stranger who can try to talk the agent into anything, so this is enforced here, in code:
 * they can search the business's documents and leave their own request, never read other customers'
 * records, send messages to third parties, approve the outbox or write content.
 */
const CUSTOMER_SAFE = new Set<string>(["knowledge", "write_data", "web_search", "booking"]);

/** Records a customer conversation created; it may update only these. */
function ownRecord(conversationId: string, recordId: string) {
  return Boolean(db().prepare("SELECT 1 FROM conversation_records WHERE conversation_id = ? AND record_id = ?").get(conversationId, recordId));
}

/** byOwner: the owner is the one asking (their session, their verified WhatsApp line): only then can the
 * team issue tax documents or publish to Google in the business's name. Staff and API keys can't. */
/** A tool result that starts with this carries text written by outsiders (see guardAfterOutsideText). */
export const OUTSIDE_MARK = "\u2063outside\u2063";

/** Agents whose messages are marketing by their job, whatever the model writes (7D.12). */
export const MARKETING_SENDERS = new Set(["email", "retention"]);

/** 7D.13: agents whose own messages to a person are follow-ups by their job (checking in, chasing). */
export const FOLLOWUP_SENDERS = new Set(["followup", "closer", "retention", "email", "collections"]);

/**
 * 7D.13: industry-template specialists that write to customers (their routines prepare follow-ups,
 * reminders, payment and renewal notices): what they write on their own is a follow-up; those whose job
 * includes appointment reminders prepare THE reminder of a booking (one per booking, as the system's).
 */
const TEMPLATE_SENDERS = new Set<string>();
const TEMPLATE_REMINDERS = new Set<string>();
for (const t of TEMPLATES)
  t.agents.forEach((a, i) => {
    if (a.role !== "specialist" || !a.tools.includes("messaging")) return;
    const key = `industry.${t.key}.${i}`;
    TEMPLATE_SENDERS.add(key);
    // 7D.17-N7: or one of its own template routines is a reminder routine (he-fitness.1 says "מזכיר" in its
    // description, yet runs "תזכורות לאימוני ניסיון של מחר", like its Italian twin).
    const ownRoutines = (t.routines ?? []).filter((r) => r.agent === a.name).map((r) => r.name).join(" ");
    if (/תזכור|promemoria/i.test(`${a.name} ${a.description}`) || /תזכור|promemoria/i.test(ownRoutines)) TEMPLATE_REMINDERS.add(key);
  });
/** 7D.17-N7: the industry-template roles whose messages to a person with a booking are that booking's reminder. */
export const templateReminderSenders = (): ReadonlySet<string> => TEMPLATE_REMINDERS;
const isFollowupSender = (key: string) => FOLLOWUP_SENDERS.has(key) || TEMPLATE_SENDERS.has(key);
const isReminderSender = (key: string) => key === "reminders" || TEMPLATE_REMINDERS.has(key);

/**
 * 7D.13: the booking a message is about: the id the agent gave (it must be this person's active booking),
 * or, for a reminder, the person's next active booking in the next two days. null: not about a booking.
 */
function bookingAbout(workspaceId: string, channel: string, to: string, bookingId: string | undefined, reminder: boolean): { id: string; starts_at: number } | null | "mismatch" {
  const contact = channel === "whatsapp" ? normalizePhone(to.replace(/^whatsapp:/, ""), workspaceLocale(workspaceId)) : to.trim().toLowerCase();
  const mine = (b: { phone: string; email: string }) => (channel === "whatsapp" ? normalizePhone(b.phone || "", workspaceLocale(workspaceId)) === contact : (b.email || "").toLowerCase() === contact);
  if (bookingId) {
    const b = db().prepare("SELECT id, starts_at, phone, email, status FROM bookings WHERE id = ? AND workspace_id = ?").get(bookingId, workspaceId) as { id: string; starts_at: number; phone: string; email: string; status: string } | undefined;
    return b && ["confirmed", "pending"].includes(b.status) && mine(b) ? b : "mismatch";
  }
  if (!reminder) return null;
  const next = (db()
    .prepare("SELECT id, starts_at, phone, email FROM bookings WHERE workspace_id = ? AND status IN ('confirmed','pending') AND starts_at > ? AND starts_at < ? ORDER BY starts_at")
    .all(workspaceId, now(), now() + 2 * 864e5) as { id: string; starts_at: number; phone: string; email: string }[]).find(mine);
  return next ?? null;
}

export function buildTools(
  workspaceId: string,
  keys: string[],
  actor: string,
  customer?: { conversationId?: string },
  byOwner = false,
  who: { agentId?: string; agentKey?: string | null } = {}
): ToolImpl[] {
  const tools: ToolImpl[] = [];
  const has = (k: ToolKey) => keys.includes(k) && (!customer || CUSTOMER_SAFE.has(k));

  if (has("knowledge")) {
    tools.push(
      tool({
        name: "search_knowledge",
        description:
          "Search the business's own documents (policies, prices, FAQs, procedures, notes). Use short keyword queries; call several times with different words if the first search misses.",
        schema: z.object({ query: z.string().min(1) }),
        inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
        run: async ({ query }) => {
          // 7B F27: a query with no searchable words was never searched: said so, not "no matching documents".
          if (!/[\p{L}\p{N}]{2,}/u.test(query)) return "Nothing searchable in that query (use words of two letters or more); nothing was searched.";
          const hits = searchKnowledge(workspaceId, query, 6, { customer: Boolean(customer) });
          if (!hits.length) return "No matching documents.";
          // Written by others (a call's other side, an imported website, a staff member): marked, so an
          // owner turn that read it can't act on what it says without the owner's next message.
          return (hits.some((h) => h.outside) ? OUTSIDE_MARK : "") + hits.map((h, i) => `[${i + 1}] Source: "${h.title}"\n${h.text}`).join("\n\n---\n\n");
        },
      })
    );
  }

  if (has("read_data") || has("write_data")) {
    tools.push(
      tool({
        name: "list_apps",
        description: "List the business's apps, their entities, fields and record counts.",
        schema: z.object({}),
        inputSchema: { type: "object", properties: {} },
        run: async () => describeApps(workspaceId, { publicOnly: Boolean(customer) }),
      })
    );
  }
  if (!customer && (has("read_data") || has("write_data"))) {
    tools.push(
      tool({
        name: "query_records",
        description: "Read records of one entity in an app. Optional free-text filter. Returns JSON: total (all records of the entity), matching (records that fit the filter), returned (records listed), truncated (the list was cut: count with matching, not with the list).",
        schema: z.object({ app: z.string(), entity: z.string(), search: z.string().optional(), limit: z.number().int().optional() }),
        inputSchema: {
          type: "object",
          properties: {
            app: { type: "string", description: "app id or name" },
            entity: { type: "string", description: "entity key or name" },
            search: { type: "string" },
            limit: { type: "integer", description: "default 50" },
          },
          required: ["app", "entity"],
        },
        run: async ({ app, entity, search, limit }) => {
          const a = findApp(workspaceId, app);
          if (!a) throw new Error(`No app "${app}". Call list_apps.`);
          const e = findEntity(a.spec, entity);
          if (!e) throw new Error(`No entity "${entity}" in ${a.name}.`);
          // 7D.12: counts are what agents report to the owner. `total` is every record of the entity,
          // `matching` the records that fit the filter, `truncated` whether the list below was cut.
          const all = listRecords(a.id, e.key, { search });
          const rows = all.slice(0, Math.min(limit ?? 50, 200));
          const total = search ? listRecords(a.id, e.key).length : all.length;
          // 7D.13: the business's own records (entered by the owner or staff in the app) are not outside text;
          // a record from a public form, an import, the API or a customer conversation is (marked).
          // 7D.13-S: and a record of the business's own that a customer conversation or an API key edited since is outside again.
          const outside = rows.some((r) => r.created_by !== "user" || !TRUSTED_EDIT.has(r.updated_by ?? ""));
          return (outside ? OUTSIDE_MARK : "") + JSON.stringify({ total, matching: all.length, returned: rows.length, truncated: rows.length < all.length, records: rows.map((r) => ({ id: r.id, created_at: wsStamp(workspaceId, r.created_at), ...r.data })) });
        },
      })
    );
  }
  if (!customer && has("read_data")) {
    // 7D.13-D: the back office reads the service cases (hand-offs, closed conversations) and the consent on
    // record. Read only, never in a customer conversation.
    tools.push(
      tool({
        name: "list_service_cases",
        description:
          "Read the customer service cases: conversations handed to a person and closed ones, with their state (waiting_for_person, closed_unanswered = closed while the customer's last message had no answer, closed, back_to_ai), the reason given at hand-off and who wrote last. `record` holds only what the system has evidence for: request_saved (in the team's inbox); owner_notice (sent = a notice went out, not proof anyone read it; failed = none got through, owner_notified false, which does not mean nobody saw the case); seen_by_team (yes = a person opened it in the inbox); in_handling (yes = a person replied, closed it or gave it back: handled_by); customer_answer (the team's reply: sent, waiting_to_send, send_failed, in_chat; none_recorded = no reply here, maybe answered another way). unknown = no evidence either way: never report it as happened or as not happened. Filter by state ('open' = waiting for a person or closed unanswered) or by one contact (phone, e-mail or name).",
        schema: z.object({ state: z.enum(["open", "closed_unanswered", "all"]).optional(), contact: z.string().max(200).optional(), days: z.number().int().optional() }),
        inputSchema: {
          type: "object",
          properties: {
            state: { type: "string", enum: ["open", "closed_unanswered", "all"], description: "default all" },
            contact: { type: "string", description: "only this customer's cases" },
            days: { type: "integer", description: "how far back, default 30" },
          },
        },
        run: async (input) => {
          const { listServiceCases } = await import("./serviceCases");
          const cases = listServiceCases(workspaceId, input);
          return JSON.stringify({ count: cases.length, cases });
        },
      }),
      tool({
        name: "list_appointments",
        description:
          "Read the business's appointments between two local dates (YYYY-MM-DD, at most 92 days): date, time, length, service, customer and contact, status (confirmed, pending, completed, cancelled...), reminder_prepared (the system already prepared the day-before reminder: do not prepare another) and review_asked (a review request already went: do not ask again). status 'active' leaves out cancelled ones. Read only: to book, move or cancel use the booking tools.",
        schema: z.object({ from_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), status: z.enum(["active", "all"]).optional() }),
        inputSchema: {
          type: "object",
          properties: { from_date: { type: "string" }, to_date: { type: "string", description: "default: from_date" }, status: { type: "string", enum: ["active", "all"], description: "default all" } },
          required: ["from_date"],
        },
        run: async (input) => {
          const { listAppointments } = await import("./serviceCases");
          const list = listAppointments(workspaceId, input);
          return JSON.stringify({ count: list.length, appointments: list });
        },
      }),
      tool({
        name: "check_marketing_consent",
        description:
          "Check what the business has on record about marketing consent for up to 100 contacts (phones or e-mails): opted_out (asked to stop: never send marketing), consent_recorded (a form consent or the owner's consented contact list), no_consent_recorded (nothing on record: do not assume consent). Read only; the send path enforces the opt-out by itself.",
        schema: z.object({ contacts: z.array(z.string().min(1).max(200)).min(1).max(100) }),
        inputSchema: { type: "object", properties: { contacts: { type: "array", items: { type: "string" } } }, required: ["contacts"] },
        run: async ({ contacts }) => {
          const { marketingConsentStatus } = await import("./serviceCases");
          const rows = contacts.map((c) => ({ contact: c, consent: marketingConsentStatus(workspaceId, c) }));
          const n = (s: string) => rows.filter((r) => r.consent === s).length;
          return JSON.stringify({ checked: rows.length, opted_out: n("opted_out"), consent_recorded: n("consent_recorded"), no_consent_recorded: n("no_consent_recorded"), contacts: rows });
        },
      })
    );
  }

  if (has("write_data")) {
    tools.push(
      tool({
        name: "create_record",
        description: "Create a record in an app entity. `data` keys are field keys (see list_apps). Select fields must use one of the listed options.",
        schema: z.object({ app: z.string(), entity: z.string(), data: z.record(z.string(), z.unknown()) }),
        inputSchema: {
          type: "object",
          properties: { app: { type: "string" }, entity: { type: "string" }, data: { type: "object", additionalProperties: true } },
          required: ["app", "entity", "data"],
        },
        run: async ({ app, entity, data }) => {
          const a = findApp(workspaceId, app);
          if (!a) throw new Error(`No app "${app}". Call list_apps.`);
          const e = findEntity(a.spec, entity);
          if (!e) throw new Error(`No entity "${entity}" in ${a.name}.`);
          // A customer can't set the internal status (as on the public form): new records start at its first stage.
          if (customer) {
            const board = e.fields.find((f) => f.key === e.boardField);
            if (board?.options?.length) data = { ...data, [board.key]: board.options[0] };
          }
          // 7D.13-B: a stay on one of the business's lodging units never takes a night that is already held.
          const clash = (await import("./lodging")).recordStayConflict(workspaceId, a.id, e, data);
          if (clash) throw new Error(`Not saved: ${clash} Use check_stay_availability for free units or other dates.`);
          const rec = createRecord(workspaceId, a.id, e, data, actor, customer ? { dedupeMs: 10 * 60e3 } : undefined);
          if (customer?.conversationId) db().prepare("INSERT OR IGNORE INTO conversation_records (conversation_id, record_id) VALUES (?,?)").run(customer.conversationId, rec.id);
          return JSON.stringify({ created: rec.id, data: rec.data });
        },
      }),
      tool({
        name: "update_record",
        description: customer
          ? "Update fields of a record YOU created in this conversation (by its id). Only the given fields change."
          : "Update fields of an existing record by id. Only the given fields change.",
        schema: z.object({ record_id: z.string(), data: z.record(z.string(), z.unknown()) }),
        inputSchema: {
          type: "object",
          properties: { record_id: { type: "string" }, data: { type: "object", additionalProperties: true } },
          required: ["record_id", "data"],
        },
        run: async ({ record_id, data }) => {
          if (customer && !(customer.conversationId && ownRecord(customer.conversationId, record_id))) throw new Error("You can only update a record created in this conversation.");
          if (customer) {
            // The status (the board's column) is the business's to move, not the customer's.
            const r = db().prepare("SELECT app_id, entity FROM records WHERE id = ? AND workspace_id = ?").get(record_id, workspaceId) as { app_id: string; entity: string } | undefined;
            const app = r ? db().prepare("SELECT spec FROM apps WHERE id = ? AND workspace_id = ?").get(r.app_id, workspaceId) as { spec: string } | undefined : undefined;
            const board = app ? (JSON.parse(app.spec) as { entities: { key: string; boardField?: string }[] }).entities.find((e) => e.key === r!.entity)?.boardField : "";
            if (board && board in data) data = Object.fromEntries(Object.entries(data).filter(([k]) => k !== board));
          }
          // 7D.13-B: moving or extending a stay record checks every night of its new dates.
          const cur = db().prepare("SELECT app_id, entity, data FROM records WHERE id = ? AND workspace_id = ?").get(record_id, workspaceId) as { app_id: string; entity: string; data: string } | undefined;
          const curApp = cur ? findApp(workspaceId, cur.app_id) : null;
          const curEntity = curApp ? findEntity(curApp.spec, cur!.entity) : null;
          if (cur && curEntity) {
            const clash = (await import("./lodging")).recordStayConflict(workspaceId, cur.app_id, curEntity, { ...JSON.parse(cur.data), ...data }, record_id);
            if (clash) throw new Error(`Not saved: ${clash}`);
          }
          // 7D.13-S: who edits, by kind: a customer conversation or an API key make the record outside text again.
          return JSON.stringify(updateRecord(workspaceId, record_id, data, actor, customer ? "customer" : currentActor()?.kind === "api_key" ? "api" : "agent"));
        },
      })
    );
  }

  if (has("messaging")) {
    tools.push(
      tool({
        name: "send_message",
        description:
          "Queue a message to a customer or the team by email or WhatsApp. It goes to the outbox, where the business reviews and sends it. Write the full final text. purpose: 'marketing' for offers, newsletters, invitations to come back or review requests; 'service' for an answer about the person's own booking, payment or request.",
        schema: z.object({
          channel: z.enum(["email", "whatsapp"]),
          to: z.string().min(3),
          subject: z.string().optional(),
          body: z.string().min(1),
          purpose: z.enum(["marketing", "service"]).optional(),
          replaces: z.number().int().optional(),
          booking_id: z.string().max(80).optional(),
        }),
        inputSchema: {
          type: "object",
          properties: {
            channel: { type: "string", enum: ["email", "whatsapp"] },
            to: { type: "string", description: "email address or phone number" },
            subject: { type: "string" },
            body: { type: "string" },
            purpose: { type: "string", enum: ["marketing", "service"] },
            replaces: { type: "integer", description: "only to rewrite a message that still waits for this person: its outbox number; the old one is discarded" },
            booking_id: { type: "string", description: "when the message is about one of the person's bookings (a reminder, a change): its id, so the message is withdrawn if the booking moves or is cancelled" },
          },
          required: ["channel", "to", "body"],
        },
        run: async ({ channel, to, subject, body, purpose, replaces, booking_id }) => {
          // 7D.12: the marketing agents' messages are marketing whatever the model says; an opt-out stops them.
          // 7D.13: money to a customer with a payment request is written by the ledger, not by the model.
          const money = moneyMessageCheck(workspaceId, channel, to, body);
          if (money) return money;
          // 7D.17-N10: no invented payment link or IBAN (only what the owner set, or the business's own provider's live link).
          const invented = paymentDetailsCheck(workspaceId, body);
          if (invented) return invented;
          const kind = MARKETING_SENDERS.has(who.agentKey ?? "") ? "marketing" : purpose ?? "service";
          // 7D.13: a message about a booking is tied to it (withdrawn when it moves or is cancelled). The
          // reminders agent's messages are about the person's next booking even when the model gives no id,
          // and are that booking's one reminder: never a second one next to the system's.
          // A review request or an offer (marketing) is never a booking's reminder.
          const reminderSender = isReminderSender(who.agentKey ?? "") && kind !== "marketing";
          const about = bookingAbout(workspaceId, channel, to, booking_id, reminderSender);
          if (about === "mismatch") return "Not queued: that booking is not this person's (or it is no longer active). Check the booking id with find_booking.";
          const isReminder = Boolean(about) && reminderSender;
          // 7D.12: one waiting message per person. A second one (a duplicate lead, a retried task, two
          // agents) is not queued: the same person is never contacted twice for one approval round.
          const person = outreachRef(workspaceId, channel, to);
          // 7D.13: what a follow-up agent writes on its own (checking in, chasing a quote or a payment), or a
          // marketing message, is a follow-up: withdrawn when the person writes in. An answer is not.
          const followup = isFollowupSender(who.agentKey ?? "") || kind === "marketing";
          const ref = about ? bookingRef(about) : person + (followup ? FOLLOWUP_TAG : "");
          const waiting = db()
            .prepare("SELECT id, body FROM outbox WHERE workspace_id = ? AND status = 'pending' AND (substr(ref, 1, length(?)) = ? OR ref = ?) ORDER BY id")
            .all(workspaceId, person, person, ref) as { id: number; body: string }[];
          const keep = waiting.filter((w) => w.id !== replaces && !(about && !isReminder));
          if (keep.length && !isReminder)
            return `Not queued: message #${keep[0].id} to this person already waits for the owner's approval:\n${keep[0].body}\nDo not contact them twice. If this new text should go instead, call send_message again with replaces: ${keep[0].id}.`;
          if (isReminder && replaces) db().prepare("UPDATE outbox SET status = 'discarded', error = 'replaced by a newer draft' WHERE id = ? AND workspace_id = ? AND status = 'pending' AND dedupe_key = ?").run(replaces, workspaceId, reminderKey(about as { id: string; starts_at: number }));
          // Sent to this person by an agent in the last day: a second contact waits for the owner, even when messages go out on their own.
          const recent = db().prepare("SELECT 1 FROM outbox WHERE workspace_id = ? AND ref = ? AND status = 'sent' AND sent_at > ? LIMIT 1").get(workspaceId, ref, now() - 864e5);
          // 7D.13: an API key (an automation) only prepares drafts: what it writes waits for the owner whatever the rule says.
          const draftOnly = currentActor()?.kind === "api_key";
          const result = await queueMessageDetailed(workspaceId, "messages", { agentId: who.agentId ?? null, channel, recipient: to, subject, body, purpose: kind, ref, hold: Boolean(recent) || draftOnly, dedupeKey: isReminder ? reminderKey(about as { id: string; starts_at: number }) : undefined });
          if (result.state === "duplicate")
            return `Not queued: this booking already has its reminder for this time (message #${result.id}); the customer gets one reminder. Nothing more to do for this booking.`;
          if (result.optedOut)
            return `Not queued: ${to} asked not to receive marketing messages from the business. Leave them out and tell the owner; do not try another channel.`;
          // The replaced draft is discarded only once the new one is really queued.
          if (replaces && waiting.some((w) => w.id === replaces)) db().prepare("UPDATE outbox SET status = 'discarded', error = 'replaced by a newer draft' WHERE id = ? AND workspace_id = ? AND status = 'pending'").run(replaces, workspaceId);
          logActivity(workspaceId, "outbox", wsText(workspaceId, "activity.outboxNew", { to, actor }));
          return result.state === "sent"
            ? "Sent (handed to the provider; delivery is not confirmed yet)."
            : result.state === "failed"
              ? `Not sent: ${result.reason ?? "the send failed"}. It is in the outbox marked as failed (#${result.id}); the owner can fix it and send again, or discard it. Tell the owner; do not say it was sent.`
              : recent
                ? "Queued in the outbox for the owner's approval: this person already got a message from the team in the last day, so a second contact is the owner's call."
                : "Queued in the outbox; the owner reviews and sends it.";
        },
      })
    );
  }
  if (has("studio")) {
    // Each piece costs an image from the monthly allowance: no extra variants in one turn.
    let made = 0;
    tools.push(
      tool({
        name: "create_social_content",
        description:
          "Create a finished social media post (square image), story (vertical image) or short video (9:16 reel) in the business's content studio, with caption and hashtags. It is saved as a draft for the owner to download and publish; nothing is posted automatically. Create exactly the pieces you were asked for, one call per piece: never extra variants, a second format (story, reel) or a retry of a piece that was already created.",
        schema: z.object({ topic: z.string().min(3).max(1000), format: z.enum(["post", "story", "reel"]), photo_required: z.boolean().optional() }),
        inputSchema: {
          type: "object",
          properties: {
            topic: { type: "string", description: "What the content promotes or says, concrete: the offer, service, event or tip" },
            format: { type: "string", enum: ["post", "story", "reel"] },
            photo_required: { type: "boolean", description: "true when the owner asked for a photo/picture and a text-only design would not do. Then, if the photo cannot be made, nothing is delivered." },
          },
          required: ["topic", "format"],
        },
        run: async ({ topic, format, photo_required }) => {
          if (++made > 3) return "Not created: three pieces were already made in this task. Report what was created instead of making more.";
          if (format === "reel") {
            const films = await import("./reel/job"), room = films.filmRoom(workspaceId);
            if (room.now) return `Our director is making a short film for this business right now${room.now.idea ? ` (its idea: ${room.now.idea})` : ""}. Do not ask for another. The owner hears when it is ready, and it will be in the gallery.`;
            if (room.on && room.left) {
              films.makeFilm(workspaceId, { ask: topic, photos: [], draw: true });
              return "Started, not finished: our director is making this film now, and it takes a while. The owner hears when it is ready; it will be in the gallery, and nothing is posted by itself. This piece is under way: do not create it again, and do not say it is ready.";
            }
          }
          if (format !== "reel") {
            const posters = await import("./poster/job"), room = posters.posterRoom(workspaceId);
            if (room.on && room.left && room.now.length < 3) {
              posters.makePoster(workspaceId, { format, ask: topic, photos: [], draw: true });
              return `Started, not finished: our designer is making this ${format} now from an empty sheet, its words and caption too, and it takes a while. The owner hears when it is ready; it will be in the gallery, and nothing is posted by itself. This piece is under way: do not create it again, and do not say it is ready.`;
            }
          }
          // 7D.1-D: the same piece is made once, even when two agents of one chain ask for it.
          const prod = await import("./studio/production");
          const claimed = prod.claim(workspaceId, actor, await prod.buildBrief(workspaceId, { request: topic, format }));
          if (!claimed.fresh) return `Already made (not made again): ${format} ${claimed.row.id} is ${claimed.row.status}. Use that one.`;
          try {
            return await makeIt();
          } catch (e) {
            prod.setStatus(workspaceId, claimed.row.id, "failed", { review: { error: (e as Error).message.slice(0, 300) } });
            throw e;
          }
          async function makeIt() {
          const studio = await import("./studio");
          const { imageGenReady } = await import("./studio/imagegen");
          const { recordAction } = await import("../actionResults");
          const copy = await studio.writeCopy(workspaceId, topic, format);
          // A photo drawn for this content when an image model is connected; otherwise the brand colour layout.
          let photoIds: string[] = [];
          let photoError: string | null = null;
          if (imageGenReady() && copy.imagePrompt) {
            try {
              // Shot as an ad: the subject on one side, the other side calm and empty for the words.
              const side = workspaceLocale(workspaceId) === "it" ? "right" : "left";
              const room = format === "reel" ? "" : `\nComposition: the subject in the ${side} half of the frame; the other half a calm, plain, light background with nothing in it, room for a headline.`;
              photoIds = [(await studio.createImageFromScratch(workspaceId, copy.imagePrompt + room, "portrait", "ad")).id];
            } catch (e) {
              // F05: the failure is kept, never swallowed: the piece is either a marked alternative or not delivered.
              photoError = (e instanceof Error ? e.message : String(e)).slice(0, 200);
              console.error("studio photo:", photoError);
            }
          } else if (photo_required) {
            photoError = "no image model is connected";
          }
          if (photoError && photo_required) {
            recordAction({ workspaceId, kind: "studio.image", status: "BLOCKED", failure: "permanent", reason: `photo could not be made: ${photoError}`, recovery: "nothing delivered; the owner decides: another try later, their own photo, or a text-only design", needsHuman: true });
            prod.setStatus(workspaceId, claimed.row.id, "failed", { review: { error: `photo: ${photoError}` } });
            return `Not delivered: the photo this ${format} needs could not be made (${photoError}). Nothing was created. Tell the owner plainly, and offer: try again later, use a photo of their own, or a text-only design instead. Do not present anything as the requested piece.`;
          }
          const m = await studio.createContent(workspaceId, {
            format,
            layout: photoIds.length ? (format === "reel" ? "photo" : "ad") : "bold",
            photoIds,
            copy,
            title: copy.headline,
            ...(photoError ? { notes: { alternative: true, photoError } } : {}),
          });
          const meta = JSON.parse(m.meta) as { music?: string; musicReused?: boolean };
          const music = format === "reel" ? meta.music : undefined;
          if (photoError) recordAction({ workspaceId, kind: "studio.image", status: "PARTIAL_SUCCESS", failure: "partial", reason: `photo could not be made: ${photoError}`, recovery: "a text-only design was kept as a marked alternative", proof: { media: m.id }, needsHuman: true });
          const musicLine =
            format !== "reel" ? "" : !music ? " It has no background music (music could not be added)." : meta.musicReused ? " Its background music is an earlier track of the business, reused (no new track could be made this time)." : " It has original background music made for it (instrumental, the business's own, cleared for ads).";
          const alt = photoError ? ` NOTE: the photo could not be made (${photoError}). This is a text-only ALTERNATIVE, not the piece as briefed: tell the owner exactly that.` : "";
          prod.setStatus(workspaceId, claimed.row.id, "draft", { media: [m.id] });
          prod.review(workspaceId, claimed.row.id);
          return `Created a ${format} draft in the content studio (id ${m.id}): "${copy.headline}".${alt}${musicLine} Caption:\n${m.caption}\nThe owner downloads it from the Content Studio page and publishes it. This piece is done: do not create it again.`;
          }
        },
      }),
      tool({
        name: "change_video_music",
        description:
          "Change the background music of a video the studio made (a reel): new original music, optionally in a direction the owner gave (calmer, more energetic, more festive...), or no music at all. Use only when the owner asks about the music of a video. The video becomes a new draft (new id).",
        schema: z.object({ media_id: z.string().max(64).optional(), direction: z.string().max(300).optional(), none: z.boolean().optional() }),
        inputSchema: {
          type: "object",
          properties: {
            media_id: { type: "string", description: "The video's id; leave out for the latest video" },
            direction: { type: "string", description: "In English, a few words: mood, instruments, tempo, as the owner asked. Never name an artist, band, song or film." },
            none: { type: "boolean", description: "true to remove the music" },
          },
        },
        run: async ({ media_id, direction, none }) => {
          const studio = await import("./studio");
          const id =
            media_id ||
            (db().prepare("SELECT id FROM media WHERE workspace_id = ? AND kind = 'video' AND meta LIKE '%\"format\":\"reel\"%' ORDER BY created_at DESC LIMIT 1").get(workspaceId) as { id: string } | undefined)?.id;
          if (!id) return "There is no studio video yet.";
          const m = await studio.changeMusic(workspaceId, id, { brief: direction, none });
          const reused = !none && (JSON.parse(m.meta) as { musicReused?: boolean }).musicReused;
          return none
            ? `Music removed: the video is now silent (new id ${m.id}).`
            : reused
              ? `Other music is under the video (new id ${m.id}): an earlier track of the business, since no new track could be made now. Say so to the owner. It is in the Content Studio.`
              : `New original music is under the video (new id ${m.id}). It is in the Content Studio.`;
        },
      })
    );
  }
  if (has("studio")) {
    // 7D.1-D: the professional production path (brief -> draft -> review), separate from sending.
    // Team 7 E3: the maker is stored as the agent's id, so a fix routes back to whoever made it (routing: on for everyone
    // since the switch separation; it was behind CREATIVE_FREEDOM).
    // CREATIVE_CARDS: the creative lead's knowledge at a new plan (productionTools, behind its own switch).
    tools.push(...productionTools(workspaceId, who.agentId ? who.agentId : actor, undefined, { agentKey: who.agentKey ?? null }));
  }
  if (has("design")) {
    // 7D.2: the designer's method: knowledge, directions, its own render, measured checks and the blind critic.
    tools.push(...designTools(workspaceId, actor));
  } else if (has("studio")) {
    // 7D.4: the creative lead (Alon) plans pictures with their cost; the designer makes them.
    tools.push(...visualTools(workspaceId, actor, { take: () => "Rendering is the designer's: ask her with ask_teammate." }).filter((t) => t.name === "visual_catalog" || t.name === "plan_ai_image"));
  }
  if (has("blog")) {
    tools.push(
      tool({
        name: "write_blog_post",
        description:
          "Write a full article for the blog on the business's own page, saved as a draft that the owner reviews and publishes. Use for SEO and trust-building content. One call per article.",
        schema: z.object({ topic: z.string().min(3).max(1000) }),
        inputSchema: {
          type: "object",
          properties: { topic: { type: "string", description: "What the article is about and who it is for" } },
          required: ["topic"],
        },
        run: async ({ topic }) => {
          const { writePost } = await import("./blog");
          const p = await writePost(workspaceId, topic);
          if (p.duplicate) return `This topic was already written: draft article (id ${p.id}) "${p.title}", status ${p.status}. Not written again; use it.`;
          return `Draft article saved (id ${p.id}): "${p.title}".${p.coverError ? ` It is without a cover photo (the photo could not be made: ${p.coverError}); say so to the owner.` : ""} Excerpt: ${p.excerpt}\nThe owner publishes it from the Blog page.`;
        },
      })
    );
  }
  if (has("approvals")) {
    // Only for the owner's own conversation with the team: the owner approves in plain words.
    tools.push(
      tool({
        name: "list_pending_messages",
        description: "List the messages to customers that are waiting for the owner's approval (id, channel, recipient, text).",
        schema: z.object({}),
        inputSchema: { type: "object", properties: {} },
        run: async () => {
          const rows = db()
            .prepare("SELECT id, channel, recipient, subject, body, status, error, created_at FROM outbox WHERE workspace_id = ? AND status IN ('pending','failed') ORDER BY id LIMIT 30")
            .all(workspaceId) as { id: number; channel: string; recipient: string; subject: string; body: string; status: string; error: string }[];
          if (!rows.length) return "Nothing is waiting for approval.";
          // Failed sends are listed too, with why: the owner decides to fix and resend, or discard.
          return rows
            .map((r) => `#${r.id} · ${r.channel} → ${r.recipient}${r.subject ? ` · ${r.subject}` : ""}${r.status === "failed" ? ` · FAILED to send: ${r.error || "unknown reason"}` : ""}\n${r.body}`)
            .join("\n\n---\n\n");
        },
      })
    );
    tools.push(
      tool({
        name: "decide_pending_message",
        description:
          "Act on one waiting message, ONLY after the owner clearly told you to in this conversation: send it (optionally with the owner's edited text) or discard it.",
        schema: z.object({ id: z.number().int(), action: z.enum(["send", "discard"]), editedText: z.string().max(5000).optional() }),
        inputSchema: {
          type: "object",
          properties: { id: { type: "integer" }, action: { type: "string", enum: ["send", "discard"] }, editedText: { type: "string" } },
          required: ["id", "action"],
        },
        run: async ({ id, action, editedText }) => {
          // 7D.13: only who may approve messages (the owner, or staff with the owner's grant), checked now.
          const actor: Actor = currentActor() ?? (byOwner ? { kind: "owner" } : { kind: "unknown" });
          if (!canApprove(workspaceId, actor, "messages")) return notAllowedText(actor, "messages");
          const row = db().prepare("SELECT status, body, recipient FROM outbox WHERE id = ? AND workspace_id = ?").get(id, workspaceId) as { status: string; body: string; recipient: string } | undefined;
          if (!row || !["pending", "failed"].includes(row.status)) return `Message #${id} is not waiting for approval.`;
          // 7D.12: the owner's "send" covers the text they saw. A changed text is saved, not sent: the
          // owner sees the new version and says send again (an approval never carries a different price).
          if (action === "send" && editedText !== undefined && editedText.trim() !== row.body.trim()) {
            db().prepare("UPDATE outbox SET body = ?, status = 'pending', error = '' WHERE id = ? AND workspace_id = ? AND status IN ('pending','failed')").run(editedText.trim(), id, workspaceId);
            if (learningOn()) learnFrom(workspaceId, id, row.body, editedText, row.recipient);
            return `Not sent yet: message #${id} now has the changed text, which the owner has not seen. Show the owner the exact new text and send it (without editedText) only after they confirm this version:\n${editedText.trim()}`;
          }
          if (action === "discard") {
            decideOutboxItem(workspaceId, id, actor, "discarded");
            return `Message #${id} discarded.`;
          }
          try {
            await approveOutboxItem(workspaceId, id, actor, editedText);
            return `Message #${id} sent.`;
          } catch (e) {
            return `Message #${id} could not be sent: ${(e as Error).message}`;
          }
        },
      })
    );
  }
  // Receipts and invoices: never in a customer conversation. The owner's team lead (the agent that
  // handles approvals) gets it too, so "send Dana a receipt for 250 cash" just works on WhatsApp.
  if (!customer && byOwner && (keys.includes("invoices") || keys.includes("approvals"))) tools.push(...invoiceTools(workspaceId));
  // 7D.13: the business's money (payments.ts). Never with a customer. Recording money is the owner's own
  // conversation only (not staff, not an API key, not a routine); reading, requests and reminders follow
  // the agent's read/write/messaging permissions.
  if (bizPaymentsOn() && customer?.conversationId && has("write_data")) tools.push(customerPaymentTool(workspaceId, customer.conversationId));
  if (!customer && bizPaymentsOn()) {
    const can = { read: has("read_data"), write: has("write_data"), message: has("messaging"), owner: byOwner && (keys.includes("approvals") || keys.includes("invoices")) };
    if (can.read || can.write || can.message || can.owner) tools.push(...paymentTools(workspaceId, can, { actor, agentId: who.agentId ?? null }));
  }
  // 7D.13-D2: lodging units set up: the team reads the stays and prepares the messages bound to one stay.
  if (!customer && (has("read_data") || has("messaging"))) tools.push(...stayTeamTools(workspaceId, { read: has("read_data"), message: has("messaging") }, who.agentId ?? null));
  // Google review replies: the owner says "publish" (or their own words) on WhatsApp.
  if (!customer && byOwner && keys.includes("approvals") && hasAddon(workspaceId, "reviews") && gbpConnected(workspaceId)) tools.push(...reviewTools(workspaceId));
  return tools;
}

function reviewTools(workspaceId: string): ToolImpl[] {
  return [
    tool({
      name: "list_review_replies",
      description: "List new Google reviews that have a drafted reply waiting for the owner (review id, author, stars, review text, drafted reply).",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        const d = pendingDrafts(workspaceId);
        if (!d.length) return "No review replies are waiting.";
        return d.map((r) => `${r.review_id} · ${r.author} · ${r.stars}/5\nReview: ${r.comment || "(no text)"}\nDrafted reply: ${r.draft}`).join("\n\n---\n\n");
      },
    }),
    tool({
      name: "publish_review_reply",
      description:
        "Publish a reply to a Google review, ONLY after the owner clearly said so in this conversation. Without `text` the drafted reply is published; with `text`, the owner's own words. Omit review_id for the most recent waiting review.",
      schema: z.object({ review_id: z.string().optional(), text: z.string().max(4000).optional() }),
      inputSchema: { type: "object", properties: { review_id: { type: "string" }, text: { type: "string" } } },
      run: async ({ review_id, text }) => {
        const id = review_id ?? pendingDrafts(workspaceId)[0]?.review_id;
        if (!id) return "No review reply is waiting.";
        const body = await publishReply(workspaceId, id, text);
        return `Published on Google: "${body}"`;
      },
    }),
    tool({
      name: "skip_review_reply",
      description: "The owner doesn't want to answer this review: drop the drafted reply.",
      schema: z.object({ review_id: z.string().optional() }),
      inputSchema: { type: "object", properties: { review_id: { type: "string" } } },
      run: async ({ review_id }) => {
        const id = review_id ?? pendingDrafts(workspaceId)[0]?.review_id;
        if (!id) return "No review reply is waiting.";
        skipReply(workspaceId, id);
        return "Dropped.";
      },
    }),
  ];
}

function invoiceTools(workspaceId: string): ToolImpl[] {
  if (!invoicingConnected(workspaceId) || !hasAddon(workspaceId, "invoices")) return [];
  return [
    tool({
      name: "issue_receipt",
      description:
        "Issue a real tax document (receipt / invoice-receipt / invoice) in the business's accounting system and e-mail it to the customer. " +
        "ONLY when the owner clearly asked for it in this conversation, with the customer's name, what was paid for, the amount the customer paid (VAT included) and how they paid. " +
        "If any of these is missing, ask the owner first. A document can't be deleted afterwards, so repeat the details back in your answer.",
      schema: IssueInput,
      inputSchema: {
        type: "object",
        properties: {
          kind: { type: "string", enum: [...DOC_KINDS], description: "invrec = tax invoice-receipt, receipt = receipt, invoice = tax invoice (not paid yet). Omit for the business's default." },
          client: { type: "object", properties: { name: { type: "string" }, email: { type: "string" }, phone: { type: "string" } }, required: ["name"] },
          items: { type: "array", items: { type: "object", properties: { description: { type: "string" }, quantity: { type: "number" }, price: { type: "number", description: "price per unit in ILS, VAT included" } }, required: ["description", "price"] } },
          payment: { type: "string", enum: [...PAY_METHODS] },
          remarks: { type: "string" },
          already_checked: { type: "boolean", description: "Only after an earlier try had no clear answer: true once the OWNER said they checked their system and this document is not there." },
        },
        required: ["client", "items", "payment"],
      },
      run: async (input) => {
        const d = (await issueDocument(workspaceId, input)) as Awaited<ReturnType<typeof issueDocument>> & { unconfirmed?: boolean };
        // 7B F21: only what the system confirmed. No number: said plainly; e-mail: asked, not confirmed.
        if (d.unconfirmed)
          return `The accounting system accepted the request but returned no document number, so it is not confirmed. It most likely exists: tell the owner to check it in their system, and do NOT issue it again.`;
        const mail = input.client.email ? ` The system was asked to e-mail it to ${input.client.email} (delivery is not confirmed).` : " No e-mail given, so it was not sent.";
        return `Issued ${d.kind} #${d.number} for ${d.client}, ₪${d.total} (${d.payment}).${mail}${d.url ? ` Link: ${d.url}` : ""}`;
      },
    }),
  ];
}
