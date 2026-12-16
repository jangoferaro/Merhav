import crypto from "node:crypto";
import { db, now, logActivity } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { wsText } from "../locale";
import { PRICES, type PlanKey } from "../../shared/plans";
import { sendMail } from "../mailer";
import { subscription } from "./cardcom";
import { activateProduct, addonRow, assertCanBuy, type AddonRow } from "./addons";
import { isProductKey, productPrice, type ProductKey } from "../../shared/addons";

/**
 * Subscriptions through Grow (Israel) "Billing": Grow runs the monthly charge itself (a direct debit
 * on the card), issues the tax invoice-receipt every month and tells us by webhook.
 *  1. Checkout: createPaymentProcess on the business's recurring-payment page (GROW_PAGE_CODE) for
 *     the plan's price (VAT included), with the owner's name, mobile and e-mail on the invoice.
 *  2. Grow calls notifyUrl after the first charge. We don't trust that body: the process is read back
 *     with getPaymentProcessInfo, the plan is switched on, and approveTransaction is sent, as Grow requires.
 *  3. Every later month Grow sends a "recurring payment" webhook (carrying our webhook key): the paid
 *     period moves on. A failed charge sends a "failed recurring" webhook: the owner is told; if no
 *     successful charge arrives within a week of the period end, the direct debit is cancelled and the
 *     business is on Free.
 *  4. Cancelling stops the direct debit at Grow at once; the plan stays until the end of the paid month.
 * Settings: GROW_USER_ID, GROW_PAGE_CODE, GROW_WEBHOOK_KEY, GROW_ENV=production (else the sandbox).
 */

export const growReady = () => Boolean(process.env.GROW_USER_ID && process.env.GROW_PAGE_CODE && ENV.publicUrl);
const base = () => (process.env.GROW_ENV === "production" ? "https://secure.meshulam.co.il" : "https://sandbox.meshulam.co.il") + "/api/light/server/1.0";

/** Swappable for tests. */
let fetchImpl: typeof fetch = (...a) => fetch(...a);
export const setGrowFetch = (f: typeof fetch) => (fetchImpl = f);

type GrowRes<T> = { status: number | string; err: "" | { id: number; message: string }; data: T };

async function call<T>(method: string, fields: Record<string, string | number | undefined>): Promise<T> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== "") form.append(k, String(v));
  const res = await fetchImpl(`${base()}/${method}`, { method: "POST", body: form });
  const r = (await res.json().catch(() => ({ status: 0, err: { id: res.status, message: "bad response" }, data: "" }))) as GrowRes<T>;
  if (String(r.status) !== "1") throw new Error(`Grow ${method}: ${typeof r.err === "object" ? `${r.err.id} ${r.err.message}` : res.status}`);
  return r.data;
}

const PLAN_NAME: Record<PlanKey, string> = { free: "Free", starter: "Starter", pro: "Pro", business: "Business", personal: "Personal Assistant" };
export const growAmount = (plan: PlanKey) => Number(PRICES.he[plan].replace(/[^\d.]/g, ""));

/** Grow refuses special characters in its fields: letters (Hebrew or Latin), digits, spaces, @ . - only. */
const clean = (s: string) => s.replace(/[^\p{L}\p{N} @.\-]/gu, " ").replace(/\s+/g, " ").trim();

/** Israeli mobile in the form Grow wants (05XXXXXXXX), or "" when it isn't one. */
export function israeliMobile(raw: string) {
  const d = raw.replace(/\D/g, "").replace(/^972/, "0");
  return /^05\d{8}$/.test(d) ? d : "";
}

/** Creates Grow's payment page for a plan; returns its URL. */
export async function growCheckout(ws: string, plan: Exclude<PlanKey, "free">, payer: { fullName: string; phone: string; email: string }) {
  return createProcess(ws, plan, growAmount(plan), `BEESNESS ${PLAN_NAME[plan]} מנוי חודשי`, payer);
}

/** An add-on or bundle: a direct debit of its own, beside the plan's. */
export async function growAddonCheckout(ws: string, product: ProductKey, payer: { fullName: string; phone: string; email: string }) {
  assertCanBuy(ws, product);
  return createProcess(ws, `addon:${product}`, productPrice(product, "he"), `BEESNESS תוספת ${product} חודשי`, payer);
}

/** `code`: a plan key, or "addon:<product>". */
async function createProcess(ws: string, code: string, amount: number, description: string, payer: { fullName: string; phone: string; email: string }) {
  if (!growReady()) throw new UserError("err.billingNotConfigured");
  const phone = israeliMobile(payer.phone);
  const fullName = clean(payer.fullName);
  if (!phone || fullName.split(" ").length < 2) throw new UserError("billing.payerDetails", undefined, 400);
  const w = db().prepare("SELECT name, legal_name, vat_id FROM workspaces WHERE id = ?").get(ws) as { name: string; legal_name: string; vat_id: string };
  const nonce = crypto.randomBytes(6).toString("hex");
  const data = await call<{ processId: string; processToken: string; url: string }>("createPaymentProcess", {
    pageCode: process.env.GROW_PAGE_CODE,
    userId: process.env.GROW_USER_ID,
    sum: amount,
    successUrl: `${ENV.publicUrl}/plan?paid=1`,
    cancelUrl: `${ENV.publicUrl}/plan`,
    description: clean(description),
    "pageField[fullName]": fullName,
    "pageField[phone]": phone,
    "pageField[email]": payer.email,
    "pageField[invoiceName]": clean(w.legal_name || w.name).slice(0, 80),
    "pageField[invoiceLicenseNumber]": w.vat_id.replace(/\D/g, "") || undefined,
    cField1: ws.replace(/-/g, ""),
    cField2: code,
    cField3: nonce,
    notifyUrl: `${ENV.publicUrl}/hooks/grow/notify`,
  });
  db()
    .prepare("INSERT INTO billing_checkouts (lp_id, workspace_id, plan, amount, status, created_at, provider, token) VALUES (?,?,?,?, 'pending', ?, 'grow', ?)")
    .run(String(data.processId), ws, code, amount, now(), data.processToken);
  return data.url;
}

type Tx = Record<string, string>;
const safeEqual = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const addMonth = (t: number) => {
  const d = new Date(t);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.getTime();
};

/**
 * The first charge: read back from Grow (never from the notification body), switch the plan on, keep
 * what is needed to manage the direct debit, and acknowledge with approveTransaction. Runs once per process.
 */
export async function growConfirm(processId: string, notified: Tx = {}) {
  const row = db().prepare("SELECT * FROM billing_checkouts WHERE lp_id = ? AND provider = 'grow'").get(processId) as
    | { workspace_id: string; plan: string; amount: number; status: string; token: string }
    | undefined;
  // The direct-debit id, the one key monthly renewals are matched by, comes only from a notification
  // that carries this checkout's processToken (a secret only Grow and we hold): the notify URL is
  // public, and an id from anyone else could tie someone's renewals to the wrong business.
  const ddId = row && notified.processToken && safeEqual(String(notified.processToken), row.token) ? String(notified.directDebitId ?? "").replace(/\D/g, "") : "";
  if (row?.status === "paid" && ddId) {
    // Confirmed already (the owner came back from the payment page before Grow's notification): fill in the id now.
    const product = row.plan.startsWith("addon:") ? row.plan.slice(6) : null;
    if (product) db().prepare("UPDATE addon_subscriptions SET ext_id = ? WHERE workspace_id = ? AND product = ? AND provider = 'grow' AND ext_id = ''").run(ddId, row.workspace_id, product);
    else db().prepare("UPDATE subscriptions SET ext_id = ? WHERE workspace_id = ? AND provider = 'grow' AND ext_id = ''").run(ddId, row.workspace_id);
  }
  if (!row || row.status !== "pending") return row?.status === "paid";
  const info = await call<{ transactions?: Tx[] }>("getPaymentProcessInfo", { pageCode: process.env.GROW_PAGE_CODE, processId, processToken: row.token });
  const tx = (info.transactions ?? []).find((t) => t.statusCode === "2" && Math.abs(Number(t.sum) - row.amount) < 0.01);
  if (!tx) return false;
  const claimed = db().prepare("UPDATE billing_checkouts SET status = 'paid' WHERE lp_id = ? AND status = 'pending'").run(processId).changes;
  if (!claimed) return true;
  const ws = row.workspace_id;
  const product = row.plan.startsWith("addon:") ? row.plan.slice(6) : null;
  if (product !== null) {
    if (isProductKey(product)) {
      const prev = addonRow(ws, product);
      activateProduct(ws, product, row.amount, { provider: "grow", ext_id: tx.directDebitId ?? ddId, tx_id: tx.transactionId, tx_token: tx.transactionToken, asmachta: tx.asmachta }, addMonth(now()));
      logActivity(ws, "plan", wsText(ws, "activity.addonOn", { addon: wsText(ws, `addons.${product}.name` as never) }));
      if (prev?.provider === "grow" && prev.tx_id && prev.tx_id !== tx.transactionId) await stopDirectDebit(prev).catch((e) => console.error("grow: old add-on debit:", (e as Error).message));
    }
    await approve(tx, processId, row.token);
    return true;
  }
  const plan = row.plan as PlanKey;
  const old = subscription(ws) as (ReturnType<typeof subscription> & { tx_id?: string; tx_token?: string; asmachta?: string }) | null;
  db()
    .prepare(
      `INSERT INTO subscriptions (workspace_id, plan, token, card_month, card_year, last4, amount, status, period_end, failures, next_try, created_at, provider, ext_id, tx_id, tx_token, asmachta)
       VALUES (?,?,'',0,0,?,?, 'active', ?, 0, 0, ?, 'grow', ?, ?, ?, ?)
       ON CONFLICT(workspace_id) DO UPDATE SET plan = excluded.plan, last4 = excluded.last4, amount = excluded.amount, status = 'active', period_end = excluded.period_end,
         failures = 0, provider = 'grow', ext_id = excluded.ext_id, tx_id = excluded.tx_id, tx_token = excluded.tx_token, asmachta = excluded.asmachta`
    )
    .run(ws, plan, tx.cardSuffix ?? "", row.amount, addMonth(now()), now(), tx.directDebitId ?? ddId, tx.transactionId, tx.transactionToken, tx.asmachta);
  db().prepare("UPDATE workspaces SET plan = ? WHERE id = ?").run(plan, ws);
  logActivity(ws, "plan", wsText(ws, "activity.planChanged", { plan: PLAN_NAME[plan] }));
  // A plan change made a new direct debit: the old one stops.
  if (old?.provider === "grow" && old.tx_id && old.tx_id !== tx.transactionId) await stopDirectDebit(old).catch((e) => console.error("grow: old direct debit:", (e as Error).message));
  await approve(tx, processId, row.token);
  return true;
}

/** Grow asks for an acknowledgement of every first charge (the charge stands even if this fails). */
async function approve(tx: Tx, processId: string, processToken: string) {
  await call("approveTransaction", {
    pageCode: process.env.GROW_PAGE_CODE,
    transactionId: tx.transactionId,
    transactionToken: tx.transactionToken,
    transactionTypeId: tx.transactionTypeId,
    paymentType: tx.paymentType,
    sum: tx.sum,
    firstPaymentSum: tx.firstPaymentSum,
    periodicalPaymentSum: tx.periodicalPaymentSum,
    paymentsNum: tx.paymentsNum,
    allPaymentsNum: tx.allPaymentsNum,
    paymentDate: tx.paymentDate,
    asmachta: tx.asmachta,
    description: tx.description,
    fullName: tx.fullName,
    payerPhone: tx.payerPhone,
    payerEmail: tx.payerEmail,
    cardSuffix: tx.cardSuffix,
    cardType: tx.cardType,
    cardTypeCode: tx.cardTypeCode,
    cardBrand: tx.cardBrand,
    cardBrandCode: tx.cardBrandCode,
    cardExp: tx.cardExp,
    processId,
    processToken,
  }).catch((e) => console.error("grow approveTransaction:", (e as Error).message));
}

type GrowSub = NonNullable<ReturnType<typeof subscription>> & { provider?: string; ext_id?: string; tx_id?: string; tx_token?: string; asmachta?: string };

async function stopDirectDebit(s: { tx_id?: string; tx_token?: string; asmachta?: string }) {
  await call("updateDirectDebit", { userId: process.env.GROW_USER_ID, transactionId: s.tx_id, transactionToken: s.tx_token, asmachta: s.asmachta, changeStatus: 2 });
}

/** The owner cancels: Grow stops charging now; the plan stays until the end of the paid month. */
export async function growCancel(ws: string) {
  const s = subscription(ws) as GrowSub | null;
  if (!s || s.provider !== "grow" || s.status === "canceled") return;
  await stopDirectDebit(s);
  db().prepare("UPDATE subscriptions SET status = 'canceled' WHERE workspace_id = ?").run(ws);
}

const keyOk = (given: unknown) => {
  const want = process.env.GROW_WEBHOOK_KEY ?? "";
  const g = String(given ?? "");
  return Boolean(want) && g.length === want.length && crypto.timingSafeEqual(Buffer.from(g), Buffer.from(want));
};

/**
 * Grow's account webhooks (set up with Grow support, with our key): a monthly charge went through
 * (the paid period moves on) or failed (the owner is told). Anything else is ignored.
 */
export async function growWebhook(body: Record<string, unknown>) {
  if (!keyOk(body.webhookKey ?? body.webhook_key)) return "ignored";
  const ddId = String(body.directDebitId ?? body.regular_payment_id ?? "").replace(/\D/g, "");
  if (!ddId) return "ignored";
  const s = db().prepare("SELECT * FROM subscriptions WHERE provider = 'grow' AND ext_id = ?").get(ddId) as GrowSub | undefined;
  if (!s) return addonWebhook(ddId, body);
  if (body.directDebitId !== undefined && body.paymentSum !== undefined) {
    // A monthly charge succeeded: one more month, from the end of the current one. Only near the end
    // of the paid month, so a replayed notification can't stack months.
    if (s.period_end > now() + 20 * 864e5) return "ignored";
    db().prepare("UPDATE subscriptions SET period_end = ?, failures = 0, status = CASE WHEN status = 'canceled' THEN 'canceled' ELSE 'active' END WHERE workspace_id = ?").run(addMonth(Math.max(s.period_end, now() - 5 * 864e5)), s.workspace_id);
    return "renewed";
  }
  // A failed monthly charge (Grow retries on its side).
  const first = s.failures === 0;
  db().prepare("UPDATE subscriptions SET failures = failures + 1, status = CASE WHEN status = 'canceled' THEN 'canceled' ELSE 'past_due' END WHERE workspace_id = ?").run(s.workspace_id);
  if (first) {
    const owner = db().prepare("SELECT u.email FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner' LIMIT 1").get(s.workspace_id) as { email: string } | undefined;
    if (owner) await sendMail({ to: owner.email, subject: wsText(s.workspace_id, "billing.failedSubject"), text: wsText(s.workspace_id, "billing.failedText", { url: `${ENV.publicUrl}/plan` }) }).catch(() => {});
  }
  return "failed";
}

/** Scheduler: a cancelled plan ends at its period end; an unpaid one a week after it (direct debit stopped). */
export async function dueGrow(at = now()) {
  const rows = db().prepare("SELECT * FROM subscriptions WHERE provider = 'grow' AND period_end <= ?").all(at) as GrowSub[];
  let ended = 0;
  for (const s of rows) {
    const unpaid = s.status !== "canceled" && at > s.period_end + 7 * 864e5;
    if (s.status !== "canceled" && !unpaid) continue;
    if (unpaid) await stopDirectDebit(s).catch((e) => console.error("grow stop:", (e as Error).message));
    db().prepare("UPDATE workspaces SET plan = 'free' WHERE id = ?").run(s.workspace_id);
    db().prepare("DELETE FROM subscriptions WHERE workspace_id = ?").run(s.workspace_id);
    logActivity(s.workspace_id, "plan", wsText(s.workspace_id, "activity.planChanged", { plan: "Free" }));
    if (unpaid) {
      const owner = db().prepare("SELECT u.email FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.role = 'owner' LIMIT 1").get(s.workspace_id) as { email: string } | undefined;
      if (owner) await sendMail({ to: owner.email, subject: wsText(s.workspace_id, "billing.endedSubject"), text: wsText(s.workspace_id, "billing.endedText", { url: `${ENV.publicUrl}/plan` }) }).catch(() => {});
    }
    ended++;
  }
  return ended;
}

/** The owner cancels an add-on: Grow stops charging now; it stays on until the end of the paid month. */
export async function growCancelAddon(ws: string, product: ProductKey) {
  const r = addonRow(ws, product);
  if (!r || r.status === "canceled" || r.status === "ended") return;
  if (r.provider === "grow") await stopDirectDebit(r);
  db().prepare("UPDATE addon_subscriptions SET status = 'canceled' WHERE workspace_id = ? AND product = ?").run(ws, product);
}

/** An add-on's monthly charge went through (one more month) or failed (marked; the scheduler ends it a week later). */
function addonWebhook(ddId: string, body: Record<string, unknown>) {
  const r = db().prepare("SELECT * FROM addon_subscriptions WHERE provider = 'grow' AND ext_id = ?").get(ddId) as AddonRow | undefined;
  if (!r) return "unknown";
  if (body.directDebitId !== undefined && body.paymentSum !== undefined) {
    if (r.period_end > now() + 20 * 864e5) return "ignored";
    db()
      .prepare("UPDATE addon_subscriptions SET period_end = ?, failures = 0, status = CASE WHEN status = 'canceled' THEN 'canceled' ELSE 'active' END WHERE workspace_id = ? AND product = ?")
      .run(addMonth(Math.max(r.period_end, now() - 5 * 864e5)), r.workspace_id, r.product);
    return "renewed";
  }
  db().prepare("UPDATE addon_subscriptions SET failures = failures + 1, status = CASE WHEN status = 'canceled' THEN 'canceled' ELSE 'past_due' END WHERE workspace_id = ? AND product = ?").run(r.workspace_id, r.product);
  return "failed";
}

/** Scheduler: a cancelled add-on ends at its period end; an unpaid one a week after it (direct debit stopped). */
export async function dueGrowAddons(at = now()) {
  const rows = db().prepare("SELECT * FROM addon_subscriptions WHERE provider = 'grow' AND status != 'ended' AND period_end <= ?").all(at) as AddonRow[];
  let ended = 0;
  for (const r of rows) {
    const unpaid = r.status !== "canceled" && at > r.period_end + 7 * 864e5;
    if (r.status !== "canceled" && !unpaid) continue;
    if (unpaid) await stopDirectDebit(r).catch((e) => console.error("grow stop add-on:", (e as Error).message));
    db().prepare("UPDATE addon_subscriptions SET status = 'ended' WHERE workspace_id = ? AND product = ?").run(r.workspace_id, r.product);
    ended++;
  }
  return ended;
}
