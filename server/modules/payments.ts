/**
 * 7D.13-C: the BUSINESS's money (what its customers owe it), never our own subscription.
 *
 * Our subscription billing lives in subscriptions / billing_checkouts / addon_subscriptions /
 * stripe_events (grow.ts, cardcom.ts, routes/billing.ts). Nothing here reads or writes those tables,
 * and nothing there reads or writes the biz_pay_* tables below; ids here are prefixed (bpr_, bpe_) so
 * one can never be taken for the other (payments.separation.test.ts).
 *
 * The model:
 *  - a payment REQUEST: one customer, one currency, an amount in integer minor units (agorot / cents),
 *    an optional link to a booking, quote, invoice or app record, created once per idempotency key;
 *  - a LEDGER of entries against it: payment, refund, credit (credit note), write-off. Entries are in the
 *    request's currency only (a mix is refused). A payment comes only from a verified provider event or
 *    from the owner; a customer saying "I paid" is a CLAIM that the owner checks, never a payment;
 *  - balance = amount − paid − credited − written off. A refund gives money back and closes that part of
 *    the request (it lowers what was collected, never re-opens a debt that would then be chased);
 *  - provider EVENTS (webhook-shaped, mock provider only): idempotent by provider event id, cross-business
 *    refused, out-of-order handled (a refund before its payment waits; a stale failure after a success is
 *    ignored; an older dispute event after a newer one is ignored);
 *  - REMINDERS tied to the request: the amount is the balance when it is written and is checked again
 *    when it goes out (channels.ts); a reminder is withdrawn when the balance is 0 or the request is
 *    cancelled, written off or disputed, and none is written while a customer's claim waits for the owner;
 *  - a payment LINK is created once per request (the provider gets the same idempotency key on a retry).
 */
import crypto from "node:crypto";
import { db, now, tx, logActivity, type DB } from "../db";
import { workspaceLocale } from "../locale";
import { recordAction } from "../actionResults";
import { localeInfo } from "../../shared/locale";
import { addDays, utcToZoned, zonedToUtc } from "../../shared/booking";
import * as C from "./payConnections";

export const CURRENCIES = ["ILS", "EUR", "USD"] as const;
export type Currency = (typeof CURRENCIES)[number];
export type EntryKind = "payment" | "refund" | "credit" | "write_off";
export type LinkKind = "" | "booking" | "quote" | "invoice" | "record";
export type Status =
  | "requested"
  | "sent"
  | "partially_paid"
  | "paid"
  | "overpaid"
  | "credited"
  | "refunded"
  | "written_off"
  | "cancelled"
  | "disputed"
  | "failed";

export class PaymentError extends Error {
  constructor(
    public code: "not_found" | "currency_mismatch" | "bad_amount" | "over_balance" | "over_refund" | "closed" | "not_owner" | "no_provider" | "in_progress",
    message: string
  ) {
    super(message);
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS biz_pay_requests (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  customer_contact TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  description TEXT NOT NULL DEFAULT '',
  link_kind TEXT NOT NULL DEFAULT '',
  link_id TEXT NOT NULL DEFAULT '',
  idem_key TEXT NOT NULL,
  status TEXT NOT NULL,
  cancelled INTEGER NOT NULL DEFAULT 0,
  disputed INTEGER NOT NULL DEFAULT 0,
  dispute_at INTEGER NOT NULL DEFAULT 0,
  claim TEXT NOT NULL DEFAULT '',
  claim_at INTEGER NOT NULL DEFAULT 0,
  due_at INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL DEFAULT 0,
  checkout_provider TEXT NOT NULL DEFAULT '',
  checkout_ref TEXT NOT NULL DEFAULT '',
  checkout_url TEXT NOT NULL DEFAULT '',
  checkout_state TEXT NOT NULL DEFAULT 'none',
  checkout_error TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (workspace_id, idem_key)
);
CREATE INDEX IF NOT EXISTS biz_pay_requests_ws ON biz_pay_requests(workspace_id, status);
CREATE TABLE IF NOT EXISTS biz_pay_entries (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL REFERENCES biz_pay_requests(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('payment','refund','credit','write_off')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('provider','owner')),
  provider TEXT NOT NULL DEFAULT '',
  provider_event_id TEXT NOT NULL DEFAULT '',
  provider_payment_id TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT '',
  idem_key TEXT NOT NULL DEFAULT '',
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS biz_pay_entries_event ON biz_pay_entries(workspace_id, provider, provider_event_id) WHERE provider_event_id <> '';
CREATE UNIQUE INDEX IF NOT EXISTS biz_pay_entries_idem ON biz_pay_entries(workspace_id, idem_key) WHERE idem_key <> '';
CREATE INDEX IF NOT EXISTS biz_pay_entries_req ON biz_pay_entries(request_id);
CREATE TABLE IF NOT EXISTS biz_pay_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL DEFAULT '',
  request_id TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL,
  payment_id TEXT NOT NULL DEFAULT '',
  occurred_at INTEGER NOT NULL,
  payload TEXT NOT NULL,
  state TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  received_at INTEGER NOT NULL,
  PRIMARY KEY (provider, event_id)
);
CREATE TABLE IF NOT EXISTS biz_pay_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  action TEXT NOT NULL,
  state TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS biz_pay_log_req ON biz_pay_log(request_id, id);
CREATE TABLE IF NOT EXISTS biz_pay_reminders (
  outbox_id INTEGER PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
`;

const ready = new WeakSet<DB>();
/** The shared connection, with the payments tables in place (created on first use, once per connection). */
export function pdb(): DB {
  const d = db();
  if (!ready.has(d)) {
    d.exec(SCHEMA);
    ready.add(d);
  }
  return d;
}

export type RequestRow = {
  id: string;
  workspace_id: string;
  customer_name: string;
  customer_contact: string;
  currency: Currency;
  amount_minor: number;
  description: string;
  link_kind: LinkKind;
  link_id: string;
  idem_key: string;
  status: Status;
  cancelled: number;
  disputed: number;
  dispute_at: number;
  claim: string;
  claim_at: number;
  due_at: number;
  sent_at: number;
  checkout_provider: string;
  checkout_ref: string;
  checkout_url: string;
  checkout_state: "none" | "creating" | "created" | "failed" | "unknown" | "withdrawn";
  checkout_error: string;
  created_by: string;
  created_at: number;
  updated_at: number;
};
export type EntryRow = {
  id: string;
  request_id: string;
  kind: EntryKind;
  amount_minor: number;
  currency: string;
  source: "provider" | "owner";
  provider: string;
  provider_event_id: string;
  provider_payment_id: string;
  method: string;
  note: string;
  actor: string;
  occurred_at: number;
  created_at: number;
};

// ---- money -----------------------------------------------------------------------------------

/** "250", "250.5", 250.5 -> 25050. More than two decimals, zero, negative or not a number: refused. */
export function toMinor(amount: number | string): number {
  const s = typeof amount === "number" ? String(amount) : amount.trim().replace(/,/g, ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new PaymentError("bad_amount", `"${amount}" is not an amount (a positive number with at most two decimals).`);
  const [int, dec = ""] = s.split(".");
  const minor = Number(int) * 100 + Number((dec + "00").slice(0, 2));
  if (!Number.isSafeInteger(minor) || minor <= 0) throw new PaymentError("bad_amount", `"${amount}" is not a positive amount.`);
  return minor;
}

export const defaultCurrency = (ws: string): Currency => (workspaceLocale(ws) === "it" ? "EUR" : "ILS");

export function asCurrency(c: string | undefined, ws: string): Currency {
  const v = (c ?? "").trim().toUpperCase().replace("₪", "ILS").replace("€", "EUR").replace("NIS", "ILS").replace("SHEKEL", "ILS");
  if (!v) return defaultCurrency(ws);
  if (!(CURRENCIES as readonly string[]).includes(v)) throw new PaymentError("currency_mismatch", `Unknown currency "${c}". Use one of ${CURRENCIES.join(", ")}.`);
  return v as Currency;
}

export function fmtMoney(ws: string, minor: number, currency: string) {
  const loc = workspaceLocale(ws) === "it" ? "it-IT" : "he-IL";
  return new Intl.NumberFormat(loc, { style: "currency", currency, minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(minor / 100);
}

// ---- state -----------------------------------------------------------------------------------

export type Totals = { paid: number; refunded: number; credited: number; written_off: number; net_collected: number; balance: number };

export function totals(requestId: string, amount: number): Totals {
  const rows = pdb().prepare("SELECT kind, COALESCE(SUM(amount_minor),0) AS s FROM biz_pay_entries WHERE request_id = ? GROUP BY kind").all(requestId) as { kind: EntryKind; s: number }[];
  const by = (k: EntryKind) => rows.find((r) => r.kind === k)?.s ?? 0;
  const paid = by("payment");
  const refunded = by("refund");
  const credited = by("credit");
  const written_off = by("write_off");
  return { paid, refunded, credited, written_off, net_collected: paid - refunded, balance: amount - paid - credited - written_off };
}

function deriveStatus(r: RequestRow, t: Totals): Status {
  if (r.cancelled) return "cancelled";
  if (r.disputed) return "disputed";
  if (t.balance < 0) return "overpaid";
  if (t.balance === 0) {
    if (t.paid > 0 && t.refunded >= t.paid) return "refunded";
    if (t.paid > 0) return "paid";
    if (t.written_off > 0 && t.credited === 0) return "written_off";
    return "credited";
  }
  if (t.paid - t.refunded > 0) return "partially_paid";
  if (r.checkout_state === "failed" && !r.sent_at) return "failed";
  return r.sent_at ? "sent" : "requested";
}

export function getRequest(ws: string, id: string): RequestRow | undefined {
  return pdb().prepare("SELECT * FROM biz_pay_requests WHERE id = ? AND workspace_id = ?").get(id, ws) as RequestRow | undefined;
}

function mustGet(ws: string, id: string): RequestRow {
  const r = getRequest(ws, id);
  if (!r) throw new PaymentError("not_found", `No payment request "${id}" in this business.`);
  return r;
}

export type RequestView = RequestRow & Totals & { reminders: { outbox_id: number; status: string; body: string; created_at: number }[] };

export function view(ws: string, id: string): RequestView {
  const r = mustGet(ws, id);
  const t = totals(r.id, r.amount_minor);
  const reminders = pdb()
    .prepare("SELECT o.id AS outbox_id, o.status, o.body, o.created_at FROM biz_pay_reminders m JOIN outbox o ON o.id = m.outbox_id WHERE m.request_id = ? AND m.workspace_id = ? ORDER BY o.id")
    .all(r.id, ws) as RequestView["reminders"];
  return { ...r, ...t, reminders };
}

function log(ws: string, requestId: string, action: string, state: string, detail: string, actor = "") {
  // 7D.13-R2: a history row only for a request of this business (tenant isolation of the history).
  pdb()
    .prepare("INSERT INTO biz_pay_log (workspace_id, request_id, action, state, detail, actor, at) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM biz_pay_requests WHERE id = ? AND workspace_id = ?)")
    .run(ws, requestId, action, state, detail.slice(0, 500), actor.slice(0, 120), now(), requestId, ws);
}

export function history(ws: string, requestId: string) {
  return pdb().prepare("SELECT action, state, detail, actor, at FROM biz_pay_log WHERE workspace_id = ? AND request_id = ? ORDER BY id").all(ws, requestId) as { action: string; state: string; detail: string; actor: string; at: number }[];
}

/** Recompute the stored status after any change, and bring the request's reminders in line with it. */
function settle(ws: string, id: string) {
  const r = mustGet(ws, id);
  const t = totals(id, r.amount_minor);
  const status = deriveStatus(r, t);
  if (status !== r.status) pdb().prepare("UPDATE biz_pay_requests SET status = ?, updated_at = ? WHERE id = ?").run(status, now(), id);
  refreshReminders(ws, id);
  return { ...r, status, ...t };
}

/**
 * 7D.17-N10: what the money on a request rests on, kept apart (owner, 7D.17 §4): paid as verified by the
 * business's provider, paid as the owner confirmed by hand, what the customer only SAYS (never counted),
 * and the resulting state: open debt, partially paid, paid, disputed, or closed.
 */
export type Evidence = {
  provider_verified: number;
  owner_confirmed: number;
  refunded: number;
  customer_claim: string;
  state: "open_debt" | "partially_paid" | "paid" | "disputed" | "cancelled" | "closed" | "overpaid";
};
export function evidenceOf(ws: string, id: string): Evidence {
  const r = mustGet(ws, id);
  const rows = pdb().prepare("SELECT source, COALESCE(SUM(amount_minor),0) AS s FROM biz_pay_entries WHERE request_id = ? AND workspace_id = ? AND kind = 'payment' GROUP BY source").all(id, ws) as { source: string; s: number }[];
  const by = (k: string) => rows.find((x) => x.source === k)?.s ?? 0;
  const t = totals(id, r.amount_minor);
  const state: Evidence["state"] = r.cancelled
    ? "cancelled"
    : r.disputed
      ? "disputed"
      : t.balance < 0
        ? "overpaid"
        : t.balance === 0
          ? t.paid > 0 ? "paid" : "closed"
          : t.paid - t.refunded > 0
            ? "partially_paid"
            : "open_debt";
  return { provider_verified: by("provider"), owner_confirmed: by("owner"), refunded: t.refunded, customer_claim: r.claim, state };
}

// ---- requests --------------------------------------------------------------------------------

export type NewRequest = {
  customer_name: string;
  customer_contact?: string;
  amount: number | string;
  currency?: string;
  description?: string;
  link_kind?: LinkKind;
  link_id?: string;
  due_at?: number;
  idem_key?: string;
  actor?: string;
};

/**
 * One request per idempotency key: the given key, or the linked booking/quote/invoice/record, or the same
 * customer, amount, currency and description on the same day. Asking again returns the first one.
 */
export function createRequest(ws: string, input: NewRequest): { request: RequestRow; created: boolean } {
  const amount = toMinor(input.amount);
  const currency = asCurrency(input.currency, ws);
  const name = input.customer_name.trim().slice(0, 120);
  if (!name) throw new PaymentError("bad_amount", "The customer's name is missing.");
  const link_kind = input.link_kind ?? "";
  const link_id = (input.link_id ?? "").trim().slice(0, 120);
  // 7D.13-R2: "the same day" is the business's local day, not UTC's.
  const day = localDate(ws, now());
  const key =
    input.idem_key?.trim() ||
    (link_kind && link_id ? `link:${link_kind}:${link_id}` : `auto:${crypto.createHash("sha256").update([name.toLowerCase(), amount, currency, (input.description ?? "").trim().toLowerCase(), day].join("|")).digest("hex").slice(0, 32)}`);
  return tx(
    pdb(),
    () => {
      const old = pdb().prepare("SELECT * FROM biz_pay_requests WHERE workspace_id = ? AND idem_key = ?").get(ws, key) as RequestRow | undefined;
      if (old) {
        if (old.currency !== currency || old.amount_minor !== amount)
          throw new PaymentError("closed", `A payment request for this ${link_kind || "key"} already exists (${old.id}: ${fmtMoney(ws, old.amount_minor, old.currency)}, ${old.status}). It was not changed; cancel it first to ask for a different amount.`);
        return { request: old, created: false };
      }
      const id = `bpr_${crypto.randomUUID()}`;
      const t = now();
      pdb()
        .prepare(
          "INSERT INTO biz_pay_requests (id, workspace_id, customer_name, customer_contact, currency, amount_minor, description, link_kind, link_id, idem_key, status, due_at, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'requested',?,?,?,?)"
        )
        .run(id, ws, name, (input.customer_contact ?? "").trim().slice(0, 200), currency, amount, (input.description ?? "").trim().slice(0, 300), link_kind, link_id, key, input.due_at ?? 0, input.actor ?? "", t, t);
      log(ws, id, "requested", "requested", `${fmtMoney(ws, amount, currency)} ${name}`, input.actor);
      logActivity(ws, "payments", `payment request ${fmtMoney(ws, amount, currency)} (${id})`);
      return { request: getRequest(ws, id)!, created: true };
    },
    "IMMEDIATE"
  );
}

export function listRequests(ws: string, opts: { open?: boolean; customer?: string } = {}) {
  const rows = pdb().prepare("SELECT * FROM biz_pay_requests WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 500").all(ws) as RequestRow[];
  const q = opts.customer?.trim().toLowerCase();
  return rows
    .filter((r) => !q || r.customer_name.toLowerCase().includes(q) || r.customer_contact.toLowerCase().includes(q))
    .map((r) => ({ ...r, ...totals(r.id, r.amount_minor) }))
    .filter((r) => !opts.open || (r.balance > 0 && !r.cancelled));
}

// ---- ledger ----------------------------------------------------------------------------------

type EntryInput = { amount: number | string; currency?: string; method?: string; note?: string; actor?: string; idem_key?: string; occurred_at?: number };

function sameCurrency(r: RequestRow, c: string | undefined) {
  if (c === undefined || c === "") return;
  const v = c.trim().toUpperCase().replace("₪", "ILS").replace("€", "EUR").replace("NIS", "ILS");
  if (v !== r.currency) throw new PaymentError("currency_mismatch", `This request is in ${r.currency}; an amount in ${c} was refused. One request, one currency: record it in ${r.currency} or make a separate request.`);
}

function insertEntry(ws: string, r: RequestRow, kind: EntryKind, minor: number, e: { source: "provider" | "owner"; provider?: string; event_id?: string; payment_id?: string; method?: string; note?: string; actor?: string; idem_key?: string; occurred_at?: number }) {
  const id = `bpe_${crypto.randomUUID()}`;
  pdb()
    .prepare(
      "INSERT INTO biz_pay_entries (id, workspace_id, request_id, kind, amount_minor, currency, source, provider, provider_event_id, provider_payment_id, method, note, actor, idem_key, occurred_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)"
    )
    .run(id, ws, r.id, kind, minor, r.currency, e.source, e.provider ?? "", e.event_id ?? "", e.payment_id ?? "", (e.method ?? "").slice(0, 40), (e.note ?? "").slice(0, 300), (e.actor ?? "").slice(0, 120), e.idem_key ?? "", e.occurred_at ?? now(), now());
  return id;
}

/** The owner's own record of money received (cash, transfer, cheque...). Never a customer's word. */
export function recordOwnerPayment(ws: string, id: string, input: EntryInput & { allow_over?: boolean }) {
  return ownerEntry(ws, id, "payment", input);
}
export function refund(ws: string, id: string, input: EntryInput) {
  return ownerEntry(ws, id, "refund", input);
}
export function credit(ws: string, id: string, input: EntryInput) {
  return ownerEntry(ws, id, "credit", input);
}
export function writeOff(ws: string, id: string, input: EntryInput) {
  return ownerEntry(ws, id, "write_off", input);
}

function ownerEntry(ws: string, id: string, kind: EntryKind, input: EntryInput & { allow_over?: boolean }) {
  return tx(
    pdb(),
    () => {
      const r = mustGet(ws, id);
      sameCurrency(r, input.currency);
      const minor = toMinor(input.amount);
      if (input.idem_key) {
        const dup = pdb().prepare("SELECT id FROM biz_pay_entries WHERE workspace_id = ? AND idem_key = ?").get(ws, input.idem_key) as { id: string } | undefined;
        if (dup) return { duplicate: true as const, ...settle(ws, id) };
      }
      const t = totals(r.id, r.amount_minor);
      if (r.cancelled && kind !== "refund") throw new PaymentError("closed", `Request ${id} is cancelled.`);
      if (kind === "payment" && minor > Math.max(t.balance, 0) && !input.allow_over)
        throw new PaymentError("over_balance", `The balance is ${fmtMoney(ws, Math.max(t.balance, 0), r.currency)}; ${fmtMoney(ws, minor, r.currency)} is more than that. Check the amount with the owner (nothing was recorded).`);
      if ((kind === "credit" || kind === "write_off") && minor > Math.max(t.balance, 0))
        throw new PaymentError("over_balance", `The balance is ${fmtMoney(ws, Math.max(t.balance, 0), r.currency)}; a ${kind.replace("_", "-")} of ${fmtMoney(ws, minor, r.currency)} is more than that (nothing was recorded).`);
      if (kind === "refund" && minor > t.paid - t.refunded)
        throw new PaymentError("over_refund", `Only ${fmtMoney(ws, t.paid - t.refunded, r.currency)} was collected on this request and not refunded yet; a refund of ${fmtMoney(ws, minor, r.currency)} was refused.`);
      insertEntry(ws, r, kind, minor, { source: "owner", method: input.method, note: input.note, actor: input.actor, idem_key: input.idem_key, occurred_at: input.occurred_at });
      if (kind === "payment" && r.claim) pdb().prepare("UPDATE biz_pay_requests SET claim = '', claim_at = 0 WHERE id = ?").run(id);
      log(ws, id, kind, "recorded", `${fmtMoney(ws, minor, r.currency)}${input.method ? ` (${input.method})` : ""}${input.note ? ` – ${input.note}` : ""}`, input.actor);
      return { duplicate: false as const, ...settle(ws, id) };
    },
    "IMMEDIATE"
  );
}

export function cancelRequest(ws: string, id: string, actor = "", reason = "") {
  return tx(pdb(), () => {
    const r = mustGet(ws, id);
    const t = totals(id, r.amount_minor);
    if (t.paid - t.refunded > 0) throw new PaymentError("closed", `${fmtMoney(ws, t.paid - t.refunded, r.currency)} was already collected on ${id}: refund it first, or credit the rest instead of cancelling.`);
    pdb().prepare("UPDATE biz_pay_requests SET cancelled = 1, updated_at = ? WHERE id = ?").run(now(), id);
    log(ws, id, "cancel", "cancelled", reason, actor);
    return settle(ws, id);
  });
}

export function setDispute(ws: string, id: string, open: boolean, actor = "", note = "") {
  // 7D.13-R2: the request must be this business's before anything is written (no stray history row).
  return tx(pdb(), () => {
    mustGet(ws, id);
    pdb().prepare("UPDATE biz_pay_requests SET disputed = ?, dispute_at = ?, updated_at = ? WHERE id = ? AND workspace_id = ?").run(open ? 1 : 0, now(), now(), id, ws);
    log(ws, id, open ? "dispute" : "dispute_closed", open ? "disputed" : "resolved", note, actor);
    return settle(ws, id);
  });
}

/**
 * The customer says they paid ("I paid yesterday", "ho già versato un acconto"). Kept as what they said,
 * with when: the balance does not change and nothing is marked paid. Until the owner checks it (records
 * the payment, or dismisses the claim) no reminder is written for this request.
 */
export function noteClaim(ws: string, id: string, said: string, actor = "") {
  const r = mustGet(ws, id);
  pdb().prepare("UPDATE biz_pay_requests SET claim = ?, claim_at = ?, updated_at = ? WHERE id = ?").run(said.trim().slice(0, 300) || "says they paid", now(), now(), r.id);
  log(ws, id, "customer_claim", "unverified", said, actor);
  return settle(ws, id);
}
export function dismissClaim(ws: string, id: string, actor = "", note = "") {
  mustGet(ws, id);
  pdb().prepare("UPDATE biz_pay_requests SET claim = '', claim_at = 0, updated_at = ? WHERE id = ? AND workspace_id = ?").run(now(), id, ws);
  log(ws, id, "claim_dismissed", "not received", note, actor);
  return settle(ws, id);
}

// ---- provider (the business's OWN connected provider; payConnections.ts) -----------------------

export type ProviderLink = C.ProviderLink;
/** 7D.17-N10: kept as the adapter shape (payConnections.PayAdapter); there is no process-wide provider any more. */
export type BizPayProvider = C.PayAdapter;

/**
 * A provider that only lives in this process: it remembers links by idempotency key, like a real one,
 * and can be told to fail before or after it creates the link, or to be unavailable. No network, no keys, no money.
 */
export class MockPayProvider implements C.PayAdapter {
  name = "mock";
  label = "Mock provider";
  caps: readonly C.PayCap[] = C.PAY_CAPS;
  links = new Map<string, ProviderLink & { amountMinor: number; currency: string; account: string }>();
  calls = 0;
  down = false;
  failNext: "" | "before" | "after" = "";
  constructor(caps?: readonly C.PayCap[], name = "mock") {
    if (caps) this.caps = caps;
    this.name = name;
  }
  available() {
    return !this.down;
  }
  async createLink(i: { idempotencyKey: string; account: string; requestId: string; amountMinor: number; currency: string }) {
    this.calls++;
    const mode = this.failNext;
    this.failNext = "";
    if (mode === "before") throw new Error("mock provider: unavailable (nothing created)");
    let link = this.links.get(i.idempotencyKey);
    if (!link) {
      const ref = `mock_link_${this.links.size + 1}`;
      link = { ref, url: `https://pay.mock.invalid/${ref}`, amountMinor: i.amountMinor, currency: i.currency, account: i.account };
      this.links.set(i.idempotencyKey, link);
    }
    if (mode === "after") throw new Error("mock provider: timeout after the request was sent");
    return { ref: link.ref, url: link.url };
  }
}

let registered: C.PayAdapter | null = null;
/**
 * 7D.17-N10: the mock ADAPTER, when registered (tests, or BIZ_PAY_PROVIDER=mock outside production).
 * Registering an adapter connects no business: each business connects its own account (payConnections).
 */
export function bizPayProvider(): C.PayAdapter | null {
  if (registered) return registered;
  if (process.env.BIZ_PAY_PROVIDER === "mock" && process.env.NODE_ENV !== "production") setBizPayProvider(new MockPayProvider());
  return registered;
}
export const setBizPayProvider = (p: C.PayAdapter | null) => {
  if (registered) C.unregisterPayAdapter(registered.name);
  registered = p;
  if (p) C.registerPayAdapter(p);
  return p;
};

/**
 * The payment link of a request, created once, through the business's OWN connected provider account (the
 * money goes to the business; never through ours). A second call returns the same link; a retry after a
 * failure sends the provider the same idempotency key, so the customer can never get two charges.
 * 7D.17-N10: the link asks for what is still owed (the balance), not the full amount after a deposit.
 */
export async function ensurePaymentLink(ws: string, id: string, actor = "") {
  bizPayProvider();
  const r = mustGet(ws, id);
  const target = C.linkTarget(ws);
  if (r.checkout_state === "created" && liveCheckoutUrl(ws, r)) return { url: r.checkout_url, created: false };
  if ("block" in target) throw new PaymentError("no_provider", target.block);
  if (r.checkout_state === "created") throw new PaymentError("no_provider", `This request's link was made through ${r.checkout_provider}, which is no longer the business's connected provider: no link is offered.`);
  const p = target.adapter;
  if (r.cancelled || r.disputed) throw new PaymentError("closed", `Request ${id} is ${r.cancelled ? "cancelled" : "disputed"}: no payment link.`);
  const balance = totals(id, r.amount_minor).balance;
  if (balance <= 0) throw new PaymentError("closed", `Request ${id} has nothing left to pay.`);
  // Claimed before the provider call: two calls at once make one link.
  if (pdb().prepare("UPDATE biz_pay_requests SET checkout_state = 'creating', updated_at = ? WHERE id = ? AND (checkout_state IN ('none','failed','unknown') OR (checkout_state = 'creating' AND updated_at < ?))").run(now(), id, now() - 5 * 60e3).changes !== 1)
    throw new PaymentError("in_progress", "A payment link for this request is being created right now.");
  try {
    const link = await p.createLink!({ idempotencyKey: `bpr-link:${id}`, account: target.account, requestId: id, amountMinor: balance, currency: r.currency, description: r.description });
    pdb().prepare("UPDATE biz_pay_requests SET checkout_state = 'created', checkout_provider = ?, checkout_ref = ?, checkout_url = ?, checkout_error = '', updated_at = ? WHERE id = ?").run(p.name, link.ref, link.url, now(), id);
    log(ws, id, "link", "created", link.url, actor);
    settle(ws, id);
    return { url: link.url, created: true };
  } catch (e) {
    const msg = (e as Error).message.slice(0, 200);
    C.noteConnectionError(ws, msg);
    // A timeout may have created it at the provider: "unknown", and the retry uses the same key.
    const state = /timeout|after/i.test(msg) ? "unknown" : "failed";
    pdb().prepare("UPDATE biz_pay_requests SET checkout_state = ?, checkout_error = ?, updated_at = ? WHERE id = ?").run(state, msg, now(), id);
    log(ws, id, "link", state, msg, actor);
    recordAction({ workspaceId: ws, kind: "payment.link", status: state === "unknown" ? "UNKNOWN" : "FAILED", failure: state === "unknown" ? "unknown_outcome" : "temporary", reason: msg, recovery: "try again: the provider gets the same key, so no second link or charge is made", needsHuman: true });
    settle(ws, id);
    throw e;
  }
}

/** 7D.17-N10: a request's link is offered to the customer only while its provider is still the business's connected, available one. */
export function liveCheckoutUrl(ws: string, r: Pick<RequestRow, "checkout_url" | "checkout_state" | "checkout_provider">): string {
  if (!r.checkout_url || r.checkout_state !== "created") return "";
  const c = C.capabilitiesOf(ws);
  return c.state === "active" && c.provider === r.checkout_provider && c.caps.includes("links") ? r.checkout_url : "";
}

export type ProviderEvent = {
  id: string;
  type: "payment.succeeded" | "payment.failed" | "refund.succeeded" | "dispute.opened" | "dispute.closed";
  account: string;
  created: number;
  data: { request_id: string; payment_id: string; amount_minor?: number; currency?: string; reason?: string };
};

const SECRET = () => process.env.BIZ_PAY_MOCK_SECRET ?? "";
export function signMock(raw: string, secret = SECRET()) {
  return crypto.createHmac("sha256", secret).update(raw).digest("hex");
}
export function verifyMock(raw: string, sig: string | undefined) {
  const secret = SECRET();
  if (!secret || !sig) return false;
  const want = Buffer.from(signMock(raw, secret));
  const got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

export type IngestResult = { state: "applied" | "duplicate" | "parked" | "ignored" | "rejected"; reason?: string };

/**
 * A VERIFIED provider event (the route checked the signature). Idempotent by (provider, event id): the
 * same event again changes nothing. An event for another business's request is refused.
 */
export function ingestEvent(providerName: string, ev: ProviderEvent): IngestResult {
  const d = pdb();
  return tx(
    d,
    () => {
      if (!ev?.id || !ev.type || !ev.data?.request_id) return { state: "rejected" as const, reason: "malformed event" };
      const seen = d.prepare("SELECT state FROM biz_pay_events WHERE provider = ? AND event_id = ?").get(providerName, ev.id) as { state: string } | undefined;
      if (seen) return { state: "duplicate" as const, reason: `event already ${seen.state}` };
      const r = d.prepare("SELECT * FROM biz_pay_requests WHERE id = ?").get(ev.data.request_id) as RequestRow | undefined;
      const store = (state: IngestResult["state"], reason = "") => {
        d.prepare("INSERT INTO biz_pay_events (provider, event_id, workspace_id, request_id, type, payment_id, occurred_at, payload, state, reason, received_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(
          providerName,
          ev.id,
          r?.workspace_id ?? "",
          ev.data.request_id,
          ev.type,
          ev.data.payment_id ?? "",
          Number(ev.created) || now(),
          JSON.stringify(ev).slice(0, 4000),
          state,
          reason,
          now()
        );
        return { state, reason };
      };
      if (!r) return store("rejected", "no such payment request");
      if (r.workspace_id !== ev.account) return store("rejected", "the event's account is not the request's business");
      return applyEvent(providerName, r, ev, store);
    },
    "IMMEDIATE"
  );
}

function applyEvent(providerName: string, r: RequestRow, ev: ProviderEvent, store: (s: IngestResult["state"], reason?: string) => IngestResult): IngestResult {
  const d = pdb();
  const ws = r.workspace_id;
  const at = Number(ev.created) || now();
  const pid = ev.data.payment_id ?? "";
  const paymentEntry = () => d.prepare("SELECT * FROM biz_pay_entries WHERE workspace_id = ? AND provider = ? AND provider_payment_id = ? AND kind = 'payment'").get(ws, providerName, pid) as EntryRow | undefined;
  const money = () => {
    const minor = Number(ev.data.amount_minor);
    if (!Number.isSafeInteger(minor) || minor <= 0) throw new PaymentError("bad_amount", "bad amount");
    if ((ev.data.currency ?? "").toUpperCase() !== r.currency) throw new PaymentError("currency_mismatch", `event in ${ev.data.currency}, request in ${r.currency}`);
    return minor;
  };
  try {
    switch (ev.type) {
      case "payment.succeeded": {
        if (paymentEntry()) return store("duplicate", "this payment is already recorded (another event for it)");
        const minor = money();
        insertEntry(ws, r, "payment", minor, { source: "provider", provider: providerName, event_id: ev.id, payment_id: pid, method: "online", occurred_at: at });
        if (r.claim) d.prepare("UPDATE biz_pay_requests SET claim = '', claim_at = 0 WHERE id = ?").run(r.id);
        log(ws, r.id, "payment", "confirmed by the provider", `${fmtMoney(ws, minor, r.currency)} (${providerName} ${pid})`, providerName);
        if (r.cancelled || r.disputed)
          recordAction({ workspaceId: ws, kind: "payment.received", status: "SUCCESS", proof: { request: r.id }, reason: `a payment arrived on a ${r.cancelled ? "cancelled" : "disputed"} request`, recovery: "the owner decides: refund it, or reopen the request", needsHuman: true });
        const res = store("applied");
        settle(ws, r.id);
        // Out of order: a refund that came before this payment waited for it.
        const parked = d.prepare("SELECT payload FROM biz_pay_events WHERE provider = ? AND workspace_id = ? AND payment_id = ? AND state = 'parked' ORDER BY occurred_at").all(providerName, ws, pid) as { payload: string }[];
        for (const p of parked) {
          const pe = JSON.parse(p.payload) as ProviderEvent;
          d.prepare("DELETE FROM biz_pay_events WHERE provider = ? AND event_id = ?").run(providerName, pe.id);
          applyEvent(providerName, mustGet(ws, r.id), pe, (state, reason = "") => {
            d.prepare("INSERT INTO biz_pay_events (provider, event_id, workspace_id, request_id, type, payment_id, occurred_at, payload, state, reason, received_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(providerName, pe.id, ws, r.id, pe.type, pe.data.payment_id ?? "", Number(pe.created) || now(), p.payload, state, reason, now());
            return { state, reason };
          });
        }
        return res;
      }
      case "payment.failed": {
        if (paymentEntry()) return store("ignored", "stale: this payment already succeeded");
        log(ws, r.id, "payment", "failed at the provider", ev.data.reason ?? "", providerName);
        return store("applied");
      }
      case "refund.succeeded": {
        const paid = paymentEntry();
        if (!paid) return store("parked", "the payment it refunds has not arrived yet");
        const minor = money();
        const t = totals(r.id, r.amount_minor);
        const refundedOfThis = (d.prepare("SELECT COALESCE(SUM(amount_minor),0) AS s FROM biz_pay_entries WHERE request_id = ? AND kind = 'refund' AND provider_payment_id = ?").get(r.id, pid) as { s: number }).s;
        if (minor > paid.amount_minor - refundedOfThis || minor > t.paid - t.refunded) {
          log(ws, r.id, "refund", "needs the owner", `the provider reports a refund of ${fmtMoney(ws, minor, r.currency)}, more than is left of that payment`, providerName);
          return store("rejected", "refund larger than what is left of the payment");
        }
        insertEntry(ws, r, "refund", minor, { source: "provider", provider: providerName, event_id: ev.id, payment_id: pid, occurred_at: at });
        log(ws, r.id, "refund", "confirmed by the provider", fmtMoney(ws, minor, r.currency), providerName);
        const res = store("applied");
        settle(ws, r.id);
        return res;
      }
      case "dispute.opened":
      case "dispute.closed": {
        if (at < r.dispute_at) return store("ignored", "stale: a newer dispute event was already applied");
        const open = ev.type === "dispute.opened";
        d.prepare("UPDATE biz_pay_requests SET disputed = ?, dispute_at = ?, updated_at = ? WHERE id = ?").run(open ? 1 : 0, at, now(), r.id);
        log(ws, r.id, open ? "dispute" : "dispute_closed", open ? "disputed at the provider" : "dispute closed", ev.data.reason ?? "", providerName);
        const res = store("applied");
        settle(ws, r.id);
        return res;
      }
      default:
        return store("rejected", `unknown event type ${String((ev as { type: string }).type)}`);
    }
  } catch (e) {
    if (e instanceof PaymentError) {
      log(ws, r.id, ev.type, "refused", e.message, providerName);
      return store("rejected", e.message);
    }
    throw e;
  }
}

// ---- reminders -------------------------------------------------------------------------------

export const reminderRef = (id: string, balance: number) => `payreq:${id}#${balance};`;

/** Why no reminder can be written for this request now; "" when one can. */
export function reminderBlock(r: RequestRow, t: Totals): string {
  if (r.cancelled) return "the request was cancelled";
  if (r.disputed) return "the request is disputed";
  if (t.balance <= 0) return "nothing is left to pay";
  if (r.link_kind === "booking" && r.link_id) {
    // Read only: the booking module owns bookings. A cancelled booking is not chased for payment.
    const b = pdb().prepare("SELECT status FROM bookings WHERE id = ? AND workspace_id = ?").get(r.link_id, r.workspace_id) as { status: string } | undefined;
    if (b && b.status === "cancelled") return "the booking it is for was cancelled";
  }
  if (r.claim) return `the customer says they paid ("${r.claim}"), which nobody has checked yet: the owner checks it first`;
  return "";
}

function businessName(ws: string) {
  return (pdb().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string } | undefined)?.name ?? "";
}

export function renderReminder(ws: string, r: RequestRow, balance: number, note = "") {
  const it = workspaceLocale(ws) === "it";
  const amount = fmtMoney(ws, balance, r.currency);
  const what = r.description ? (it ? ` per ${r.description}` : ` עבור ${r.description}`) : "";
  // 7D.13-R2: thanks only for money really received and kept; a credit note or write-off is not a payment.
  const t = totals(r.id, r.amount_minor);
  const paidSome = t.paid - t.refunded > 0 && balance < r.amount_minor;
  const lines = it
    ? [
        `Gentile ${r.customer_name},`,
        paidSome ? `grazie per il pagamento già ricevuto${what}. Resta da saldare: ${amount}.` : `le ricordiamo il pagamento di ${amount}${what}.`,
        liveCheckoutUrl(ws, r) ? `Può pagare qui: ${r.checkout_url}` : "",
        note,
        `Se ha già pagato, ci scusi e ce lo faccia sapere: lo verifichiamo. ${businessName(ws)}`,
      ]
    : [
        `שלום ${r.customer_name},`,
        paidSome ? `תודה על התשלום שכבר התקבל${what}. נותרה יתרה לתשלום: ${amount}.` : `תזכורת לתשלום של ${amount}${what}.`,
        liveCheckoutUrl(ws, r) ? `אפשר לשלם כאן: ${r.checkout_url}` : "",
        note,
        `אם התשלום כבר בוצע, סליחה על ההודעה. נשמח לעדכון כדי שנבדוק. ${businessName(ws)}`,
      ];
  return lines.filter(Boolean).join("\n");
}

const WEEK = 7 * 864e5;

/**
 * Writes a reminder for the request, with the balance as it is now, through the outbox (the owner's
 * approval rule for messages applies). Refused when there is nothing to ask for, while a claim waits,
 * when one already waits, or when one went out in the last week.
 */
export async function prepareReminder(ws: string, id: string, opts: { channel?: "whatsapp" | "email"; to?: string; note?: string; agentId?: string | null; actor?: string; hold?: boolean } = {}) {
  // 7D.17-N1: hold = it waits for the owner whatever their rule says (prepared in a turn that read outside words).
  // 7D.13-R: loaded first, so nothing is awaited from the checks below to the outbox insert: two calls at
  // once write one reminder, with the balance as it is then.
  const { queueMessageDetailed } = await import("../approvals");
  const r = mustGet(ws, id);
  const t = totals(id, r.amount_minor);
  const block = reminderBlock(r, t);
  if (block) {
    log(ws, id, "reminder", "blocked", block, opts.actor);
    return { state: "blocked" as const, reason: block };
  }
  // 7D.13-R: the check reads the outbox itself by the request's ref, which exists the moment the reminder
  // is queued (biz_pay_reminders is written only after the queueing returns).
  const prefix = `payreq:${id}#`;
  const recent = pdb()
    .prepare("SELECT o.id, o.status, o.created_at FROM outbox o WHERE o.workspace_id = ? AND substr(o.ref, 1, length(?)) = ? AND (o.status IN ('pending','sending') OR (o.status = 'sent' AND o.created_at > ?)) ORDER BY o.id DESC LIMIT 1")
    .get(ws, prefix, prefix, now() - WEEK) as { id: number; status: string } | undefined;
  if (recent)
    return { state: "blocked" as const, reason: recent.status === "sent" ? "a reminder for this request already went out in the last 7 days" : `reminder #${recent.id} for this request already waits for the owner's approval` };
  const to = (opts.to ?? r.customer_contact).trim();
  if (!to) return { state: "blocked" as const, reason: "the customer's phone or e-mail is missing" };
  const channel = opts.channel ?? (to.includes("@") ? "email" : "whatsapp");
  const note = (opts.note ?? "").trim().slice(0, 300);
  const body = renderReminder(ws, r, t.balance, note);
  const res = await queueMessageDetailed(ws, "messages", { agentId: opts.agentId ?? null, channel, recipient: to, subject: workspaceLocale(ws) === "it" ? "Promemoria di pagamento" : "תזכורת לתשלום", body, purpose: "service", ref: reminderRef(id, t.balance), hold: opts.hold });
  if (res.id) pdb().prepare("INSERT OR REPLACE INTO biz_pay_reminders (outbox_id, workspace_id, request_id, note, created_at) VALUES (?,?,?,?,?)").run(res.id, ws, id, note, now());
  if (res.state === "sent") pdb().prepare("UPDATE biz_pay_requests SET sent_at = ? WHERE id = ?").run(now(), id);
  log(ws, id, "reminder", res.state === "queued" ? "waiting for approval" : res.state, `${fmtMoney(ws, t.balance, r.currency)} → ${to}${res.reason ? ` (${res.reason})` : ""}`, opts.actor);
  settle(ws, id);
  return { state: res.state, outbox_id: res.id, balance: t.balance, body, reason: res.reason };
}

/**
 * After any change: a waiting reminder that no longer fits is withdrawn (nothing left to pay, cancelled,
 * disputed, a claim to check), and one whose amount changed is rewritten with the current balance (it
 * still waits for the owner, who now sees the new text).
 */
export function refreshReminders(ws: string, id: string) {
  const r = getRequest(ws, id);
  if (!r) return;
  const t = totals(id, r.amount_minor);
  const waiting = pdb()
    .prepare("SELECT o.id, o.ref, o.body, m.note FROM biz_pay_reminders m JOIN outbox o ON o.id = m.outbox_id WHERE m.request_id = ? AND m.workspace_id = ? AND o.status IN ('pending','failed')")
    .all(id, ws) as { id: number; ref: string; body: string; note: string }[];
  // 7D.17-N10: a waiting reminder that carries a payment link whose provider is no longer the business's
  // connected one (disconnected / unavailable) is rewritten without it and waits for the owner again.
  const deadLink = (body: string) => !!r.checkout_url && body.includes(r.checkout_url) && !liveCheckoutUrl(ws, r);
  const block = reminderBlock(r, t);
  for (const w of waiting) {
    if (block) {
      pdb().prepare("UPDATE outbox SET status = 'discarded', error = ? WHERE id = ? AND status IN ('pending','failed')").run(`payment reminder withdrawn: ${block}`.slice(0, 300), w.id);
      log(ws, id, "reminder", "withdrawn", `#${w.id}: ${block}`);
    } else if (w.ref !== reminderRef(id, t.balance) || deadLink(w.body)) {
      const why = w.ref !== reminderRef(id, t.balance) ? "amount updated to the current balance" : "payment link removed: the business's provider is no longer connected";
      pdb().prepare("UPDATE outbox SET body = ?, ref = ?, error = ? WHERE id = ? AND status IN ('pending','failed')").run(renderReminder(ws, r, t.balance, w.note), reminderRef(id, t.balance), why, w.id);
      log(ws, id, "reminder", "rewritten", `#${w.id}: ${fmtMoney(ws, t.balance, r.currency)}`);
    }
  }
}

/**
 * Checked by channels.ts right before a payment reminder goes out: "" to send, otherwise why not. A
 * reminder whose amount is no longer the balance is rewritten and held for the owner to see again.
 */
export function reminderAtSend(ws: string, ref: string): string {
  const m = /^payreq:([^#]+)#(-?\d+);$/.exec(ref);
  if (!m) return "";
  const r = getRequest(ws, m[1]);
  if (!r) return "the payment request no longer exists";
  const t = totals(r.id, r.amount_minor);
  const block = reminderBlock(r, t);
  if (block) {
    refreshReminders(ws, r.id);
    return block;
  }
  if (Number(m[2]) !== t.balance) {
    refreshReminders(ws, r.id);
    return `the balance changed to ${fmtMoney(ws, t.balance, r.currency)}: the reminder was rewritten and waits for approval again`;
  }
  // 7D.17-N10: never send a link through a provider the business no longer has connected.
  if (r.checkout_url && !liveCheckoutUrl(ws, r)) {
    const o = pdb().prepare("SELECT body FROM outbox WHERE workspace_id = ? AND ref = ? ORDER BY id DESC LIMIT 1").get(ws, ref) as { body: string } | undefined;
    if (o?.body.includes(r.checkout_url)) {
      refreshReminders(ws, r.id);
      return "the payment link in it is no longer valid (the business's provider is not connected): the reminder was rewritten without it and waits for approval again";
    }
  }
  return "";
}

/** 7D.17-N10: after the owner disconnects the provider: every waiting reminder is checked again. */
export function refreshAllReminders(ws: string) {
  const ids = pdb().prepare("SELECT DISTINCT request_id FROM biz_pay_reminders WHERE workspace_id = ?").all(ws) as { request_id: string }[];
  for (const { request_id } of ids) refreshReminders(ws, request_id);
}

/** Called after a reminder was really handed to the provider. */
export function reminderSent(ws: string, ref: string, how = "handed to the provider (delivery not confirmed)") {
  const m = /^payreq:([^#]+)#/.exec(ref);
  if (!m) return;
  pdb().prepare("UPDATE biz_pay_requests SET sent_at = ?, updated_at = ? WHERE id = ? AND workspace_id = ?").run(now(), now(), m[1], ws);
  log(ws, m[1], "reminder", "sent", how);
  settle(ws, m[1]);
}

// ---- summary ---------------------------------------------------------------------------------

const zoneOf = (ws: string) => localeInfo(workspaceLocale(ws)).timeZone;
/** 7D.13-R: the start of a local calendar day (YYYY-MM-DD) of the business, as an instant. */
export const localDayStart = (ws: string, date: string) => zonedToUtc(date, "00:00", zoneOf(ws));
/** 7D.13-R: the business's local calendar month around `at` (Asia/Jerusalem, Europe/Rome), never UTC's. */
export function monthRange(ws: string, at: number) {
  const first = utcToZoned(at, zoneOf(ws)).date.slice(0, 8) + "01";
  const next = addDays(first, 32).slice(0, 8) + "01";
  return { from: localDayStart(ws, first), to: localDayStart(ws, next) };
}
/** The local date of an instant, for the summary's labels. */
export const localDate = (ws: string, at: number) => utcToZoned(at, zoneOf(ws)).date;
/**
 * 7D.13-R2: a due date's instant: the start of that local day. Overdue only once the whole due day has
 * ended where the business is (DST-safe; also right for due dates stored earlier as UTC midnight, which
 * fall on the same local date in Israel and Italy).
 */
export const dueAtOf = (ws: string, date: string) => localDayStart(ws, date);
export const isOverdue = (ws: string, dueAt: number, at = now()) => !!dueAt && localDate(ws, at) > localDate(ws, dueAt);

/**
 * A period's money, separated: what was really collected (by source), refunded, credited and written off
 * in the period; what is still owed now; and what the numbers do not cover (what is missing).
 */
export function periodSummary(ws: string, from: number, to: number) {
  const d = pdb();
  const entries = d
    .prepare("SELECT e.kind, e.source, e.currency, e.amount_minor FROM biz_pay_entries e WHERE e.workspace_id = ? AND e.occurred_at >= ? AND e.occurred_at < ?")
    .all(ws, from, to) as { kind: EntryKind; source: string; currency: string; amount_minor: number }[];
  const byCurrency: Record<string, { collected: number; collected_provider: number; collected_owner: number; refunded: number; credited: number; written_off: number; outstanding: number; overdue: number; open_requests: number }> = {};
  const cur = (c: string) => (byCurrency[c] ??= { collected: 0, collected_provider: 0, collected_owner: 0, refunded: 0, credited: 0, written_off: 0, outstanding: 0, overdue: 0, open_requests: 0 });
  for (const e of entries) {
    const b = cur(e.currency);
    if (e.kind === "payment") {
      b.collected += e.amount_minor;
      if (e.source === "provider") b.collected_provider += e.amount_minor;
      else b.collected_owner += e.amount_minor;
    } else if (e.kind === "refund") b.refunded += e.amount_minor;
    else if (e.kind === "credit") b.credited += e.amount_minor;
    else b.written_off += e.amount_minor;
  }
  const open = listRequests(ws, { open: true }).filter((r) => r.created_at < to);
  for (const r of open) {
    const b = cur(r.currency);
    b.outstanding += r.balance;
    b.open_requests++;
    if (isOverdue(ws, r.due_at)) b.overdue += r.balance;
  }
  const missing: string[] = [];
  // 7D.13-H: the same lines as codes, so the owner's screen can say them in the business's language.
  const missing_codes: { code: string; n: number }[] = [];
  const miss = (code: string, n: number, text: string) => (missing.push(text), missing_codes.push({ code, n }));
  const claims = open.filter((r) => r.claim).length;
  if (claims) miss("claims", claims, `${claims} request(s) where the customer says they paid and nobody checked it yet (not counted as collected)`);
  const disputed = (d.prepare("SELECT count(*) AS n FROM biz_pay_requests WHERE workspace_id = ? AND disputed = 1").get(ws) as { n: number }).n;
  if (disputed) miss("disputed", disputed, `${disputed} disputed request(s) (not counted as outstanding)`);
  const parked = (d.prepare("SELECT count(*) AS n FROM biz_pay_events WHERE workspace_id = ? AND state = 'parked'").get(ws) as { n: number }).n;
  if (parked) miss("parked", parked, `${parked} provider event(s) waiting for an earlier event (a refund whose payment has not arrived)`);
  const unknownLinks = (d.prepare("SELECT count(*) AS n FROM biz_pay_requests WHERE workspace_id = ? AND checkout_state = 'unknown'").get(ws) as { n: number }).n;
  if (unknownLinks) miss("link_unconfirmed", unknownLinks, `${unknownLinks} payment link(s) whose creation is not confirmed`);
  const noContact = open.filter((r) => !r.customer_contact).length;
  if (noContact) miss("no_contact", noContact, `${noContact} open request(s) without the customer's phone or e-mail (no reminder can be sent)`);
  // Money the business tracks elsewhere: the "payments" records of its apps and its tax documents.
  // Rows already brought in (paymentImport.ts, linked to their record) are in the figures above (7D.13-C2).
  const appPayments = (
    d
      .prepare("SELECT count(*) AS n FROM records r WHERE r.workspace_id = ? AND r.entity = 'payments' AND NOT EXISTS (SELECT 1 FROM biz_pay_requests q WHERE q.workspace_id = r.workspace_id AND q.link_kind = 'record' AND q.link_id = r.id)")
      .get(ws) as { n: number }
  ).n;
  if (appPayments) miss("app_payments", appPayments, `${appPayments} record(s) in the app's "payments" table are not in this ledger: their amounts are not included`);
  let openInvoices = 0;
  try {
    openInvoices = (d.prepare("SELECT count(*) AS n FROM invoice_docs WHERE workspace_id = ? AND kind = 'invoice' AND created_at >= ? AND created_at < ?").get(ws, from, to) as { n: number }).n;
  } catch {
    /* no invoicing table */
  }
  if (!entries.length && !open.length) miss("empty", 0, "no payment requests or payments are recorded for this period");
  const sources = [
    `ledger: ${entries.filter((e) => e.kind === "payment" && e.source === "provider").length} payment(s) confirmed by the payment provider, ${entries.filter((e) => e.kind === "payment" && e.source === "owner").length} recorded by the owner`,
    `requests: ${open.length} open now`,
    `tax documents: ${openInvoices} tax invoice(s) (not receipts) issued here in the period; whether they were paid is known only if a payment request is linked to them`,
  ];
  return { from, to, by_currency: byCurrency, open_invoices: openInvoices, sources, missing, missing_codes };
}

// ---- privacy ---------------------------------------------------------------------------------

/**
 * Right to erasure (forget.ts): the customer's identity goes, the accounting stays. Amounts, currency,
 * dates, statuses, provider ids and document links are kept (bookkeeping rules may require them; how long
 * is the owner's legal decision, not set here). Name, phone, e-mail and free text (description, notes,
 * claims, the log's details) are cleared; the payment link is withdrawn, so nothing reaches them again.
 * Runs inside forgetCustomer's transaction. Returns how many requests were anonymised.
 */
export function forgetPaymentCustomer(ws: string, isTheirs: (contact: string) => boolean): number {
  const d = pdb();
  const rows = d.prepare("SELECT id, customer_contact FROM biz_pay_requests WHERE workspace_id = ? AND customer_contact <> ''").all(ws) as { id: string; customer_contact: string }[];
  let n = 0;
  for (const r of rows) {
    if (!isTheirs(r.customer_contact)) continue;
    d.prepare(
      "UPDATE biz_pay_requests SET customer_name = '-', customer_contact = '', description = '', claim = '', claim_at = 0, checkout_url = '', checkout_state = CASE WHEN checkout_state = 'none' THEN 'none' ELSE 'withdrawn' END, updated_at = ? WHERE id = ? AND workspace_id = ?"
    ).run(now(), r.id, ws);
    d.prepare("UPDATE biz_pay_entries SET note = '', actor = '' WHERE request_id = ? AND workspace_id = ?").run(r.id, ws);
    d.prepare("UPDATE biz_pay_log SET detail = '', actor = '' WHERE request_id = ? AND workspace_id = ?").run(r.id, ws);
    d.prepare("UPDATE outbox SET status = 'discarded', error = 'customer asked to be forgotten' WHERE workspace_id = ? AND status IN ('pending','failed') AND id IN (SELECT outbox_id FROM biz_pay_reminders WHERE request_id = ?)").run(ws, r.id);
    d.prepare("UPDATE biz_pay_reminders SET note = '' WHERE request_id = ? AND workspace_id = ?").run(r.id, ws);
    d.prepare("INSERT INTO biz_pay_log (workspace_id, request_id, action, state, detail, actor, at) VALUES (?,?,?,?,?,?,?)").run(ws, r.id, "privacy", "customer forgotten", "", "", now());
    n++;
  }
  return n;
}
