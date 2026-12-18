/**
 * 7D.13-C2: the template apps' own "payments" tables (he-freelancer "גבייה", it-professional "Pagamenti", or
 * any app entity with the key "payments") brought into the payments ledger (payments.ts).
 *   one way     app -> ledger; the ledger never writes back to the app
 *   idempotent  one request per app record, ever (idempotency key "link:record:<id>"): a second run, or a
 *               run after the owner cancelled the request, creates nothing
 *   additive    the app's rows are never changed or deleted
 * A row marked paid in the app is history, not a debt: not imported (and nothing is ever recorded as paid
 * by the import: money received is the owner's entry). A row changed in the app after its import (other
 * amount) and a row marked paid in the app while its request is still open are REPORTED for the owner,
 * never applied. Only the business's own records are read.
 */
import { db, logActivity } from "../db";
import * as P from "./payments";

const PAID = new Set(["שולם", "שולמה", "paid", "pagata", "pagato", "saldato", "saldata"]);
const NAME_FIELDS = ["client", "customer", "customer_name", "full_name", "name", "cliente"];
const DESC_FIELDS = ["project", "description", "service", "progetto"];

type Data = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const first = (d: Data, keys: string[]) => keys.map((k) => str(d[k])).find(Boolean) ?? "";
const isPaid = (d: Data) => d.paid === true || PAID.has(str(d.status).toLowerCase());

export type ImportResult = {
  imported: number;
  existing: number;
  skipped_paid: number;
  invalid: number;
  /** Requests whose app row now has another amount: the request is unchanged; the owner checks. */
  changed_in_app: string[];
  /** Requests still open here whose app row is marked paid: the owner records the payment (or not). */
  paid_in_app_open_here: string[];
};

/** The customer's phone or e-mail, when exactly one record of the business names them (a lead, a client). */
function contactFor(ws: string, name: string, rows: { data: string }[]) {
  const key = name.toLowerCase();
  const found = new Set<string>();
  for (const r of rows) {
    let d: Data;
    try {
      d = JSON.parse(r.data) as Data;
    } catch {
      continue;
    }
    if (![str(d.full_name), str(d.company), str(d.name)].some((x) => x && x.toLowerCase() === key)) continue;
    const c = str(d.phone) || str(d.email);
    if (c) found.add(c);
  }
  return found.size === 1 ? [...found][0] : "";
}

export function importAppPayments(ws: string, actor: string): ImportResult {
  const out: ImportResult = { imported: 0, existing: 0, skipped_paid: 0, invalid: 0, changed_in_app: [], paid_in_app_open_here: [] };
  const rows = db().prepare("SELECT id, data FROM records WHERE workspace_id = ? AND entity = 'payments' ORDER BY created_at, id").all(ws) as { id: string; data: string }[];
  if (!rows.length) return out;
  const people = db().prepare("SELECT data FROM records WHERE workspace_id = ? AND entity != 'payments'").all(ws) as { data: string }[];
  const currency = P.defaultCurrency(ws);
  for (const row of rows) {
    let d: Data;
    try {
      d = JSON.parse(row.data) as Data;
    } catch {
      out.invalid++;
      continue;
    }
    const old = P.pdb().prepare("SELECT * FROM biz_pay_requests WHERE workspace_id = ? AND idem_key = ?").get(ws, `link:record:${row.id}`) as P.RequestRow | undefined;
    let amount = 0;
    try {
      amount = P.toMinor(d.amount as number | string);
    } catch {
      amount = 0;
    }
    if (old) {
      const open = P.listRequests(ws, { open: true }).some((r) => r.id === old.id);
      if (amount && amount !== old.amount_minor) out.changed_in_app.push(old.id);
      else if (isPaid(d) && open) out.paid_in_app_open_here.push(old.id);
      else out.existing++;
      continue;
    }
    if (isPaid(d)) {
      out.skipped_paid++;
      continue;
    }
    const name = first(d, NAME_FIELDS);
    if (!name || !amount) {
      out.invalid++;
      continue;
    }
    const due = str(d.due_date);
    const r = P.createRequest(ws, {
      customer_name: name,
      customer_contact: contactFor(ws, name, people),
      amount: amount / 100,
      currency,
      description: first(d, DESC_FIELDS),
      link_kind: "record",
      link_id: row.id,
      due_at: /^\d{4}-\d{2}-\d{2}$/.test(due) ? Date.parse(`${due}T00:00:00Z`) : 0,
      actor: `${actor} (import from the app)`,
    });
    if (r.created) out.imported++;
    else out.existing++;
  }
  if (out.imported) logActivity(ws, "payments", `imported ${out.imported} payment(s) from the app's "payments" table`);
  return out;
}

/** App "payments" rows the import would bring in now: not yet linked to a request and not marked paid. */
export function appPaymentsOutside(ws: string): number {
  P.pdb();
  const rows = db()
    .prepare("SELECT r.data FROM records r WHERE r.workspace_id = ? AND r.entity = 'payments' AND NOT EXISTS (SELECT 1 FROM biz_pay_requests q WHERE q.workspace_id = r.workspace_id AND q.link_kind = 'record' AND q.link_id = r.id)")
    .all(ws) as { data: string }[];
  return rows.filter((r) => {
    try {
      return !isPaid(JSON.parse(r.data) as Data);
    } catch {
      return false;
    }
  }).length;
}
