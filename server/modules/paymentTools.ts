/**
 * 7D.13-C: the agents' tools for the business's money (payments.ts). Who gets what:
 *  - reading (balances, open balances, a period summary): any team agent that reads the business's data;
 *  - a request, a customer's claim and a payment link: agents that write records (nothing is charged or
 *    sent by creating them);
 *  - a reminder: agents that prepare messages; it goes through the outbox and the owner's approval rule;
 *  - recording money (a payment the owner received, a refund, a credit, a write-off, a cancellation, a
 *    dispute, dismissing a claim): ONLY in the owner's own conversation. Never staff, never an API key,
 *    never a customer conversation, never a routine. A customer saying "I paid" is a claim, not a payment.
 */
import { z } from "zod";
import type { ToolImpl } from "../llm";
import * as P from "./payments";
import * as C from "./payConnections";
import { db, logActivity } from "../db";
import { normalizePhone } from "../../shared/phone";
import { workspaceLocale } from "../locale";
import { OUTSIDE_MARK } from "./tools";
import { currentActor, isOwnerNow } from "../authority";
import { TRUSTED_EDIT } from "./apps";

function tool<S extends z.ZodType>(t: ToolImpl<S>): ToolImpl {
  return t as unknown as ToolImpl;
}

/** Tool names only the owner's own conversation may have (agents.ts drops them in routines too). */
export const OWNER_PAYMENT_TOOLS = new Set(["record_payment", "refund_payment", "credit_payment", "write_off_payment", "cancel_payment_request", "set_payment_dispute", "dismiss_payment_claim"]);

const money = (ws: string, minor: number, c: string) => P.fmtMoney(ws, minor, c);

/** One request, as the agent reads it: exact state, figures, what is waiting and what is not allowed. */
export function describeRequest(ws: string, id: string) {
  const v = P.view(ws, id);
  const m = (n: number) => money(ws, n, v.currency);
  const lines = [
    `${v.id} · ${v.customer_name}${v.customer_contact ? ` (${v.customer_contact})` : ""}${v.description ? ` · ${v.description}` : ""}${v.link_kind ? ` · linked to ${v.link_kind} ${v.link_id}` : ""}`,
    `status: ${v.status}${v.due_at ? ` · due ${P.localDate(ws, v.due_at)}${P.isOverdue(ws, v.due_at) && v.balance > 0 ? " (overdue)" : ""}` : ""}`,
    `amount ${m(v.amount_minor)} · paid ${m(v.paid)} · refunded ${m(v.refunded)} · credited ${m(v.credited)} · written off ${m(v.written_off)} · BALANCE ${m(Math.max(v.balance, 0))}${v.balance < 0 ? ` (overpaid by ${m(-v.balance)}: tell the owner)` : ""}`,
    v.claim ? `the customer SAYS they paid ("${v.claim}"): NOT verified, not counted; the owner checks it` : "",
    evidenceLine(ws, id),
    v.checkout_state !== "none"
      ? `payment link: ${v.checkout_state}${v.checkout_url ? (P.liveCheckoutUrl(ws, v) ? ` ${v.checkout_url}` : " (no longer valid: the business's provider is not connected; never send it)") : ""}${v.checkout_error ? ` (${v.checkout_error})` : ""}`
      : "",
    v.reminders.length ? `reminders: ${v.reminders.map((r) => `#${r.outbox_id} ${r.status}`).join(", ")}` : "",
  ];
  return lines.filter(Boolean).join("\n");
}

const STATE_WORDS: Record<P.Evidence["state"], string> = {
  open_debt: "OPEN DEBT (nothing paid)",
  partially_paid: "PARTIALLY PAID (the rest is still owed)",
  paid: "PAID",
  overpaid: "OVERPAID (tell the owner)",
  disputed: "DISPUTED (no reminders, no chasing)",
  cancelled: "CANCELLED",
  closed: "CLOSED (credited / written off)",
};
/** 7D.17-N10: the payment states kept apart: provider-verified, owner-confirmed by hand, a customer's unverified claim. */
export function evidenceLine(ws: string, id: string) {
  const e = P.evidenceOf(ws, id);
  const r = P.getRequest(ws, id)!;
  const m = (n: number) => money(ws, n, r.currency);
  return `evidence: verified by the payment provider ${m(e.provider_verified)} · confirmed by the owner by hand ${m(e.owner_confirmed)}${e.customer_claim ? " · customer's claim: UNVERIFIED (never counts as paid)" : ""} → ${STATE_WORDS[e.state]}`;
}

/**
 * 7D.13-S: does this request carry words written outside the business? The customer's claim (C2), a request
 * written through an API key (REST/MCP, or an agent turn an API key started), or one linked to an app record
 * that came from outside or was edited from outside since (records.created_by / updated_by). Reading it marks
 * the turn, so its words can't steer recording money or a send in the same request.
 */
export function requestHasOutsideWords(ws: string, id: string): boolean {
  const r = P.getRequest(ws, id);
  if (!r) return false;
  if (r.claim) return true;
  if (r.created_by === "API" || r.created_by.endsWith(API_MARK)) return true;
  if (r.link_kind === "record" && r.link_id) {
    const rec = db().prepare("SELECT created_by, updated_by FROM records WHERE id = ? AND workspace_id = ?").get(r.link_id, ws) as { created_by: string; updated_by: string } | undefined;
    if (rec && (rec.created_by !== "user" || !TRUSTED_EDIT.has(rec.updated_by))) return true;
  }
  return false;
}
const API_MARK = " (via API key)";

/**
 * 7D.17-N1: outside words that belong to known payment requests only (a customer's claim, a request written
 * through an API key or linked to an outside record). The result is still marked as outside text (it starts
 * with OUTSIDE_MARK, so any reader that does not know this form treats the whole turn as outside), followed
 * by the ids it concerns. The guard (agents.ts) then keeps those requests, and every request of the same
 * customer, out of reach, while the other customers' reminders and links still go (see afterOutside).
 * Before 7D.17 one claim in list_open_balances blocked every reminder of a weekly routine (7D.16 pilot §2).
 */
const REQ_TAG = "requests:";
const END = "\u2063";
export const outsideOnRequests = (ids: string[]) => (ids.length ? `${OUTSIDE_MARK}${REQ_TAG}${[...new Set(ids)].join(",")}${END}` : "");
/** null: not outside. requests undefined: outside text with no known scope (the whole turn). */
export function readOutsideMark(out: string): { text: string; requests?: string[] } | null {
  if (!out.startsWith(OUTSIDE_MARK)) return null;
  const rest = out.slice(OUTSIDE_MARK.length);
  const end = rest.startsWith(REQ_TAG) ? rest.indexOf(END) : -1;
  if (end < 0) return { text: rest };
  const ids = rest.slice(REQ_TAG.length, end).split(",").filter(Boolean);
  return ids.length ? { text: rest.slice(end + 1), requests: ids } : { text: rest };
}

/** Who a request is for, as keys: its contact (phone or e-mail) and its name. One customer, one set. */
function customerKeys(ws: string, r: { customer_name: string; customer_contact: string }) {
  const c = r.customer_contact.trim();
  return [`name:${r.customer_name.trim().toLowerCase()}`, ...(c ? [`to:${c.includes("@") ? c.toLowerCase() : normalizePhone(c, workspaceLocale(ws))}`] : [])];
}

/**
 * "" when an action on request_id may go on although the outside words of `outside` (request ids) were read
 * in this turn; otherwise why not. Refused: one of those requests, or any request of the same customer.
 */
export function outsideRequestRefusal(ws: string, requestId: string, outside: string[]): string {
  const NOT = "Not done: text written by people outside the business was read in this request";
  const r = P.getRequest(ws, requestId);
  if (!r) return `${NOT}, and request ${requestId} was not found. Act only on requests you read from the ledger.`;
  if (outside.includes(r.id))
    return `${NOT} on this very request (the customer's own words, or text written from outside). It waits for the owner: they check it (record the payment, or dismiss the claim) in their own conversation. Tell the owner; the other customers' requests are not affected.`;
  const mine = new Set(customerKeys(ws, r));
  const same = outside.map((id) => P.getRequest(ws, id)).find((o) => o && customerKeys(ws, o).some((k) => mine.has(k)));
  if (same) return `${NOT} on another request of this same customer (${same.id}): nothing is done for this customer in this request. It waits for the owner's check; tell the owner. The other customers' requests are not affected.`;
  return "";
}

/**
 * 7D.17-N1: the acting payment tools that may still run, for OTHER customers' requests, after outside words on
 * some requests were read in the turn (agents.ts guardAfterOutsideText looks them up). Anything not here waits.
 */
export const afterOutside = new WeakMap<ToolImpl, (input: unknown, outside: string[], run: ToolImpl["run"]) => Promise<string>>();

function fail(e: unknown): string {
  if (e instanceof P.PaymentError) return `Not done: ${e.message}`;
  throw e;
}

export function paymentTools(
  ws: string,
  can: { read: boolean; write: boolean; message: boolean; owner: boolean },
  who: { actor: string; agentId?: string | null }
): ToolImpl[] {
  const out: ToolImpl[] = [];
  const idSchema = { request_id: { type: "string", description: "the payment request id (bpr_...)" } };
  if (can.read) {
    out.push(
      tool({
        name: "get_payment_balance",
        description:
          "The exact state of a customer's payment request(s): amount, paid, refunded, credited, the current BALANCE, status, payment link and reminders. Give request_id, or a customer name / phone / e-mail. Use this before any reminder or answer about money: never quote an amount from memory or an old message.",
        schema: z.object({ request_id: z.string().max(80).optional(), customer: z.string().max(120).optional() }),
        inputSchema: { type: "object", properties: { ...idSchema, customer: { type: "string" } } },
        run: async ({ request_id, customer }) => {
          // A customer's own words ("I paid...") are outside text: marked, so the guard (agents.ts) keeps
          // them from steering an action in this request (7D.13-C2).
          // 7D.13-S: so are words written through an API key or from an outside record (requestHasOutsideWords).
          // 7D.17-N1: marked with the requests the words belong to, so only those (and their customer) wait.
          const quoted = (ids: string[]) => outsideOnRequests(ids.filter((x) => requestHasOutsideWords(ws, x)));
          if (request_id) {
            try {
              return quoted([request_id]) + C.capabilityLine(ws) + "\n" + describeRequest(ws, request_id);
            } catch (e) {
              return fail(e);
            }
          }
          if (!customer) return "Give request_id or customer.";
          const rows = P.listRequests(ws, { customer }).slice(0, 10);
          if (!rows.length) return `No payment request for "${customer}". (Payments noted only in an app table are not here.)\n${C.capabilityLine(ws)}`;
          return quoted(rows.map((r) => r.id)) + C.capabilityLine(ws) + "\n" + rows.map((r) => describeRequest(ws, r.id)).join("\n\n");
        },
      }),
      tool({
        name: "list_open_balances",
        description: "Every payment request with money still owed: customer, balance, status, due date, whether a claim or a reminder waits. Totals per currency.",
        schema: z.object({}),
        inputSchema: { type: "object", properties: {} },
        run: async () => {
          const rows = P.listRequests(ws, { open: true });
          if (!rows.length) return `No open balances in the payments ledger.\n${C.capabilityLine(ws)}`;
          const sum: Record<string, number> = {};
          for (const r of rows) sum[r.currency] = (sum[r.currency] ?? 0) + r.balance;
          return (
            outsideOnRequests(rows.filter((r) => requestHasOutsideWords(ws, r.id)).map((r) => r.id)) +
            C.capabilityLine(ws) +
            "\n" +
            rows
              .map((r) => `${r.id} · ${r.customer_name} · balance ${money(ws, r.balance, r.currency)} of ${money(ws, r.amount_minor, r.currency)} · ${r.status}${r.due_at ? ` · due ${P.localDate(ws, r.due_at)}` : ""}${r.claim ? " · customer says paid (unverified)" : ""}`)
              .join("\n") + `\nTotal owed: ${Object.entries(sum).map(([c, n]) => money(ws, n, c)).join(", ")}`
          );
        },
      }),
      tool({
        name: "payments_summary",
        description:
          "Money for a period, kept apart: collected (from the payment provider vs recorded by the owner), refunded, credited, written off, and what is still owed now; with the sources and what is missing from the numbers. Dates YYYY-MM-DD; default: this month.",
        schema: z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
        inputSchema: { type: "object", properties: { from: { type: "string" }, to: { type: "string", description: "exclusive" } } },
        run: async ({ from, to }) => {
          // 7D.13-R: dates and "this month" are the business's own calendar days, not UTC's.
          const month = P.monthRange(ws, Date.now());
          const f = from ? P.localDayStart(ws, from) : month.from;
          const t = to ? P.localDayStart(ws, to) : month.to;
          const s = P.periodSummary(ws, f, t);
          const cur = Object.entries(s.by_currency).map(
            ([c, b]) =>
              `${c}: collected ${money(ws, b.collected, c)} (provider ${money(ws, b.collected_provider, c)}, owner-recorded ${money(ws, b.collected_owner, c)}) · refunded ${money(ws, b.refunded, c)} · credited ${money(ws, b.credited, c)} · written off ${money(ws, b.written_off, c)} · STILL OWED now ${money(ws, b.outstanding, c)} in ${b.open_requests} request(s)${b.overdue ? `, ${money(ws, b.overdue, c)} overdue` : ""}`
          );
          return [C.capabilityLine(ws), `Period ${P.localDate(ws, f)} – ${P.localDate(ws, t)} (end exclusive)`, ...(cur.length ? cur : ["no money recorded"]), `Sources: ${s.sources.join("; ")}`, `Missing / not included: ${s.missing.length ? s.missing.join("; ") : "nothing known"}`].join("\n");
        },
      })
    );
  }
  if (can.write) {
    out.push(
      tool({
        name: "create_payment_request",
        description:
          "Open a payment request (what a customer owes the business): customer, amount, currency, what for, optionally the booking/quote/invoice/record it belongs to. Nothing is charged or sent: a reminder or link goes out only through the outbox, as the owner's approval rule says. The same request asked twice (same link, or same customer, amount and text today) is returned, not duplicated. Deposits: the request is the full price; the deposit is recorded as a payment by the owner.",
        schema: z.object({
          customer_name: z.string().min(1).max(120),
          customer_contact: z.string().max(200).optional(),
          amount: z.union([z.number(), z.string()]),
          currency: z.string().max(5).optional(),
          description: z.string().max(300).optional(),
          link_kind: z.enum(["booking", "quote", "invoice", "record"]).optional(),
          link_id: z.string().max(120).optional(),
          due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        }),
        inputSchema: {
          type: "object",
          properties: {
            customer_name: { type: "string" },
            customer_contact: { type: "string", description: "phone or e-mail, for reminders" },
            amount: { type: "number", description: "the full amount, in the currency's units (e.g. 500 or 499.90)" },
            currency: { type: "string", description: "ILS or EUR; default: the business's currency" },
            description: { type: "string" },
            link_kind: { type: "string", enum: ["booking", "quote", "invoice", "record"] },
            link_id: { type: "string" },
            due_date: { type: "string", description: "YYYY-MM-DD" },
          },
          required: ["customer_name", "amount"],
        },
        run: async (i) => {
          try {
            const due = i.due_date ? String(i.due_date).trim() : "";
            if (due && !(/^\d{4}-\d{2}-\d{2}$/.test(due) && new Date(due + "T00:00:00Z").toISOString().slice(0, 10) === due)) return `Not created: due_date "${due}" is not a calendar date (YYYY-MM-DD).`;
            const { request, created } = P.createRequest(ws, { ...i, link_kind: i.link_kind ?? "", due_at: due ? P.dueAtOf(ws, due) : 0, actor: who.actor + (currentActor()?.kind === "api_key" ? API_MARK : "") });
            return `${created ? "Payment request opened" : "This request already exists (not created again)"}:\n${describeRequest(ws, request.id)}\n${C.capabilityLine(ws)}`;
          } catch (e) {
            return fail(e);
          }
        },
      }),
      tool({
        name: "note_payment_claim",
        description:
          "The customer says they already paid (\"I paid yesterday\", \"ho già versato un acconto\"). Records what they said; the balance does NOT change and nothing is marked paid. Reminders stop until the owner checks it. Tell the customer the business will check, and tell the owner.",
        schema: z.object({ request_id: z.string().max(80), said: z.string().min(1).max(300) }),
        inputSchema: { type: "object", properties: { ...idSchema, said: { type: "string", description: "what the customer said, briefly, with the date they gave" } }, required: ["request_id", "said"] },
        run: async ({ request_id, said }) => {
          try {
            P.noteClaim(ws, request_id, said, who.actor);
            return `Noted as UNVERIFIED (the balance is unchanged; no reminder until the owner checks):\n${describeRequest(ws, request_id)}`;
          } catch (e) {
            return fail(e);
          }
        },
      }),
    );
    // 7D.17-N10: only when the business's OWN provider is connected, available and allowed to make links.
    const caps = C.capabilitiesOf(ws);
    if (caps.caps.includes("links")) {
      out.push(paymentLinkTool(ws, caps, who));
      // 7D.17-N1: a link (made by the business's own connected provider, never invented) for another customer's request.
      afterOutside.set(out[out.length - 1], async (input, outside, run) => outsideRequestRefusal(ws, (input as { request_id: string }).request_id, outside) || run(input));
    }
  }
  if (can.message) {
    out.push(
      tool({
        name: "send_payment_reminder",
        description:
          "Prepare a payment reminder for a request. The text and the amount are written by the system from the CURRENT balance (after deposits and partial payments); you may add a short polite note without amounts. Refused when nothing is owed, the request is cancelled or disputed, the customer said they paid and the owner has not checked, one already waits, or one went out this week. It goes through the outbox and the owner's approval rule. Use this, not send_message, for reminders about money.",
        schema: z.object({ request_id: z.string().max(80), channel: z.enum(["whatsapp", "email"]).optional(), to: z.string().max(200).optional(), note: z.string().max(300).optional() }),
        inputSchema: {
          type: "object",
          properties: { ...idSchema, channel: { type: "string", enum: ["whatsapp", "email"] }, to: { type: "string", description: "default: the contact on the request" }, note: { type: "string", description: "optional short note, no amounts" } },
          required: ["request_id"],
        },
        run: async (i) => remind(i),
      })
    );
    // 7D.17-N1: after outside words on SOME requests were read (agents.ts), a reminder still goes for another
    // customer's request, only in the system's own text (no note: new words wait for the owner), to the
    // contact on the request, and it waits for the owner's approval whatever their rule says.
    afterOutside.set(out[out.length - 1], async (input, outside) => {
      const i = input as { request_id: string; channel?: "whatsapp" | "email"; to?: string; note?: string };
      const no = outsideRequestRefusal(ws, i.request_id, outside);
      if (no) return no;
      const r = P.getRequest(ws, i.request_id)!;
      const key = (c: string) => (c.includes("@") ? c.trim().toLowerCase() : normalizePhone(c, workspaceLocale(ws)));
      if ((i.note ?? "").trim() || (i.to && key(i.to) !== key(r.customer_contact)))
        return "Not done: text written by people outside the business was read in this request, so a reminder now goes only in the system's own text to the contact on the request: call send_payment_reminder again without note and without to. Anything else waits for the owner's next message.";
      return remind({ request_id: i.request_id, channel: i.channel }, true);
    });
    async function remind({ request_id, channel, to, note }: { request_id: string; channel?: "whatsapp" | "email"; to?: string; note?: string }, hold = false) {
      try {
        const r = await P.prepareReminder(ws, request_id, { channel, to, note: note?.replace(/\d[\d.,]*\s*(₪|€|ils|eur|nis|שח|ש"ח|euro)/gi, "").trim(), agentId: who.agentId, actor: who.actor, hold });
        if (r.state === "blocked") return `No reminder: ${r.reason}.`;
        const v = P.getRequest(ws, request_id)!;
        const amount = money(ws, r.balance!, v.currency);
        return r.state === "sent"
          ? `Reminder for ${amount} sent (handed to the provider; delivery not confirmed).`
          : r.state === "failed"
            ? `Reminder for ${amount} NOT sent: ${r.reason}. It is in the outbox as failed (#${r.outbox_id}); tell the owner.`
            : `Reminder for the current balance ${amount} waits in the outbox (#${r.outbox_id}) for the owner's approval:\n${r.body}`;
      } catch (e) {
        return fail(e);
      }
    }
  }
  if (can.owner) {
    // 7D.13-S: built only for the owner's own conversation, and checked again when it runs (authority.ts):
    // the person behind the turn must still be the owner (not staff, an API key, a routine or a customer).
    const notOwner = () => {
      const actor = currentActor() ?? { kind: "owner" as const };
      return isOwnerNow(ws, actor) ? "" : "Not done: recording money (a payment, refund, credit, write-off, cancellation, dispute or dismissed claim) is the business owner's alone, and the person behind this request is not the owner now. Leave it for the owner and say so.";
    };
    const entry = (name: string, kind: "payment" | "refund" | "credit" | "write_off", description: string) =>
      tool({
        name,
        description,
        schema: z.object({ request_id: z.string().max(80), amount: z.union([z.number(), z.string()]), currency: z.string().max(5).optional(), method: z.string().max(40).optional(), note: z.string().max(300).optional() }),
        inputSchema: {
          type: "object",
          properties: { ...idSchema, amount: { type: "number" }, currency: { type: "string", description: "must be the request's currency" }, method: { type: "string", description: "cash, transfer, card, bit, cheque..." }, note: { type: "string" } },
          required: ["request_id", "amount"],
        },
        run: async ({ request_id, amount, currency, method, note }) => {
          if (notOwner()) return notOwner();
          try {
            const input = { amount, currency, method, note, actor: `${who.actor} (owner's instruction)` };
            const r = kind === "payment" ? P.recordOwnerPayment(ws, request_id, input) : kind === "refund" ? P.refund(ws, request_id, input) : kind === "credit" ? P.credit(ws, request_id, input) : P.writeOff(ws, request_id, input);
            void r;
            return `Recorded. Now:\n${describeRequest(ws, request_id)}`;
          } catch (e) {
            return fail(e);
          }
        },
      });
    out.push(
      entry("record_payment", "payment", "Record money the business RECEIVED for a request (cash, transfer, card at the counter...), ONLY when the owner says it in this conversation. Not when a customer says so (that is note_payment_claim). Same currency as the request; not more than the balance."),
      entry("refund_payment", "refund", "Record a refund the owner gave back for a request, ONLY on the owner's word in this conversation. Not more than was collected."),
      entry("credit_payment", "credit", "A credit (credit note / discount after the fact) that lowers what the customer owes, ONLY on the owner's word in this conversation."),
      entry("write_off_payment", "write_off", "Write off what is left of a request (the owner gives up on it), ONLY on the owner's word in this conversation."),
      tool({
        name: "cancel_payment_request",
        description: "Cancel a payment request (nothing collected on it), ONLY on the owner's word. Its waiting reminders are withdrawn.",
        schema: z.object({ request_id: z.string().max(80), reason: z.string().max(200).optional() }),
        inputSchema: { type: "object", properties: { ...idSchema, reason: { type: "string" } }, required: ["request_id"] },
        run: async ({ request_id, reason }) => {
          if (notOwner()) return notOwner();
          try {
            P.cancelRequest(ws, request_id, who.actor, reason ?? "");
            return `Cancelled.\n${describeRequest(ws, request_id)}`;
          } catch (e) {
            return fail(e);
          }
        },
      }),
      tool({
        name: "set_payment_dispute",
        description: "Mark a request as disputed by the customer (no reminders while disputed), or close the dispute, ONLY on the owner's word.",
        schema: z.object({ request_id: z.string().max(80), open: z.boolean(), note: z.string().max(200).optional() }),
        inputSchema: { type: "object", properties: { ...idSchema, open: { type: "boolean" }, note: { type: "string" } }, required: ["request_id", "open"] },
        run: async ({ request_id, open, note }) => {
          if (notOwner()) return notOwner();
          try {
            P.setDispute(ws, request_id, open, who.actor, note ?? "");
            return describeRequest(ws, request_id);
          } catch (e) {
            return fail(e);
          }
        },
      }),
      tool({
        name: "dismiss_payment_claim",
        description: "The owner checked and the payment the customer claimed did NOT arrive: the claim is dropped and reminders may resume. ONLY on the owner's word.",
        schema: z.object({ request_id: z.string().max(80), note: z.string().max(200).optional() }),
        inputSchema: { type: "object", properties: { ...idSchema, note: { type: "string" } }, required: ["request_id"] },
        run: async ({ request_id, note }) => {
          if (notOwner()) return notOwner();
          try {
            P.dismissClaim(ws, request_id, who.actor, note ?? "");
            return describeRequest(ws, request_id);
          } catch (e) {
            return fail(e);
          }
        },
      })
    );
  }
  return out;
}

function paymentLinkTool(ws: string, caps: C.Capabilities, who: { actor: string }): ToolImpl {
  return tool({
    name: "create_payment_link",
    description: `Create the online payment link for a request through the business's own ${caps.label} account (the money goes straight to the business, never through us). Once per request: asking again returns the same link; a retry never makes a second charge. The link asks for the current balance.${caps.caps.includes("deposits") ? " A deposit for an appointment: open a separate payment request for the deposit amount linked to the booking, then create its link." : " Deposits through the provider are not enabled: a deposit is recorded by the owner when it arrives."}`,
    schema: z.object({ request_id: z.string().max(80) }),
    inputSchema: { type: "object", properties: { request_id: { type: "string", description: "the payment request id (bpr_...)" } }, required: ["request_id"] },
    run: async ({ request_id }) => {
      try {
        const l = await P.ensurePaymentLink(ws, request_id, who.actor);
        return `${l.created ? "Payment link created" : "The request already has its payment link (not created again)"}: ${l.url}`;
      } catch (e) {
        if (e instanceof P.PaymentError) return fail(e);
        const v = P.getRequest(ws, request_id);
        return `Not confirmed: ${(e as Error).message}. Link state: ${v?.checkout_state}. A retry is safe (same key, no second charge); tell the owner if it keeps failing.`;
      }
    },
  });
}

/**
 * In a CUSTOMER conversation: the customer says they already paid. Their identity is known only on
 * WhatsApp (the number the message really came from). What they said is noted on their own open
 * requests for the owner to check; nothing is marked paid, no amount is confirmed, nothing about anyone
 * else is read or said.
 */
export function customerPaymentTool(ws: string, conversationId: string): ToolImpl {
  return tool({
    name: "customer_says_paid",
    description:
      "The customer says they already paid (\"I paid yesterday\", \"ho pagato ieri\"). Notes it for the business to check. It never marks anything paid: tell the customer thanks, the business will check and confirm. Never say it is paid, never quote a balance.",
    schema: z.object({ said: z.string().min(1).max(300) }),
    inputSchema: { type: "object", properties: { said: { type: "string", description: "what they said, briefly, with the date they gave" } }, required: ["said"] },
    run: async ({ said }) => {
      const conv = db().prepare("SELECT channel, external_id FROM conversations WHERE id = ? AND workspace_id = ?").get(conversationId, ws) as { channel: string; external_id: string } | undefined;
      const nothing = "Do NOT confirm any payment or amount. Tell them the business will check and get back to them, and hand the case to a person (handoff_to_human) with what they said.";
      if (!conv || conv.channel !== "whatsapp") return `Their identity can't be checked on this channel, so no payment was looked up. ${nothing}`;
      const loc = workspaceLocale(ws);
      const phone = normalizePhone(conv.external_id.replace(/^whatsapp:/, ""), loc);
      const theirs = P.listRequests(ws, { open: true }).filter((r) => r.customer_contact && !r.customer_contact.includes("@") && normalizePhone(r.customer_contact, loc) === phone);
      if (!theirs.length) return `No open payment request under this number. ${nothing}`;
      for (const r of theirs) P.noteClaim(ws, r.id, `${said} (WhatsApp)`, "customer");
      logActivity(ws, "payments", `customer says paid – ${theirs.map((r) => r.id).join(", ")} (to check)`);
      return "Noted for the business to check; nothing was marked paid and reminders wait until the owner checks. Tell the customer: thank you, the business will check and confirm. Do not say it is paid and do not quote an amount.";
    },
  });
}

const MONEY = /\d[\d.,]*\s*(₪|€|ש"ח|ש״ח|שח|שקל|nis|ils|eur\b|euro)|(₪|€)\s*\d/i;

/**
 * send_message guard: an amount of money written by the model to a customer who has a payment request
 * is refused; the reminder tool writes the amount from the ledger (the current balance) instead.
 * "" when the message may go on.
 */
export function moneyMessageCheck(ws: string, channel: string, to: string, body: string): string {
  if (!MONEY.test(body)) return "";
  const loc = workspaceLocale(ws);
  const key = (c: string) => (c.includes("@") ? c.trim().toLowerCase() : normalizePhone(c.replace(/^whatsapp:/, ""), loc));
  const who = key(to);
  if (!who) return "";
  const theirs = P.listRequests(ws).filter((r) => r.customer_contact && key(r.customer_contact) === who && (channel === "email") === r.customer_contact.includes("@"));
  if (!theirs.length) return "";
  const open = theirs.filter((r) => r.balance > 0 && !r.cancelled);
  return open.length
    ? `Not queued: this person has a payment request (${open.map((r) => r.id).join(", ")}). A message about what they owe goes with send_payment_reminder, which writes the amount from the current balance; don't write amounts yourself.`
    : `Not queued: this person's payment requests are settled or closed (${theirs.map((r) => `${r.id} ${r.status}`).join(", ")}). Don't ask them for money; check get_payment_balance and tell the owner if something looks wrong.`;
}

// A URL that is a way to pay: a pay/checkout path or host part, or a known payment service (not "growth", "display"...).
const PAY_URL = /([/.\-_](pay|payment|payments|pagamento|pagamenti|paga|checkout|paybox)([/.\-_?#=]|$))|paypal|satispay|stripe\.com|buy\.stripe|meshulam|cardcom|payplus|tranzila|sumup|revolut\.me|grow\.link|pay\.grow|bit\.ly\/pay/i;
const URLS = /https?:\/\/[^\s<>"')\]]+/gi;
// RC check P03: an IBAN is looked for as written (country code and check digits together, the rest optionally in groups),
// and only with a real IBAN country and that country's exact length. Before, every space was removed from the whole
// message first, so ordinary Italian ("Santo Stefano 26 dicembre siamo chiusi", "Via Roma 12 Bologna") read as an IBAN
// and the message was refused.
const IBAN_CANDIDATE = /\b([A-Z]{2})(\d{2})((?:[ \u00a0-]?[A-Z0-9]){11,30})/gi;
const IBAN_LENGTH: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28,
  EE: 20, EG: 29, ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26,
  IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19, MR: 27, MT: 31, MU: 30, NL: 18,
  NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, SA: 24, SC: 31, SE: 24, SI: 19, SK: 24, SM: 27, ST: 25, SV: 28, TL: 23, TN: 24,
  TR: 26, UA: 29, VA: 22, VG: 24, XK: 20,
};
export function ibansIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(IBAN_CANDIDATE)) {
    const cc = m[1].toUpperCase();
    const len = IBAN_LENGTH[cc];
    if (!len) continue;
    const compact = (cc + m[2] + m[3]).replace(/[ \u00a0-]/g, "").toUpperCase();
    if (compact.length >= len) out.push(compact.slice(0, len));
  }
  return out;
}
/** A link as people write it: no scheme, no "www.", no trailing slash or punctuation, host in lower case. */
const LINKS = /(?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:\/[^\s<>"')\]]*)?/gi;
const bareLink = (u: string) => {
  const t = u.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/[.,;:!?]+$/, "").replace(/\/+$/, "");
  const slash = t.indexOf("/");
  return slash < 0 ? t.toLowerCase() : t.slice(0, slash).toLowerCase() + t.slice(slash);
};

/**
 * 7D.17-N10, every role that writes to people (owner, 7D.17 §3): a message may name only payment details the
 * business really has: what the owner wrote in the business profile or the knowledge documents, and payment
 * links made by the business's own connected provider (still connected). A payment link or IBAN found nowhere
 * there is refused, so no agent (proposals, hospitality deposits, collections, follow-ups...) can invent one.
 * "" when the message may go on.
 */
export function paymentDetailsCheck(ws: string, body: string): string {
  const urls = (body.match(URLS) ?? []).map((u) => u.replace(/[.,;:!?]+$/, "")).filter((u) => PAY_URL.test(u));
  const ibans = ibansIn(body);
  if (!urls.length && !ibans.length) return "";
  const w = db().prepare("SELECT business_description, profile FROM workspaces WHERE id = ?").get(ws) as { business_description: string; profile: string } | undefined;
  const docs = (db().prepare("SELECT content FROM docs WHERE workspace_id = ?").all(ws) as { content: string }[]).map((d) => d.content);
  const live = (P.pdb().prepare("SELECT checkout_url, checkout_state, checkout_provider FROM biz_pay_requests WHERE workspace_id = ? AND checkout_url <> ''").all(ws) as Pick<P.RequestRow, "checkout_url" | "checkout_state" | "checkout_provider">[])
    .map((r) => P.liveCheckoutUrl(ws, r))
    .filter(Boolean);
  const known = [w?.business_description ?? "", w?.profile ?? "", ...docs, ...live].join("\n");
  const knownCompact = known.replace(/[ \u00a0-]/g, "").toUpperCase();
  const knownLinks = new Set((known.match(LINKS) ?? []).map(bareLink));
  const invented = [...urls.filter((u) => !known.includes(u) && !knownLinks.has(bareLink(u))), ...ibans.filter((i) => !knownCompact.includes(i))];
  if (!invented.length) return "";
  return `Not queued: it names payment details the business never set (${invented.join(", ")}). ${C.capabilityLine(ws)} Use only the payment methods in the business profile, or a link made with create_payment_link when it is available; otherwise say the business will send the payment details, and tell the owner.`;
}
