import crypto from "node:crypto";
import { z } from "zod";
import { db, now, logActivity } from "../db";
import { UserError } from "../errors";
import { seal, sealReady, unseal } from "./google";
import { wsDay } from "./localTime";

/**
 * Receipts and invoices for the business's OWN customers, issued in the business's own accounting
 * system (Israel): Morning (formerly Green Invoice) or iCount. The owner connects their account with
 * the API key they create there; it is stored sealed and never shown again.
 *
 * Request shapes were taken from open-source clients of both APIs (their own docs were not reachable
 * from the build environment); the connection test on "connect" proves the key before it's saved.
 *  - Morning: token from POST api.morning.co/idp/v1/oauth/token (client_credentials; the old
 *    /account/token as a fallback), calls on api.greeninvoice.co.il/api/v1 with a Bearer token.
 *    Documents: POST /documents {type 320 invoice-receipt | 400 receipt | 305 tax invoice, client,
 *    income[], payment[]}; client.emails sends the document to the customer.
 *  - iCount: Bearer API token, POST api.icount.co.il/api/v3.php/doc/create {doctype invrec | receipt |
 *    invoice, client_name, email, items[], cash | cc | banktransfer | cheques, send_email}.
 * Prices the owner gives are the prices the customer pays (VAT included).
 */

export const PROVIDERS = ["morning", "icount"] as const;
export type Provider = (typeof PROVIDERS)[number];
export const DOC_KINDS = ["invrec", "receipt", "invoice"] as const;
export type DocKind = (typeof DOC_KINDS)[number];
export const PAY_METHODS = ["cash", "card", "transfer", "bit", "cheque"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];

export const ConnectInput = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("morning"), id: z.string().trim().min(4).max(200), secret: z.string().trim().min(4).max(500), kind: z.enum(DOC_KINDS).default("invrec") }),
  z.object({ provider: z.literal("icount"), token: z.string().trim().min(8).max(500), kind: z.enum(DOC_KINDS).default("invrec") }),
]);
export type ConnectInput = z.infer<typeof ConnectInput>;

export const IssueInput = z.object({
  kind: z.enum(DOC_KINDS).optional(),
  client: z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(200).optional().or(z.literal("")), phone: z.string().trim().max(30).optional() }),
  items: z.array(z.object({ description: z.string().trim().min(1).max(200), quantity: z.number().positive().max(10000).default(1), price: z.number().positive().max(1_000_000) })).min(1).max(50),
  payment: z.enum(PAY_METHODS).default("cash"),
  remarks: z.string().trim().max(500).optional(),
  /** 7B F21: the owner checked their system and this exact document is NOT there (after an unknown outcome). */
  already_checked: z.boolean().optional(),
});
export type IssueInput = z.infer<typeof IssueInput>;

type Creds = { id: string; secret: string } | { token: string };
type Row = { workspace_id: string; provider: Provider; creds: string; kind: DocKind; label: string; error: string; created_at: number };
export type IssuedDoc = { id: string; provider: Provider; kind: DocKind; number: string; url: string; client: string; total: number; payment: PayMethod; created_at: number };

/** Swappable for tests. */
let fetchImpl: typeof fetch = (...a) => fetch(...a);
export const setInvoicingFetch = (f: typeof fetch) => (fetchImpl = f);

const row = (ws: string) => db().prepare("SELECT * FROM invoice_accounts WHERE workspace_id = ?").get(ws) as Row | undefined;

export function invoicingStatus(ws: string) {
  const r = row(ws);
  return r ? { connected: true as const, provider: r.provider, kind: r.kind, label: r.label, error: r.error } : { connected: false as const };
}
export const invoicingConnected = (ws: string) => !!row(ws);

// ---- Morning ----

const MORNING_API = "https://api.greeninvoice.co.il/api/v1";
const MORNING_OAUTH = "https://api.morning.co/idp/v1/oauth/token";
const morningTokens = new Map<string, { token: string; at: number }>();

async function morningToken(c: { id: string; secret: string }, fresh = false) {
  const cached = morningTokens.get(c.id);
  if (!fresh && cached && Date.now() - cached.at < 25 * 60e3) return cached.token;
  let token = "";
  const o = await fetchImpl(MORNING_OAUTH, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ grant_type: "client_credentials", client_id: c.id, client_secret: c.secret }) });
  if (o.ok) {
    const j = (await o.json().catch(() => ({}))) as { accessToken?: string; access_token?: string };
    token = j.accessToken || j.access_token || "";
  }
  if (!token) {
    const l = await fetchImpl(`${MORNING_API}/account/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: c.id, secret: c.secret }) });
    if (l.ok) token = ((await l.json().catch(() => ({}))) as { token?: string }).token || l.headers.get("X-Authorization-Bearer") || "";
  }
  if (!token) throw new UserError("invoicing.err.badKey");
  morningTokens.set(c.id, { token, at: Date.now() });
  return token;
}

async function morning<T>(c: { id: string; secret: string }, method: string, path: string, body?: unknown): Promise<T> {
  for (const fresh of [false, true]) {
    const token = await morningToken(c, fresh);
    const r = await fetchImpl(`${MORNING_API}${path}`, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    if (r.status === 401 && !fresh) continue;
    const j = (await r.json().catch(() => ({}))) as T & { errorMessage?: string };
    if (!r.ok) throw new Error(`Morning ${path}: ${r.status} ${j.errorMessage ?? ""}`.trim());
    return j;
  }
  throw new UserError("invoicing.err.badKey");
}

const MORNING_TYPE: Record<DocKind, number> = { invrec: 320, receipt: 400, invoice: 305 };
const MORNING_PAY: Record<PayMethod, number> = { cash: 1, cheque: 2, card: 3, transfer: 4, bit: 10 };

// ---- iCount ----

const ICOUNT_API = "https://api.icount.co.il/api/v3.php";

async function icount<T>(token: string, method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetchImpl(`${ICOUNT_API}${path}`, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = (await r.json().catch(() => ({ status: false, reason: `http ${r.status}` }))) as T & { status?: boolean; reason?: string; error_description?: string };
  if (r.status === 401 || r.status === 403) throw new UserError("invoicing.err.badKey");
  if (!r.ok || j.status === false) throw new Error(`iCount ${path}: ${j.error_description || j.reason || r.status}`);
  return j;
}

/** iCount's payment block. Bit has no field of its own there: it is recorded as a transfer, noted as Bit. */
function icountPayment(m: PayMethod, sum: number, date: string) {
  const s = sum.toFixed(2);
  switch (m) {
    case "cash":
      return { cash: { sum: s } };
    case "card":
      return { cc: { sum: s, date } };
    case "cheque":
      return { cheques: [{ sum: s, date }] };
    default:
      return { banktransfer: { sum: s, date } };
  }
}

// ---- Connect, issue ----

/** Proves the key with the provider, then stores it sealed. Returns the business name the provider knows. */
export async function connectInvoicing(ws: string, input: ConnectInput) {
  // Never store someone's accounting key under the development fallback key.
  if (!sealReady()) throw new Error("No sealing key configured (GOOGLE_TOKEN_KEY)");
  let label = "";
  let creds: Creds;
  try {
    if (input.provider === "morning") {
      creds = { id: input.id, secret: input.secret };
      const me = await morning<{ name?: string }>(creds, "GET", "/businesses/me");
      label = me.name ?? "";
    } else {
      creds = { token: input.token };
      const info = await icount<{ company_name?: string; data?: { company_name?: string } }>(input.token, "GET", "/app/info");
      label = info.company_name ?? info.data?.company_name ?? "";
    }
  } catch (e) {
    if (e instanceof UserError) throw e;
    throw new UserError("invoicing.err.badKey");
  }
  db()
    .prepare(
      "INSERT INTO invoice_accounts (workspace_id, provider, creds, kind, label, error, created_at) VALUES (?,?,?,?,?, '', ?) ON CONFLICT(workspace_id) DO UPDATE SET provider = excluded.provider, creds = excluded.creds, kind = excluded.kind, label = excluded.label, error = ''"
    )
    .run(ws, input.provider, seal(JSON.stringify(creds)), input.kind, label.slice(0, 120), now());
  logActivity(ws, "integration", `invoicing:${input.provider}`);
  return invoicingStatus(ws);
}

export function setInvoicingKind(ws: string, kind: DocKind) {
  db().prepare("UPDATE invoice_accounts SET kind = ? WHERE workspace_id = ?").run(kind, ws);
  return invoicingStatus(ws);
}

export function disconnectInvoicing(ws: string) {
  db().prepare("DELETE FROM invoice_accounts WHERE workspace_id = ?").run(ws);
}

/** 7D.17 N3: the document date is the business's own day (its market's zone; was fixed to Israel for every market). */
export const invoiceDate = (ws: string, t: number) => wsDay(ws, t);

/** Issues the document in the business's own system and, when there is an e-mail, sends it to the customer. */
export async function issueDocument(ws: string, input: IssueInput): Promise<IssuedDoc> {
  const r = row(ws);
  if (!r) throw new UserError("invoicing.err.notConnected");
  const creds = JSON.parse(unseal(r.creds)) as Creds;
  const kind = input.kind ?? r.kind;
  const total = Math.round(input.items.reduce((s, i) => s + i.quantity * i.price, 0) * 100) / 100;
  const email = input.client.email || "";
  const date = invoiceDate(ws, now());
  const remarks = [input.remarks, input.payment === "bit" && r.provider === "icount" ? "שולם בביט" : ""].filter(Boolean).join(" · ");
  // 7B F21: the same document (client, items, amount, payment, day) whose last try ended with no clear
  // answer is not issued again until the owner checked their system: a tax document can't be deleted.
  const { recordAction, ensureActionTable } = await import("../actionResults");
  ensureActionTable();
  const key = `invoice:${crypto.createHash("sha256").update(JSON.stringify({ kind, c: input.client.name, i: input.items, total, p: input.payment, date })).digest("hex").slice(0, 24)}`;
  const doubt = db().prepare("SELECT id FROM action_results WHERE workspace_id = ? AND idem_key = ? AND status = 'UNKNOWN'").get(ws, key) as { id: string } | undefined;
  if (doubt && !input.already_checked) throw new UserError("invoicing.err.inDoubt");
  if (doubt) db().prepare("UPDATE action_results SET idem_key = NULL WHERE id = ?").run(doubt.id); // the owner checked: a new try
  const unknown = (why: string) => {
    recordAction({ workspaceId: ws, kind: "invoice.issue", status: "UNKNOWN", failure: "unknown_outcome", reason: why, recovery: "check the accounting system for this document before issuing it again; it is not issued again automatically", next: "the owner checks, then says whether it is there", needsHuman: true, idemKey: key });
  };
  let number = "";
  let url = "";
  let extId = "";
  try {
    if (r.provider === "morning") {
      const c = creds as { id: string; secret: string };
      const doc = await morning<{ id: string; number?: number | string; url?: { he?: string; origin?: string } }>(c, "POST", "/documents", {
        type: MORNING_TYPE[kind],
        lang: "he",
        currency: "ILS",
        vatType: 0,
        client: { name: input.client.name, emails: email ? [email] : [], phone: input.client.phone || undefined, add: true },
        income: input.items.map((i) => ({ description: i.description, quantity: i.quantity, price: i.price, currency: "ILS", vatType: 1 })),
        ...(kind === "invoice" ? {} : { payment: [{ date, type: MORNING_PAY[input.payment], price: total, currency: "ILS" }] }),
        remarks: remarks || undefined,
      });
      extId = doc.id;
      number = String(doc.number ?? "");
      url = doc.url?.he ?? doc.url?.origin ?? "";
      if (!url) {
        const links = await morning<{ he?: string; origin?: string }>(c, "GET", `/documents/${doc.id}/download/links`).catch(() => ({}) as { he?: string; origin?: string });
        url = links.he ?? links.origin ?? "";
      }
    } else {
      const { token } = creds as { token: string };
      const res = await icount<{ docnum?: number | string; doc_url?: string; pdf_link?: string; doc_id?: string; data?: { docnum?: number | string; doc_url?: string; pdf_link?: string } }>(token, "POST", "/doc/create", {
        doctype: kind,
        client_name: input.client.name,
        email: email || undefined,
        client_phone: input.client.phone || undefined,
        lang: "he",
        currency_code: "ILS",
        items: input.items.map((i) => ({ description: i.description, quantity: i.quantity, unitprice_incvat: i.price })),
        ...(kind === "invoice" ? {} : icountPayment(input.payment, total, date)),
        hwc: remarks || undefined,
        send_email: email ? 1 : undefined,
      });
      number = String(res.docnum ?? res.data?.docnum ?? "");
      url = res.doc_url ?? res.pdf_link ?? res.data?.doc_url ?? res.data?.pdf_link ?? "";
      extId = `${kind}:${number}`;
    }
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300);
    db().prepare("UPDATE invoice_accounts SET error = ? WHERE workspace_id = ?").run(msg, ws);
    if (e instanceof UserError) throw e;
    // No answer (network cut, timeout) or a server error: the document may exist. Never "failed" then.
    if (e instanceof TypeError || (e as Error).name === "AbortError" || / 5\d\d\b/.test(msg)) {
      unknown(`no clear answer from the accounting system: ${msg}`);
      throw new UserError("invoicing.err.unknown");
    }
    recordAction({ workspaceId: ws, kind: "invoice.issue", status: "FAILED", failure: "permanent", reason: msg, recovery: "fix what the accounting system said, then issue again", needsHuman: true });
    throw new UserError("invoicing.err.failed", { reason: msg });
  }
  if (!number || !extId) {
    // The system answered "ok" but gave no number: the document most likely exists. Not issued again.
    unknown("the accounting system answered without a document number");
    const id = crypto.randomUUID();
    db().prepare("INSERT INTO invoice_docs (id, workspace_id, provider, ext_id, kind, number, url, client, total, payment, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run(id, ws, r.provider, extId || `unknown:${id}`, kind, "", url, input.client.name, total, input.payment, now());
    return { id, provider: r.provider, kind, number: "", url, client: input.client.name, total, payment: input.payment, created_at: now(), unconfirmed: true } as IssuedDoc & { unconfirmed: true };
  }
  db().prepare("UPDATE invoice_accounts SET error = '' WHERE workspace_id = ?").run(ws);
  const doc: IssuedDoc = { id: crypto.randomUUID(), provider: r.provider, kind, number, url, client: input.client.name, total, payment: input.payment, created_at: now() };
  db()
    .prepare("INSERT INTO invoice_docs (id, workspace_id, provider, ext_id, kind, number, url, client, total, payment, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(doc.id, ws, doc.provider, extId, kind, number, url, doc.client, total, input.payment, doc.created_at);
  logActivity(ws, "invoice", `${kind} ${number} · ${doc.client} · ₪${total}`);
  recordAction({ workspaceId: ws, kind: "invoice.issue", status: "SUCCESS", proof: { document: number, provider: r.provider }, idemKey: key });
  return doc;
}

export function recentDocuments(ws: string, limit = 20): IssuedDoc[] {
  return db()
    .prepare("SELECT id, provider, kind, number, url, client, total, payment, created_at FROM invoice_docs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?")
    .all(ws, limit) as IssuedDoc[];
}
