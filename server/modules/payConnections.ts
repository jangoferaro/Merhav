/**
 * 7D.17-N10: the ONE connection layer between a business and ITS OWN external payment provider.
 *
 * The owner's decision (7D.17, both markets): BEESNESS / AIGENTI never process their customers' money.
 *  - Our subscription billing of the businesses (grow.ts, cardcom.ts, paddle.ts, routes/billing.ts) is unchanged
 *    and is never used for end-customer money: its providers can't be registered here and our own merchant
 *    identifiers can't be connected as a business's account.
 *  - A business collects online only through a provider account of its own that it connected here: the money
 *    goes from the customer to the business through that provider. Nothing here holds money or card data
 *    (no card number, CVV or expiry is ever accepted or stored; only the provider's account reference and a
 *    webhook secret, sealed).
 *  - Without a connected provider the business still has the ledger (payments.ts): debts, payments the owner
 *    records, reminders, balances, reports, and the payment methods the owner wrote in the business profile.
 *    Nothing may invent a link, account details or a processing capability.
 *
 * What a business can do online = what the provider's adapter supports ∩ what the owner allowed ∩ the
 * connection is active ∩ the adapter is available in this deployment. Every tool, screen and reminder asks
 * capabilitiesOf(ws); nothing reads a process-wide provider.
 *
 * No new provider integration lives here (owner: none without his decision). The only adapter is the
 * in-process mock (tests / local lab), registered only when a test or BIZ_PAY_PROVIDER=mock outside
 * production asks for it.
 */
import crypto from "node:crypto";
import { db, now, logActivity, type DB } from "../db";
import { seal, sealReady, unseal } from "./google";

/** What an external provider can do for the business (the owner's list, 7D.17 §2). */
export const PAY_CAPS = ["links", "requests", "updates", "balances", "partial", "reconcile", "documents", "deposits"] as const;
export type PayCap = (typeof PAY_CAPS)[number];

/** Plain words for each capability (agents read these; the screen has its own he/it words). */
export const CAP_WORDS: Record<PayCap, string> = {
  links: "create payment links",
  requests: "send payment requests through the provider",
  updates: "receive verified payment updates (webhooks)",
  balances: "track balances from the provider's payments",
  partial: "detect partial payments",
  reconcile: "reconcile payments with the provider",
  documents: "show documents issued at the provider",
  deposits: "take deposits for appointments",
};

export type ProviderLink = { ref: string; url: string };
export interface PayAdapter {
  name: string;
  label: string;
  /** What this provider's adapter can do at all. */
  caps: readonly PayCap[];
  /** false = the provider can't be reached / is switched off in this deployment right now. */
  available?(): boolean;
  /** account: the BUSINESS's own account at the provider (never ours). */
  createLink?(input: { idempotencyKey: string; account: string; requestId: string; amountMinor: number; currency: string; description: string }): Promise<ProviderLink>;
}

/** Providers of OUR subscription billing: never a business's collection provider. */
export const PLATFORM_BILLING_PROVIDERS = new Set(["grow", "meshulam", "cardcom", "stripe", "paddle"]);
/** Our own merchant identifiers (subscription billing): a business can never connect them as its account. */
function platformAccounts(): string[] {
  return [process.env.GROW_USER_ID, process.env.GROW_PAGE_CODE, process.env.CARDCOM_TERMINAL, process.env.CARDCOM_API_NAME, process.env.STRIPE_ACCOUNT_ID]
    .map((s) => (s ?? "").trim().toLowerCase())
    .filter(Boolean);
}

export class PayConnectionError extends Error {
  constructor(
    public code: "unknown_provider" | "platform_account" | "account_taken" | "already_connected" | "not_connected" | "bad_input" | "no_sealing_key",
    message: string
  ) {
    super(message);
  }
}

// ---- adapters (registry) -----------------------------------------------------------------------

const adapters = new Map<string, PayAdapter>();
/** Registers an adapter for an EXISTING provider integration (tests: the mock). Our billing providers are refused. */
export function registerPayAdapter(a: PayAdapter) {
  if (PLATFORM_BILLING_PROVIDERS.has(a.name.toLowerCase())) throw new PayConnectionError("platform_account", `${a.name} is our own subscription billing; it can never collect a business's customers' money.`);
  adapters.set(a.name, a);
}
export const unregisterPayAdapter = (name: string) => adapters.delete(name);
export function payAdapter(name: string): PayAdapter | undefined {
  return adapters.get(name);
}
/** Adapters the owner may connect in this deployment (the screen lists them; none in production today). */
export const connectableAdapters = () => [...adapters.values()].map((a) => ({ name: a.name, label: a.label, caps: [...a.caps] }));

// ---- connections (one active per business) ------------------------------------------------------

const SCHEMA = `
CREATE TABLE IF NOT EXISTS biz_pay_connections (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  account_ref TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','disconnected')),
  granted TEXT NOT NULL DEFAULT '[]',
  webhook_secret TEXT NOT NULL DEFAULT '',
  last_error TEXT NOT NULL DEFAULT '',
  connected_by TEXT NOT NULL DEFAULT '',
  connected_at INTEGER NOT NULL,
  disconnected_by TEXT NOT NULL DEFAULT '',
  disconnected_at INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS biz_pay_connections_one ON biz_pay_connections(workspace_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS biz_pay_connections_acct ON biz_pay_connections(provider, account_ref) WHERE status = 'active';
`;
const ready = new WeakSet<DB>();
function cdb(): DB {
  const d = db();
  if (!ready.has(d)) {
    d.exec(SCHEMA);
    ready.add(d);
  }
  return d;
}

export type ConnectionRow = {
  id: string;
  workspace_id: string;
  provider: string;
  account_ref: string;
  status: "active" | "disconnected";
  granted: string;
  webhook_secret: string;
  last_error: string;
  connected_by: string;
  connected_at: number;
  disconnected_by: string;
  disconnected_at: number;
};

export const activeConnection = (ws: string) => cdb().prepare("SELECT * FROM biz_pay_connections WHERE workspace_id = ? AND status = 'active'").get(ws) as ConnectionRow | undefined;
const latestConnection = (ws: string) => cdb().prepare("SELECT * FROM biz_pay_connections WHERE workspace_id = ? ORDER BY connected_at DESC, rowid DESC LIMIT 1").get(ws) as ConnectionRow | undefined;
export const connectionById = (id: string) => cdb().prepare("SELECT * FROM biz_pay_connections WHERE id = ?").get(id) as ConnectionRow | undefined;

const CARDY = /\b(?:\d[ -]?){13,19}\b|cvv|cvc|expiry|scadenza/i;

/**
 * The OWNER connects the business's own account at a supported provider. Refused: an unknown provider (no
 * new integrations), our billing providers or merchant ids, an account another business already connected,
 * anything that looks like card data. The webhook secret is returned once and stored sealed.
 */
export function connectPayProvider(ws: string, input: { provider: string; account_ref: string; granted?: PayCap[] }, actor = "") {
  const provider = String(input.provider ?? "").trim();
  const account = String(input.account_ref ?? "").trim();
  if (PLATFORM_BILLING_PROVIDERS.has(provider.toLowerCase())) throw new PayConnectionError("platform_account", `${provider} is the platform's own subscription billing, not a collection provider for your customers.`);
  const a = adapters.get(provider);
  if (!a) throw new PayConnectionError("unknown_provider", `"${provider}" is not a supported payment provider here. No new provider is connected without the platform owner's decision.`);
  if (!account || account.length > 120 || CARDY.test(account)) throw new PayConnectionError("bad_input", "Give the business's account id at the provider (never card details).");
  if (platformAccounts().includes(account.toLowerCase())) throw new PayConnectionError("platform_account", "That account belongs to the platform's own billing: a business can only connect its own provider account.");
  if (!sealReady()) throw new PayConnectionError("no_sealing_key", "No sealing key configured: nothing is stored.");
  const d = cdb();
  if (activeConnection(ws)) throw new PayConnectionError("already_connected", "A payment provider is already connected: disconnect it first.");
  const taken = d.prepare("SELECT workspace_id FROM biz_pay_connections WHERE provider = ? AND account_ref = ? AND status = 'active'").get(provider, account) as { workspace_id: string } | undefined;
  if (taken) throw new PayConnectionError("account_taken", "This provider account is already connected to another business.");
  const granted = (input.granted?.length ? input.granted : [...a.caps]).filter((c) => (PAY_CAPS as readonly string[]).includes(c) && a.caps.includes(c));
  const secret = crypto.randomBytes(32).toString("hex");
  const id = `bpc_${crypto.randomBytes(8).toString("hex")}`;
  d.prepare("INSERT INTO biz_pay_connections (id, workspace_id, provider, account_ref, status, granted, webhook_secret, connected_by, connected_at) VALUES (?,?,?,?, 'active', ?,?,?,?)").run(
    id,
    ws,
    provider,
    account,
    JSON.stringify(granted),
    seal(secret),
    actor,
    now()
  );
  logActivity(ws, "integration", `payments:${provider} connected`);
  return { id, provider, granted, webhook_path: `/api/pay-hooks/c/${id}`, webhook_secret: secret };
}

/** The owner disconnects: no new link, no update is accepted any more; the webhook secret is wiped; history stays. */
export function disconnectPayProvider(ws: string, actor = "") {
  const c = activeConnection(ws);
  if (!c) throw new PayConnectionError("not_connected", "No payment provider is connected.");
  cdb().prepare("UPDATE biz_pay_connections SET status = 'disconnected', webhook_secret = '', disconnected_by = ?, disconnected_at = ? WHERE id = ?").run(actor, now(), c.id);
  logActivity(ws, "integration", `payments:${c.provider} disconnected`);
  return { id: c.id, provider: c.provider };
}

/** The owner narrows (or widens up to the adapter's own list) what the system may do with the provider. */
export function setGrantedCaps(ws: string, granted: PayCap[]) {
  const c = activeConnection(ws);
  if (!c) throw new PayConnectionError("not_connected", "No payment provider is connected.");
  const a = adapters.get(c.provider);
  const g = granted.filter((x) => (PAY_CAPS as readonly string[]).includes(x) && (!a || a.caps.includes(x)));
  cdb().prepare("UPDATE biz_pay_connections SET granted = ? WHERE id = ?").run(JSON.stringify(g), c.id);
  return g;
}

export function noteConnectionError(ws: string, msg: string) {
  cdb().prepare("UPDATE biz_pay_connections SET last_error = ? WHERE workspace_id = ? AND status = 'active'").run(msg.slice(0, 200), ws);
}

// ---- capabilities ------------------------------------------------------------------------------

export type CollectionState = "none" | "active" | "unavailable" | "disconnected";
export type Capabilities = {
  state: CollectionState;
  provider: string;
  label: string;
  connection_id: string;
  /** What the system may do through the provider NOW (empty unless state is active). */
  caps: PayCap[];
  /** What the owner allowed / the adapter supports, for the screen. */
  granted: PayCap[];
  supported: PayCap[];
  /** Documents (receipts, invoices) in the business's own accounting system (invoicing.ts), when connected. */
  documents_via: string;
  /** Always available without a provider. */
  manual: string[];
};

export const MANUAL_ABILITIES = ["debts and payment requests", "payments the owner records by hand", "payment reminders (through the outbox and the owner's approval)", "balances", "financial reports"];

export function capabilitiesOf(ws: string): Capabilities {
  const docs = (() => {
    try {
      return (db().prepare("SELECT provider FROM invoice_accounts WHERE workspace_id = ?").get(ws) as { provider: string } | undefined)?.provider ?? "";
    } catch {
      return "";
    }
  })();
  const base = { documents_via: docs, manual: MANUAL_ABILITIES };
  const c = activeConnection(ws);
  if (!c) {
    const last = latestConnection(ws);
    return { ...base, state: last ? "disconnected" : "none", provider: last?.provider ?? "", label: last ? (adapters.get(last.provider)?.label ?? last.provider) : "", connection_id: last?.id ?? "", caps: [], granted: [], supported: [] };
  }
  const a = adapters.get(c.provider);
  const granted = JSON.parse(c.granted || "[]") as PayCap[];
  const supported = a ? [...a.caps] : [];
  const up = !!a && (a.available ? a.available() : true);
  const caps = up ? supported.filter((x) => granted.includes(x)) : [];
  return { ...base, state: up ? "active" : "unavailable", provider: c.provider, label: a?.label ?? c.provider, connection_id: c.id, caps, granted, supported };
}

export const canCollect = (ws: string, cap: PayCap) => capabilitiesOf(ws).caps.includes(cap);

/** Why a link can't be made now; "" when it can. */
export function linkBlock(ws: string): string {
  const c = capabilitiesOf(ws);
  if (c.state === "none") return "No payment provider is connected for this business: we never collect money ourselves. The owner records payments when they arrive (cash, transfer...), and reminders can name only the payment methods the owner set in the business profile.";
  if (c.state === "disconnected") return `The business disconnected its payment provider (${c.label}): no payment links. The owner records payments by hand.`;
  if (c.state === "unavailable") return `The business's payment provider (${c.label}) is not available right now: no payment link can be made. Tell the owner; payments can still be recorded by hand.`;
  if (!c.caps.includes("links")) return `The business's provider (${c.label}) is connected, but creating payment links is not ${c.supported.includes("links") ? "allowed by the owner" : "supported by it"}.`;
  return "";
}

/** The adapter and the business's own account for a link, or the reason there is none. */
export function linkTarget(ws: string): { adapter: PayAdapter; account: string; provider: string } | { block: string } {
  const block = linkBlock(ws);
  if (block) return { block };
  const c = activeConnection(ws)!;
  const a = adapters.get(c.provider)!;
  if (!a.createLink) return { block: `The provider (${a.label}) adapter has no payment links.` };
  return { adapter: a, account: c.account_ref, provider: c.provider };
}

/**
 * One line for agents: exactly what this business can do about collecting money, and what must never be
 * offered. Put at the top of payment tool results.
 */
export function capabilityLine(ws: string): string {
  const c = capabilitiesOf(ws);
  const docs = c.documents_via ? ` Receipts/invoices: issued in the business's own ${c.documents_via} account.` : "";
  if (c.state === "active" && c.caps.length) {
    const no = PAY_CAPS.filter((x) => !c.caps.includes(x)).map((x) => CAP_WORDS[x]);
    return `[Collection: the business's own ${c.label} account is connected; money goes straight to the business. Through it the system may: ${c.caps.map((x) => CAP_WORDS[x]).join(", ")}.${no.length ? ` NOT available: ${no.join(", ")}.` : ""}${docs} Never ask for card details.]`;
  }
  const why = c.state === "unavailable" ? `the business's provider (${c.label}) is unavailable now` : c.state === "disconnected" ? `the business disconnected its provider (${c.label})` : c.state === "active" ? `the owner allowed nothing through ${c.label}` : "no payment provider is connected";
  return `[Collection: ${why}. The platform never collects money itself. Available: ${MANUAL_ABILITIES.join(", ")}; for how to pay, only the payment methods the owner wrote in the business profile. Never invent a payment link, account/IBAN details or an online payment option; never say a payment was processed online.${docs} Never ask for card details.]`;
}

// ---- verified updates --------------------------------------------------------------------------

export function signHook(raw: string, secret: string) {
  return crypto.createHmac("sha256", secret).update(raw).digest("hex");
}

/**
 * A provider update for one connection. Refused unless the connection is active, the signature is made with
 * THAT connection's own secret, and the event's account is the account the business connected.
 */
export function verifyConnectionHook(connId: string, raw: string, sig: string | undefined, account: string): { ok: true; conn: ConnectionRow } | { ok: false; status: number; reason: string } {
  const c = connectionById(connId);
  if (!c) return { ok: false, status: 404, reason: "no such connection" };
  if (c.status !== "active" || !c.webhook_secret) return { ok: false, status: 410, reason: "the business disconnected this provider" };
  const a = adapters.get(c.provider);
  if (!a || !a.caps.includes("updates")) return { ok: false, status: 404, reason: "this provider sends no updates here" };
  if (!(JSON.parse(c.granted || "[]") as string[]).includes("updates")) return { ok: false, status: 403, reason: "the owner did not allow payment updates from this provider" };
  let secret = "";
  try {
    secret = unseal(c.webhook_secret);
  } catch {
    return { ok: false, status: 401, reason: "bad signature" };
  }
  if (!sig) return { ok: false, status: 401, reason: "bad signature" };
  const want = Buffer.from(signHook(raw, secret));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return { ok: false, status: 401, reason: "bad signature" };
  if (account !== c.account_ref) return { ok: false, status: 422, reason: "the event's account is not the account this business connected" };
  return { ok: true, conn: c };
}
