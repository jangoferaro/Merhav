import crypto from "node:crypto";
import { db, logActivity, now } from "../db";
import { ENV } from "../env";
import { UserError } from "../errors";
import { workspaceLocale, wsText } from "../locale";
import { sendMail } from "../mailer";
import { PRICES, SITE_PRICE, type PlanKey } from "../../shared/plans";
import { isProductKey, productPrice, type ProductKey } from "../../shared/addons";
import { activateProduct, addonRow, assertCanBuy, type AddonRow } from "./addons";
import { billingNotice } from "./billingNotice";
import { subscription } from "./cardcom";
import { ownerEmail } from "./ownerline";
import { giveFiles } from "./siteFiles";

/**
 * Payments in Italy through Paddle Billing. Paddle is the seller towards the business (merchant of record): it charges
 * the card, adds the VAT, sends the invoice and pays us out.
 *  1. Checkout: a transaction with our own price (nothing to keep in a catalogue there), paid on /paga, a page of ours
 *     that opens Paddle's window (it also serves the links in Paddle's e-mails, so it needs no sign-in).
 *  2. A webhook (signed) or the owner coming back only says "look now": what counts is read from Paddle every time, so
 *     events that come late, twice or in the wrong order change nothing.
 *  3. Paddle renews by itself. A charge that fails: the owner is told; a week unpaid, and it ends.
 *  4. Another plan: the running subscription moves, and only the difference for the days left is charged.
 *  5. Cancelling: no more charges, and the plan stays until the end of the paid month.
 * Settings: PADDLE_API_KEY, PADDLE_CLIENT_TOKEN, PADDLE_WEBHOOK_SECRET. The key itself says whether it is the sandbox.
 */
const KEYS = ["PADDLE_API_KEY", "PADDLE_CLIENT_TOKEN", "PADDLE_WEBHOOK_SECRET"] as const;
export const paddleReady = () => Boolean(ENV.publicUrl && KEYS.every((k) => process.env[k]));
/** Prices are in euros: only a business of the Italian market pays here. */
export const paddleFor = (ws: string) => paddleReady() && workspaceLocale(ws) === "it";
export const paddleSandbox = () => /sdbx/.test(process.env.PADDLE_API_KEY ?? "");
const base = () => (paddleSandbox() ? "https://sandbox-api.paddle.com" : "https://api.paddle.com");

/** Swappable for tests. */
let fetchImpl: typeof fetch = (...a) => fetch(...a);
export const setPaddleFetch = (f: typeof fetch) => (fetchImpl = f);

class PaddleError extends Error {
  constructor(what: string, public status: number, public code: string) {
    super(`Paddle ${what}: ${status} ${code}`);
  }
}
async function call<T>(method: "GET" | "POST" | "PATCH", path: string, body?: object): Promise<T> {
  const res = await fetchImpl(base() + path, {
    method,
    headers: { Authorization: `Bearer ${process.env.PADDLE_API_KEY}`, "Paddle-Version": "1", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const r = (await res.json().catch(() => ({}))) as { data?: T; error?: { code?: string } };
  if (!res.ok || !r.data) throw new PaddleError(`${method} ${path.split("?")[0]}`, res.status, r.error?.code ?? "no answer");
  return r.data;
}

type Totals = { subtotal: string; total: string; grand_total?: string };
type Tx = { id: string; status: string; currency_code: string; subscription_id: string | null; details?: { totals?: Totals }; checkout?: { url: string | null } | null; payments?: { status: string; method_details?: { card?: { last4?: string } | null } | null }[] };
type Sub = { id: string; status: "active" | "trialing" | "past_due" | "paused" | "canceled"; current_billing_period: { starts_at: string; ends_at: string } | null; scheduled_change: { action: string } | null; recurring_transaction_details?: { totals?: Totals } | null };
type PlanRow = NonNullable<ReturnType<typeof subscription>> & { ext_id: string };

const PLAN_NAME: Record<PlanKey, string> = { free: "Free", starter: "Starter", pro: "Pro", business: "Business", personal: "Personal Assistant" };
type PaidPlan = Exclude<PlanKey, "free">;
/** What can be bought: a plan, an add-on, or the files of the site (once). */
export type PaddleItem = PaidPlan | `addon:${ProductKey}` | "site";
const number = (s: string) => Number(s.replace(/[^\d.]/g, ""));

function priced(ws: string, item: PaddleItem) {
  if (item === "site") return { amount: number(SITE_PRICE.it), name: wsText(ws, "plan.name.site"), monthly: false };
  if (item.startsWith("addon:")) {
    const k = item.slice(6) as ProductKey;
    return { amount: productPrice(k, "it"), name: wsText(ws, `addons.${k}.name` as never) as string, monthly: true };
  }
  return { amount: number(PRICES.it[item as PaidPlan]), name: `AIGENTI ${PLAN_NAME[item as PaidPlan]}`, monthly: true };
}
/** Our price goes with every sale; the VAT comes on top of it, as the site says. */
function itemsOf(ws: string, item: PaddleItem) {
  const p = priced(ws, item);
  return [
    {
      quantity: 1,
      price: {
        description: p.name,
        name: p.name,
        unit_price: { amount: String(Math.round(p.amount * 100)), currency_code: "EUR" },
        billing_cycle: p.monthly ? { interval: "month", frequency: 1 } : null,
        tax_mode: "external",
        quantity: { minimum: 1, maximum: 1 },
        // "standard" works on every account; another category has to be approved by Paddle first.
        product: { name: p.name, tax_category: process.env.PADDLE_TAX_CATEGORY || "standard" },
      },
    },
  ];
}

/** Opens a sale; returns the address of the payment page. */
export async function paddleCheckout(ws: string, item: PaddleItem) {
  if (!paddleFor(ws)) throw new UserError("err.billingNotConfigured");
  if (item.startsWith("addon:")) {
    const k = item.slice(6) as ProductKey, had = addonRow(ws, k);
    assertCanBuy(ws, k);
    // Cancelled, and the month that is paid for is not over: it simply goes on.
    if (had?.provider === "paddle" && had.status === "canceled" && had.period_end > now() && (await goOn(had.ext_id))) {
      await paddleSync(had.ext_id);
      return `${ENV.publicUrl}/plan`;
    }
  }
  const tx = await call<Tx>("POST", "/transactions", { items: itemsOf(ws, item), currency_code: "EUR", collection_mode: "automatic", custom_data: { workspace_id: ws, item }, checkout: { url: `${ENV.publicUrl}/paga` } });
  if (!tx.checkout?.url) throw new Error("Paddle: no payment page");
  db().prepare("INSERT INTO billing_checkouts (lp_id, workspace_id, plan, amount, status, created_at, provider) VALUES (?,?,?,?, 'pending', ?, 'paddle')").run(tx.id, ws, item, priced(ws, item).amount, now());
  return tx.checkout.url;
}

const readSub = (id: string) => call<Sub>("GET", `/subscriptions/${encodeURIComponent(id)}?include=recurring_transaction_details`);
const cents = (s: string | undefined) => Number(s ?? NaN) / 100;
const periodEnd = (s: Sub) => Date.parse(s.current_billing_period?.ends_at ?? "") || now();
/** What the next month costs, VAT included; before Paddle says, our own price. */
const monthly = (s: Sub, ours: number) => cents(s.recurring_transaction_details?.totals?.total) || ours;
/** Something only a person can put right: we hear of it at once. */
async function tellUs(what: string) {
  console.error("paddle:", what);
  for (const to of ENV.adminEmails) await sendMail({ to, subject: "Paddle: da controllare", text: what }).catch(() => false);
}

/** A sale of ours, read back from Paddle: once it is paid in full, what was bought is switched on (once). */
export async function paddleConfirm(txId: string) {
  const row = db().prepare("SELECT * FROM billing_checkouts WHERE lp_id = ? AND provider = 'paddle'").get(txId) as { workspace_id: string; plan: PaddleItem; amount: number; status: string } | undefined;
  if (!row || row.status !== "pending") return row?.status === "paid";
  const tx = await call<Tx>("GET", `/transactions/${encodeURIComponent(txId)}`);
  // "paid" comes a moment before "completed", when the subscription is there too.
  if (tx.status !== "completed") return false;
  const ws = row.workspace_id, item = row.plan, once = item === "site";
  if (tx.currency_code !== "EUR" || cents(tx.details?.totals?.subtotal) !== row.amount || (!once && !tx.subscription_id)) {
    if (db().prepare("UPDATE billing_checkouts SET status = 'check' WHERE lp_id = ? AND status = 'pending'").run(txId).changes) await tellUs(`${txId}: paid, but not what was sold (${ws}, ${item}, ${row.amount} EUR). Nothing was switched on.`);
    return false;
  }
  const sub = once ? null : await readSub(tx.subscription_id!);
  if (!db().prepare("UPDATE billing_checkouts SET status = 'paid' WHERE lp_id = ? AND status = 'pending'").run(txId).changes) return true;
  if (!sub) {
    await giveFiles(ws, true);
    return true;
  }
  const total = monthly(sub, row.amount);
  if (item.startsWith("addon:")) {
    const k = item.slice(6);
    if (!isProductKey(k)) return true;
    const old = addonRow(ws, k);
    activateProduct(ws, k, total, { provider: "paddle", ext_id: sub.id, tx_id: tx.id }, periodEnd(sub));
    logActivity(ws, "plan", wsText(ws, "activity.addonOn", { addon: wsText(ws, `addons.${k}.name` as never) }));
    if (old?.provider === "paddle" && old.ext_id !== sub.id) await replaced(old.ext_id);
    return true;
  }
  const plan = item as PaidPlan, old = subscription(ws) as PlanRow | null;
  const last4 = tx.payments?.find((p) => p.status === "captured")?.method_details?.card?.last4 ?? "";
  db()
    .prepare(
      `INSERT INTO subscriptions (workspace_id, plan, token, card_month, card_year, last4, amount, status, period_end, failures, next_try, created_at, provider, ext_id, tx_id)
       VALUES (?,?,'',0,0,?,?, 'active', ?, 0, 0, ?, 'paddle', ?, ?)
       ON CONFLICT(workspace_id) DO UPDATE SET plan = excluded.plan, last4 = excluded.last4, amount = excluded.amount, status = 'active', period_end = excluded.period_end,
         failures = 0, provider = 'paddle', ext_id = excluded.ext_id, tx_id = excluded.tx_id`
    )
    .run(ws, plan, last4, total, periodEnd(sub), now(), sub.id, tx.id);
  await planIs(ws, plan);
  if (old?.provider === "paddle" && old.ext_id !== sub.id) await replaced(old.ext_id);
  return true;
}
/** A subscription that another one took the place of must not charge again. */
const replaced = (id: string) => stop(id, "immediately").catch((e) => tellUs(`${id}: replaced by a new one, but still charging (${(e as Error).message}). Cancel it at Paddle.`));

async function planIs(ws: string, plan: PlanKey) {
  db().prepare("UPDATE workspaces SET plan = ? WHERE id = ?").run(plan, ws);
  logActivity(ws, "plan", wsText(ws, "activity.planChanged", { plan: PLAN_NAME[plan] }));
  if (plan === "business") await (await import("./addonCharges")).includedNow(ws);
}

/** Stops the charges at Paddle. One that is already over is no fault. */
async function stop(id: string, when: "next_billing_period" | "immediately") {
  try {
    await call("POST", `/subscriptions/${encodeURIComponent(id)}/cancel`, { effective_from: when });
  } catch (e) {
    if (e instanceof PaddleError && e.status === 404) return;
    const s = await readSub(id).catch(() => null);
    if (s?.status !== "canceled" && !(when === "next_billing_period" && s?.scheduled_change?.action === "cancel")) throw e;
  }
}

/** Takes back a cancelling that has not come into force yet. False: it is over already. */
const goOn = (id: string) =>
  call("PATCH", `/subscriptions/${encodeURIComponent(id)}`, { scheduled_change: null }).then(
    () => true,
    (e) => (console.error((e as Error).message), false)
  );

/** Another plan on the running subscription (or the same one again, after cancelling it: nothing is paid twice): the days left are counted, and the price is the new one from the next month. */
export async function paddleChange(ws: string, plan: PaidPlan) {
  const s = subscription(ws) as PlanRow | null;
  if (!paddleFor(ws) || s?.provider !== "paddle" || s.status === "past_due" || (s.status === "active" && s.plan === plan)) throw new UserError("err.forbidden");
  if (s.status === "canceled") {
    if (!(await goOn(s.ext_id))) {
      await paddleSync(s.ext_id).catch(() => {});
      throw new UserError("billing.changeFailed", undefined, 402);
    }
    db().prepare("UPDATE subscriptions SET status = 'active' WHERE workspace_id = ?").run(ws);
    if (s.plan === plan) return void (await paddleSync(s.ext_id).catch((e) => console.error((e as Error).message)));
  }
  await call("PATCH", `/subscriptions/${encodeURIComponent(s.ext_id)}`, { items: itemsOf(ws, plan), proration_billing_mode: "prorated_immediately", on_payment_failure: "prevent_change", custom_data: { workspace_id: ws, item: plan } }).catch((e) => {
    console.error((e as Error).message);
    throw new UserError("billing.changeFailed", undefined, 402);
  });
  // The change stands from here on, whatever happens to the next question.
  db().prepare("UPDATE subscriptions SET plan = ?, amount = ? WHERE workspace_id = ?").run(plan, priced(ws, plan).amount, ws);
  await planIs(ws, plan);
  await paddleSync(s.ext_id).catch((e) => console.error((e as Error).message));
}

/** Where the owner changes the card: the same payment page. */
export async function paddleCard(ws: string) {
  const s = subscription(ws) as PlanRow | null;
  if (!paddleReady() || s?.provider !== "paddle") throw new UserError("err.forbidden");
  const tx = await call<Tx>("GET", `/subscriptions/${encodeURIComponent(s.ext_id)}/update-payment-method-transaction`);
  if (!tx.checkout?.url) throw new Error("Paddle: no page for the card");
  return tx.checkout.url;
}

/** The owner cancels. `now`: the business itself is being deleted. */
export async function paddleCancel(ws: string, at: "end" | "now" = "end") {
  const s = subscription(ws) as PlanRow | null;
  if (s?.provider !== "paddle" || (s.status === "canceled" && at === "end")) return;
  await stop(s.ext_id, at === "now" || s.status === "past_due" ? "immediately" : "next_billing_period");
  if (s.status === "past_due") endPlan(ws);
  else db().prepare("UPDATE subscriptions SET status = 'canceled' WHERE workspace_id = ?").run(ws);
}
export async function paddleCancelAddon(ws: string, product: ProductKey, at: "end" | "now" = "end") {
  const r = addonRow(ws, product);
  if (r?.provider !== "paddle" || r.status === "ended" || (r.status === "canceled" && at === "end")) return;
  await stop(r.ext_id, at === "now" || r.status === "past_due" ? "immediately" : "next_billing_period");
  db().prepare("UPDATE addon_subscriptions SET status = ? WHERE workspace_id = ? AND product = ?").run(r.status === "past_due" ? "ended" : "canceled", ws, product);
}

function endPlan(ws: string) {
  db().prepare("UPDATE workspaces SET plan = 'free' WHERE id = ?").run(ws);
  db().prepare("DELETE FROM subscriptions WHERE workspace_id = ?").run(ws);
  logActivity(ws, "plan", wsText(ws, "activity.planChanged", { plan: "Free" }));
}

/** So long an unpaid month may last before it ends. */
const GRACE = 7 * 864e5;

/** A subscription of ours as it stands at Paddle now. One we don't know (an older one, another product) changes nothing. */
export async function paddleSync(id: string, at = now()) {
  const plan = db().prepare("SELECT * FROM subscriptions WHERE provider = 'paddle' AND ext_id = ?").get(id) as PlanRow | undefined;
  const addon = plan ? undefined : (db().prepare("SELECT * FROM addon_subscriptions WHERE provider = 'paddle' AND ext_id = ? AND status != 'ended'").get(id) as AddonRow | undefined);
  const row = plan ?? addon;
  if (!row) return "unknown";
  const s = await readSub(id), ws = row.workspace_id;
  const tell = (kind: "failed" | "ended") => billingNotice(ws, ownerEmail(ws) ?? undefined, kind, `${ENV.publicUrl}/plan`);
  const save = (status: string, amount: number, end: number, failures: number) =>
    addon
      ? db().prepare("UPDATE addon_subscriptions SET status = ?, amount = ?, period_end = ?, failures = ? WHERE workspace_id = ? AND product = ?").run(status, amount, end, failures, ws, addon.product)
      : db().prepare("UPDATE subscriptions SET status = ?, amount = ?, period_end = ?, failures = ? WHERE workspace_id = ?").run(status, amount, end, failures, ws);
  const over = async (unpaid: boolean) => {
    if (addon) save("ended", row.amount, row.period_end, row.failures);
    else endPlan(ws);
    if (unpaid && plan) await tell("ended");
    return "ended";
  };
  if (s.status === "canceled" || s.status === "paused") return over(row.status === "past_due");
  if (s.status === "past_due") {
    const end = periodEnd(s), since = end <= at ? end : Date.parse(s.current_billing_period?.starts_at ?? "") || at;
    if (at > since + GRACE) {
      await stop(id, "immediately");
      return over(true);
    }
    const first = row.status !== "past_due";
    save("past_due", row.amount, row.period_end, row.failures + (first ? 1 : 0));
    if (first && plan) await tell("failed");
    return "failed";
  }
  save(s.scheduled_change?.action === "cancel" ? "canceled" : "active", monthly(s, row.amount), periodEnd(s), 0);
  return "ok";
}

const looked = new Map<string, number>();
/** Scheduler: whatever is unpaid or past its end is looked up again (a message of Paddle's may have been lost), every six hours. */
export async function duePaddle(at = now()) {
  if (!paddleReady()) return 0;
  const ids = db()
    .prepare("SELECT ext_id AS id FROM subscriptions WHERE provider = 'paddle' AND (status = 'past_due' OR period_end < ?) UNION SELECT ext_id FROM addon_subscriptions WHERE provider = 'paddle' AND status != 'ended' AND (status = 'past_due' OR period_end < ?)")
    .all(at - 3600e3, at - 3600e3) as { id: string }[];
  let ended = 0;
  for (const { id } of ids) {
    if (at < (looked.get(id) ?? 0) + 6 * 3600e3) continue;
    looked.set(id, at);
    if ((await paddleSync(id, at).catch((e) => console.error((e as Error).message))) === "ended") ended++;
  }
  return ended;
}

/** "ts=…;h1=…": h1 = HMAC-SHA256(secret, `${ts}:${raw body}`). There may be more than one h1 while the secret is being changed. */
export function validPaddleSignature(raw: string, header: string | undefined, secret: string, nowSec = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  const parts = header.split(";").map((p) => p.trim()), ts = Number(parts.find((p) => p.startsWith("ts="))?.slice(3));
  if (!ts || Math.abs(nowSec - ts) > 300) return false;
  const want = Buffer.from(crypto.createHmac("sha256", secret).update(`${ts}:${raw}`).digest("hex"));
  return parts.filter((p) => p.startsWith("h1=")).some((p) => {
    const given = Buffer.from(p.slice(3));
    return given.length === want.length && crypto.timingSafeEqual(given, want);
  });
}

/** What a signed message is about, looked up at Paddle. A failure is thrown, so Paddle sends the message again. */
export async function paddleWebhook(event: { event_type?: string; data?: { id?: string } }) {
  const id = String(event.data?.id ?? ""), type = String(event.event_type ?? "");
  if (type.startsWith("transaction.") && /^txn_\w+$/.test(id)) return paddleConfirm(id);
  if (type.startsWith("subscription.") && /^sub_\w+$/.test(id)) return paddleSync(id);
  return "ignored";
}
