import crypto from "node:crypto";
import { db, now, logActivity } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { workspaceLocale, wsText } from "../locale";
import { PRICES, type PlanKey } from "../../shared/plans";
import { sendMail } from "../mailer";

/**
 * Subscriptions through Cardcom (Israel), API v11:
 *  1. Checkout: a Cardcom payment page (LowProfile/Create, ChargeAndCreateToken) charges the first month
 *     and keeps a card token; Cardcom issues and e-mails the tax invoice-receipt.
 *  2. Cardcom calls our webhook; we never trust its body: the deal is read back with GetLpResult
 *     (server to server) and only then the plan is switched on.
 *  3. Every month the scheduler charges the token (Transactions/Transaction, with an idempotency key),
 *     again with an invoice. A declined card is retried after a day, three times; then the business
 *     goes back to the free plan and the owner is told how to update the card.
 *  4. Cancelling keeps the plan until the end of the paid month.
 * Israeli prices in shared/plans.ts are final, VAT included: the charge is exactly the price shown.
 */

const API = "https://secure.cardcom.solutions/api/v11";
export const cardcomReady = () => Boolean(process.env.CARDCOM_TERMINAL && process.env.CARDCOM_API_NAME && ENV.publicUrl);

/** Swappable for tests. */
let fetchImpl: typeof fetch = (...a) => fetch(...a);
export const setCardcomFetch = (f: typeof fetch) => (fetchImpl = f);

async function call<T extends { ResponseCode?: number; Description?: string }>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetchImpl(`${API}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ TerminalNumber: Number(process.env.CARDCOM_TERMINAL), ApiName: process.env.CARDCOM_API_NAME, ...body }),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  if (!res.ok) throw new Error(`Cardcom ${res.status}: ${data.Description ?? ""}`);
  return data;
}

/** The monthly charge in shekels: the price shown, VAT included. */
export const chargeAmount = (plan: PlanKey) => Number(PRICES.he[plan].replace(/[^\d.]/g, ""));

const PLAN_NAME: Record<PlanKey, string> = { free: "Free", starter: "Starter", pro: "Pro", business: "Business", personal: "Personal Assistant" };

function invoice(ws: string, plan: PlanKey, amount: number) {
  const w = db().prepare("SELECT name, legal_name, vat_id FROM workspaces WHERE id = ?").get(ws) as { name: string; legal_name: string; vat_id: string };
  const owner = db()
    .prepare("SELECT u.email, u.name FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner' ORDER BY u.created_at LIMIT 1")
    .get(ws) as { email: string; name: string } | undefined;
  return {
    owner,
    document: {
      Name: (w.legal_name || w.name).slice(0, 100),
      TaxId: w.vat_id || undefined,
      Email: owner?.email,
      IsSendByEmail: Boolean(owner?.email),
      Products: [{ ProductID: `beesness-${plan}`, Description: `BEESNESS.ai ${PLAN_NAME[plan]} - מנוי חודשי`, Quantity: 1, UnitCost: amount, TotalLineCost: amount }],
    },
  };
}

type Sub = { workspace_id: string; provider: string; plan: PlanKey; token: string; card_month: number; card_year: number; last4: string; amount: number; status: "active" | "canceled" | "past_due"; period_end: number; failures: number; next_try: number };

export function subscription(ws: string) {
  return (db().prepare("SELECT * FROM subscriptions WHERE workspace_id = ?").get(ws) as Sub | undefined) ?? null;
}

const addMonth = (t: number) => {
  const d = new Date(t);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.getTime();
};

/** Creates the Cardcom payment page for a plan; returns the URL to send the owner to. */
export async function checkout(ws: string, plan: Exclude<PlanKey, "free">) {
  if (!cardcomReady()) throw new UserError("err.billingNotConfigured");
  const amount = chargeAmount(plan);
  const nonce = crypto.randomBytes(8).toString("hex");
  const { owner, document } = invoice(ws, plan, amount);
  const r = await call<{ ResponseCode: number; Description: string; LowProfileId: string; Url: string }>("/LowProfile/Create", {
    Operation: "ChargeAndCreateToken",
    ReturnValue: `${ws}:${plan}:${nonce}`,
    Amount: amount,
    ISOCoinId: 1,
    Language: workspaceLocale(ws) === "he" ? "he" : "en",
    ProductName: `BEESNESS.ai ${PLAN_NAME[plan]}`,
    SuccessRedirectUrl: `${ENV.publicUrl}/plan?paid=1`,
    FailedRedirectUrl: `${ENV.publicUrl}/plan?paid=0`,
    CancelRedirectUrl: `${ENV.publicUrl}/plan`,
    WebHookUrl: `${ENV.publicUrl}/hooks/cardcom`,
    UIDefinition: { CardOwnerEmailValue: owner?.email, CardOwnerNameValue: owner?.name, IsHideCardOwnerIdentityNumber: false },
    Document: { ...document, Language: "he" },
  });
  if (r.ResponseCode !== 0 || !r.Url) throw new Error(`Cardcom: ${r.Description}`);
  db().prepare("INSERT INTO billing_checkouts (lp_id, workspace_id, plan, amount, status, created_at, provider) VALUES (?,?,?,?, 'pending', ?, 'cardcom')").run(r.LowProfileId, ws, plan, amount, now());
  return r.Url;
}

type LpResult = {
  ResponseCode: number;
  Description: string;
  ReturnValue: string;
  TokenInfo?: { Token: string; CardYear: number; CardMonth: number } | null;
  TranzactionInfo?: { ResponseCode: number; TranzactionId: number; Last4CardDigitsString?: string; Amount: number } | null;
};

/**
 * Confirms a payment page by asking Cardcom directly (the webhook and the success redirect both land
 * here; it runs once per page). Switches the plan on and keeps the card token for the monthly charge.
 */
export async function confirm(lpId: string) {
  // Only Cardcom's own pages (a Grow process id posted here must not touch a Grow checkout).
  const row = db().prepare("SELECT * FROM billing_checkouts WHERE lp_id = ? AND provider = 'cardcom'").get(lpId) as { lp_id: string; workspace_id: string; plan: PlanKey; amount: number; status: string } | undefined;
  if (!row || row.status !== "pending") return row?.status === "paid";
  const r = await call<LpResult>("/LowProfile/GetLpResult", { LowProfileId: lpId });
  const tx = r.TranzactionInfo;
  const paid = r.ResponseCode === 0 && tx?.ResponseCode === 0 && r.ReturnValue?.startsWith(`${row.workspace_id}:${row.plan}:`) && Math.abs((tx?.Amount ?? 0) - row.amount) < 0.01;
  if (!paid) {
    if (r.ResponseCode !== 0 && ![5117, 5118, 5119].includes(r.ResponseCode)) db().prepare("UPDATE billing_checkouts SET status = 'failed' WHERE lp_id = ?").run(lpId);
    return false;
  }
  const claimed = db().prepare("UPDATE billing_checkouts SET status = 'paid' WHERE lp_id = ? AND status = 'pending'").run(lpId).changes;
  if (!claimed) return true;
  const ws = row.workspace_id;
  const t = r.TokenInfo;
  db()
    .prepare(
      `INSERT INTO subscriptions (workspace_id, plan, token, card_month, card_year, last4, amount, status, period_end, failures, next_try, created_at)
       VALUES (?,?,?,?,?,?,?, 'active', ?, 0, 0, ?)
       ON CONFLICT(workspace_id) DO UPDATE SET plan = excluded.plan, token = excluded.token, card_month = excluded.card_month, card_year = excluded.card_year,
         last4 = excluded.last4, amount = excluded.amount, status = 'active', period_end = excluded.period_end, failures = 0, next_try = 0`
    )
    .run(ws, row.plan, t?.Token ?? "", t?.CardMonth ?? 0, t?.CardYear ?? 0, tx?.Last4CardDigitsString ?? "", row.amount, addMonth(now()), now());
  db().prepare("UPDATE workspaces SET plan = ? WHERE id = ?").run(row.plan, ws);
  logActivity(ws, "plan", wsText(ws, "activity.planChanged", { plan: PLAN_NAME[row.plan] }));
  return true;
}

/** The owner cancels: the plan stays until the end of the paid month, then the business is on Free. */
export function cancel(ws: string) {
  db().prepare("UPDATE subscriptions SET status = 'canceled' WHERE workspace_id = ? AND status = 'active'").run(ws);
  return subscription(ws);
}

function endSubscription(ws: string) {
  db().prepare("UPDATE workspaces SET plan = 'free' WHERE id = ?").run(ws);
  db().prepare("DELETE FROM subscriptions WHERE workspace_id = ?").run(ws);
  logActivity(ws, "plan", wsText(ws, "activity.planChanged", { plan: "Free" }));
}

/** Scheduler: monthly renewals, retries, and the end of cancelled subscriptions. */
export async function dueBilling(at = now()) {
  if (!cardcomReady()) return 0;
  const due = db().prepare("SELECT * FROM subscriptions WHERE provider = 'cardcom' AND period_end <= ? AND next_try <= ?").all(at, at) as Sub[];
  let charged = 0;
  for (const s of due) {
    if (s.status === "canceled") {
      endSubscription(s.workspace_id);
      continue;
    }
    const amount = chargeAmount(s.plan);
    const { document, owner } = invoice(s.workspace_id, s.plan, amount);
    let ok = false;
    let reason = "";
    try {
      const r = await call<{ ResponseCode: number; Description: string; TranzactionId: number }>("/Transactions/Transaction", {
        Amount: amount,
        Token: s.token,
        CardExpirationMMYY: `${String(s.card_month).padStart(2, "0")}${String(s.card_year % 100).padStart(2, "0")}`,
        ExternalUniqTranId: `${s.workspace_id}-${s.period_end}-${s.failures}`,
        ISOCoinId: 1,
        Document: { ...document, Languge: "he" },
      });
      ok = r.ResponseCode === 0;
      reason = r.Description;
    } catch (e) {
      reason = (e as Error).message;
    }
    if (ok) {
      db().prepare("UPDATE subscriptions SET period_end = ?, amount = ?, failures = 0, next_try = 0, status = 'active' WHERE workspace_id = ?").run(addMonth(s.period_end), amount, s.workspace_id);
      charged++;
      continue;
    }
    const failures = s.failures + 1;
    console.error("cardcom renewal failed:", s.workspace_id, reason);
    if (failures >= 3) {
      endSubscription(s.workspace_id);
      if (owner?.email) await sendMail({ to: owner.email, subject: wsText(s.workspace_id, "billing.endedSubject"), text: wsText(s.workspace_id, "billing.endedText", { url: `${ENV.publicUrl}/plan` }) }).catch(() => {});
    } else {
      db().prepare("UPDATE subscriptions SET failures = ?, next_try = ?, status = 'past_due' WHERE workspace_id = ?").run(failures, at + 864e5, s.workspace_id);
      if (failures === 1 && owner?.email) await sendMail({ to: owner.email, subject: wsText(s.workspace_id, "billing.failedSubject"), text: wsText(s.workspace_id, "billing.failedText", { url: `${ENV.publicUrl}/plan` }) }).catch(() => {});
    }
  }
  return charged;
}
